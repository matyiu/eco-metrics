package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/user"
	"strings"
	"syscall"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/ipc"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// BootstrapInfo is loaded once when the window opens.
type BootstrapInfo struct {
	Mode             string `json:"mode"`
	IsFirstRun       bool   `json:"isFirstRun"`
	ConfigPath       string `json:"configPath"`
	SocketPath       string `json:"socketPath"`
	PrivilegeMode    string `json:"privilegeMode"`
	HasPkexec        bool   `json:"hasPkexec"`
	ServiceInstalled bool   `json:"serviceInstalled"`
}

// InstallResult reports the outcome of a privileged pkexec root installation.
type InstallResult struct {
	OK           bool   `json:"ok"`
	Cancelled    bool   `json:"cancelled"`
	NeedsRelogin bool   `json:"needsRelogin"`
	Error        string `json:"error,omitempty"`
}

// StatusResult wraps GET /v1/status with reachability state.
type StatusResult struct {
	Reachable bool                `json:"reachable"`
	Status    *domain.AgentStatus `json:"status,omitempty"`
	Error     string              `json:"error,omitempty"`
}

// ConfigResult wraps loading config.json or default values on first run.
type ConfigResult struct {
	Exists bool               `json:"exists"`
	Config domain.AgentConfig `json:"config"`
	Error  string             `json:"error,omitempty"`
}

// SaveConfigInput matches the Configuration form fields.
type SaveConfigInput struct {
	GatewayURL       string  `json:"gatewayUrl"`
	ClientID         string  `json:"clientId"`
	AFKThresholdSec  int     `json:"afkThresholdSec"`
	DeviceIDOverride *string `json:"deviceIdOverride"`
	LogLevel         string  `json:"logLevel"`
}

// SaveConfigResult reports save outcome, field errors (422), and auto-start status.
type SaveConfigResult struct {
	Saved        bool               `json:"saved"`
	AppliedLive  bool               `json:"appliedLive"`
	AgentStarted bool               `json:"agentStarted"`
	StartError   string             `json:"startError,omitempty"`
	Config       domain.AgentConfig `json:"config"`
	Errors       map[string]string  `json:"errors,omitempty"`
	Error        string             `json:"error,omitempty"`
}

// ActionResult is a generic result for TriggerSync, StopAgent, and StartAgent.
type ActionResult struct {
	OK    bool   `json:"ok"`
	Error string `json:"error,omitempty"`
}

// PauseActionResult returns the resulting lifecycle state after POST /v1/pause.
type PauseActionResult struct {
	OK    bool   `json:"ok"`
	State string `json:"state,omitempty"`
	Error string `json:"error,omitempty"`
}

// App exposes backend operations to the Wails frontend.
type App struct {
	ctx           context.Context
	mode          string
	privilegeMode domain.PrivilegeMode
	paths         outbox.Paths
	configStore   *outbox.ConfigStore
	ipcClient     *ipc.Client
}

