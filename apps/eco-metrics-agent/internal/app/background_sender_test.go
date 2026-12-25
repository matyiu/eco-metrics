package app

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

type queuedItem struct {
	key   uint64
	event domain.TelemetryEvent
}

type fakeOutboxDrainer struct {
	mu    sync.Mutex
	items []queuedItem
	acked []uint64
}

func newFakeDrainer(events ...domain.TelemetryEvent) *fakeOutboxDrainer {
	d := &fakeOutboxDrainer{}
	for i, ev := range events {
		d.items = append(d.items, queuedItem{key: uint64(i + 1), event: ev})
	}
	return d
}

func (d *fakeOutboxDrainer) Push(ev domain.TelemetryEvent) {
	d.mu.Lock()
	defer d.mu.Unlock()
	var nextKey uint64 = 1
	if len(d.items) > 0 {
		nextKey = d.items[len(d.items)-1].key + 1
	}
	d.items = append(d.items, queuedItem{key: nextKey, event: ev})
}

func (d *fakeOutboxDrainer) PeekOldest() (uint64, domain.TelemetryEvent, bool, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.items) == 0 {
		return 0, domain.TelemetryEvent{}, false, nil
	}
	return d.items[0].key, d.items[0].event, true, nil
}

func (d *fakeOutboxDrainer) AckOldest(key uint64) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if len(d.items) > 0 && d.items[0].key == key {
		d.items = d.items[1:]
		d.acked = append(d.acked, key)
	}
	return nil
}

func (d *fakeOutboxDrainer) Len() int {
	d.mu.Lock()
	defer d.mu.Unlock()
	return len(d.items)
}

type sendCall struct {
	gatewayURL string
	eventTime  string
}

type fakeSender struct {
	mu      sync.Mutex
	calls   []sendCall
	respond func(callNum int, gatewayURL string, event domain.TelemetryEvent) domain.SendResult
	callCh  chan sendCall
}

func newFakeSender(respond func(int, string, domain.TelemetryEvent) domain.SendResult) *fakeSender {
	return &fakeSender{
		respond: respond,
		callCh:  make(chan sendCall, 32),
	}
}

func (s *fakeSender) Send(_ context.Context, gatewayURL string, event domain.TelemetryEvent) domain.SendResult {
	s.mu.Lock()
	callNum := len(s.calls) + 1
	c := sendCall{gatewayURL: gatewayURL, eventTime: event.EventTime}
	s.calls = append(s.calls, c)
	fn := s.respond
	s.mu.Unlock()

	s.callCh <- c
	return fn(callNum, gatewayURL, event)
}

func (s *fakeSender) Calls() []sendCall {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]sendCall, len(s.calls))
	copy(out, s.calls)
	return out
}

func makeEvent(ts string) domain.TelemetryEvent {
	return domain.TelemetryEvent{
		SchemaVersion: domain.TelemetrySchemaVersion,
		EventTime:     ts,
		ClientID:      "demo-tenant-01",
		Device:        domain.DeviceTelemetry{ID: "dev-1", Name: "host", User: "alice"},
		Printing:      []domain.PrintingEntry{},
	}
}

func TestBackgroundSenderDrainsFIFOAndUpdatesLastSync(t *testing.T) {
	drainer := newFakeDrainer(
		makeEvent("2026-12-25T10:00:00.000Z"),
		makeEvent("2026-12-25T10:05:00.000Z"),
		makeEvent("2026-12-25T10:10:00.000Z"),
	)
	sender := newFakeSender(func(n int, _ string, _ domain.TelemetryEvent) domain.SendResult {
		if n == 2 {
			return domain.SendResult{Outcome: domain.SendDuplicateAccepted, StatusCode: 202}
		}
		return domain.SendResult{Outcome: domain.SendAccepted, StatusCode: 202}
	})

	fixedNow := time.Date(2026, 12, 25, 11, 0, 0, 0, time.UTC)
	bg := NewBackgroundSender(BackgroundSenderOptions{
		Sender:   sender,
		Outbox:   drainer,
		ConfigFn: func() domain.AgentConfig { return domain.AgentConfig{GatewayURL: "http://gw:3001"} },
		Now:      func() time.Time { return fixedNow },
		JitterFn: func(d time.Duration) time.Duration { return d },
	})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- bg.Run(ctx) }()

	for i := 0; i < 3; i++ {
		select {
		case <-sender.callCh:
		case <-time.After(2 * time.Second):
			t.Fatalf("timed out waiting for send %d", i+1)
		}
	}
	waitUntil(t, 2*time.Second, func() bool { return drainer.Len() == 0 && bg.LastSyncTime() != nil })

	cancel()
	<-done

	calls := sender.Calls()
	if calls[0].eventTime != "2026-12-25T10:00:00.000Z" ||
		calls[1].eventTime != "2026-12-25T10:05:00.000Z" ||
		calls[2].eventTime != "2026-12-25T10:10:00.000Z" {
		t.Fatalf("expected strict FIFO order, got %+v", calls)
	}
	if got := bg.LastSyncTime(); got == nil || *got != "2026-12-25T11:00:00Z" {
		t.Fatalf("expected lastSyncTime 2026-12-25T11:00:00Z, got %v", got)
	}
}

