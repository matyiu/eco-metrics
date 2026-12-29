package app

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

type fakeOutbox struct {
	mu        sync.Mutex
	events    []domain.TelemetryEvent
	watermark string
}

func (f *fakeOutbox) Append(event domain.TelemetryEvent, cupsWatermark string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.events = append(f.events, event)
	if cupsWatermark != "" {
		f.watermark = cupsWatermark
	}
	return nil
}

func (f *fakeOutbox) Stats() (outbox.OutboxStats, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.events) == 0 {
		return outbox.OutboxStats{}, nil
	}
	ts := f.events[0].EventTime
	return outbox.OutboxStats{
		PendingCount:    len(f.events),
		OldestPendingAt: &ts,
	}, nil
}

func (f *fakeOutbox) LastCUPSJobID() (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.watermark, nil
}

func (f *fakeOutbox) count() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.events)
}

type fakeSensors struct {
	mu      sync.Mutex
	samples int
	reading domain.TickReading
}

func (f *fakeSensors) Sample(_ context.Context, _ int, _ string) domain.TickReading {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.samples++
	return f.reading
}

func (f *fakeSensors) sampleCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.samples
}

func queryStatus(t *testing.T, statusCh chan<- chan domain.AgentStatus) domain.AgentStatus {
	t.Helper()
	reply := make(chan domain.AgentStatus, 1)
	select {
	case statusCh <- reply:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out sending status request")
	}
	select {
	case st := <-reply:
		return st
	case <-time.After(2 * time.Second):
		t.Fatal("timed out receiving status reply")
		return domain.AgentStatus{}
	}
}

func TestCollector_FreezesPersistsAndSignalsNonBlocking(t *testing.T) {
	ob := &fakeOutbox{}
	sensors := &fakeSensors{
		reading: domain.TickReading{
			ActiveUser: "tester",
			IsAFK:      false,
			SensorHealth: map[string]domain.SensorHealth{
				"CPU_RAPL": {Status: domain.SensorStatusOK},
			},
		},
	}

	lifecycleCh := make(chan domain.LifecycleSignal, 4)
	statusCh := make(chan chan domain.AgentStatus, 4)
	syncNotifyCh := make(chan struct{}, 1)
	// Pre-fill syncNotifyCh to prove Collector never blocks on send.
	syncNotifyCh <- struct{}{}

	col := NewCollector(CollectorOptions{
		Sensors:        sensors,
		Outbox:         ob,
		Identity:       domain.DeviceIdentity{DeviceID: "dev-1", Hostname: "host-1"},
		Hardware:       domain.HardwareProfile{CPUModel: "Test CPU"},
		ConfigFn:       func() domain.AgentConfig { return domain.AgentConfig{ClientID: "demo", AFKThresholdSec: 300} },
		PrivilegeMode:  domain.PrivilegeUnprivilegedFallback,
		TickInterval:   15 * time.Millisecond,
		WindowInterval: 30 * time.Millisecond, // 2 ticks per window
		LifecycleCh:    lifecycleCh,
		StatusCh:       statusCh,
		SyncNotifyCh:   syncNotifyCh,
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- col.Run(ctx) }()

	deadline := time.Now().Add(2 * time.Second)
	for ob.count() < 1 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if ob.count() < 1 {
		t.Fatal("expected Collector to freeze and persist at least one event")
	}

	st := queryStatus(t, statusCh)
	if st.State != domain.StateRunning {
		t.Fatalf("expected RUNNING state, got %s", st.State)
	}
	if st.PendingCount < 1 || st.OldestPendingAt == nil {
		t.Fatalf("expected pendingCount >= 1 and oldestPendingAt != nil, got %+v", st)
	}
	if st.SensorHealth["CPU_RAPL"].Status != domain.SensorStatusOK {
		t.Fatalf("expected CPU_RAPL health OK, got %+v", st.SensorHealth)
	}

	lifecycleCh <- domain.SignalStop
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("unexpected collector error: %v", err)
		}
	case <-time.After(2 * time.Second):
		cancel()
		t.Fatal("collector did not exit on SignalStop")
	}
}