func NewApp(mode string, privilegeMode domain.PrivilegeMode, paths outbox.Paths) *App {
	return &App{
		mode:          mode,
		privilegeMode: privilegeMode,
		paths:         paths,
		configStore:   outbox.NewConfigStore(paths.ConfigFile),
		ipcClient:     ipc.NewClient(paths.IPCSocket, 2*time.Second),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
}

func (a *App) callCtx() (context.Context, context.CancelFunc) {
	base := a.ctx
	if base == nil {
		base = context.Background()
	}
	return context.WithTimeout(base, 3*time.Second)
}

// GetBootstrapInfo returns initial mode, first-run flag, and resolved FHS/XDG paths.
func (a *App) GetBootstrapInfo() BootstrapInfo {
	exists, err := a.configStore.Exists()
	isFirstRun := err == nil && !exists
	mode := a.mode
	if isFirstRun {
		mode = "setup"
	}
	_, pkexecErr := exec.LookPath("pkexec")
	_, svcErr := os.Stat(systemdUnitPath)
	return BootstrapInfo{
		Mode:             mode,
		IsFirstRun:       isFirstRun,
		ConfigPath:       a.paths.ConfigFile,
		SocketPath:       a.paths.IPCSocket,
		PrivilegeMode:    string(a.privilegeMode),
		HasPkexec:        pkexecErr == nil,
		ServiceInstalled: svcErr == nil,
	}
}

// InstallRootService prompts for administrator privileges via pkexec to install
// and enable the canonical systemd root service (ecometrics-agent.service).
func (a *App) InstallRootService() InstallResult {
	pkexecPath, err := exec.LookPath("pkexec")
	if err != nil {
		return InstallResult{Error: "pkexec is not available. Run `sudo ecometrics install` in a terminal instead."}
	}
	exe, err := os.Executable()
	if err != nil {
		return InstallResult{Error: fmt.Sprintf("resolve executable: %v", err)}
	}

	args := []string{exe, "install"}
	if u, err := user.Current(); err == nil && u.Username != "" && u.Username != "root" {
		args = append(args, "--user", u.Username)
	}

	cmd := exec.Command(pkexecPath, args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) && (exitErr.ExitCode() == 126 || exitErr.ExitCode() == 127) {
			return InstallResult{Cancelled: true, Error: "Administrator authentication was cancelled."}
		}
		msg := strings.TrimSpace(string(output))
		if msg == "" {
			msg = err.Error()
		}
		return InstallResult{Error: fmt.Sprintf("Root installation failed: %s", msg)}
	}

	// Switch the UI client context to FHS root paths so subsequent calls hit the service.
	if priv, paths, err := outbox.ResolveClientPaths(); err == nil {
		a.privilegeMode = priv
		a.paths = paths
		a.configStore = outbox.NewConfigStore(paths.ConfigFile)
		a.ipcClient = ipc.NewClient(paths.IPCSocket, 2*time.Second)
	}

	return InstallResult{
		OK:           true,
		NeedsRelogin: os.Geteuid() != 0,
	}
}

// GetStatus queries GET /v1/status over UDS.
func (a *App) GetStatus() StatusResult {
	ctx, cancel := a.callCtx()
	defer cancel()

	st, err := a.ipcClient.Status(ctx)
	if err != nil {
		if errors.Is(err, ipc.ErrUnreachable) {
			return StatusResult{Reachable: false, Error: "Agent daemon is stopped or unreachable"}
		}
		return StatusResult{Reachable: false, Error: err.Error()}
	}
	return StatusResult{Reachable: true, Status: &st}
}

// GetConfig loads persisted config.json or returns defaults when missing.
func (a *App) GetConfig() ConfigResult {
	cfg, err := a.configStore.Load()
	if err != nil {
		if errors.Is(err, outbox.ErrConfigNotFound) {
			return ConfigResult{
				Exists: false,
				Config: domain.DefaultAgentConfig(),
			}
		}
		return ConfigResult{
			Exists: true,
			Config: domain.DefaultAgentConfig(),
			Error:  err.Error(),
		}
	}
	return ConfigResult{Exists: true, Config: cfg}
}

