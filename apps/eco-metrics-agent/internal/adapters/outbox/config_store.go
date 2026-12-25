package outbox

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

// ErrConfigNotFound is returned when config.json does not exist yet on first run.
// Callers must surface this so AgentTrayGUI can force initial user configuration
// rather than silently persisting defaults.
var ErrConfigNotFound = errors.New("agent config file not found")

// ConfigStore persists and loads AgentConfig as atomic human-readable JSON.
type ConfigStore struct {
	path string
}

// NewConfigStore returns a ConfigStore bound to the given config.json path.
func NewConfigStore(path string) *ConfigStore {
	return &ConfigStore{path: path}
}

// Path returns the filesystem path of the managed config.json file.
func (s *ConfigStore) Path() string {
	return s.path
}

// Exists reports whether config.json is present on disk.
func (s *ConfigStore) Exists() (bool, error) {
	_, err := os.Stat(s.path)
	if err == nil {
		return true, nil
	}
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return false, fmt.Errorf("stat config %q: %w", s.path, err)
}

// Load reads and validates config.json. If the file does not exist, it returns
// ErrConfigNotFound without creating a default file.
func (s *ConfigStore) Load() (domain.AgentConfig, error) {
	data, err := os.ReadFile(s.path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return domain.AgentConfig{}, fmt.Errorf("%w: %s", ErrConfigNotFound, s.path)
		}
		return domain.AgentConfig{}, fmt.Errorf("read config %q: %w", s.path, err)
	}

	var cfg domain.AgentConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return domain.AgentConfig{}, fmt.Errorf("parse config %q: %w", s.path, err)
	}
	if err := cfg.Validate(); err != nil {
		return domain.AgentConfig{}, err
	}
	return cfg, nil
}

// Save validates cfg and writes it atomically to config.json with 0600 permissions.
func (s *ConfigStore) Save(cfg domain.AgentConfig) error {
	if err := cfg.Validate(); err != nil {
		return err
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal config: %w", err)
	}
	data = append(data, '\n')
	return WriteFileAtomic(s.path, data, 0o600)
}

// ApplyEnvOverrides applies ECOM_* environment overrides on top of base and
// validates the resulting AgentConfig.
func ApplyEnvOverrides(base domain.AgentConfig, lookup func(string) (string, bool)) (domain.AgentConfig, error) {
	cfg := base
	errs := make(domain.ValidationErrors)

	if v, ok := lookup("ECOM_GATEWAY_URL"); ok && strings.TrimSpace(v) != "" {
		cfg.GatewayURL = strings.TrimSpace(v)
	}
	if v, ok := lookup("ECOM_CLIENT_ID"); ok && strings.TrimSpace(v) != "" {
		cfg.ClientID = strings.TrimSpace(v)
	}
	if v, ok := lookup("ECOM_AFK_THRESHOLD_SEC"); ok && strings.TrimSpace(v) != "" {
		n, err := strconv.Atoi(strings.TrimSpace(v))
		if err != nil {
			errs["afkThresholdSec"] = "ECOM_AFK_THRESHOLD_SEC must be an integer"
		} else {
			cfg.AFKThresholdSec = n
		}
	}
	if v, ok := lookup("ECOM_DEVICE_ID"); ok && strings.TrimSpace(v) != "" {
		id := strings.TrimSpace(v)
		cfg.DeviceIDOverride = &id
	}
	if v, ok := lookup("ECOM_LOG_LEVEL"); ok && strings.TrimSpace(v) != "" {
		cfg.LogLevel = domain.LogLevel(strings.ToLower(strings.TrimSpace(v)))
	}

	if len(errs) > 0 {
		return domain.AgentConfig{}, errs
	}
	if err := cfg.Validate(); err != nil {
		return domain.AgentConfig{}, err
	}
	return cfg, nil
}
