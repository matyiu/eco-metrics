package app

import (
	"context"
	"log/slog"
	"maps"
	"math"
	"sort"
	"strconv"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	// DefaultTickInterval is the default sampling cadence per Contracts - Phase 2 §5.2.
	DefaultTickInterval = 5 * time.Second
	// DefaultWindowInterval is the fixed 5-minute aggregation window per Contracts - Phase 2 §1.
	DefaultWindowInterval = 300 * time.Second
	// DefaultSessionActivityMaxAge bounds how long a tray-reported idle snapshot stays fresh.
	DefaultSessionActivityMaxAge = 30 * time.Second
)

// OutboxQueue is the persistence port used by Collector (and BackgroundSender in Task 4).
type OutboxQueue interface {
	Append(event domain.TelemetryEvent, cupsWatermark string) error
	Stats() (outbox.OutboxStats, error)
	LastCUPSJobID() (string, error)
}

type cupsStateStore interface {
	CUPSState() (outbox.CUPSState, error)
	SaveCUPSState(state outbox.CUPSState) error
	AppendWithCUPSState(event domain.TelemetryEvent, state outbox.CUPSState) error
}

type printBaselineSeeder interface {
	PrintBaseline(ctx context.Context) ([]string, domain.SensorHealth)
}

type ackedPrintSampler interface {
	SampleWithAcked(ctx context.Context, afkThresholdSec int, acked map[string]struct{}, legacyWatermark string) (domain.TickReading, []string)
}

// CollectorOptions configures a Collector CSP loop.
type CollectorOptions struct {
	Sensors        domain.SensorSuite
	Outbox         OutboxQueue
	Identity       domain.DeviceIdentity
	Hardware       domain.HardwareProfile
	ConfigFn       func() domain.AgentConfig
	PrivilegeMode  domain.PrivilegeMode
	TickInterval   time.Duration
	WindowInterval time.Duration
	SampleTimeout     time.Duration
	SleepGapThreshold time.Duration
	LifecycleCh       <-chan domain.LifecycleSignal
	StatusCh          <-chan chan domain.AgentStatus
	SyncNotifyCh      chan<- struct{}
	LastSyncTimeFn    func() *string
	SessionActivityFn func(now time.Time, maxAge time.Duration) (domain.SessionActivityReport, bool)
	Now               func() time.Time
	Logger            *slog.Logger
}

// Collector is the single-owner CSP loop (ADR-05) for AgentLifecycleState,
// SensorHealth, and the mutable SamplingWindow (non-nil iff state == RUNNING).
type Collector struct {
	sensors        domain.SensorSuite
	outbox         OutboxQueue
	identity       domain.DeviceIdentity
	hardware       domain.HardwareProfile
	configFn       func() domain.AgentConfig
	privilegeMode  domain.PrivilegeMode
	tickInterval   time.Duration
	windowInterval time.Duration
	ticksPerWindow    int
	sampleTimeout     time.Duration
	sleepGapThreshold time.Duration
	lifecycleCh       <-chan domain.LifecycleSignal
	statusCh          <-chan chan domain.AgentStatus
	syncNotifyCh      chan<- struct{}
	lastSyncTimeFn    func() *string
	sessionActivityFn func(now time.Time, maxAge time.Duration) (domain.SessionActivityReport, bool)
	now               func() time.Time
	logger            *slog.Logger

	state             domain.AgentLifecycleState
	window            *domain.SamplingWindow
	lastTickWall      time.Time
	sensorHealth      map[string]domain.SensorHealth
	lastCUPSJobID     string
	cupsBaselineSet   bool
	cupsAckedJobIDs   map[string]struct{}
	cupsPresentJobIDs []string
	cupsSawPresent    bool
	legacyWatermark   string
}

// NewCollector constructs a Collector starting in RUNNING state with a clean SamplingWindow.
func NewCollector(opts CollectorOptions) *Collector {
	tick := opts.TickInterval
	if tick <= 0 {
		tick = DefaultTickInterval
	}
	winInterval := opts.WindowInterval
	if winInterval <= 0 {
		winInterval = DefaultWindowInterval
	}
	if tick > winInterval {
		tick = winInterval
	}
	ticksPerWindow := max(1, int(math.Round(winInterval.Seconds()/tick.Seconds())))

	sampleTimeout := opts.SampleTimeout
	if sampleTimeout <= 0 {
		sampleTimeout = min(3*time.Second, tick/2)
		if sampleTimeout <= 0 {
			sampleTimeout = tick
		}
	}

	sleepGapThreshold := opts.SleepGapThreshold
	if sleepGapThreshold <= 0 {
		sleepGapThreshold = max(3*tick, 30*time.Second)
	}

	nowFn := opts.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	c := &Collector{
		sensors:           opts.Sensors,
		outbox:            opts.Outbox,
		identity:          opts.Identity,
		hardware:          opts.Hardware,
		configFn:          opts.ConfigFn,
		privilegeMode:     opts.PrivilegeMode,
		tickInterval:      tick,
		windowInterval:    winInterval,
		ticksPerWindow:    ticksPerWindow,
		sampleTimeout:     sampleTimeout,
		sleepGapThreshold: sleepGapThreshold,
		lifecycleCh:       opts.LifecycleCh,
		statusCh:          opts.StatusCh,
		syncNotifyCh:      opts.SyncNotifyCh,
		lastSyncTimeFn:    opts.LastSyncTimeFn,
		sessionActivityFn: opts.SessionActivityFn,
		now:               nowFn,
		logger:            logger,
		state:           domain.StateRunning,
		sensorHealth:    make(map[string]domain.SensorHealth),
		cupsAckedJobIDs: make(map[string]struct{}),
	}
	c.window = c.newWindow()
	return c
}

