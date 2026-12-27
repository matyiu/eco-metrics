package main

import (
	"strings"
	"testing"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/packaging"
)

func TestBuildSystemdUnit(t *testing.T) {
	defaultUnit := buildSystemdUnit(0)
	if defaultUnit != packaging.ServiceUnit {
		t.Fatalf("expected default unit to match packaging.ServiceUnit exactly")
	}
	if strings.Contains(defaultUnit, "ECOM_WINDOW_INTERVAL_SEC") {
		t.Fatalf("did not expect ECOM_WINDOW_INTERVAL_SEC in default unit")
	}

	customUnit := buildSystemdUnit(60)
	if !strings.Contains(customUnit, "Environment=ECOM_WINDOW_INTERVAL_SEC=60") {
		t.Fatalf("expected ECOM_WINDOW_INTERVAL_SEC=60 in custom unit, got:\n%s", customUnit)
	}
	if !strings.Contains(customUnit, "Group=ecometrics") {
		t.Fatalf("expected Group=ecometrics in custom unit")
	}
}

func TestBuildAutostartDesktop(t *testing.T) {
	if got := buildAutostartDesktop(); got != packaging.TrayDesktop {
		t.Fatalf("expected autostart desktop entry to match packaging.TrayDesktop")
	}
}

func TestResolveInvokingUser(t *testing.T) {
	tests := []struct {
		name      string
		flagUser  string
		sudoUser  string
		pkexecUID string
		want      string
	}{
		{"explicit flag wins", "alice", "bob", "1000", "alice"},
		{"ignores root flag and uses sudo user", "root", "bob", "1000", "bob"},
		{"ignores empty and root", "", "root", "0", ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := resolveInvokingUser(tc.flagUser, tc.sudoUser, tc.pkexecUID); got != tc.want {
				t.Fatalf("resolveInvokingUser(%q, %q, %q) = %q, want %q", tc.flagUser, tc.sudoUser, tc.pkexecUID, got, tc.want)
			}
		})
	}
}
