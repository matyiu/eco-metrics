package app

import (
	"context"
	"log/slog"
	"math/rand/v2"
	"sync/atomic"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	// DefaultInitialBackoff is the starting retry delay per Contracts - Phase 2 §4.
	DefaultInitialBackoff = 10 * time.Second
	// DefaultMaxBackoff caps exponential backoff per Contracts - Phase 2 §4.
	DefaultMaxBackoff = 15 * time.Minute
	// DefaultSendTimeout bounds each individual TelemetrySender.Send call.
	DefaultSendTimeout = 10 * time.Second
)

// OutboxDrainer is the narrow FIFO consumer port used by BackgroundSender.
type OutboxDrainer interface {
	PeekOldest() (key uint64, event domain.TelemetryEvent, ok bool, err error)
	AckOldest(key uint64) error
}

// BackgroundSenderOptions configures a BackgroundSender drain loop.
type BackgroundSenderOptions struct {
	Sender         domain.TelemetrySender
	Outbox         OutboxDrainer
	ConfigFn       func() domain.AgentConfig
	NewEventCh     <-chan struct{}
	ManualSyncCh   <-chan struct{}
	InitialBackoff time.Duration
	MaxBackoff     time.Duration
	SendTimeout    time.Duration
	JitterFn       func(time.Duration) time.Duration
	Now            func() time.Time
	Logger         *slog.Logger
}

// BackgroundSender drains OutboxQueue strictly oldest-first into IngestionGateway
// with exponential backoff + jitter and immediate manual-sync interruption.
type BackgroundSender struct {
	sender         domain.TelemetrySender
	outbox         OutboxDrainer
	configFn       func() domain.AgentConfig
	newEventCh     <-chan struct{}
	manualSyncCh   <-chan struct{}
	initialBackoff time.Duration
	maxBackoff     time.Duration
	sendTimeout    time.Duration
	jitterFn       func(time.Duration) time.Duration
	now            func() time.Time
	logger         *slog.Logger

	lastSyncTime        atomic.Pointer[string]
	consecutiveFailures int
}

// NewBackgroundSender constructs a BackgroundSender with safe defaults matching Contracts §4.
func NewBackgroundSender(opts BackgroundSenderOptions) *BackgroundSender {
	initial := opts.InitialBackoff
	if initial <= 0 {
		initial = DefaultInitialBackoff
	}
	maxDelay := opts.MaxBackoff
	if maxDelay <= 0 {
		maxDelay = DefaultMaxBackoff
	}
	if maxDelay < initial {
		maxDelay = initial
	}
	sendTimeout := opts.SendTimeout
	if sendTimeout <= 0 {
		sendTimeout = DefaultSendTimeout
	}
	jitterFn := opts.JitterFn
	if jitterFn == nil {
		jitterFn = defaultJitter
	}
	nowFn := opts.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}

	return &BackgroundSender{
		sender:         opts.Sender,
		outbox:         opts.Outbox,
		configFn:       opts.ConfigFn,
		newEventCh:     opts.NewEventCh,
		manualSyncCh:   opts.ManualSyncCh,
		initialBackoff: initial,
		maxBackoff:     maxDelay,
		sendTimeout:    sendTimeout,
		jitterFn:       jitterFn,
		now:            nowFn,
		logger:         logger,
	}
}

// LastSyncTime returns the RFC3339 UTC timestamp of the most recently accepted event, or nil.
func (s *BackgroundSender) LastSyncTime() *string {
	p := s.lastSyncTime.Load()
	if p == nil {
		return nil
	}
	v := *p
	return &v
}

