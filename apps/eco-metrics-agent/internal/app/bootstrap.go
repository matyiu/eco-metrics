package app

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"sync/atomic"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/ipc"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/linux"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/adapters/outbox"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

// BootstrapOptions configures AgentBootstrap dependencies for runtime and tests.
type BootstrapOptions struct {
	PrivilegeMode domain.PrivilegeMode
	Paths         *outbox.Paths
	LookupEnv     func(string) (string, bool)
	ReadHardware  func() domain.HardwareProfile
	ReadSMBIOS    func() (string, error)
	ReadMachineID func() (string, error)
	Logger        *slog.Logger
	Verbose       bool
}

// AgentBootstrap is the Composition Root for UC-01 foreground startup.
type AgentBootstrap struct {
	opts     BootstrapOptions
	state    atomic.Value
	config   domain.AgentConfig
	identity domain.DeviceIdentity
	hardware domain.HardwareProfile
}

// DetectPrivilegeMode returns ROOT when running with effective UID 0, otherwise UNPRIVILEGED_FALLBACK.
func DetectPrivilegeMode() domain.PrivilegeMode {
	if os.Geteuid() == 0 {
		return domain.PrivilegeRoot
	}
	return domain.PrivilegeUnprivilegedFallback
}

// NewAgentBootstrap builds an AgentBootstrap with sensible Linux defaults.
func NewAgentBootstrap(opts BootstrapOptions) *AgentBootstrap {
	if opts.PrivilegeMode == "" {
		opts.PrivilegeMode = DetectPrivilegeMode()
	}
	if opts.LookupEnv == nil {
		opts.LookupEnv = os.LookupEnv
	}
	if opts.ReadHardware == nil {
		opts.ReadHardware = func() domain.HardwareProfile {
			return linux.ReadHardwareProfile(linux.DefaultCPUInfoPath)
		}
	}
	if opts.ReadSMBIOS == nil {
		opts.ReadSMBIOS = func() (string, error) {
			return linux.ReadSMBIOSUUID(linux.DefaultSMBIOSUUIDPath)
		}
	}
	if opts.ReadMachineID == nil {
		opts.ReadMachineID = func() (string, error) {
			return linux.ReadMachineID(linux.DefaultMachineIDPath)
		}
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}

	b := &AgentBootstrap{opts: opts}
	b.state.Store(domain.StateInitializing)
	return b
}

// State returns the current lifecycle state of the bootstrap coordinator.
func (b *AgentBootstrap) State() domain.AgentLifecycleState {
	return b.state.Load().(domain.AgentLifecycleState)
}

// Config returns the active validated AgentConfig after Start resolves it.
func (b *AgentBootstrap) Config() domain.AgentConfig { return b.config }

// Identity returns the resolved immutable DeviceIdentity after Start resolves it.
func (b *AgentBootstrap) Identity() domain.DeviceIdentity { return b.identity }

// Hardware returns the probed immutable HardwareProfile after Start resolves it.
func (b *AgentBootstrap) Hardware() domain.HardwareProfile { return b.hardware }

// Start performs UC-01 initialization and blocks until ctx is canceled.
// If config.json is missing, it returns outbox.ErrConfigNotFound without silently
// creating defaults so AgentTrayGUI can force initial user configuration.
func (b *AgentBootstrap) Start(ctx context.Context) error {
	b.state.Store(domain.StateInitializing)
	logger := b.opts.Logger

	paths, err := b.resolvePaths()
	if err != nil {
		b.state.Store(domain.StateStopped)
		return fmt.Errorf("resolve local paths: %w", err)
	}

	store := outbox.NewConfigStore(paths.ConfigFile)
	cfg, err := store.Load()
	if err != nil {
		b.state.Store(domain.StateStopped)
		if errors.Is(err, outbox.ErrConfigNotFound) {
			logger.Warn("initial configuration required: config.json not found; configure via AgentTrayGUI setup window",
				"configPath", paths.ConfigFile,
				"privilegeMode", b.opts.PrivilegeMode,
			)
		}
		return err
	}

	cfg, err = outbox.ApplyEnvOverrides(cfg, b.opts.LookupEnv)
	if err != nil {
		b.state.Store(domain.StateStopped)
		return fmt.Errorf("apply environment overrides: %w", err)
	}
	if b.opts.Verbose {
		cfg.LogLevel = domain.LogLevelDebug
	}
	b.config = cfg

	resolver := NewDeviceIdentityResolver(
		paths.DeviceIDFile,
		b.opts.ReadSMBIOS,
		b.opts.ReadMachineID,
		logger,
	)
	identity, err := resolver.Resolve(cfg, b.opts.PrivilegeMode)
	if err != nil {
		b.state.Store(domain.StateStopped)
		return fmt.Errorf("resolve device identity: %w", err)
	}
	b.identity = identity
	b.hardware = b.opts.ReadHardware()

	control := NewAgentControl(cfg, b.opts.PrivilegeMode, store, logger)
	ipcServer := ipc.NewServer(paths.IPCSocket, b.opts.PrivilegeMode, control, logger)
	if err := ipcServer.Listen(); err != nil {
		b.state.Store(domain.StateStopped)
		return fmt.Errorf("start ipc server: %w", err)
	}

	ipcDone := make(chan error, 1)
	go func() {
		ipcDone <- ipcServer.Serve()
	}()

	b.state.Store(domain.StateRunning)
	logger.Info("ecometrics-agent started",
		"state", domain.StateRunning,
		"privilegeMode", b.opts.PrivilegeMode,
		"deviceId", identity.DeviceID,
		"hostname", identity.Hostname,
		"cpuModel", b.hardware.CPUModel,
		"gatewayUrl", cfg.GatewayURL,
		"clientId", cfg.ClientID,
		"logLevel", cfg.LogLevel,
		"configPath", paths.ConfigFile,
		"deviceIdPath", paths.DeviceIDFile,
		"ipcSocket", paths.IPCSocket,
	)

	var reason any
	select {
	case <-ctx.Done():
		reason = ctx.Err()
	case <-control.StopChan():
		reason = "ipc stop"
	case serveErr := <-ipcDone:
		if serveErr != nil {
			b.state.Store(domain.StateStopped)
			return fmt.Errorf("ipc server exited unexpectedly: %w", serveErr)
		}
		reason = "ipc server closed"
	}

	b.state.Store(domain.StateStopping)
	control.SetState(domain.StateStopping)
	logger.Info("ecometrics-agent stopping", "reason", reason)

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := ipcServer.Close(shutdownCtx); err != nil {
		logger.Warn("error closing ipc server", "error", err)
	}

	b.config = control.Config()
	control.SetState(domain.StateStopped)
	b.state.Store(domain.StateStopped)
	logger.Info("ecometrics-agent stopped cleanly")
	return nil
}

func (b *AgentBootstrap) resolvePaths() (outbox.Paths, error) {
	if b.opts.Paths != nil {
		return *b.opts.Paths, nil
	}
	return outbox.ResolvePaths(b.opts.PrivilegeMode)
}
