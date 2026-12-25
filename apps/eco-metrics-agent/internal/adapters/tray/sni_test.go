package tray

import (
	"testing"

	"github.com/godbus/dbus/v5"
)

func TestBuildCircleIcon(t *testing.T) {
	for _, state := range []TrayState{TrayStateRunning, TrayStatePaused, TrayStateUnreachable, TrayStateSetupRequired} {
		icons := iconForState(state)
		if len(icons) != 1 {
			t.Fatalf("state %s: expected 1 pixmap, got %d", state, len(icons))
		}
		if icons[0].Width != iconSize || icons[0].Height != iconSize {
			t.Fatalf("state %s: unexpected size %dx%d", state, icons[0].Width, icons[0].Height)
		}
		if len(icons[0].Data) != iconSize*iconSize*4 {
			t.Fatalf("state %s: unexpected ARGB buffer len %d", state, len(icons[0].Data))
		}
	}
}

func TestBuildMenuLayout_StateDependentEnablement(t *testing.T) {
	layoutRunning := buildMenuLayout(TrayStateRunning)
	if len(layoutRunning.Children) != 10 {
		t.Fatalf("expected 10 menu entries, got %d", len(layoutRunning.Children))
	}
	assertMenuItem(t, layoutRunning, menuIDStatus, "Status: Running", false)
	assertMenuItem(t, layoutRunning, menuIDSync, "Sync Now", true)
	assertMenuItem(t, layoutRunning, menuIDPause, "Pause Sampling", true)
	assertMenuItem(t, layoutRunning, menuIDStop, "Stop Agent", true)

	layoutPaused := buildMenuLayout(TrayStatePaused)
	assertMenuItem(t, layoutPaused, menuIDStatus, "Status: Paused", false)
	assertMenuItem(t, layoutPaused, menuIDPause, "Resume Sampling", true)

	layoutUnreachable := buildMenuLayout(TrayStateUnreachable)
	assertMenuItem(t, layoutUnreachable, menuIDStatus, "Status: Stopped / Unreachable", false)
	assertMenuItem(t, layoutUnreachable, menuIDSync, "Sync Now", false)
	assertMenuItem(t, layoutUnreachable, menuIDPause, "Pause Sampling", false)
	assertMenuItem(t, layoutUnreachable, menuIDStop, "Stop Agent", false)

	layoutSetup := buildMenuLayout(TrayStateSetupRequired)
	assertMenuItem(t, layoutSetup, menuIDStatus, "Status: Setup Required", false)
	assertMenuItem(t, layoutSetup, menuIDSettings, "Complete Initial Setup...", true)
	assertMenuItem(t, layoutSetup, menuIDSync, "Sync Now", false)
}

func assertMenuItem(t *testing.T, root MenuItem, id int32, wantLabel string, wantEnabled bool) {
	t.Helper()
	for _, v := range root.Children {
		item, ok := v.Value().(MenuItem)
		if !ok || item.ID != id {
			continue
		}
		gotLabel, _ := item.Properties["label"].Value().(string)
		gotEnabled, _ := item.Properties["enabled"].Value().(bool)
		if gotLabel != wantLabel {
			t.Errorf("menu id %d label = %q, want %q", id, gotLabel, wantLabel)
		}
		if gotEnabled != wantEnabled {
			t.Errorf("menu id %d enabled = %v, want %v", id, gotEnabled, wantEnabled)
		}
		_ = dbus.Signature{}
		return
	}
	t.Fatalf("menu id %d not found", id)
}