// Run drains queued events until ctx is canceled.
func (s *BackgroundSender) Run(ctx context.Context) error {
	if s.outbox == nil || s.sender == nil {
		<-ctx.Done()
		return nil
	}

	s.logger.Info("background sender started",
		"initialBackoff", s.initialBackoff.String(),
		"maxBackoff", s.maxBackoff.String(),
	)

	for {
		if ctx.Err() != nil {
			s.logger.Info("background sender stopped")
			return nil
		}

		key, event, ok, err := s.outbox.PeekOldest()
		if err != nil {
			s.logger.Warn("failed to peek oldest outbox event", "error", err)
			s.consecutiveFailures++
			if !s.waitBackoff(ctx, s.computeBackoff(s.consecutiveFailures, 0)) {
				s.logger.Info("background sender stopped")
				return nil
			}
			continue
		}

		if !ok {
			if !s.waitIdle(ctx) {
				s.logger.Info("background sender stopped")
				return nil
			}
			continue
		}

		var gatewayURL string
		if s.configFn != nil {
			gatewayURL = s.configFn().GatewayURL
		}

		sendCtx, cancel := context.WithTimeout(ctx, s.sendTimeout)
		res := s.sender.Send(sendCtx, gatewayURL, event)
		cancel()

		if ctx.Err() != nil {
			s.logger.Info("background sender stopped")
			return nil
		}

		switch res.Outcome {
		case domain.SendAccepted, domain.SendDuplicateAccepted:
			if err := s.outbox.AckOldest(key); err != nil {
				s.logger.Error("failed to ack accepted outbox event", "key", key, "error", err)
				s.consecutiveFailures++
				if !s.waitBackoff(ctx, s.computeBackoff(s.consecutiveFailures, 0)) {
					return nil
				}
				continue
			}
			s.consecutiveFailures = 0
			ts := s.now().UTC().Format(time.RFC3339)
			s.lastSyncTime.Store(&ts)
			s.logger.Debug("telemetry event delivered and acked",
				"key", key,
				"eventTime", event.EventTime,
				"outcome", res.Outcome,
			)

		case domain.SendRejected:
			s.logger.Error("dropping rejected telemetry event to unblock FIFO head",
				"key", key,
				"eventTime", event.EventTime,
				"statusCode", res.StatusCode,
				"reason", res.Reason,
			)
			if err := s.outbox.AckOldest(key); err != nil {
				s.logger.Error("failed to drop rejected outbox event", "key", key, "error", err)
				s.consecutiveFailures++
				if !s.waitBackoff(ctx, s.computeBackoff(s.consecutiveFailures, 0)) {
					return nil
				}
				continue
			}

		case domain.SendRetryableError:
			s.consecutiveFailures++
			delay := s.computeBackoff(s.consecutiveFailures, res.RetryAfter)
			s.logger.Warn("retryable telemetry send failure; backing off",
				"key", key,
				"eventTime", event.EventTime,
				"statusCode", res.StatusCode,
				"consecutiveFailures", s.consecutiveFailures,
				"backoff", delay.String(),
				"reason", res.Reason,
			)
			if !s.waitBackoff(ctx, delay) {
				s.logger.Info("background sender stopped")
				return nil
			}
		}
	}
}

func (s *BackgroundSender) computeBackoff(failures int, retryAfter time.Duration) time.Duration {
	if failures < 1 {
		failures = 1
	}
	delay := s.initialBackoff
	for i := 1; i < failures; i++ {
		if delay >= s.maxBackoff/2 {
			delay = s.maxBackoff
			break
		}
		delay *= 2
	}
	if delay > s.maxBackoff {
		delay = s.maxBackoff
	}
	delay = s.jitterFn(delay)
	if delay < s.initialBackoff {
		delay = s.initialBackoff
	}
	if delay > s.maxBackoff {
		delay = s.maxBackoff
	}
	if retryAfter > delay {
		delay = retryAfter
	}
	return delay
}

func (s *BackgroundSender) waitIdle(ctx context.Context) bool {
	select {
	case <-ctx.Done():
		return false
	case <-s.newEventCh:
		return true
	case <-s.manualSyncCh:
		s.consecutiveFailures = 0
		return true
	}
}

func (s *BackgroundSender) waitBackoff(ctx context.Context, delay time.Duration) bool {
	timer := time.NewTimer(delay)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return false
	case <-s.manualSyncCh:
		// Manual sync immediately interrupts backoff and resets failure counter (§4).
		s.consecutiveFailures = 0
		return true
	case <-timer.C:
		return true
	}
}

func defaultJitter(d time.Duration) time.Duration {
	// Spread evenly across [0.8*d, 1.2*d).
	factor := 0.8 + rand.Float64()*0.4
	return time.Duration(float64(d) * factor)
}
