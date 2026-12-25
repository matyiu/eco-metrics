package linux

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/godbus/dbus/v5"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	logindInterface = "org.freedesktop.login1.Manager"
	logindPath      = dbus.ObjectPath("/org/freedesktop/login1")
	logindMember    = "PrepareForSleep"
)

// SleepSubscriber opens a stream of PrepareForSleep events (true = going to sleep, false = waking).
// The returned cleanup function releases the underlying subscription/connection.
type SleepSubscriber func(ctx context.Context) (events <-chan bool, cleanup func(), err error)

// LifecycleWatcherOptions configures LifecycleWatcher dependencies for runtime and tests.
type LifecycleWatcherOptions struct {
	// SubscribeSleep overrides the default system D-Bus systemd-logind subscription.
	SubscribeSleep SleepSubscriber
	// OSSignalCh overrides OS signal notification (SIGTERM/SIGINT) for tests.
	OSSignalCh <-chan os.Signal
	Logger     *slog.Logger
}

// LifecycleWatcher observes systemd-logind PrepareForSleep signals and OS termination signals
// (SIGTERM/SIGINT), forwarding urgent LifecycleSignal events onto Collector's priority channel.
type LifecycleWatcher struct {
	subscribeSleep SleepSubscriber
	osSignalCh     <-chan os.Signal
	logger         *slog.Logger
}

// NewLifecycleWatcher constructs a LifecycleWatcher with systemd-logind and OS signal defaults.
func NewLifecycleWatcher(opts LifecycleWatcherOptions) *LifecycleWatcher {
	sub := opts.SubscribeSleep
	if sub == nil {
		sub = subscribeLogindPrepareForSleep
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &LifecycleWatcher{
		subscribeSleep: sub,
		osSignalCh:     opts.OSSignalCh,
		logger:         logger,
	}
}

// Run blocks until ctx is canceled, the OS signal channel receives a termination signal,
// or both event sources are closed. D-Bus/logind errors degrade gracefully with a warning.
func (w *LifecycleWatcher) Run(ctx context.Context, out chan<- domain.LifecycleSignal) error {
	var sleepCh <-chan bool
	var cleanupSleep func()

	ch, cleanup, err := w.subscribeSleep(ctx)
	if err != nil {
		w.logger.Warn("systemd-logind PrepareForSleep unavailable; continuing with OS signals and wall-clock gap detection",
			"error", err,
		)
	} else {
		sleepCh = ch
		cleanupSleep = cleanup
		w.logger.Info("subscribed to systemd-logind PrepareForSleep")
	}
	if cleanupSleep != nil {
		defer cleanupSleep()
	}

	osSigCh := w.osSignalCh
	if osSigCh == nil {
		managed := make(chan os.Signal, 2)
		signal.Notify(managed, syscall.SIGTERM, syscall.SIGINT)
		defer signal.Stop(managed)
		osSigCh = managed
	}

	for {
		select {
		case <-ctx.Done():
			return nil

		case sig, ok := <-osSigCh:
			if !ok {
				osSigCh = nil
				continue
			}
			w.logger.Info("received OS termination signal", "signal", sig.String())
			emitLifecycle(ctx, out, domain.SignalStop)
			return nil

		case goingToSleep, ok := <-sleepCh:
			if !ok {
				w.logger.Warn("systemd-logind PrepareForSleep channel closed; continuing without D-Bus sleep events")
				sleepCh = nil
				continue
			}
			if goingToSleep {
				w.logger.Info("systemd-logind reported system entering sleep")
				emitLifecycle(ctx, out, domain.SignalSleep)
			} else {
				w.logger.Info("systemd-logind reported system waking from sleep")
				emitLifecycle(ctx, out, domain.SignalWake)
			}
		}
	}
}

func emitLifecycle(ctx context.Context, out chan<- domain.LifecycleSignal, sig domain.LifecycleSignal) {
	if out == nil {
		return
	}
	select {
	case out <- sig:
	case <-ctx.Done():
	}
}

func subscribeLogindPrepareForSleep(_ context.Context) (<-chan bool, func(), error) {
	conn, err := dbus.ConnectSystemBus()
	if err != nil {
		return nil, nil, err
	}

	matchOpts := []dbus.MatchOption{
		dbus.WithMatchObjectPath(logindPath),
		dbus.WithMatchInterface(logindInterface),
		dbus.WithMatchMember(logindMember),
	}
	if err := conn.AddMatchSignal(matchOpts...); err != nil {
		_ = conn.Close()
		return nil, nil, err
	}

	rawCh := make(chan *dbus.Signal, 8)
	conn.Signal(rawCh)

	out := make(chan bool, 8)
	done := make(chan struct{})

	go func() {
		defer close(out)
		for {
			select {
			case <-done:
				return
			case sig, ok := <-rawCh:
				if !ok {
					return
				}
				if sig == nil || len(sig.Body) == 0 {
					continue
				}
				goingToSleep, ok := sig.Body[0].(bool)
				if !ok {
					continue
				}
				select {
				case out <- goingToSleep:
				case <-done:
					return
				}
			}
		}
	}()

	cleanup := func() {
		close(done)
		conn.RemoveSignal(rawCh)
		_ = conn.RemoveMatchSignal(matchOpts...)
		_ = conn.Close()
	}

	return out, cleanup, nil
}
