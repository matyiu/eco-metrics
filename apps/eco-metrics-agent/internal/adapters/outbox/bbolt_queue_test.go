package outbox

import (
	"fmt"
	"path/filepath"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func sampleEvent(seq int) domain.TelemetryEvent {
	ts := time.Date(2026, 12, 25, 12, seq, 0, 0, time.UTC).Format("2006-01-02T15:04:05.000Z")
	return domain.TelemetryEvent{
		SchemaVersion: domain.TelemetrySchemaVersion,
		EventTime:     ts,
		ClientID:      "demo-tenant-01",
		Device: domain.DeviceTelemetry{
			ID:   "dev-1",
			Name: "host-1",
			User: "rjeff",
		},
		Printing: []domain.PrintingEntry{},
	}
}

func TestBoltOutboxQueue_CrashReopenAndFIFO(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "state", "outbox.db")

	q, err := OpenBoltOutboxQueue(dbPath, DefaultMaxOutboxCapacity)
	if err != nil {
		t.Fatalf("open outbox: %v", err)
	}

	ev1 := sampleEvent(1)
	ev2 := sampleEvent(2)
	if err := q.Append(ev1, "10"); err != nil {
		t.Fatalf("append ev1: %v", err)
	}
	if err := q.Append(ev2, "12"); err != nil {
		t.Fatalf("append ev2: %v", err)
	}
	if err := q.Close(); err != nil {
		t.Fatalf("close outbox: %v", err)
	}

	// Reopen to simulate process crash/restart durability.
	q2, err := OpenBoltOutboxQueue(dbPath, DefaultMaxOutboxCapacity)
	if err != nil {
		t.Fatalf("reopen outbox: %v", err)
	}
	defer func() { _ = q2.Close() }()

	stats, err := q2.Stats()
	if err != nil {
		t.Fatalf("stats: %v", err)
	}
	if stats.PendingCount != 2 {
		t.Fatalf("expected PendingCount=2, got %d", stats.PendingCount)
	}
	if stats.OldestPendingAt == nil || *stats.OldestPendingAt != ev1.EventTime {
		t.Fatalf("expected OldestPendingAt=%q, got %v", ev1.EventTime, stats.OldestPendingAt)
	}

	watermark, err := q2.LastCUPSJobID()
	if err != nil {
		t.Fatalf("last cups job id: %v", err)
	}
	if watermark != "12" {
		t.Fatalf("expected watermark '12', got %q", watermark)
	}

	k1, got1, ok, err := q2.PeekOldest()
	if err != nil || !ok {
		t.Fatalf("peek oldest 1: ok=%v err=%v", ok, err)
	}
	if got1.EventTime != ev1.EventTime {
		t.Fatalf("expected ev1 first, got %q", got1.EventTime)
	}
	if err := q2.AckOldest(k1); err != nil {
		t.Fatalf("ack oldest 1: %v", err)
	}

	k2, got2, ok, err := q2.PeekOldest()
	if err != nil || !ok {
		t.Fatalf("peek oldest 2: ok=%v err=%v", ok, err)
	}
	if got2.EventTime != ev2.EventTime {
		t.Fatalf("expected ev2 second, got %q", got2.EventTime)
	}
	if err := q2.AckOldest(k2); err != nil {
		t.Fatalf("ack oldest 2: %v", err)
	}

	stats, err = q2.Stats()
	if err != nil {
		t.Fatalf("stats after drain: %v", err)
	}
	if stats.PendingCount != 0 || stats.OldestPendingAt != nil {
		t.Fatalf("expected empty outbox stats, got %+v", stats)
	}
}

