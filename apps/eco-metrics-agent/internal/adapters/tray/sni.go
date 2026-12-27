package tray

import (
	"errors"
	"fmt"
	"log/slog"
	"sync"

	"github.com/godbus/dbus/v5"
	"github.com/godbus/dbus/v5/introspect"
	"github.com/godbus/dbus/v5/prop"
)

// ErrAlreadyRunning is returned by NewSNITray when another instance already owns
// the well-known session D-Bus name.
var ErrAlreadyRunning = errors.New("ecometrics tray is already running")

const (
	trayBusName = "org.ecometrics.Tray"

	sniObjectPath  dbus.ObjectPath = "/StatusNotifierItem"
	menuObjectPath dbus.ObjectPath = "/MenuBar"

	sniInterface     = "org.kde.StatusNotifierItem"
	menuInterface    = "com.canonical.dbusmenu"
	watcherService   = "org.kde.StatusNotifierWatcher"
	watcherPath      = dbus.ObjectPath("/StatusNotifierWatcher")
	watcherInterface = "org.kde.StatusNotifierWatcher"

	menuIDStatus   int32 = 1
	menuIDSep1     int32 = 2
	menuIDInspect  int32 = 3
	menuIDSettings int32 = 4
	menuIDSep2     int32 = 5
	menuIDSync     int32 = 6
	menuIDPause    int32 = 7
	menuIDStop     int32 = 8
	menuIDSep3     int32 = 9
	menuIDQuit     int32 = 10
)

// TrayState represents the simplified agent status displayed by the tray icon.
type TrayState string

const (
	TrayStateRunning       TrayState = "RUNNING"
	TrayStatePaused        TrayState = "PAUSED"
	TrayStateSuspended     TrayState = "SUSPENDED"
	TrayStateUnreachable   TrayState = "UNREACHABLE"
	TrayStateSetupRequired TrayState = "SETUP_REQUIRED"
)

// ToolTip matches the D-Bus signature (sa(iiay)ss) for StatusNotifierItem.ToolTip.
type ToolTip struct {
	IconName string
	IconData []IconPixmap
	Title    string
	Body     string
}

// MenuItem matches com.canonical.dbusmenu GetLayout child signature (ia{sv}av).
type MenuItem struct {
	ID         int32
	Properties map[string]dbus.Variant
	Children   []dbus.Variant
}

// Callbacks connects tray menu actions to the caller (ipc.Client / UI launcher).
type Callbacks struct {
	OnInspectStatus func()
	OnOpenSettings  func()
	OnSyncNow       func()
	OnTogglePause   func(pause bool)
	OnStopAgent     func()
	OnQuit          func()
}

// SNITray exports a pure-Go StatusNotifierItem + DBusMenu over the session bus.
type SNITray struct {
	conn      *dbus.Conn
	props     *prop.Properties
	menuProps *prop.Properties
	callbacks Callbacks
	logger    *slog.Logger

	mu       sync.RWMutex
	state    TrayState
	detail   string
	revision uint32

	stopWatch chan struct{}
	closeOnce sync.Once
	wg        sync.WaitGroup
}

// NewSNITray connects to the session D-Bus and registers the SNI item and menu.
func NewSNITray(callbacks Callbacks, logger *slog.Logger) (*SNITray, error) {
	if logger == nil {
		logger = slog.Default()
	}
	conn, err := dbus.ConnectSessionBus()
	if err != nil {
		return nil, fmt.Errorf("connect session dbus: %w", err)
	}

	reply, err := conn.RequestName(trayBusName, dbus.NameFlagDoNotQueue)
	if err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("request dbus name %s: %w", trayBusName, err)
	}
	if reply != dbus.RequestNameReplyPrimaryOwner {
		_ = conn.Close()
		return nil, ErrAlreadyRunning
	}

	t := &SNITray{
		conn:      conn,
		callbacks: callbacks,
		logger:    logger,
		state:     TrayStateUnreachable,
		detail:    "Checking agent status...",
		revision:  1,
		stopWatch: make(chan struct{}),
	}

	if err := t.exportObjects(); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if err := t.registerWithWatcher(); err != nil {
		t.logger.Warn("StatusNotifierWatcher registration failed (will retry when watcher appears)", "error", err)
	}
	t.startWatcherMonitor()
	return t, nil
}