func TestCollector_PauseSleepDiscardPartialWindow(t *testing.T) {
	ob := &fakeOutbox{}
	sensors := &fakeSensors{reading: domain.TickReading{ActiveUser: "tester"}}
	lifecycleCh := make(chan domain.LifecycleSignal, 4)
	statusCh := make(chan chan domain.AgentStatus, 4)

	col := NewCollector(CollectorOptions{
		Sensors:        sensors,
		Outbox:         ob,
		ConfigFn:       func() domain.AgentConfig { return domain.AgentConfig{ClientID: "demo", AFKThresholdSec: 300} },
		TickInterval:   20 * time.Millisecond,
		WindowInterval: 60 * time.Millisecond, // 3 ticks per window
		LifecycleCh:    lifecycleCh,
		StatusCh:       statusCh,
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- col.Run(ctx) }()

	// Pause immediately and verify state transitions & no frozen events.
	lifecycleCh <- domain.SignalPause
	st := queryStatus(t, statusCh)
	if st.State != domain.StatePaused {
		t.Fatalf("expected PAUSED state, got %s", st.State)
	}
	before := sensors.sampleCount()
	time.Sleep(80 * time.Millisecond)
	if sensors.sampleCount() != before {
		t.Fatalf("expected no sampling while PAUSED (before=%d after=%d)", before, sensors.sampleCount())
	}

	// Resume, then sleep immediately before a full window completes.
	lifecycleCh <- domain.SignalResume
	st = queryStatus(t, statusCh)
	if st.State != domain.StateRunning {
		t.Fatalf("expected RUNNING after resume, got %s", st.State)
	}

	lifecycleCh <- domain.SignalSleep
	st = queryStatus(t, statusCh)
	if st.State != domain.StateSuspended {
		t.Fatalf("expected SUSPENDED after sleep, got %s", st.State)
	}
	if ob.count() != 0 {
		t.Fatalf("expected 0 frozen events when paused/suspended mid-window, got %d", ob.count())
	}

	lifecycleCh <- domain.SignalWake
	st = queryStatus(t, statusCh)
	if st.State != domain.StateRunning {
		t.Fatalf("expected RUNNING after wake, got %s", st.State)
	}

	lifecycleCh <- domain.SignalStop
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("collector did not exit on SignalStop")
	}
}

func TestCollector_WallClockJumpDiscardsPartialWindow(t *testing.T) {
	ob := &fakeOutbox{}
	sensors := &fakeSensors{reading: domain.TickReading{ActiveUser: "tester"}}

	var mu sync.Mutex
	currentTime := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)
	nowFn := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return currentTime
	}

	col := NewCollector(CollectorOptions{
		Sensors:           sensors,
		Outbox:            ob,
		ConfigFn:          func() domain.AgentConfig { return domain.AgentConfig{ClientID: "demo", AFKThresholdSec: 300} },
		TickInterval:      10 * time.Millisecond,
		WindowInterval:    20 * time.Millisecond, // 2 ticks per window
		SleepGapThreshold: 5 * time.Second,
		Now:               nowFn,
	})

	ctx := context.Background()
	// First tick populates partial window (1/2 ticks).
	col.handleTick(ctx)
	if col.window.Ticks() != 1 || ob.count() != 0 {
		t.Fatalf("expected partial window 1/2 and 0 frozen events, got ticks=%d events=%d", col.window.Ticks(), ob.count())
	}

	// Simulate laptop suspend: wall clock jumps forward by 2 minutes (> 5s threshold).
	mu.Lock()
	currentTime = currentTime.Add(2 * time.Minute)
	mu.Unlock()

	col.handleTick(ctx)
	if col.window.Ticks() != 0 || ob.count() != 0 {
		t.Fatalf("expected partial window discarded after wall-clock jump, got ticks=%d events=%d", col.window.Ticks(), ob.count())
	}

	// Two normal ticks after wake should now freeze exactly one clean event.
	mu.Lock()
	currentTime = currentTime.Add(10 * time.Millisecond)
	mu.Unlock()
	col.handleTick(ctx)
	mu.Lock()
	currentTime = currentTime.Add(10 * time.Millisecond)
	mu.Unlock()
	col.handleTick(ctx)
	if ob.count() != 1 {
		t.Fatalf("expected 1 frozen event after full post-wake window, got %d", ob.count())
	}
}

