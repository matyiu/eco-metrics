package linux

import (
	"context"
	"errors"
	"os"
	"syscall"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func TestLifecycleWatcher_ForwardsSleepWakeAndStop(t *testing.T) {
	sleepCh := make(chan bool, 4)
	osSigCh := make(chan os.Signal, 2)
	cleaned := make(chan struct{}, 1)

	watcher := NewLifecycleWatcher(LifecycleWatcherOptions{
		SubscribeSleep: func(_ context.Context) (<-chan bool, func(), error) {
			return sleepCh, func() { cleaned <- struct{}{} }, nil
		},
		OSSignalCh: osSigCh,
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	out := make(chan domain.LifecycleSignal, 8)
	done := make(chan error, 1)

	go func() {
		done <- watcher.Run(ctx, out)
	}()

	sleepCh <- true
	sleepCh <- false

	readNext := func(want domain.LifecycleSignal) {
		t.Helper()
		select {
		case sig := <-out:
			if sig != want {
				t.Fatalf("expected %s, got %s", want, sig)
			}
		case <-time.After(2 * time.Second):
			t.Fatalf("timed out waiting for %s", want)
		}
	}

	readNext(domain.SignalSleep)
	readNext(domain.SignalWake)

	osSigCh <- syscall.SIGTERM
	readNext(domain.SignalStop)

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("watcher did not exit after SIGTERM")
	}

	select {
	case <-cleaned:
	case <-time.After(2 * time.Second):
		t.Fatal("expected sleep subscription cleanup to be called")
	}
}

func TestLifecycleWatcher_DegradesGracefullyWithoutLogind(t *testing.T) {
	osSigCh := make(chan os.Signal, 1)
	watcher := NewLifecycleWatcher(LifecycleWatcherOptions{
		SubscribeSleep: func(_ context.Context) (<-chan bool, func(), error) {
			return nil, nil, errors.New("system bus unavailable")
		},
		OSSignalCh: osSigCh,
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	out := make(chan domain.LifecycleSignal, 4)
	done := make(chan error, 1)

	go func() {
		done <- watcher.Run(ctx, out)
	}()

	osSigCh <- syscall.SIGINT

	select {
	case sig := <-out:
		if sig != domain.SignalStop {
			t.Fatalf("expected SignalStop, got %s", sig)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("expected SignalStop even when logind subscription fails")
	}

	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("watcher did not exit after SIGINT")
	}
}

func TestLifecycleWatcher_SurvivesClosedSleepChannel(t *testing.T) {
	sleepCh := make(chan bool)
	close(sleepCh)

	watcher := NewLifecycleWatcher(LifecycleWatcherOptions{
		SubscribeSleep: func(_ context.Context) (<-chan bool, func(), error) {
			return sleepCh, func() {}, nil
		},
		OSSignalCh: make(chan os.Signal, 1),
	})

	ctx, cancel := context.WithCancel(context.Background())
	out := make(chan domain.LifecycleSignal, 4)
	done := make(chan error, 1)

	go func() {
		done <- watcher.Run(ctx, out)
	}()

	// Should stay alive until ctx is canceled.
	select {
	case err := <-done:
		t.Fatalf("watcher exited prematurely when sleep channel closed: %v", err)
	case <-time.After(50 * time.Millisecond):
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("unexpected error on cancel: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("watcher did not exit on ctx cancel")
	}
}