// Run executes the single-owner CSP loop until SignalStop is received or ctx is canceled.
func (c *Collector) Run(ctx context.Context) error {
	c.loadCUPSState()
	if !c.cupsBaselineSet {
		c.seedCUPSBaseline(ctx)
	}

	ticker := time.NewTicker(c.tickInterval)
	defer ticker.Stop()

	c.logger.Info("collector started",
		"tickInterval", c.tickInterval.String(),
		"windowInterval", c.windowInterval.String(),
		"ticksPerWindow", c.ticksPerWindow,
	)

	for {
		// 1. Always prioritize lifecycle signals before status queries or ticks (ADR-05).
		select {
		case sig := <-c.lifecycleCh:
			if c.handleLifecycle(sig) {
				return nil
			}
			continue
		default:
		}

		// 2. Wait for next event.
		select {
		case <-ctx.Done():
			c.handleLifecycle(domain.SignalStop)
			return nil
		case sig := <-c.lifecycleCh:
			if c.handleLifecycle(sig) {
				return nil
			}
		case replyCh := <-c.statusCh:
			replyCh <- c.buildStatus()
		case <-ticker.C:
			c.handleTick(ctx)
		}
	}
}

func (c *Collector) handleLifecycle(sig domain.LifecycleSignal) (shouldExit bool) {
	switch sig {
	case domain.SignalSleep:
		c.window = nil
		c.lastTickWall = time.Time{}
		c.state = domain.StateSuspended
		c.logger.Info("collector suspended; partial window discarded")
	case domain.SignalWake:
		if c.state == domain.StateSuspended {
			c.window = c.newWindow()
			c.lastTickWall = c.now().UTC()
			c.state = domain.StateRunning
			c.logger.Info("collector resumed after wake with fresh window")
		}
	case domain.SignalPause:
		c.window = nil
		c.lastTickWall = time.Time{}
		c.state = domain.StatePaused
		c.logger.Info("collector paused; partial window discarded")
	case domain.SignalResume:
		if c.state == domain.StatePaused {
			c.window = c.newWindow()
			c.lastTickWall = c.now().UTC()
			c.state = domain.StateRunning
			c.logger.Info("collector resumed with fresh window")
		}
	case domain.SignalStop:
		c.window = nil
		c.lastTickWall = time.Time{}
		c.state = domain.StateStopping
		c.logger.Info("collector stopping; partial window discarded")
		return true
	}
	return false
}

