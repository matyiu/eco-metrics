package main

import (
	"fmt"
	"os"
)

// Version is injected at build time via -ldflags "-X main.Version=...".
var Version = "dev"

func main() {
	sub := "tray"
	args := []string{}
	if len(os.Args) > 1 {
		sub = os.Args[1]
		args = os.Args[2:]
	}

	switch sub {
	case "agent":
		os.Exit(runAgent(args))
	case "tray":
		os.Exit(runTray(args))
	case "ui":
		os.Exit(runUI(args))
	case "version", "-v", "--version":
		fmt.Println("ecometrics " + Version)
	case "help", "-h", "--help":
		printUsage()
	default:
		fmt.Fprintf(os.Stderr, "ecometrics: unknown subcommand %q\n\n", sub)
		printUsage()
		os.Exit(2)
	}
}

func printUsage() {
	fmt.Print(`Eco-Metrics local Linux device agent

Usage:
  ecometrics [command] [flags]

Commands:
  tray     Run the lightweight SNI system tray icon (default)
  agent    Run the background telemetry daemon and HTTP/UDS IPC server
  ui       Open the on-demand Status & Configuration window
  version  Print the build version
  help     Show this help message

Run "ecometrics <command> --help" for command-specific flags.
`)
}