func TestBoltOutboxQueue_EvictsOldestOnCapacityOverflow(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "outbox.db")
	q, err := OpenBoltOutboxQueue(dbPath, 5)
	if err != nil {
		t.Fatalf("open outbox: %v", err)
	}
	defer func() { _ = q.Close() }()

	for i := 1; i <= 8; i++ {
		if err := q.Append(sampleEvent(i), fmt.Sprintf("%d", 100+i)); err != nil {
			t.Fatalf("append %d: %v", i, err)
		}
	}

	stats, err := q.Stats()
	if err != nil {
		t.Fatalf("stats: %v", err)
	}
	if stats.PendingCount != 5 {
		t.Fatalf("expected capped PendingCount=5, got %d", stats.PendingCount)
	}

	expectedOldest := sampleEvent(4).EventTime
	if stats.OldestPendingAt == nil || *stats.OldestPendingAt != expectedOldest {
		t.Fatalf("expected oldest=%q (events 1..3 evicted), got %v", expectedOldest, stats.OldestPendingAt)
	}

	// Empty watermark must not overwrite existing watermark.
	if err := q.Append(sampleEvent(9), ""); err != nil {
		t.Fatalf("append 9: %v", err)
	}
	watermark, err := q.LastCUPSJobID()
	if err != nil {
		t.Fatalf("watermark: %v", err)
	}
	if watermark != "108" {
		t.Fatalf("expected watermark '108' preserved, got %q", watermark)
	}
}

func TestBoltOutboxQueue_CUPSStateAndAtomicAppend(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "outbox.db")
	q, err := OpenBoltOutboxQueue(dbPath, DefaultMaxOutboxCapacity)
	if err != nil {
		t.Fatalf("open outbox: %v", err)
	}

	// Brand-new DB must report BaselineSeeded == false.
	st, err := q.CUPSState()
	if err != nil {
		t.Fatalf("initial CUPSState: %v", err)
	}
	if st.BaselineSeeded || len(st.AckedJobIDs) != 0 || st.LastJobID != "" {
		t.Fatalf("expected empty unseeded CUPSState, got %+v", st)
	}

	// Seed baseline with zero jobs: must persist BaselineSeeded == true without enqueueing an event.
	if err := q.SaveCUPSState(CUPSState{BaselineSeeded: true, AckedJobIDs: []string{}}); err != nil {
		t.Fatalf("save empty baseline: %v", err)
	}
	stats, err := q.Stats()
	if err != nil || stats.PendingCount != 0 {
		t.Fatalf("expected 0 pending after SaveCUPSState, got %+v err=%v", stats, err)
	}

	// Atomic append with acked IDs.
	ev := sampleEvent(1)
	if err := q.AppendWithCUPSState(ev, CUPSState{
		BaselineSeeded: true,
		AckedJobIDs:    []string{"2", "5"},
		LastJobID:      "5",
	}); err != nil {
		t.Fatalf("AppendWithCUPSState: %v", err)
	}
	if err := q.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}

	q2, err := OpenBoltOutboxQueue(dbPath, DefaultMaxOutboxCapacity)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer func() { _ = q2.Close() }()

	st2, err := q2.CUPSState()
	if err != nil {
		t.Fatalf("CUPSState after reopen: %v", err)
	}
	if !st2.BaselineSeeded || st2.LastJobID != "5" || len(st2.AckedJobIDs) != 2 || st2.AckedJobIDs[0] != "2" || st2.AckedJobIDs[1] != "5" {
		t.Fatalf("unexpected reopened CUPSState: %+v", st2)
	}
}

func TestBoltOutboxQueue_LegacyWatermarkTreatedAsSeeded(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "outbox.db")
	q, err := OpenBoltOutboxQueue(dbPath, DefaultMaxOutboxCapacity)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer func() { _ = q.Close() }()

	if err := q.Append(sampleEvent(1), "42"); err != nil {
		t.Fatalf("legacy append: %v", err)
	}
	st, err := q.CUPSState()
	if err != nil {
		t.Fatalf("CUPSState: %v", err)
	}
	if !st.BaselineSeeded || st.LastJobID != "42" || len(st.AckedJobIDs) != 0 {
		t.Fatalf("expected legacy watermark treated as seeded, got %+v", st)
	}
}