func (c *Collector) handleTick(ctx context.Context) {
	if c.state != domain.StateRunning || c.window == nil || c.sensors == nil {
		return
	}

	nowWall := c.now().UTC()
	if !c.lastTickWall.IsZero() && nowWall.Sub(c.lastTickWall) > c.sleepGapThreshold {
		c.logger.Warn("wall-clock jump detected; discarding partial window to exclude suspend gap",
			"gap", nowWall.Sub(c.lastTickWall).String(),
			"threshold", c.sleepGapThreshold.String(),
		)
		c.window = c.newWindow()
		c.lastTickWall = nowWall
		return
	}
	c.lastTickWall = nowWall

	var cfg domain.AgentConfig
	if c.configFn != nil {
		cfg = c.configFn()
	}

	if !c.cupsBaselineSet {
		c.seedCUPSBaseline(ctx)
	}

	sampleCtx, cancel := context.WithTimeout(ctx, c.sampleTimeout)
	var reading domain.TickReading
	if !c.cupsBaselineSet {
		// Wait until baseline seeding succeeds so historical jobs are never imported.
		reading = c.sensors.Sample(sampleCtx, cfg.AFKThresholdSec, c.lastCUPSJobID)
		reading.PrintDeltas = nil
	} else if sampler, ok := c.sensors.(ackedPrintSampler); ok {
		var present []string
		reading, present = sampler.SampleWithAcked(sampleCtx, cfg.AFKThresholdSec, c.cupsAckedJobIDs, c.legacyWatermark)
		if health, ok := reading.SensorHealth["PRINT_CUPS"]; ok && health.Status == domain.SensorStatusOK {
			c.cupsPresentJobIDs = present
			c.cupsSawPresent = true
		}
	} else {
		reading = c.sensors.Sample(sampleCtx, cfg.AFKThresholdSec, c.lastCUPSJobID)
	}
	cancel()

	if len(reading.SensorHealth) > 0 {
		maps.Copy(c.sensorHealth, reading.SensorHealth)
	}

	if c.sessionActivityFn != nil {
		if report, ok := c.sessionActivityFn(nowWall, DefaultSessionActivityMaxAge); ok {
			reading.IsAFK = mergeSessionAFK(reading.IsAFK, report, cfg.AFKThresholdSec)
		}
	}

	c.window.AddTick(reading)
	if !c.window.IsFull() {
		return
	}

	readJobIDs := c.window.ReadCUPSJobIDs()
	event, watermark := c.window.Freeze(c.now().UTC(), cfg, c.identity, c.hardware)
	if c.outbox != nil {
		nextState, useCUPSState := c.buildNextCUPSState(readJobIDs, watermark)
		var err error
		if store, ok := c.outbox.(cupsStateStore); ok && useCUPSState {
			err = store.AppendWithCUPSState(event, nextState)
		} else {
			err = c.outbox.Append(event, watermark)
		}
		if err != nil {
			c.logger.Error("failed to append frozen telemetry event to outbox", "error", err)
		} else {
			if useCUPSState {
				c.applyCUPSState(nextState)
			} else if watermark != "" {
				c.lastCUPSJobID = watermark
			}
			c.logger.Info("sampling window frozen and persisted to outbox",
				"eventTime", event.EventTime,
				"intervalSeconds", event.Activity.IntervalSeconds,
			)
			if c.syncNotifyCh != nil {
				select {
				case c.syncNotifyCh <- struct{}{}:
				default:
					// BackgroundSender already has a pending wakeup signal.
				}
			}
		}
	}

	c.window = c.newWindow()
}

func (c *Collector) loadCUPSState() {
	if c.outbox == nil {
		return
	}
	if store, ok := c.outbox.(cupsStateStore); ok {
		st, err := store.CUPSState()
		if err != nil {
			c.logger.Warn("could not read initial CUPS state from outbox", "error", err)
			return
		}
		c.lastCUPSJobID = st.LastJobID
		c.cupsBaselineSet = st.BaselineSeeded
		c.cupsAckedJobIDs = make(map[string]struct{}, len(st.AckedJobIDs))
		for _, id := range st.AckedJobIDs {
			c.cupsAckedJobIDs[id] = struct{}{}
		}
		// Preserve legacy numeric filter only if upgrading from a DB with cups_last_job_id
		// and no cups_acked_job_ids yet.
		if st.BaselineSeeded && len(st.AckedJobIDs) == 0 && st.LastJobID != "" {
			c.legacyWatermark = st.LastJobID
		}
		return
	}
	if watermark, err := c.outbox.LastCUPSJobID(); err != nil {
		c.logger.Warn("could not read initial CUPS watermark from outbox", "error", err)
	} else {
		c.lastCUPSJobID = watermark
		if watermark != "" {
			c.cupsBaselineSet = true
		}
	}
}

func (c *Collector) seedCUPSBaseline(ctx context.Context) {
	seeder, ok := c.sensors.(printBaselineSeeder)
	if !ok {
		c.cupsBaselineSet = true
		return
	}
	seedCtx, cancel := context.WithTimeout(ctx, c.sampleTimeout)
	ids, health := seeder.PrintBaseline(seedCtx)
	cancel()
	c.sensorHealth["PRINT_CUPS"] = health
	if health.Status != domain.SensorStatusOK {
		return
	}
	maxID := maxJobID(ids, c.lastCUPSJobID)
	nextState := outbox.CUPSState{
		BaselineSeeded: true,
		AckedJobIDs:    sortJobIDs(ids),
		LastJobID:      maxID,
	}
	if store, ok := c.outbox.(cupsStateStore); ok {
		if err := store.SaveCUPSState(nextState); err != nil {
			c.logger.Warn("failed to persist initial CUPS baseline", "error", err)
			return
		}
	}
	c.applyCUPSState(nextState)
	c.logger.Info("seeded initial CUPS watermark baseline",
		"lastJobId", maxID,
		"seededJobCount", len(nextState.AckedJobIDs),
	)
}

