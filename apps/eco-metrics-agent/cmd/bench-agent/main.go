// Command bench-agent is a minimal shortened-cycle workload driver for profiling
// the real AgentBootstrap daemon externally with standard tools like pidstat.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/app"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

type countingSender struct {
	accepted atomic.Int64
}

func (s *countingSender) Send(_ context.Context, _ string, ev domain.TelemetryEvent) domain.SendResult {
	s.accepted.Add(1)
	cpuWatts := "nil"
	if ev.Hardware.CPU.PowerWatts != nil {
		cpuWatts = fmt.Sprintf("{min:%.2f avg:%.2f max:%.2f}",
			ev.Hardware.CPU.PowerWatts.Min,
			ev.Hardware.CPU.PowerWatts.Avg,
			ev.Hardware.CPU.PowerWatts.Max,
		)
	}
	fmt.Printf("event_sent count=%d interval=%ds active=%ds afk=%ds cpu_watts=%s displays=%d printing=%d\n",
		s.accepted.Load(),
		ev.Activity.IntervalSeconds,
		ev.Activity.ActiveSeconds,
		ev.Activity.AFKSeconds,
		cpuWatts,
		len(ev.Hardware.Displays),
		len(ev.Printing),
	)
	return domain.SendResult{Outcome: domain.SendAccepted}
}

func main() {
	tick := flag.Duration("tick", 2*time.Second, "sensor sampling tick interval")
	window := flag.Duration("window", 60*time.Second, "sampling window freeze interval")
	duration := flag.Duration("duration", 90*time.Second, "total soak runtime")
	pidFile := flag.String("pid-file", "", "optional path to write this driver's PID for pidstat")
	summaryFile := flag.String("summary", "", "optional path to write JSON run summary")
	flag.Parse()

	workDir, err := os.MkdirTemp("", "ecom-bench-*")
	if err != nil {
		fmt.Fprintf(os.Stderr, "bench-agent: mkdirtemp: %v\n", err)
		os.Exit(1)
	}
	defer func() { _ = os.RemoveAll(workDir) }()

	paths := &outbox.Paths{
		ConfigFile:   filepath.Join(workDir, "config.json"),
		DeviceIDFile: filepath.Join(workDir, "device_id"),
		OutboxDB:     filepath.Join(workDir, "outbox.db"),
		IPCSocket:    filepath.Join(workDir, "agent.sock"),
	}

	cfg := domain.AgentConfig{
		GatewayURL:      "http://127.0.0.1:1",
		ClientID:        "bench-tenant",
		AFKThresholdSec: 300,
		LogLevel:        domain.LogLevelInfo,
	}
	if err := outbox.NewConfigStore(paths.ConfigFile).Save(cfg); err != nil {
		fmt.Fprintf(os.Stderr, "bench-agent: save config: %v\n", err)
		os.Exit(1)
	}

	if *pidFile != "" {
		if err := os.WriteFile(*pidFile, []byte(fmt.Sprintf("%d\n", os.Getpid())), 0o644); err != nil {
			fmt.Fprintf(os.Stderr, "bench-agent: write pid file: %v\n", err)
			os.Exit(1)
		}
	}

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(logger)

	sender := &countingSender{}
	bootstrap := app.NewAgentBootstrap(app.BootstrapOptions{
		Paths:          paths,
		Sender:         sender,
		TickInterval:   *tick,
		WindowInterval: *window,
		Logger:         logger,
	})

	fmt.Printf("bench-agent started pid=%d euid=%d mode=%s tick=%s window=%s duration=%s\n",
		os.Getpid(), os.Geteuid(), app.DetectPrivilegeMode(), *tick, *window, *duration)

	ctx, cancel := context.WithTimeout(context.Background(), *duration)
	defer cancel()
	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()

	start := time.Now()
	_ = bootstrap.Start(ctx)
	elapsed := time.Since(start)

	var outboxBytes int64
	if fi, err := os.Stat(paths.OutboxDB); err == nil {
		outboxBytes = fi.Size()
	}

	summary := map[string]any{
		"pid":            os.Getpid(),
		"euid":           os.Geteuid(),
		"privilegeMode":  string(app.DetectPrivilegeMode()),
		"tickInterval":   tick.String(),
		"windowInterval": window.String(),
		"elapsed":        elapsed.Round(time.Millisecond).String(),
		"eventsAccepted": sender.accepted.Load(),
		"outboxBytes":    outboxBytes,
		"cpuModel":       bootstrap.Hardware().CPUModel,
	}
	encoded, _ := json.MarshalIndent(summary, "", "  ")
	fmt.Printf("bench-agent summary:\n%s\n", string(encoded))

	if *summaryFile != "" {
		if err := os.WriteFile(*summaryFile, encoded, 0o644); err != nil {
			fmt.Fprintf(os.Stderr, "bench-agent: write summary: %v\n", err)
		}
	}
}