func TestMergeSessionAFK(t *testing.T) {
	cases := []struct {
		name      string
		logindAFK bool
		report    domain.SessionActivityReport
		threshold int
		want      bool
	}{
		{"logind already AFK wins even if inhibited", true, domain.SessionActivityReport{Inhibited: true}, 300, true},
		{"inhibited prevents AFK", false, domain.SessionActivityReport{IdleSeconds: 999, ScreensaverActive: true, Inhibited: true}, 300, false},
		{"screensaver active triggers AFK", false, domain.SessionActivityReport{ScreensaverActive: true}, 300, true},
		{"idle >= threshold triggers AFK", false, domain.SessionActivityReport{IdleSeconds: 300}, 300, true},
		{"idle < threshold stays active", false, domain.SessionActivityReport{IdleSeconds: 299}, 300, false},
	}
	for _, tc := range cases {
		if got := mergeSessionAFK(tc.logindAFK, tc.report, tc.threshold); got != tc.want {
			t.Errorf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestCollector_PreservesFrozenOutboxAcrossLifecycleTransitions(t *testing.T) {
	ob := &fakeOutbox{}
	sensors := &fakeSensors{reading: domain.TickReading{ActiveUser: "tester"}}
	col := NewCollector(CollectorOptions{
		Sensors:        sensors,
		Outbox:         ob,
		ConfigFn:       func() domain.AgentConfig { return domain.AgentConfig{ClientID: "demo", AFKThresholdSec: 300} },
		TickInterval:   10 * time.Millisecond,
		WindowInterval: 20 * time.Millisecond, // 2 ticks per window
	})

	ctx := context.Background()
	// Freeze 1 complete event.
	col.handleTick(ctx)
	col.handleTick(ctx)
	if ob.count() != 1 {
		t.Fatalf("expected 1 frozen event, got %d", ob.count())
	}

	// Accumulate 1/2 tick of a partial window, then Sleep -> Wake -> partial -> Pause -> Resume -> partial -> Stop.
	col.handleTick(ctx)
	col.handleLifecycle(domain.SignalSleep)
	if col.window != nil || col.state != domain.StateSuspended {
		t.Fatalf("expected nil window and SUSPENDED state, got window=%v state=%s", col.window, col.state)
	}
	col.handleLifecycle(domain.SignalWake)
	col.handleTick(ctx)
	col.handleLifecycle(domain.SignalPause)
	if col.window != nil || col.state != domain.StatePaused {
		t.Fatalf("expected nil window and PAUSED state, got window=%v state=%s", col.window, col.state)
	}
	col.handleLifecycle(domain.SignalResume)
	col.handleTick(ctx)
	shouldExit := col.handleLifecycle(domain.SignalStop)
	if !shouldExit || col.window != nil || col.state != domain.StateStopping {
		t.Fatalf("expected exit=true, nil window, STOPPING state; got exit=%v window=%v state=%s", shouldExit, col.window, col.state)
	}
	if ob.count() != 1 {
		t.Fatalf("expected frozen event preserved and all partial windows discarded, got %d events", ob.count())
	}
}

type statefulOutbox struct {
	mu        sync.Mutex
	events    []domain.TelemetryEvent
	cupsState outbox.CUPSState
	appendErr error
}

func (s *statefulOutbox) Append(event domain.TelemetryEvent, cupsWatermark string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.appendErr != nil {
		return s.appendErr
	}
	s.events = append(s.events, event)
	if cupsWatermark != "" {
		s.cupsState.LastJobID = cupsWatermark
	}
	return nil
}

func (s *statefulOutbox) Stats() (outbox.OutboxStats, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.events) == 0 {
		return outbox.OutboxStats{}, nil
	}
	ts := s.events[0].EventTime
	return outbox.OutboxStats{PendingCount: len(s.events), OldestPendingAt: &ts}, nil
}

func (s *statefulOutbox) LastCUPSJobID() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.cupsState.LastJobID, nil
}

func (s *statefulOutbox) CUPSState() (outbox.CUPSState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	cp := s.cupsState
	if s.cupsState.AckedJobIDs != nil {
		cp.AckedJobIDs = append([]string(nil), s.cupsState.AckedJobIDs...)
	}
	return cp, nil
}

func (s *statefulOutbox) SaveCUPSState(st outbox.CUPSState) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.cupsState = st
	if st.AckedJobIDs != nil {
		s.cupsState.AckedJobIDs = append([]string(nil), st.AckedJobIDs...)
	}
	return nil
}