func TestBackgroundSenderDropsPoisoned4xxAndContinues(t *testing.T) {
	drainer := newFakeDrainer(
		makeEvent("2026-12-25T10:00:00.000Z"),
		makeEvent("2026-12-25T10:05:00.000Z"),
	)
	sender := newFakeSender(func(n int, _ string, _ domain.TelemetryEvent) domain.SendResult {
		if n == 1 {
			return domain.SendResult{Outcome: domain.SendRejected, StatusCode: 400, Reason: "bad payload"}
		}
		return domain.SendResult{Outcome: domain.SendAccepted, StatusCode: 202}
	})

	bg := NewBackgroundSender(BackgroundSenderOptions{
		Sender:   sender,
		Outbox:   drainer,
		ConfigFn: func() domain.AgentConfig { return domain.AgentConfig{GatewayURL: "http://gw:3001"} },
		JitterFn: func(d time.Duration) time.Duration { return d },
	})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- bg.Run(ctx) }()

	waitUntil(t, 2*time.Second, func() bool { return drainer.Len() == 0 && bg.LastSyncTime() != nil })
	cancel()
	<-done

	calls := sender.Calls()
	if len(calls) != 2 {
		t.Fatalf("expected 2 calls (drop 1st, accept 2nd), got %d", len(calls))
	}
}

func TestBackgroundSenderManualSyncBypassesBackoffAndReloadsConfig(t *testing.T) {
	drainer := newFakeDrainer(makeEvent("2026-12-25T10:00:00.000Z"))
	manualSyncCh := make(chan struct{}, 1)
	newEventCh := make(chan struct{}, 1)

	var cfgMu sync.Mutex
	activeURL := "http://down:3001"
	configFn := func() domain.AgentConfig {
		cfgMu.Lock()
		defer cfgMu.Unlock()
		return domain.AgentConfig{GatewayURL: activeURL}
	}

	sender := newFakeSender(func(n int, _ string, _ domain.TelemetryEvent) domain.SendResult {
		if n == 1 {
			return domain.SendResult{Outcome: domain.SendRetryableError, StatusCode: 503, Reason: "down"}
		}
		return domain.SendResult{Outcome: domain.SendAccepted, StatusCode: 202}
	})

	bg := NewBackgroundSender(BackgroundSenderOptions{
		Sender:         sender,
		Outbox:         drainer,
		ConfigFn:       configFn,
		NewEventCh:     newEventCh,
		ManualSyncCh:   manualSyncCh,
		InitialBackoff: 10 * time.Second,
		MaxBackoff:     15 * time.Minute,
		JitterFn:       func(d time.Duration) time.Duration { return d },
	})

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- bg.Run(ctx) }()

	// Wait for first failing attempt.
	select {
	case <-sender.callCh:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for first send attempt")
	}

	// Update gatewayUrl live and trigger manual sync to bypass the 10s backoff.
	cfgMu.Lock()
	activeURL = "http://healthy:3001"
	cfgMu.Unlock()
	manualSyncCh <- struct{}{}

	select {
	case c := <-sender.callCh:
		if c.gatewayURL != "http://healthy:3001" {
			t.Fatalf("expected updated gatewayURL http://healthy:3001, got %q", c.gatewayURL)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("manual sync did not bypass backoff timer")
	}

	waitUntil(t, 2*time.Second, func() bool { return drainer.Len() == 0 && bg.LastSyncTime() != nil })
	cancel()
	<-done
	if bg.consecutiveFailures != 0 {
		t.Fatalf("expected consecutiveFailures reset to 0, got %d", bg.consecutiveFailures)
	}
}

func TestBackgroundSenderComputeBackoffAndRetryAfter(t *testing.T) {
	bg := NewBackgroundSender(BackgroundSenderOptions{
		InitialBackoff: 10 * time.Second,
		MaxBackoff:     15 * time.Minute,
		JitterFn:       func(d time.Duration) time.Duration { return d },
	})

	if got := bg.computeBackoff(1, 0); got != 10*time.Second {
		t.Fatalf("attempt 1: expected 10s, got %s", got)
	}
	if got := bg.computeBackoff(2, 0); got != 20*time.Second {
		t.Fatalf("attempt 2: expected 20s, got %s", got)
	}
	if got := bg.computeBackoff(3, 0); got != 40*time.Second {
		t.Fatalf("attempt 3: expected 40s, got %s", got)
	}
	if got := bg.computeBackoff(1, 45*time.Second); got != 45*time.Second {
		t.Fatalf("expected Retry-After 45s to override 10s backoff, got %s", got)
	}
	if got := bg.computeBackoff(20, 0); got != 15*time.Minute {
		t.Fatalf("expected cap at 15m, got %s", got)
	}
}

func waitUntil(t *testing.T, timeout time.Duration, pred func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if pred() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("condition not met within %s", timeout)
}
