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

func TestMenuObject_GroupPropertiesAndVisibleChildren(t *testing.T) {
	tr := &SNITray{state: TrayStateRunning, revision: 1}
	menu := &menuObject{tray: tr}

	_, layout, dbusErr := menu.GetLayout(0, -1, nil)
	if dbusErr != nil {
		t.Fatalf("GetLayout: %v", dbusErr)
	}
	for _, v := range layout.Children {
		item := v.Value().(MenuItem)
		if item.Children == nil {
			t.Errorf("menu id %d has nil Children; dbusmenu hosts expect non-nil slice", item.ID)
		}
		if vis, ok := item.Properties["visible"].Value().(bool); !ok || !vis {
			t.Errorf("menu id %d missing visible=true", item.ID)
		}
	}

	props, dbusErr := menu.GetGroupProperties([]int32{menuIDInspect, menuIDSync}, []string{"label", "enabled"})
	if dbusErr != nil {
		t.Fatalf("GetGroupProperties: %v", dbusErr)
	}
	if len(props) != 2 {
		t.Fatalf("expected 2 group property entries, got %d", len(props))
	}

	val, dbusErr := menu.GetProperty(menuIDInspect, "label")
	if dbusErr != nil || val.Value().(string) != "Inspect Status" {
		t.Fatalf("GetProperty(menuIDInspect, label) = %v, err=%v", val, dbusErr)
	}

	needUpdate, dbusErr := menu.AboutToShow(0)
	if dbusErr != nil || needUpdate {
		t.Fatalf("AboutToShow(0) = %v, err=%v (want false, nil)", needUpdate, dbusErr)
	}
}

func TestShouldReregisterWatcher(t *testing.T) {
	tests := []struct {
		name string
		sig  *dbus.Signal
		want bool
	}{
		{"nil signal", nil, false},
		{"wrong member", &dbus.Signal{Name: "org.freedesktop.DBus.NameAcquired", Body: []any{watcherService, "", ":1.9"}}, false},
		{"short body", &dbus.Signal{Name: "org.freedesktop.DBus.NameOwnerChanged", Body: []any{watcherService, ""}}, false},
		{"other service", &dbus.Signal{Name: "org.freedesktop.DBus.NameOwnerChanged", Body: []any{"org.example.Other", "", ":1.9"}}, false},
		{"watcher disappeared", &dbus.Signal{Name: "org.freedesktop.DBus.NameOwnerChanged", Body: []any{watcherService, ":1.8", ""}}, false},
		{"watcher appeared", &dbus.Signal{Name: "org.freedesktop.DBus.NameOwnerChanged", Body: []any{watcherService, "", ":1.9"}}, true},
		{"watcher restarted", &dbus.Signal{Name: "org.freedesktop.DBus.NameOwnerChanged", Body: []any{watcherService, ":1.8", ":1.12"}}, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := shouldReregisterWatcher(tc.sig); got != tc.want {
				t.Fatalf("shouldReregisterWatcher() = %v, want %v", got, tc.want)
			}
		})
	}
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
