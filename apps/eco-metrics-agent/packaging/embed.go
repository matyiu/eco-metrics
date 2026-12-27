// Package packaging embeds the canonical systemd unit and XDG autostart files
// so the CLI and GUI installers share a single source of truth.
package packaging

import _ "embed"

// ServiceUnit is the canonical systemd unit installed at /etc/systemd/system/ecometrics-agent.service.
//
//go:embed ecometrics-agent.service
var ServiceUnit string

// TrayDesktop is the canonical XDG autostart entry installed at /etc/xdg/autostart/ecometrics-tray.desktop.
//
//go:embed ecometrics-tray.desktop
var TrayDesktop string

// TrayUserService is the canonical systemd user unit installed at /etc/systemd/user/ecometrics-tray.service.
//
//go:embed ecometrics-tray.service
var TrayUserService string
