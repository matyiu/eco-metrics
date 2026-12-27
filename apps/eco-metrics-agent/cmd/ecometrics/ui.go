package main

import (
	"embed"
	"errors"
	"flag"
	"fmt"
	"os"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	wailslinux "github.com/wailsapp/wails/v2/pkg/options/linux"
)

//go:embed all:frontend
var assets embed.FS

func runUI(args []string) int {
	fs := flag.NewFlagSet("ui", flag.ContinueOnError)
	mode := fs.String("mode", "status", "initial view: status, settings, or setup")
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}

	privilegeMode, paths, err := outbox.ResolveClientPaths()
	if err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics ui: failed to resolve paths: %v\n", err)
		return 1
	}

	uiApp := NewApp(*mode, privilegeMode, paths)

	err = wails.Run(&options.App{
		Title:       "Eco-Metrics Agent",
		Width:       560,
		Height:      660,
		MinWidth:    440,
		MinHeight:   520,
		StartHidden: true,
		Linux: &wailslinux.Options{
			ProgramName: "ecometrics-ui",
		},
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 15, G: 23, B: 42, A: 1},
		OnStartup:        uiApp.startup,
		Bind: []any{
			uiApp,
		},
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics ui: %v\n", err)
		return 1
	}
	return 0
}
