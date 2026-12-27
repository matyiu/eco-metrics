package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"os/signal"
	"syscall"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/ipc"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/linux"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/tray"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func runTray(args []string) int {
	fs := flag.NewFlagSet("tray", flag.ContinueOnError)
	verbose := fs.Bool("verbose", false, "enable debug-level structured logging")
	pollInterval := fs.Duration("poll-interval", 3*time.Second, "IPC status polling interval")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	level := slog.LevelInfo
	if *verbose {
		level = slog.LevelDebug
	}
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level}))
	slog.SetDefault(logger)

	mode, paths, err := outbox.ResolveClientPaths()
	if err != nil {
		logger.Error("resolve paths failed", "error", err)
		return 1
	}

	configStore := outbox.NewConfigStore(paths.ConfigFile)
	ipcClient := ipc.NewClient(paths.IPCSocket, 2*time.Second)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	exe, err := os.Executable()
	if err != nil {
		logger.Error("resolve current executable failed", "error", err)
		return 1
	}

	launchUI := func(uiMode string) {
		cmd := exec.Command(exe, "ui", "--mode="+uiMode)
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		if err := cmd.Start(); err != nil {
			logger.Error("failed to launch ui subcommand", "mode", uiMode, "error", err)
			return
		}
		go func() {
			if err := cmd.Wait(); err != nil {
				logger.Debug("ui subcommand exited with error", "mode", uiMode, "error", err)
			}
		}()
	}

	var sni *tray.SNITray
	callbacks := tray.Callbacks{
		OnInspectStatus: func() { launchUI("status") },
		OnOpenSettings: func() {
			exists, err := configStore.Exists()
			if err == nil && !exists {
				launchUI("setup")
				return
			}
			launchUI("settings")
		},
		OnSyncNow: func() {
			if _, err := ipcClient.TriggerSync(ctx); err != nil {
				logger.Warn("manual sync failed", "error", err)
			}
		},
		OnTogglePause: func(pause bool) {
			if _, err := ipcClient.SetPaused(ctx, pause); err != nil {
				logger.Warn("toggle pause failed", "pause", pause, "error", err)
			}
		},
		OnStopAgent: func() {
			if _, err := ipcClient.Stop(ctx); err != nil {
				logger.Warn("stop agent failed", "error", err)
			}
		},
		OnQuit: stop,
	}

	sni, err = tray.NewSNITray(callbacks, logger)
	if err != nil {
		if errors.Is(err, tray.ErrAlreadyRunning) {
			logger.Info("ecometrics tray is already running; exiting duplicate instance")
			return 0
		}
		logger.Error("failed to start SNI tray", "error", err)
		return 1
	}
	defer func() { _ = sni.Close() }()

	// First-run onboarding: automatically open Configuration window if config.json does not exist.
	if exists, err := configStore.Exists(); err == nil && !exists {
		logger.Info("config.json missing; launching first-run setup window", "configPath", paths.ConfigFile)
		sni.UpdateState(tray.TrayStateSetupRequired, "Initial configuration required")
		launchUI("setup")
	}

	logger.Info("ecometrics tray started", "mode", mode, "socket", paths.IPCSocket, "pollInterval", *pollInterval)

	idleProbe := linux.NewUserIdleProbe()

	pollOnce := func() {
		exists, err := configStore.Exists()
		if err == nil && !exists {
			sni.UpdateState(tray.TrayStateSetupRequired, "Initial configuration required")
			return
		}
		if report, ok := idleProbe.Sample(ctx); ok {
			if _, err := ipcClient.ReportSessionActivity(ctx, report); err != nil {
				logger.Debug("failed to report user session activity", "error", err)
			}
		}
		st, err := ipcClient.Status(ctx)
		if err != nil {
			sni.UpdateState(tray.TrayStateUnreachable, "Agent daemon is stopped or unreachable")
			return
		}
		detail := fmt.Sprintf("Pending: %d | Mode: %s", st.PendingCount, st.PrivilegeMode)
		switch st.State {
		case domain.StatePaused:
			sni.UpdateState(tray.TrayStatePaused, detail)
		case domain.StateSuspended:
			sni.UpdateState(tray.TrayStateSuspended, detail)
		case domain.StateStopping, domain.StateStopped:
			sni.UpdateState(tray.TrayStateUnreachable, "Agent daemon is stopping")
		default:
			sni.UpdateState(tray.TrayStateRunning, detail)
		}
	}

	pollOnce()
	ticker := time.NewTicker(*pollInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			logger.Info("ecometrics tray exiting")
			return 0
		case <-ticker.C:
			pollOnce()
		}
	}
}