func (s *statefulOutbox) AppendWithCUPSState(event domain.TelemetryEvent, st outbox.CUPSState) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.appendErr != nil {
		return s.appendErr
	}
	s.events = append(s.events, event)
	s.cupsState = st
	if st.AckedJobIDs != nil {
		s.cupsState.AckedJobIDs = append([]string(nil), st.AckedJobIDs...)
	}
	return nil
}

type statefulPrintSuite struct {
	mu       sync.Mutex
	health   domain.SensorHealth
	jobs     []domain.PrintDelta
	allIDs   []string
}

func (p *statefulPrintSuite) Sample(_ context.Context, _ int, _ string) domain.TickReading {
	p.mu.Lock()
	defer p.mu.Unlock()
	return domain.TickReading{
		ActiveUser:   "tester",
		SensorHealth: map[string]domain.SensorHealth{"PRINT_CUPS": p.health},
	}
}

func (p *statefulPrintSuite) PrintBaseline(_ context.Context) ([]string, domain.SensorHealth) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.health.Status != domain.SensorStatusOK {
		return nil, p.health
	}
	return append([]string(nil), p.allIDs...), p.health
}

func (p *statefulPrintSuite) SampleWithAcked(
	_ context.Context,
	_ int,
	acked map[string]struct{},
	_ string,
) (domain.TickReading, []string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.health.Status != domain.SensorStatusOK {
		return domain.TickReading{
			ActiveUser:   "tester",
			SensorHealth: map[string]domain.SensorHealth{"PRINT_CUPS": p.health},
		}, nil
	}
	var deltas []domain.PrintDelta
	for _, j := range p.jobs {
		if _, seen := acked[j.JobID]; !seen {
			deltas = append(deltas, j)
		}
	}
	return domain.TickReading{
		ActiveUser:   "tester",
		PrintDeltas:  deltas,
		SensorHealth: map[string]domain.SensorHealth{"PRINT_CUPS": p.health},
	}, append([]string(nil), p.allIDs...)
}

func TestCollector_ColdStartSeedsBaselineAndRetriesWhenCUPSUnavailable(t *testing.T) {
	ob := &statefulOutbox{}
	suite := &statefulPrintSuite{
		health: domain.SensorHealth{Status: domain.SensorStatusUnavailable, Reason: "cups down"},
		allIDs: []string{"2", "3", "4", "5"},
		jobs: []domain.PrintDelta{
			{PrinterName: "PDF", ColorPages: 2, JobID: "2"},
			{PrinterName: "PDF", BWPages: 2, JobID: "4"},
		},
	}
	col := NewCollector(CollectorOptions{
		Sensors:        suite,
		Outbox:         ob,
		ConfigFn:       func() domain.AgentConfig { return domain.AgentConfig{ClientID: "demo", AFKThresholdSec: 300} },
		TickInterval:   10 * time.Millisecond,
		WindowInterval: 30 * time.Millisecond, // 3 ticks
	})
	col.loadCUPSState()
	ctx := context.Background()

	// CUPS unavailable on tick 1 -> must NOT seed or emit historical jobs.
	col.handleTick(ctx)
	if col.cupsBaselineSet {
		t.Fatal("expected baseline to remain unseeded while CUPS is unavailable")
	}

	// CUPS comes back online on tick 2 -> seeds baseline [2,3,4,5] without emitting historical pages.
	suite.mu.Lock()
	suite.health = domain.SensorHealth{Status: domain.SensorStatusOK}
	suite.mu.Unlock()
	col.handleTick(ctx)
	col.handleTick(ctx)

	if len(ob.events) != 1 {
		t.Fatalf("expected 1 frozen event, got %d", len(ob.events))
	}
	if len(ob.events[0].Printing) != 0 {
		t.Fatalf("expected 0 historical pages imported on cold start, got %+v", ob.events[0].Printing)
	}
	if !ob.cupsState.BaselineSeeded || ob.cupsState.LastJobID != "5" {
		t.Fatalf("expected seeded baseline LastJobID=5, got %+v", ob.cupsState)
	}
}

