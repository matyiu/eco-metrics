package linux

import (
	"context"
	"errors"
	"testing"
)

type fakeSessionIdleClient struct {
	active       bool
	activeErr    error
	ssIdleMS     uint64
	ssIdleErr    error
	ssInhibit    bool
	ssInhibitErr error
	mutterMS     uint64
	mutterErr    error
	gnomeInhib   bool
	gnomeInhErr  error
}

func (f fakeSessionIdleClient) ScreenSaverActive(context.Context) (bool, error) {
	return f.active, f.activeErr
}
func (f fakeSessionIdleClient) ScreenSaverIdleMillis(context.Context) (uint64, error) {
	return f.ssIdleMS, f.ssIdleErr
}
func (f fakeSessionIdleClient) ScreenSaverInhibited(context.Context) (bool, error) {
	return f.ssInhibit, f.ssInhibitErr
}
func (f fakeSessionIdleClient) MutterIdleMillis(context.Context) (uint64, error) {
	return f.mutterMS, f.mutterErr
}
func (f fakeSessionIdleClient) GNOMEIdleInhibited(context.Context) (bool, error) {
	return f.gnomeInhib, f.gnomeInhErr
}

func TestUserIdleProbe_PrefersMutterAndCapturesInhibit(t *testing.T) {
	probe := newUserIdleProbeWithClients(fakeSessionIdleClient{
		active:     false,
		mutterMS:   345_000,
		ssIdleMS:   12_000,
		gnomeInhib: true,
	}, nil)

	report, ok := probe.Sample(context.Background())
	if !ok {
		t.Fatalf("expected ok=true")
	}
	if report.Source != "gnome_mutter_idle" || report.IdleSeconds != 345 || !report.Inhibited {
		t.Fatalf("unexpected report: %+v", report)
	}
}

func TestUserIdleProbe_FallsBackToFreedesktopScreenSaver(t *testing.T) {
	errMissing := errors.New("not provided")
	probe := newUserIdleProbeWithClients(fakeSessionIdleClient{
		active:      true,
		ssIdleMS:    61_500,
		mutterErr:   errMissing,
		gnomeInhErr: errMissing,
		ssInhibit:   false,
	}, nil)

	report, ok := probe.Sample(context.Background())
	if !ok {
		t.Fatalf("expected ok=true")
	}
	if report.Source != "freedesktop_screensaver" || report.IdleSeconds != 61 || !report.ScreensaverActive {
		t.Fatalf("unexpected report: %+v", report)
	}
}

func TestUserIdleProbe_FallsBackToXPrintIdle(t *testing.T) {
	errMissing := errors.New("not provided")
	probe := newUserIdleProbeWithClients(fakeSessionIdleClient{
		activeErr:    errMissing,
		ssIdleErr:    errMissing,
		ssInhibitErr: errMissing,
		mutterErr:    errMissing,
		gnomeInhErr:  errMissing,
	}, func(context.Context) (uint64, error) {
		return 185_000, nil
	})

	report, ok := probe.Sample(context.Background())
	if !ok {
		t.Fatalf("expected ok=true")
	}
	if report.Source != "xprintidle" || report.IdleSeconds != 185 {
		t.Fatalf("unexpected report: %+v", report)
	}
}

func TestUserIdleProbe_ReturnsFalseWhenNoSourceAvailable(t *testing.T) {
	errMissing := errors.New("not provided")
	probe := newUserIdleProbeWithClients(fakeSessionIdleClient{
		activeErr:    errMissing,
		ssIdleErr:    errMissing,
		ssInhibitErr: errMissing,
		mutterErr:    errMissing,
		gnomeInhErr:  errMissing,
	}, func(context.Context) (uint64, error) {
		return 0, errMissing
	})

	if _, ok := probe.Sample(context.Background()); ok {
		t.Fatalf("expected ok=false when no idle source is available")
	}
}
