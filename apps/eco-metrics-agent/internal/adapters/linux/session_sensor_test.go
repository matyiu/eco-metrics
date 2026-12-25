package linux

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

type fakeLogindClient struct {
	sessions []logindSessionInfo
	err      error
}

func (f *fakeLogindClient) ListSessions(_ context.Context) ([]logindSessionInfo, error) {
	if f.err != nil {
		return nil, f.err
	}
	return f.sessions, nil
}

func TestSessionSensor_SelectsActiveGraphicalSession(t *testing.T) {
	client := &fakeLogindClient{
		sessions: []logindSessionInfo{
			{ID: "1", User: "alice", Type: "tty", Active: true},
			{ID: "2", User: "bob", Type: "wayland", Active: false},
			{ID: "3", User: "carol", Type: "x11", Active: true, LockedHint: false, IdleHint: false},
		},
	}

	sensor := newSessionSensorWithClient(client)
	user, isAFK, health := sensor.Sample(context.Background(), time.Now(), 300)
	if user != "carol" || isAFK || health.Status != domain.SensorStatusOK {
		t.Fatalf("expected carol active OK, got user=%q isAFK=%v health=%+v", user, isAFK, health)
	}
}

func TestSessionSensor_LockedAndIdleThreshold(t *testing.T) {
	now := time.Date(2026, 12, 25, 12, 0, 0, 0, time.UTC)

	// Locked forces AFK even when IdleHint is false.
	s1 := newSessionSensorWithClient(&fakeLogindClient{
		sessions: []logindSessionInfo{{ID: "1", User: "alice", Type: "x11", Active: true, LockedHint: true}},
	})
	if _, isAFK, _ := s1.Sample(context.Background(), now, 300); !isAFK {
		t.Fatalf("expected locked session to be AFK")
	}

	// Idle for 200s < threshold 300s => still active.
	idleSince200 := uint64(now.Add(-200 * time.Second).UnixMicro())
	s2 := newSessionSensorWithClient(&fakeLogindClient{
		sessions: []logindSessionInfo{{ID: "1", User: "alice", Type: "wayland", Active: true, IdleHint: true, IdleSinceHint: idleSince200}},
	})
	if _, isAFK, _ := s2.Sample(context.Background(), now, 300); isAFK {
		t.Fatalf("expected idle 200s < 300s threshold to be active")
	}

	// Idle for 300s >= threshold 300s => AFK.
	idleSince300 := uint64(now.Add(-300 * time.Second).UnixMicro())
	s3 := newSessionSensorWithClient(&fakeLogindClient{
		sessions: []logindSessionInfo{{ID: "1", User: "alice", Type: "wayland", Active: true, IdleHint: true, IdleSinceHint: idleSince300}},
	})
	if _, isAFK, _ := s3.Sample(context.Background(), now, 300); !isAFK {
		t.Fatalf("expected idle 300s >= 300s threshold to be AFK")
	}
}

func TestSessionSensor_UnavailableFallsBackToEnvUser(t *testing.T) {
	t.Setenv("USER", "fallback-user")
	sensor := newSessionSensorWithClient(&fakeLogindClient{
		err: errors.New("dial unix /run/dbus/system_bus_socket: no such file"),
	})

	user, isAFK, health := sensor.Sample(context.Background(), time.Now(), 300)
	if user != "fallback-user" || isAFK || health.Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected fallback-user + not AFK + UNAVAILABLE, got user=%q isAFK=%v health=%+v", user, isAFK, health)
	}
}