// Close closes the underlying D-Bus connection and stops watcher monitoring.
func (t *SNITray) Close() error {
	var err error
	t.closeOnce.Do(func() {
		if t.stopWatch != nil {
			close(t.stopWatch)
		}
		t.wg.Wait()
		if t.conn != nil {
			err = t.conn.Close()
		}
	})
	return err
}

func (t *SNITray) startWatcherMonitor() {
	if err := t.conn.AddMatchSignal(
		dbus.WithMatchObjectPath("/org/freedesktop/DBus"),
		dbus.WithMatchInterface("org.freedesktop.DBus"),
		dbus.WithMatchMember("NameOwnerChanged"),
		dbus.WithMatchArg(0, watcherService),
	); err != nil {
		t.logger.Warn("failed to subscribe to StatusNotifierWatcher changes", "error", err)
		return
	}

	sigCh := make(chan *dbus.Signal, 8)
	t.conn.Signal(sigCh)

	t.wg.Add(1)
	go func() {
		defer t.wg.Done()
		defer t.conn.RemoveSignal(sigCh)
		for {
			select {
			case <-t.stopWatch:
				return
			case sig, ok := <-sigCh:
				if !ok {
					return
				}
				if shouldReregisterWatcher(sig) {
					if err := t.registerWithWatcher(); err != nil {
						t.logger.Warn("StatusNotifierWatcher re-registration failed", "error", err)
					} else {
						t.logger.Info("re-registered tray icon with StatusNotifierWatcher")
					}
				}
			}
		}
	}()
}

// shouldReregisterWatcher reports whether a D-Bus NameOwnerChanged signal
// indicates org.kde.StatusNotifierWatcher acquired a new owner.
func shouldReregisterWatcher(sig *dbus.Signal) bool {
	if sig == nil || sig.Name != "org.freedesktop.DBus.NameOwnerChanged" || len(sig.Body) < 3 {
		return false
	}
	name, ok1 := sig.Body[0].(string)
	newOwner, ok2 := sig.Body[2].(string)
	return ok1 && ok2 && name == watcherService && newOwner != ""
}

// UpdateState updates the tray icon, tooltip, and DBusMenu labels when state changes.
func (t *SNITray) UpdateState(state TrayState, detail string) {
	t.mu.Lock()
	changed := t.state != state || t.detail != detail
	t.state = state
	t.detail = detail
	if changed {
		t.revision++
	}
	rev := t.revision
	t.mu.Unlock()

	if !changed {
		return
	}

	if t.props != nil {
		t.props.SetMust(sniInterface, "IconPixmap", iconForState(state))
		t.props.SetMust(sniInterface, "ToolTip", buildToolTip(state, detail))
	}
	if t.conn != nil {
		_ = t.conn.Emit(sniObjectPath, sniInterface+".NewIcon")
		_ = t.conn.Emit(sniObjectPath, sniInterface+".NewToolTip")
		_ = t.conn.Emit(menuObjectPath, menuInterface+".LayoutUpdated", rev, int32(0))
	}
}

