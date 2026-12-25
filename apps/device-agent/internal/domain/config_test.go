package domain

import (
	"errors"
	"testing"
)

func TestAgentConfigValidate(t *testing.T) {
	t.Run("default config is valid", func(t *testing.T) {
		if err := DefaultAgentConfig().Validate(); err != nil {
			t.Fatalf("expected default config to be valid, got: %v", err)
		}
	})

	t.Run("https gateway and debug level are valid", func(t *testing.T) {
		override := "custom-device-01"
		cfg := AgentConfig{
			GatewayURL:       "https://ingest.ecometrics.example.com",
			ClientID:         "acme-corp",
			AFKThresholdSec:  120,
			DeviceIDOverride: &override,
			LogLevel:         LogLevelDebug,
		}
		if err := cfg.Validate(); err != nil {
			t.Fatalf("expected valid config, got: %v", err)
		}
	})

	cases := []struct {
		name      string
		mutate    func(*AgentConfig)
		wantField string
	}{
		{
			name:      "empty gateway url",
			mutate:    func(c *AgentConfig) { c.GatewayURL = "" },
			wantField: "gatewayUrl",
		},
		{
			name:      "non-http gateway scheme",
			mutate:    func(c *AgentConfig) { c.GatewayURL = "ftp://localhost:3001" },
			wantField: "gatewayUrl",
		},
		{
			name:      "missing gateway host",
			mutate:    func(c *AgentConfig) { c.GatewayURL = "http://" },
			wantField: "gatewayUrl",
		},
		{
			name:      "blank clientId",
			mutate:    func(c *AgentConfig) { c.ClientID = "   " },
			wantField: "clientId",
		},
		{
			name:      "zero afkThresholdSec",
			mutate:    func(c *AgentConfig) { c.AFKThresholdSec = 0 },
			wantField: "afkThresholdSec",
		},
		{
			name:      "negative afkThresholdSec",
			mutate:    func(c *AgentConfig) { c.AFKThresholdSec = -10 },
			wantField: "afkThresholdSec",
		},
		{
			name:      "invalid logLevel",
			mutate:    func(c *AgentConfig) { c.LogLevel = LogLevel("trace") },
			wantField: "logLevel",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg := DefaultAgentConfig()
			tc.mutate(&cfg)

			err := cfg.Validate()
			if err == nil {
				t.Fatalf("expected validation error for %s, got nil", tc.wantField)
			}

			var vErrs ValidationErrors
			if !errors.As(err, &vErrs) {
				t.Fatalf("expected ValidationErrors, got %T: %v", err, err)
			}
			if _, ok := vErrs[tc.wantField]; !ok {
				t.Fatalf("expected error on field %q, got %v", tc.wantField, vErrs)
			}
		})
	}
}
