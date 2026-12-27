package app

import (
	"fmt"
	"log/slog"
	"maps"
	"sync"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const statusQueryTimeout = 5 * time.Second

// AgentControl owns thread-safe runtime state exposed via IPCServer (UC-04, UC-06..UC-09).
type AgentControl struct {
	mu              sync.RWMutex
	cfg             domain.AgentConfig
	state           domain.AgentLifecycleState
	privilegeMode   domain.PrivilegeMode
	sensorHealth    map[string]domain.SensorHealth
	pendingCount    int
	oldestPendingAt *string
	lastSyncTime    *string

	store           *outbox.ConfigStore
	logger          *slog.Logger
	syncNotifyCh    chan struct{} // reserved for manual POST /v1/sync wakeups (bypasses backoff)
	lastSyncTimeFn  func() *string
	lifecycleCh     chan<- domain.LifecycleSignal
	statusCh        chan<- chan domain.AgentStatus
	stopCh          chan struct{}
	stopOnce        sync.Once
	lastActivity    *domain.SessionActivityReport
	lastActivityAt  time.Time
}

// NewAgentControl builds an AgentControl initialized with the active config and privilege mode.
func NewAgentControl(cfg domain.AgentConfig, privilegeMode domain.PrivilegeMode, store *outbox.ConfigStore, logger *slog.Logger) *AgentControl {
	if logger == nil {
		logger = slog.Default()
	}
	return &AgentControl{
		cfg:           cfg,
		state:         domain.StateRunning,
		privilegeMode: privilegeMode,
		sensorHealth:  make(map[string]domain.SensorHealth),
		store:         store,
		logger:        logger,
		syncNotifyCh:  make(chan struct{}, 1),
		stopCh:        make(chan struct{}),
	}
}

// SyncNotifyChan returns the non-blocking signal channel poked by POST /v1/sync.
func (c *AgentControl) SyncNotifyChan() <-chan struct{} { return c.syncNotifyCh }

// StopChan is closed once when POST /v1/stop requests graceful shutdown.
func (c *AgentControl) StopChan() <-chan struct{} { return c.stopCh }

// State returns the current lifecycle state.
func (c *AgentControl) State() domain.AgentLifecycleState {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.state
}

// Config returns a copy of the active AgentConfig.
func (c *AgentControl) Config() domain.AgentConfig {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.cfg
}

// SetState updates the lifecycle state directly (used by AgentBootstrap during shutdown).
func (c *AgentControl) SetState(state domain.AgentLifecycleState) {
	c.mu.Lock()
	c.state = state
	c.mu.Unlock()
}

// AttachCollector connects AgentControl to the single-owner Collector CSP loop channels.
func (c *AgentControl) AttachCollector(lifecycleCh chan<- domain.LifecycleSignal, statusCh chan<- chan domain.AgentStatus) {
	c.mu.Lock()
	c.lifecycleCh = lifecycleCh
	c.statusCh = statusCh
	c.mu.Unlock()
}

// SetLastSyncTimeFn attaches BackgroundSender's live lastSyncTime reader for fallback status snapshots.
func (c *AgentControl) SetLastSyncTimeFn(fn func() *string) {
	c.mu.Lock()
	c.lastSyncTimeFn = fn
	c.mu.Unlock()
}

// Status returns a read-only snapshot matching GET /v1/status (UC-06).
// When attached to Collector, queries statusCh with a 5s timeout (short-circuiting immediately on shutdown).
func (c *AgentControl) Status() domain.AgentStatus {
	c.mu.RLock()
	statusCh := c.statusCh
	c.mu.RUnlock()

	if statusCh != nil {
		replyCh := make(chan domain.AgentStatus, 1)
		timer := time.NewTimer(statusQueryTimeout)
		defer timer.Stop()

		select {
		case statusCh <- replyCh:
			select {
			case snapshot := <-replyCh:
				return snapshot
			case <-c.stopCh:
			case <-timer.C:
				c.logger.Warn("timed out waiting for collector status reply; returning cached snapshot")
			}
		case <-c.stopCh:
		case <-timer.C:
			c.logger.Warn("timed out sending collector status query; returning cached snapshot")
		}
	}

	return c.cachedStatus()
}

func (c *AgentControl) cachedStatus() domain.AgentStatus {
	c.mu.RLock()
	defer c.mu.RUnlock()

	health := make(map[string]domain.SensorHealth, len(c.sensorHealth))
	maps.Copy(health, c.sensorHealth)

	var oldestCopy, lastCopy *string
	if c.oldestPendingAt != nil {
		v := *c.oldestPendingAt
		oldestCopy = &v
	}
	if c.lastSyncTimeFn != nil {
		lastCopy = c.lastSyncTimeFn()
	} else if c.lastSyncTime != nil {
		v := *c.lastSyncTime
		lastCopy = &v
	}

	return domain.AgentStatus{
		State:           c.state,
		PrivilegeMode:   c.privilegeMode,
		SensorHealth:    health,
		PendingCount:    c.pendingCount,
		OldestPendingAt: oldestCopy,
		LastSyncTime:    lastCopy,
	}
}

// PatchConfig validates and atomically persists a partial or full config update (UC-07).
// On validation or persistence error, active config remains untouched.
func (c *AgentControl) PatchConfig(patch domain.ConfigPatch) (domain.AgentConfig, error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	next, err := patch.ApplyTo(c.cfg)
	if err != nil {
		return domain.AgentConfig{}, err
	}
	if c.store != nil {
		if err := c.store.Save(next); err != nil {
			return domain.AgentConfig{}, fmt.Errorf("persist config: %w", err)
		}
	}
	c.cfg = next
	c.logger.Info("agent config updated via IPC",
		"gatewayUrl", next.GatewayURL,
		"clientId", next.ClientID,
		"afkThresholdSec", next.AFKThresholdSec,
		"logLevel", next.LogLevel,
	)
	return next, nil
}

// TriggerSync sends a non-blocking wake signal to syncNotifyCh (UC-04).
func (c *AgentControl) TriggerSync() bool {
	select {
	case c.syncNotifyCh <- struct{}{}:
		c.logger.Debug("manual sync triggered via IPC")
	default:
		// A sync notification is already pending.
	}
	return true
}

// SetPaused toggles between RUNNING and PAUSED (UC-08).
func (c *AgentControl) SetPaused(paused bool) (domain.AgentLifecycleState, error) {
	c.mu.Lock()
	if c.state == domain.StateStopping || c.state == domain.StateStopped || c.state == domain.StateSuspended {
		st := c.state
		c.mu.Unlock()
		return st, fmt.Errorf("cannot change pause state while agent is %s", st)
	}
	sig := domain.SignalResume
	nextState := domain.StateRunning
	if paused {
		sig = domain.SignalPause
		nextState = domain.StatePaused
	}
	c.state = nextState
	lifecycleCh := c.lifecycleCh
	c.mu.Unlock()

	if lifecycleCh != nil {
		timer := time.NewTimer(2 * time.Second)
		defer timer.Stop()
		select {
		case lifecycleCh <- sig:
		case <-c.stopCh:
		case <-timer.C:
			c.logger.Warn("timed out forwarding pause signal to collector", "signal", sig)
		}
	}

	c.logger.Info("agent pause state updated via IPC", "state", nextState)
	return nextState, nil
}

// RequestStop marks the agent STOPPING, sends SignalStop to Collector, and closes StopChan once (UC-09).
func (c *AgentControl) RequestStop() {
	c.stopOnce.Do(func() {
		c.mu.Lock()
		c.state = domain.StateStopping
		lifecycleCh := c.lifecycleCh
		c.mu.Unlock()
		if lifecycleCh != nil {
			select {
			case lifecycleCh <- domain.SignalStop:
			default:
			}
		}
		c.logger.Info("graceful stop requested via IPC")
		close(c.stopCh)
	})
}

// ReportSessionActivity stores the latest user-session idle/screensaver/inhibit report.
func (c *AgentControl) ReportSessionActivity(report domain.SessionActivityReport) {
	c.mu.Lock()
	cp := report
	c.lastActivity = &cp
	c.lastActivityAt = time.Now()
	c.mu.Unlock()
}

// LatestSessionActivity returns the latest session activity report if received within maxAge.
func (c *AgentControl) LatestSessionActivity(now time.Time, maxAge time.Duration) (domain.SessionActivityReport, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	if c.lastActivity == nil {
		return domain.SessionActivityReport{}, false
	}
	if maxAge > 0 && now.Sub(c.lastActivityAt) > maxAge {
		return domain.SessionActivityReport{}, false
	}
	return *c.lastActivity, true
}