func (t *SNITray) exportObjects() error {
	if err := t.conn.Export(&sniObject{tray: t}, sniObjectPath, sniInterface); err != nil {
		return fmt.Errorf("export SNI object: %w", err)
	}
	if err := t.conn.Export(&menuObject{tray: t}, menuObjectPath, menuInterface); err != nil {
		return fmt.Errorf("export DBusMenu object: %w", err)
	}

	sniPropsSpec := map[string]map[string]*prop.Prop{
		sniInterface: {
			"Category":   {Value: "ApplicationStatus", Writable: false, Emit: prop.EmitConst},
			"Id":         {Value: "ecometrics-agent", Writable: false, Emit: prop.EmitConst},
			"Title":      {Value: "Eco-Metrics Agent", Writable: false, Emit: prop.EmitConst},
			"Status":     {Value: "Active", Writable: false, Emit: prop.EmitConst},
			"WindowId":   {Value: int32(0), Writable: false, Emit: prop.EmitConst},
			"IconName":   {Value: "", Writable: false, Emit: prop.EmitConst},
			"IconPixmap": {Value: iconForState(t.state), Writable: false, Emit: prop.EmitTrue},
			"ItemIsMenu": {Value: false, Writable: false, Emit: prop.EmitConst},
			"Menu":       {Value: menuObjectPath, Writable: false, Emit: prop.EmitConst},
			"ToolTip":    {Value: buildToolTip(t.state, t.detail), Writable: false, Emit: prop.EmitTrue},
		},
	}
	props, err := prop.Export(t.conn, sniObjectPath, sniPropsSpec)
	if err != nil {
		return fmt.Errorf("export SNI properties: %w", err)
	}
	t.props = props

	menuPropsSpec := map[string]map[string]*prop.Prop{
		menuInterface: {
			"Version":       {Value: uint32(3), Writable: false, Emit: prop.EmitConst},
			"TextDirection": {Value: "ltr", Writable: false, Emit: prop.EmitConst},
			"Status":        {Value: "normal", Writable: false, Emit: prop.EmitConst},
			"IconThemePath": {Value: []string{}, Writable: false, Emit: prop.EmitConst},
		},
	}
	menuProps, err := prop.Export(t.conn, menuObjectPath, menuPropsSpec)
	if err != nil {
		return fmt.Errorf("export DBusMenu properties: %w", err)
	}
	t.menuProps = menuProps

	sniIntro := introspect.NewIntrospectable(&introspect.Node{
		Name: string(sniObjectPath),
		Interfaces: []introspect.Interface{
			introspect.IntrospectData,
			prop.IntrospectData,
			{
				Name: sniInterface,
				Methods: []introspect.Method{
					{Name: "ContextMenu", Args: []introspect.Arg{{Name: "x", Type: "i", Direction: "in"}, {Name: "y", Type: "i", Direction: "in"}}},
					{Name: "Activate", Args: []introspect.Arg{{Name: "x", Type: "i", Direction: "in"}, {Name: "y", Type: "i", Direction: "in"}}},
					{Name: "SecondaryActivate", Args: []introspect.Arg{{Name: "x", Type: "i", Direction: "in"}, {Name: "y", Type: "i", Direction: "in"}}},
					{Name: "Scroll", Args: []introspect.Arg{{Name: "delta", Type: "i", Direction: "in"}, {Name: "orientation", Type: "s", Direction: "in"}}},
				},
				Properties: []introspect.Property{
					{Name: "Category", Type: "s", Access: "read"},
					{Name: "Id", Type: "s", Access: "read"},
					{Name: "Title", Type: "s", Access: "read"},
					{Name: "Status", Type: "s", Access: "read"},
					{Name: "WindowId", Type: "i", Access: "read"},
					{Name: "IconName", Type: "s", Access: "read"},
					{Name: "IconPixmap", Type: "a(iiay)", Access: "read"},
					{Name: "ItemIsMenu", Type: "b", Access: "read"},
					{Name: "Menu", Type: "o", Access: "read"},
					{Name: "ToolTip", Type: "(sa(iiay)ss)", Access: "read"},
				},
				Signals: []introspect.Signal{
					{Name: "NewIcon"},
					{Name: "NewToolTip"},
					{Name: "NewStatus", Args: []introspect.Arg{{Name: "status", Type: "s"}}},
				},
			},
		},
	})
	if err := t.conn.Export(sniIntro, sniObjectPath, "org.freedesktop.DBus.Introspectable"); err != nil {
		return fmt.Errorf("export SNI introspection: %w", err)
	}

	menuIntro := introspect.NewIntrospectable(&introspect.Node{
		Name: string(menuObjectPath),
		Interfaces: []introspect.Interface{
			introspect.IntrospectData,
			prop.IntrospectData,
			{
				Name: menuInterface,
				Methods: []introspect.Method{
					{
						Name: "GetLayout",
						Args: []introspect.Arg{
							{Name: "parentId", Type: "i", Direction: "in"},
							{Name: "recursionDepth", Type: "i", Direction: "in"},
							{Name: "propertyNames", Type: "as", Direction: "in"},
							{Name: "revision", Type: "u", Direction: "out"},
							{Name: "layout", Type: "(ia{sv}av)", Direction: "out"},
						},
					},
					{
						Name: "GetGroupProperties",
						Args: []introspect.Arg{
							{Name: "ids", Type: "ai", Direction: "in"},
							{Name: "propertyNames", Type: "as", Direction: "in"},
							{Name: "properties", Type: "a(ia{sv})", Direction: "out"},
						},
					},
					{
						Name: "GetProperty",
						Args: []introspect.Arg{
							{Name: "id", Type: "i", Direction: "in"},
							{Name: "name", Type: "s", Direction: "in"},
							{Name: "value", Type: "v", Direction: "out"},
						},
					},
					{
						Name: "Event",
						Args: []introspect.Arg{
							{Name: "id", Type: "i", Direction: "in"},
							{Name: "eventId", Type: "s", Direction: "in"},
							{Name: "data", Type: "v", Direction: "in"},
							{Name: "timestamp", Type: "u", Direction: "in"},
						},
					},
					{
						Name: "AboutToShow",
						Args: []introspect.Arg{
							{Name: "id", Type: "i", Direction: "in"},
							{Name: "needUpdate", Type: "b", Direction: "out"},
						},
					},
				},
				Properties: []introspect.Property{
					{Name: "Version", Type: "u", Access: "read"},
					{Name: "TextDirection", Type: "s", Access: "read"},
					{Name: "Status", Type: "s", Access: "read"},
					{Name: "IconThemePath", Type: "as", Access: "read"},
				},
				Signals: []introspect.Signal{
					{
						Name: "LayoutUpdated",
						Args: []introspect.Arg{
							{Name: "revision", Type: "u"},
							{Name: "parent", Type: "i"},
						},
					},
				},
			},
		},
	})
	if err := t.conn.Export(menuIntro, menuObjectPath, "org.freedesktop.DBus.Introspectable"); err != nil {
		return fmt.Errorf("export DBusMenu introspection: %w", err)
	}
	return nil
}