func (c *Collector) buildNextCUPSState(readJobIDs []string, windowMax string) (outbox.CUPSState, bool) {
	if _, ok := c.outbox.(cupsStateStore); !ok || !c.cupsBaselineSet {
		return outbox.CUPSState{}, false
	}
	if len(readJobIDs) == 0 && !c.cupsSawPresent {
		return outbox.CUPSState{}, false
	}

	nextAcked := make(map[string]struct{}, len(c.cupsAckedJobIDs)+len(readJobIDs))
	if c.cupsSawPresent {
		// Prune previously acked IDs that CUPS no longer retains in which-jobs=completed.
		presentSet := make(map[string]struct{}, len(c.cupsPresentJobIDs))
		for _, id := range c.cupsPresentJobIDs {
			presentSet[id] = struct{}{}
		}
		for id := range c.cupsAckedJobIDs {
			if _, stillPresent := presentSet[id]; stillPresent {
				nextAcked[id] = struct{}{}
			}
		}
		// Seamless migration from legacy scalar cups_last_job_id: preserve already-passed IDs
		// present in CUPS before clearing legacyWatermark.
		if c.legacyWatermark != "" {
			if wmNum, err := strconv.ParseInt(c.legacyWatermark, 10, 64); err == nil {
				for _, id := range c.cupsPresentJobIDs {
					if n, nErr := strconv.ParseInt(id, 10, 64); nErr == nil && n <= wmNum {
						nextAcked[id] = struct{}{}
					}
				}
			}
		}
	} else {
		maps.Copy(nextAcked, c.cupsAckedJobIDs)
	}
	for _, id := range readJobIDs {
		nextAcked[id] = struct{}{}
	}

	maxID := maxJobID([]string{windowMax}, c.lastCUPSJobID)
	return outbox.CUPSState{
		BaselineSeeded: true,
		AckedJobIDs:    sortJobIDs(keysOf(nextAcked)),
		LastJobID:      maxID,
	}, true
}

func (c *Collector) applyCUPSState(st outbox.CUPSState) {
	c.cupsBaselineSet = st.BaselineSeeded
	c.lastCUPSJobID = st.LastJobID
	c.cupsAckedJobIDs = make(map[string]struct{}, len(st.AckedJobIDs))
	for _, id := range st.AckedJobIDs {
		c.cupsAckedJobIDs[id] = struct{}{}
	}
	if len(st.AckedJobIDs) > 0 {
		c.legacyWatermark = ""
	}
}

func keysOf(m map[string]struct{}) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

func sortJobIDs(ids []string) []string {
	if len(ids) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(ids))
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	sort.Slice(out, func(i, j int) bool {
		ni, erri := strconv.ParseInt(out[i], 10, 64)
		nj, errj := strconv.ParseInt(out[j], 10, 64)
		if erri == nil && errj == nil {
			return ni < nj
		}
		return out[i] < out[j]
	})
	return out
}

func maxJobID(ids []string, current string) string {
	best := current
	bestNum, hasBest := strconv.ParseInt(current, 10, 64)
	for _, id := range ids {
		if id == "" {
			continue
		}
		n, err := strconv.ParseInt(id, 10, 64)
		if err != nil {
			if best == "" {
				best = id
			}
			continue
		}
		if hasBest != nil || n > bestNum {
			best = id
			bestNum = n
			hasBest = nil
		}
	}
	return best
}

func (c *Collector) buildStatus() domain.AgentStatus {
	health := make(map[string]domain.SensorHealth, len(c.sensorHealth))
	maps.Copy(health, c.sensorHealth)

	var pendingCount int
	var oldestPendingAt *string
	if c.outbox != nil {
		stats, err := c.outbox.Stats()
		if err != nil {
			c.logger.Warn("failed to read outbox stats for status", "error", err)
		} else {
			pendingCount = stats.PendingCount
			oldestPendingAt = stats.OldestPendingAt
		}
	}

	var lastSync *string
	if c.lastSyncTimeFn != nil {
		lastSync = c.lastSyncTimeFn()
	}

	return domain.AgentStatus{
		State:           c.state,
		PrivilegeMode:   c.privilegeMode,
		SensorHealth:    health,
		PendingCount:    pendingCount,
		OldestPendingAt: oldestPendingAt,
		LastSyncTime:    lastSync,
	}
}

func (c *Collector) newWindow() *domain.SamplingWindow {
	return domain.NewSamplingWindow(int(c.windowInterval.Seconds()), c.ticksPerWindow)
}

// mergeSessionAFK combines systemd-logind's AFK hint with a fresh user-session idle report.
// When inhibited (e.g., video playback / presentation), non-locked idle does not count as AFK.
func mergeSessionAFK(logindAFK bool, report domain.SessionActivityReport, afkThresholdSec int) bool {
	if logindAFK {
		return true
	}
	if report.Inhibited {
		return false
	}
	if report.ScreensaverActive {
		return true
	}
	if afkThresholdSec > 0 && report.IdleSeconds >= uint64(afkThresholdSec) {
		return true
	}
	return false
}
