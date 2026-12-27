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

func TestBuildTrayUserService(t *testing.T) {
	unit := buildTrayUserService()
	if unit != packaging.TrayUserService {
		t.Fatalf("expected tray user service unit to match packaging.TrayUserService")
	}
	if !strings.Contains(unit, "ExecStart=/usr/local/bin/ecometrics tray") {
		t.Fatalf("expected ExecStart for ecometrics tray in user unit, got:\n%s", unit)
	}
	if !strings.Contains(unit, "grep -qw ecometrics") {
		t.Fatalf("expected ecometrics group condition in user unit, got:\n%s", unit)
	}
}

func TestInstalledArtifacts_IncludesAllInstallTargets(t *testing.T) {
	got := installedArtifacts()
	want := []string{
		systemdUserWantsLink,
		systemdUserUnitPath,
		systemdUnitPath,
		xdgAutostartPath,
		installedBinaryPath,
	}
	if len(got) != len(want) {
		t.Fatalf("installedArtifacts() len = %d, want %d (%v)", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("installedArtifacts()[%d] = %q, want %q", i, got[i], want[i])
		}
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

func TestClassifyPkexecError(t *testing.T) {
	tests := []struct {
		name          string
		exitCode      int
		output        string
		sudoAvailable bool
		wantPassword  bool
		wantCancelled bool
	}{
		{
			name:          "no polkit agent falls back to password dialog when sudo exists",
			exitCode:      127,
			output:        "Error executing command as another user: No authentication agent found.",
			sudoAvailable: true,
			wantPassword:  true,
		},
		{
			name:          "exit 127 without dismissed message falls back when sudo exists",
			exitCode:      127,
			output:        "Error executing command as another user: Not authorized",
			sudoAvailable: true,
			wantPassword:  true,
		},
		{
			name:          "user dismissed polkit prompt stays cancelled",
			exitCode:      126,
			output:        "Error executing command as another user: Request dismissed",
			sudoAvailable: true,
			wantCancelled: true,
		},
		{
			name:          "no sudo reports cancelled cleanly",
			exitCode:      127,
			output:        "No authentication agent found.",
			sudoAvailable: false,
			wantCancelled: true,
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			res := classifyPkexecError(tc.exitCode, tc.output, tc.sudoAvailable)
			if res.NeedsPassword != tc.wantPassword || res.Cancelled != tc.wantCancelled {
				t.Fatalf("classifyPkexecError(%d, %q, %v) = %+v, want password=%v cancelled=%v",
					tc.exitCode, tc.output, tc.sudoAvailable, res, tc.wantPassword, tc.wantCancelled)
			}
		})
	}
}
