package domain

import (
	"encoding/json"
	"errors"
	"testing"
)

func TestConfigPatchApplyTo_PartialPreservesUnsetAndOverride(t *testing.T) {
	override := "custom-device-1"
	base := AgentConfig{
		GatewayURL:       "http://localhost:3001",
		ClientID:         "demo-tenant-01",
		AFKThresholdSec:  300,
		DeviceIDOverride: &override,
		LogLevel:         LogLevelInfo,
	}

	var patch ConfigPatch
	if err := json.Unmarshal([]byte(`{"afkThresholdSec": 120, "logLevel": "DEBUG"}`), &patch); err != nil {
		t.Fatalf("unmarshal patch: %v", err)
	}

	got, err := patch.ApplyTo(base)
	if err != nil {
		t.Fatalf("ApplyTo failed: %v", err)
	}

	if got.AFKThresholdSec != 120 {
		t.Fatalf("afkThresholdSec = %d, want 120", got.AFKThresholdSec)
	}
	if got.LogLevel != LogLevelDebug {
		t.Fatalf("logLevel = %q, want %q", got.LogLevel, LogLevelDebug)
	}
	if got.GatewayURL != base.GatewayURL || got.ClientID != base.ClientID {
		t.Fatalf("unset fields were modified: %+v", got)
	}
	if got.DeviceIDOverride == nil || *got.DeviceIDOverride != "custom-device-1" {
		t.Fatalf("omitted deviceIdOverride should be preserved, got %v", got.DeviceIDOverride)
	}
	if base.AFKThresholdSec != 300 {
		t.Fatalf("base config was mutated")
	}
}

func TestConfigPatchApplyTo_ExplicitNullClearsDeviceIDOverride(t *testing.T) {
	override := "custom-device-1"
	base := DefaultAgentConfig()
	base.DeviceIDOverride = &override

	var patch ConfigPatch
	if err := json.Unmarshal([]byte(`{"deviceIdOverride": null}`), &patch); err != nil {
		t.Fatalf("unmarshal patch: %v", err)
	}
	if !patch.DeviceIDOverride.Set {
		t.Fatalf("expected DeviceIDOverride.Set to be true for explicit null")
	}

	got, err := patch.ApplyTo(base)
	if err != nil {
		t.Fatalf("ApplyTo failed: %v", err)
	}
	if got.DeviceIDOverride != nil {
		t.Fatalf("expected nil DeviceIDOverride after explicit null, got %q", *got.DeviceIDOverride)
	}
}

func TestConfigPatchApplyTo_ReturnsFieldValidationErrors(t *testing.T) {
	base := DefaultAgentConfig()

	var patch ConfigPatch
	if err := json.Unmarshal([]byte(`{"gatewayUrl":"ftp://bad","clientId":"  ","afkThresholdSec":0,"logLevel":"trace"}`), &patch); err != nil {
		t.Fatalf("unmarshal patch: %v", err)
	}

	_, err := patch.ApplyTo(base)
	var vErrs ValidationErrors
	if !errors.As(err, &vErrs) {
		t.Fatalf("expected ValidationErrors, got %T (%v)", err, err)
	}
	for _, field := range []string{"gatewayUrl", "clientId", "afkThresholdSec", "logLevel"} {
		if vErrs[field] == "" {
			t.Errorf("missing validation error for field %q", field)
		}
	}
}
