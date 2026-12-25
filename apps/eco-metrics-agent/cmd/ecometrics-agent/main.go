package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/app"
)

func main() {
	verbose := flag.Bool("verbose", false, "enable debug-level structured logging")
	flag.Parse()

	level := slog.LevelInfo
	if *verbose || strings.EqualFold(strings.TrimSpace(os.Getenv("ECOM_LOG_LEVEL")), "debug") {
		level = slog.LevelDebug
	}

	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level}))
	slog.SetDefault(logger)

	logger.Debug("starting ecometrics-agent in foreground mode", "verbose", *verbose)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	bootstrap := app.NewAgentBootstrap(app.BootstrapOptions{
		Logger:  logger,
		Verbose: *verbose,
	})

	if err := bootstrap.Start(ctx); err != nil {
		if errors.Is(err, outbox.ErrConfigNotFound) {
			os.Exit(2)
		}
		logger.Error("ecometrics-agent failed", "error", err)
		os.Exit(1)
	}
}