func TestCollector_DeduplicatesAcrossTicksHandlesOutOfOrderAndAppendFailure(t *testing.T) {
	ob := &statefulOutbox{
		cupsState: outbox.CUPSState{BaselineSeeded: true, AckedJobIDs: []string{"9"}, LastJobID: "9"},
	}
	suite := &statefulPrintSuite{
		health: domain.SensorHealth{Status: domain.SensorStatusOK},
		allIDs: []string{"9", "11"},
		jobs: []domain.PrintDelta{
			{PrinterName: "Fast-Laser", BWPages: 1, JobID: "11"},
		},
	}
	col := NewCollector(CollectorOptions{
		Sensors:        suite,
		Outbox:         ob,
		ConfigFn:       func() domain.AgentConfig { return domain.AgentConfig{ClientID: "demo", AFKThresholdSec: 300} },
		TickInterval:   10 * time.Millisecond,
		WindowInterval: 30 * time.Millisecond, // 3 ticks per window
	})
	col.loadCUPSState()
	ctx := context.Background()

	// Window 1: Append fails -> job 11 must NOT be acknowledged.
	ob.appendErr = errors.New("disk full")
	col.handleTick(ctx)
	col.handleTick(ctx)
	col.handleTick(ctx)
	if len(ob.events) != 0 {
		t.Fatalf("expected 0 persisted events on append failure, got %d", len(ob.events))
	}
	if _, acked := col.cupsAckedJobIDs["11"]; acked {
		t.Fatal("job 11 must not be acked after append failure")
	}

	// Window 2: Append succeeds -> job 11 counted EXACTLY ONCE across all 3 ticks.
	ob.appendErr = nil
	col.handleTick(ctx)
	col.handleTick(ctx)
	col.handleTick(ctx)
	if len(ob.events) != 1 || len(ob.events[0].Printing) != 1 || ob.events[0].Printing[0].BWPages != 1 {
		t.Fatalf("expected job 11 counted once (1 bw), got %+v", ob.events)
	}

	// Window 3: Out-of-order job 10 finishes after job 11 was already acked -> MUST be counted once!
	suite.mu.Lock()
	suite.allIDs = []string{"9", "10", "11"}
	suite.jobs = append(suite.jobs, domain.PrintDelta{PrinterName: "Slow-Plotter", ColorPages: 4, JobID: "10"})
	suite.mu.Unlock()
	col.handleTick(ctx)
	col.handleTick(ctx)
	col.handleTick(ctx)
	if len(ob.events) != 2 || len(ob.events[1].Printing) != 1 || ob.events[1].Printing[0].PrinterName != "Slow-Plotter" || ob.events[1].Printing[0].ColorPages != 4 {
		t.Fatalf("expected only out-of-order job 10 (4 color), got %+v", ob.events)
	}

	// Window 4: All jobs acked -> printing must be empty.
	col.handleTick(ctx)
	col.handleTick(ctx)
	col.handleTick(ctx)
	if len(ob.events) != 3 || len(ob.events[2].Printing) != 0 {
		t.Fatalf("expected empty printing in window 4, got %+v", ob.events)
	}
}