func (t *SNITray) registerWithWatcher() error {
	names := t.conn.Names()
	if len(names) == 0 {
		return fmt.Errorf("no unique D-Bus name assigned")
	}
	obj := t.conn.Object(watcherService, watcherPath)
	return obj.Call(watcherInterface+".RegisterStatusNotifierItem", 0, names[0]).Err
}

func (t *SNITray) handleMenuClick(id int32) {
	t.mu.RLock()
	state := t.state
	t.mu.RUnlock()

	switch id {
	case menuIDInspect:
		if t.callbacks.OnInspectStatus != nil {
			go t.callbacks.OnInspectStatus()
		}
	case menuIDSettings:
		if t.callbacks.OnOpenSettings != nil {
			go t.callbacks.OnOpenSettings()
		}
	case menuIDSync:
		if t.callbacks.OnSyncNow != nil {
			go t.callbacks.OnSyncNow()
		}
	case menuIDPause:
		if t.callbacks.OnTogglePause != nil {
			pause := state != TrayStatePaused
			go t.callbacks.OnTogglePause(pause)
		}
	case menuIDStop:
		if t.callbacks.OnStopAgent != nil {
			go t.callbacks.OnStopAgent()
		}
	case menuIDQuit:
		if t.callbacks.OnQuit != nil {
			go t.callbacks.OnQuit()
		}
	}
}

