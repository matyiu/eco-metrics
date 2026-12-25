package domain

import (
	"fmt"
	"net/url"
	"sort"
	"strings"
)

// AgentConfig represents the persisted configuration stored in config.json.
type AgentConfig struct {
	GatewayURL       string   `json:"gatewayUrl"`
	ClientID         string   `json:"clientId"`
	AFKThresholdSec  int      `json:"afkThresholdSec"`
	DeviceIDOverride *string  `json:"deviceIdOverride"`
	LogLevel         LogLevel `json:"logLevel"`
}

// DefaultAgentConfig returns the recommended initial configuration values.
func DefaultAgentConfig() AgentConfig {
	return AgentConfig{
		GatewayURL:       "http://localhost:3001",
		ClientID:         "demo-tenant-01",
		AFKThresholdSec:  300,
		DeviceIDOverride: nil,
		LogLevel:         LogLevelInfo,
	}
}

// ValidationErrors maps config field names to human-readable validation reasons.
type ValidationErrors map[string]string

func (e ValidationErrors) Error() string {
	keys := make([]string, 0, len(e))
	for k := range e {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s: %s", k, e[k]))
	}
	return "invalid agent config: " + strings.Join(parts, "; ")
}

// Validate checks all AgentConfig invariants and returns field-level errors if invalid.
func (c AgentConfig) Validate() error {
	errs := make(ValidationErrors)

	u, err := url.Parse(strings.TrimSpace(c.GatewayURL))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		errs["gatewayUrl"] = "must be a valid http:// or https:// URL"
	}

	if strings.TrimSpace(c.ClientID) == "" {
		errs["clientId"] = "must not be empty"
	}

	if c.AFKThresholdSec <= 0 {
		errs["afkThresholdSec"] = "must be greater than 0"
	}

	if c.LogLevel != LogLevelInfo && c.LogLevel != LogLevelDebug {
		errs["logLevel"] = "must be 'info' or 'debug'"
	}

	if len(errs) > 0 {
		return errs
	}
	return nil
}
