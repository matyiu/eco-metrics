package domain

import (
	"bytes"
	"encoding/json"
	"strings"
)

// SensorHealthStatus reports the operational state of an individual sensor probe.
type SensorHealthStatus string

const (
	SensorStatusOK          SensorHealthStatus = "OK"
	SensorStatusDegraded    SensorHealthStatus = "DEGRADED"
	SensorStatusUnavailable SensorHealthStatus = "UNAVAILABLE"
)

// SensorHealth represents health metadata for one sensor in GET /v1/status.
type SensorHealth struct {
	Status SensorHealthStatus `json:"status"`
	Reason string             `json:"reason,omitempty"`
}

// AgentStatus is the read-only snapshot returned by GET /v1/status (UC-06).
type AgentStatus struct {
	State           AgentLifecycleState     `json:"state"`
	PrivilegeMode   PrivilegeMode           `json:"privilegeMode"`
	SensorHealth    map[string]SensorHealth `json:"sensorHealth"`
	PendingCount    int                     `json:"pendingCount"`
	OldestPendingAt *string                 `json:"oldestPendingAt"`
	LastSyncTime    *string                 `json:"lastSyncTime"`
}

// OptionalString distinguishes an omitted JSON field from an explicit null value.
type OptionalString struct {
	Set   bool
	Value *string
}

// UnmarshalJSON records whether the field was present and preserves explicit null.
func (o *OptionalString) UnmarshalJSON(data []byte) error {
	o.Set = true
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		o.Value = nil
		return nil
	}
	var s string
	if err := json.Unmarshal(data, &s); err != nil {
		return err
	}
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		o.Value = nil
		return nil
	}
	o.Value = &trimmed
	return nil
}

// ConfigPatch represents a partial or full update sent to PATCH /v1/config (UC-07).
type ConfigPatch struct {
	GatewayURL       *string        `json:"gatewayUrl,omitempty"`
	ClientID         *string        `json:"clientId,omitempty"`
	AFKThresholdSec  *int           `json:"afkThresholdSec,omitempty"`
	DeviceIDOverride OptionalString `json:"deviceIdOverride,omitempty"`
	LogLevel         *LogLevel      `json:"logLevel,omitempty"`
}

// ApplyTo merges non-nil fields from p onto a copy of base and validates the result.
// base is never mutated.
func (p ConfigPatch) ApplyTo(base AgentConfig) (AgentConfig, error) {
	next := base
	if p.GatewayURL != nil {
		next.GatewayURL = strings.TrimSpace(*p.GatewayURL)
	}
	if p.ClientID != nil {
		next.ClientID = strings.TrimSpace(*p.ClientID)
	}
	if p.AFKThresholdSec != nil {
		next.AFKThresholdSec = *p.AFKThresholdSec
	}
	if p.DeviceIDOverride.Set {
		if p.DeviceIDOverride.Value == nil {
			next.DeviceIDOverride = nil
		} else {
			v := strings.TrimSpace(*p.DeviceIDOverride.Value)
			if v == "" {
				next.DeviceIDOverride = nil
			} else {
				next.DeviceIDOverride = &v
			}
		}
	}
	if p.LogLevel != nil {
		next.LogLevel = LogLevel(strings.ToLower(strings.TrimSpace(string(*p.LogLevel))))
	}
	if err := next.Validate(); err != nil {
		return AgentConfig{}, err
	}
	return next, nil
}

// ConfigPatchResponse is returned with 200 OK by PATCH /v1/config.
type ConfigPatchResponse struct {
	Applied bool        `json:"applied"`
	Config  AgentConfig `json:"config"`
}

// SyncResponse is returned with 202 Accepted by POST /v1/sync.
type SyncResponse struct {
	Triggered bool `json:"triggered"`
}

// PauseRequest is the JSON body accepted by POST /v1/pause.
type PauseRequest struct {
	Paused *bool `json:"paused"`
}

// PauseResponse is returned with 200 OK by POST /v1/pause.
type PauseResponse struct {
	State AgentLifecycleState `json:"state"`
}

// StopResponse is returned with 202 Accepted by POST /v1/stop.
type StopResponse struct {
	Stopping bool `json:"stopping"`
}

// ValidationErrorResponse is returned with 422 Unprocessable Entity on invalid config patches.
type ValidationErrorResponse struct {
	Errors map[string]string `json:"errors"`
}

// ErrorResponse is returned for generic 4xx/5xx IPC errors.
type ErrorResponse struct {
	Error string `json:"error"`
}

// SessionActivityReport carries user-session idle/screensaver/inhibit telemetry
// sent from the unprivileged tray process to AgentDaemon via POST /v1/session/activity.
type SessionActivityReport struct {
	IdleSeconds       uint64 `json:"idleSeconds"`
	ScreensaverActive bool   `json:"screensaverActive"`
	Inhibited         bool   `json:"inhibited"`
	Source            string `json:"source,omitempty"`
}

// SessionActivityResponse is returned with 202 Accepted by POST /v1/session/activity.
type SessionActivityResponse struct {
	Accepted bool `json:"accepted"`
}