func buildToolTip(state TrayState, detail string) ToolTip {
	title := "Eco-Metrics Agent — " + stateLabel(state)
	return ToolTip{
		Title: title,
		Body:  detail,
	}
}

func stateLabel(state TrayState) string {
	switch state {
	case TrayStateRunning:
		return "Running"
	case TrayStatePaused:
		return "Paused"
	case TrayStateSuspended:
		return "Suspended"
	case TrayStateSetupRequired:
		return "Setup Required"
	default:
		return "Stopped / Unreachable"
	}
}

func menuItemsForState(state TrayState) []MenuItem {
	reachable := state == TrayStateRunning || state == TrayStatePaused || state == TrayStateSuspended
	canPause := state == TrayStateRunning || state == TrayStatePaused
	pauseLabel := "Pause Sampling"
	if state == TrayStatePaused {
		pauseLabel = "Resume Sampling"
	}
	settingsLabel := "Settings"
	if state == TrayStateSetupRequired {
		settingsLabel = "Complete Initial Setup..."
	}

	return []MenuItem{
		{ID: menuIDStatus, Properties: map[string]dbus.Variant{
			"label":   dbus.MakeVariant("Status: " + stateLabel(state)),
			"enabled": dbus.MakeVariant(false),
			"visible": dbus.MakeVariant(true),
		}, Children: []dbus.Variant{}},
		separatorItem(menuIDSep1),
		{ID: menuIDInspect, Properties: map[string]dbus.Variant{
			"label":   dbus.MakeVariant("Inspect Status"),
			"enabled": dbus.MakeVariant(true),
			"visible": dbus.MakeVariant(true),
		}, Children: []dbus.Variant{}},
		{ID: menuIDSettings, Properties: map[string]dbus.Variant{
			"label":   dbus.MakeVariant(settingsLabel),
			"enabled": dbus.MakeVariant(true),
			"visible": dbus.MakeVariant(true),
		}, Children: []dbus.Variant{}},
		separatorItem(menuIDSep2),
		{ID: menuIDSync, Properties: map[string]dbus.Variant{
			"label":   dbus.MakeVariant("Sync Now"),
			"enabled": dbus.MakeVariant(reachable),
			"visible": dbus.MakeVariant(true),
		}, Children: []dbus.Variant{}},
		{ID: menuIDPause, Properties: map[string]dbus.Variant{
			"label":   dbus.MakeVariant(pauseLabel),
			"enabled": dbus.MakeVariant(canPause),
			"visible": dbus.MakeVariant(true),
		}, Children: []dbus.Variant{}},
		{ID: menuIDStop, Properties: map[string]dbus.Variant{
			"label":   dbus.MakeVariant("Stop Agent"),
			"enabled": dbus.MakeVariant(reachable),
			"visible": dbus.MakeVariant(true),
		}, Children: []dbus.Variant{}},
		separatorItem(menuIDSep3),
		{ID: menuIDQuit, Properties: map[string]dbus.Variant{
			"label":   dbus.MakeVariant("Quit Tray"),
			"enabled": dbus.MakeVariant(true),
			"visible": dbus.MakeVariant(true),
		}, Children: []dbus.Variant{}},
	}
}

func buildMenuLayout(state TrayState) MenuItem {
	children := menuItemsForState(state)
	variants := make([]dbus.Variant, 0, len(children))
	for _, ch := range children {
		variants = append(variants, dbus.MakeVariant(ch))
	}

	return MenuItem{
		ID:         0,
		Properties: map[string]dbus.Variant{"children-display": dbus.MakeVariant("submenu")},
		Children:   variants,
	}
}

func separatorItem(id int32) MenuItem {
	return MenuItem{
		ID: id,
		Properties: map[string]dbus.Variant{
			"type":    dbus.MakeVariant("separator"),
			"visible": dbus.MakeVariant(true),
		},
		Children: []dbus.Variant{},
	}
}