// SaveConfig validates and persists configuration.
// - When daemon is reachable: uses PATCH /v1/config (UC-07).
// - When first-run or daemon stopped: writes atomically via ConfigStore.Save,
//   and if this was first-run setup (config.json did not previously exist),
//   attempts to start ecometrics-agent automatically.
func (a *App) SaveConfig(input SaveConfigInput) SaveConfigResult {
	wasFirstRun := false
	if exists, err := a.configStore.Exists(); err == nil && !exists {
		wasFirstRun = true
	}

	var override *string
	if input.DeviceIDOverride != nil {
		trimmed := strings.TrimSpace(*input.DeviceIDOverride)
		if trimmed != "" {
			override = &trimmed
		}
	}

	candidate := domain.AgentConfig{
		GatewayURL:       strings.TrimSpace(input.GatewayURL),
		ClientID:         strings.TrimSpace(input.ClientID),
		AFKThresholdSec:  input.AFKThresholdSec,
		DeviceIDOverride: override,
		LogLevel:         domain.LogLevel(strings.ToLower(strings.TrimSpace(input.LogLevel))),
	}

	if err := candidate.Validate(); err != nil {
		var vErrs domain.ValidationErrors
		if errors.As(err, &vErrs) {
			return SaveConfigResult{Errors: vErrs, Error: "Please fix the highlighted fields."}
		}
		return SaveConfigResult{Error: err.Error()}
	}

	// If daemon is running, apply live via PATCH /v1/config.
	ctx, cancel := a.callCtx()
	defer cancel()

	patch := domain.ConfigPatch{
		GatewayURL:       &candidate.GatewayURL,
		ClientID:         &candidate.ClientID,
		AFKThresholdSec:  &candidate.AFKThresholdSec,
		DeviceIDOverride: domain.OptionalString{Set: true, Value: candidate.DeviceIDOverride},
		LogLevel:         &candidate.LogLevel,
	}

	if resp, err := a.ipcClient.PatchConfig(ctx, patch); err == nil {
		return SaveConfigResult{
			Saved:       true,
			AppliedLive: true,
			Config:      resp.Config,
		}
	} else {
		var apiErr *ipc.APIError
		if errors.As(err, &apiErr) {
			return SaveConfigResult{
				Errors: apiErr.Errors,
				Error:  apiErr.Message,
			}
		}
		// Unreachable: fall through to atomic local ConfigStore.Save.
	}

	if err := a.configStore.Save(candidate); err != nil {
		return SaveConfigResult{Error: fmt.Sprintf("Failed to save config.json: %v", err)}
	}

	res := SaveConfigResult{
		Saved:       true,
		AppliedLive: false,
		Config:      candidate,
	}

	// First-run onboarding: automatically attempt to start ecometrics-agent.
	if wasFirstRun || a.mode == "setup" {
		startRes := a.StartAgent()
		res.AgentStarted = startRes.OK
		res.StartError = startRes.Error
	}
	return res
}

// TriggerSync calls POST /v1/sync (UC-04).
func (a *App) TriggerSync() ActionResult {
	ctx, cancel := a.callCtx()
	defer cancel()

	if _, err := a.ipcClient.TriggerSync(ctx); err != nil {
		return ActionResult{OK: false, Error: err.Error()}
	}
	return ActionResult{OK: true}
}

// SetPaused calls POST /v1/pause (UC-08).
func (a *App) SetPaused(paused bool) PauseActionResult {
	ctx, cancel := a.callCtx()
	defer cancel()

	resp, err := a.ipcClient.SetPaused(ctx, paused)
	if err != nil {
		return PauseActionResult{OK: false, Error: err.Error()}
	}
	return PauseActionResult{OK: true, State: string(resp.State)}
}

// StopAgent calls POST /v1/stop (UC-09).
func (a *App) StopAgent() ActionResult {
	ctx, cancel := a.callCtx()
	defer cancel()

	if _, err := a.ipcClient.Stop(ctx); err != nil {
		return ActionResult{OK: false, Error: err.Error()}
	}
	return ActionResult{OK: true}
}

// StartAgent attempts to launch `ecometrics agent` as a detached background process.
func (a *App) StartAgent() ActionResult {
	exe, err := os.Executable()
	if err != nil {
		return ActionResult{OK: false, Error: fmt.Sprintf("resolve executable: %v", err)}
	}

	cmd := exec.Command(exe, "agent")
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	devNull, err := os.OpenFile(os.DevNull, os.O_RDWR, 0)
	if err == nil {
		cmd.Stdin = devNull
		cmd.Stdout = devNull
		cmd.Stderr = devNull
		defer devNull.Close()
	}

	if err := cmd.Start(); err != nil {
		return ActionResult{OK: false, Error: fmt.Sprintf("failed to start %s agent: %v", exe, err)}
	}
	_ = cmd.Process.Release()
	return ActionResult{OK: true}
}

// CloseWindow exits the on-demand UI process cleanly so WebKitGTK memory is freed.
func (a *App) CloseWindow() {
	if a.ctx != nil {
		wailsRuntime.Quit(a.ctx)
	}
}
