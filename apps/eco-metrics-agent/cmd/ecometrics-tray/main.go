package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/ipc"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/tray"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/app"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func main() {
	verbose := flag.Bool("verbose", false, "enable debug-level structured logging")
	pollInterval := flag.Duration("poll-interval", 3*time.Second, "IPC status polling interval")
	uiBinFlag := flag.String("ui-bin", "", "path to ecometrics-ui binary (optional)")
	flag.Parse()

	level := slog.LevelInfo
	if *verbose {
		level = slog.LevelDebug
	}
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level}))
	slog.SetDefault(logger)

	mode := app.DetectPrivilegeMode()
	paths, err := outbox.ResolvePaths(mode)
	if err != nil {
		logger.Error("resolve paths failed", "error", err)
		os.Exit(1)
	}

	configStore := outbox.NewConfigStore(paths.ConfigFile)
	ipcClient := ipc.NewClient(paths.IPCSocket, 2*time.Second)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	launchUI := func(uiMode string) {
		bin, findErr := resolveUIBinary(*uiBinFlag)
		if findErr != nil {
			logger.Warn("ecometrics-ui binary not found", "mode", uiMode, "error", findErr)
			return
		}
		cmd := exec.Command(bin, "--mode="+uiMode)
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		if err := cmd.Start(); err != nil {
			logger.Error("failed to launch ecometrics-ui", "bin", bin, "mode", uiMode, "error", err)
			return
		}
		go func() {
			if err := cmd.Wait(); err != nil {
				logger.Debug("ecometrics-ui exited with error", "mode", uiMode, "error", err)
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
		logger.Error("failed to start SNI tray", "error", err)
		os.Exit(1)
	}
	defer func() { _ = sni.Close() }()

	// First-run onboarding: automatically open Configuration window if config.json does not exist.
	if exists, err := configStore.Exists(); err == nil && !exists {
		logger.Info("config.json missing; launching first-run setup window", "configPath", paths.ConfigFile)
		sni.UpdateState(tray.TrayStateSetupRequired, "Initial configuration required")
		launchUI("setup")
	}

	logger.Info("ecometrics-tray started", "socket", paths.IPCSocket, "pollInterval", *pollInterval)

	pollOnce := func() {
		exists, err := configStore.Exists()
		if err == nil && !exists {
			sni.UpdateState(tray.TrayStateSetupRequired, "Initial configuration required")
			return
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
			logger.Info("ecometrics-tray exiting")
			return
		case <-ticker.C:
			pollOnce()
		}
	}
}

func resolveUIBinary(explicit string) (string, error) {
	if explicit != "" {
		return explicit, nil
	}
	if exe, err := os.Executable(); err == nil {
		sibling := filepath.Join(filepath.Dir(exe), "ecometrics-ui")
		if info, statErr := os.Stat(sibling); statErr == nil && !info.IsDir() {
			return sibling, nil
		}
	}
	return exec.LookPath("ecometrics-ui")
}