type sniObject struct {
	tray *SNITray
}

func (s *sniObject) ContextMenu(_, _ int32) *dbus.Error { return nil }

func (s *sniObject) Activate(_, _ int32) *dbus.Error {
	s.tray.mu.RLock()
	state := s.tray.state
	s.tray.mu.RUnlock()
	if state == TrayStateSetupRequired {
		s.tray.handleMenuClick(menuIDSettings)
	} else {
		s.tray.handleMenuClick(menuIDInspect)
	}
	return nil
}

func (s *sniObject) SecondaryActivate(_, _ int32) *dbus.Error {
	s.tray.handleMenuClick(menuIDSettings)
	return nil
}

func (s *sniObject) Scroll(_ int32, _ string) *dbus.Error { return nil }

type menuObject struct {
	tray *SNITray
}

func (m *menuObject) GetLayout(parentID, _ int32, _ []string) (uint32, MenuItem, *dbus.Error) {
	m.tray.mu.RLock()
	state := m.tray.state
	rev := m.tray.revision
	m.tray.mu.RUnlock()

	if parentID != 0 {
		for _, item := range menuItemsForState(state) {
			if item.ID == parentID {
				return rev, item, nil
			}
		}
		return rev, MenuItem{ID: parentID, Properties: map[string]dbus.Variant{}, Children: []dbus.Variant{}}, nil
	}
	return rev, buildMenuLayout(state), nil
}

func (m *menuObject) GetGroupProperties(ids []int32, propertyNames []string) ([]struct {
	ID    int32
	Props map[string]dbus.Variant
}, *dbus.Error) {
	m.tray.mu.RLock()
	state := m.tray.state
	m.tray.mu.RUnlock()

	wantAll := len(propertyNames) == 0
	wanted := make(map[string]bool, len(propertyNames))
	for _, name := range propertyNames {
		wanted[name] = true
	}

	byID := make(map[int32]map[string]dbus.Variant)
	byID[0] = map[string]dbus.Variant{"children-display": dbus.MakeVariant("submenu")}
	for _, item := range menuItemsForState(state) {
		byID[item.ID] = item.Properties
	}

	filterProps := func(src map[string]dbus.Variant) map[string]dbus.Variant {
		out := make(map[string]dbus.Variant, len(src))
		for k, v := range src {
			if wantAll || wanted[k] {
				out[k] = v
			}
		}
		return out
	}

	result := make([]struct {
		ID    int32
		Props map[string]dbus.Variant
	}, 0, len(ids))

	if len(ids) == 0 {
		for id, props := range byID {
			result = append(result, struct {
				ID    int32
				Props map[string]dbus.Variant
			}{ID: id, Props: filterProps(props)})
		}
		return result, nil
	}

	for _, id := range ids {
		if props, ok := byID[id]; ok {
			result = append(result, struct {
				ID    int32
				Props map[string]dbus.Variant
			}{ID: id, Props: filterProps(props)})
		}
	}
	return result, nil
}

func (m *menuObject) GetProperty(id int32, name string) (dbus.Variant, *dbus.Error) {
	m.tray.mu.RLock()
	state := m.tray.state
	m.tray.mu.RUnlock()

	if id == 0 && name == "children-display" {
		return dbus.MakeVariant("submenu"), nil
	}
	for _, item := range menuItemsForState(state) {
		if item.ID == id {
			if v, ok := item.Properties[name]; ok {
				return v, nil
			}
			break
		}
	}
	return dbus.MakeVariant(""), nil
}

func (m *menuObject) Event(id int32, eventID string, _ dbus.Variant, _ uint32) *dbus.Error {
	if eventID == "clicked" {
		m.tray.handleMenuClick(id)
	}
	return nil
}

func (m *menuObject) AboutToShow(_ int32) (bool, *dbus.Error) {
	return false, nil
}
