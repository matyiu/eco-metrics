package main

import (
	"embed"
	"flag"
	"fmt"
	"os"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/app"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend
var assets embed.FS

func main() {
	mode := flag.String("mode", "status", "initial view: status, settings, or setup")
	agentBin := flag.String("agent-bin", "", "path to ecometrics-agent binary (optional)")
	flag.Parse()

	privilegeMode := app.DetectPrivilegeMode()
	paths, err := outbox.ResolvePaths(privilegeMode)
	if err != nil {
		fmt.Fprintf(os.Stderr, "ecometrics-ui: failed to resolve paths: %v\n", err)
		os.Exit(1)
	}

	uiApp := NewApp(*mode, privilegeMode, paths, *agentBin)

	err = wails.Run(&options.App{
		Title:     "Eco-Metrics Agent",
		Width:     560,
		Height:    660,
		MinWidth:  440,
		MinHeight: 520,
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
		fmt.Fprintf(os.Stderr, "ecometrics-ui: %v\n", err)
		os.Exit(1)
	}
}
