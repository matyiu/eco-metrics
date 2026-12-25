package domain

// PrivilegeMode identifies whether AgentDaemon runs as root or unprivileged fallback.
type PrivilegeMode string

const (
	PrivilegeRoot                 PrivilegeMode = "ROOT"
	PrivilegeUnprivilegedFallback PrivilegeMode = "UNPRIVILEGED_FALLBACK"
)

// LogLevel controls structured logging verbosity for AgentDaemon.
type LogLevel string

const (
	LogLevelInfo  LogLevel = "info"
	LogLevelDebug LogLevel = "debug"
)

// AgentLifecycleState represents the runtime lifecycle state owned by AgentDaemon.
type AgentLifecycleState string

const (
	StateInitializing AgentLifecycleState = "INITIALIZING"
	StateRunning      AgentLifecycleState = "RUNNING"
	StatePaused       AgentLifecycleState = "PAUSED"
	StateSuspended    AgentLifecycleState = "SUSPENDED"
	StateStopping     AgentLifecycleState = "STOPPING"
	StateStopped      AgentLifecycleState = "STOPPED"
)

// DeviceIdentity holds immutable host identity resolved once at startup.
type DeviceIdentity struct {
	DeviceID string
	Hostname string
}

// HardwareProfile holds immutable static hardware attributes probed once at startup.
type HardwareProfile struct {
	CPUModel string
}
