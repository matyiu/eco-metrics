package linux

import (
	"context"
	"os/exec"
	"strconv"
	"strings"

	"github.com/godbus/dbus/v5"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	screenSaverService = "org.freedesktop.ScreenSaver"
	screenSaverPath    = dbus.ObjectPath("/org/freedesktop/ScreenSaver")
	screenSaverIface   = "org.freedesktop.ScreenSaver"

	mutterIdleService = "org.gnome.Mutter.IdleMonitor"
	mutterIdlePath    = dbus.ObjectPath("/org/gnome/Mutter/IdleMonitor/Core")
	mutterIdleIface   = "org.gnome.Mutter.IdleMonitor"

	gnomeSessionService = "org.gnome.SessionManager"
	gnomeSessionPath    = dbus.ObjectPath("/org/gnome/SessionManager")
	gnomeSessionIface   = "org.gnome.SessionManager"

	gnomeInhibitIdleFlag uint32 = 8
)

type sessionIdleClient interface {
	ScreenSaverActive(ctx context.Context) (bool, error)
	ScreenSaverIdleMillis(ctx context.Context) (uint64, error)
	ScreenSaverInhibited(ctx context.Context) (bool, error)
	MutterIdleMillis(ctx context.Context) (uint64, error)
	GNOMEIdleInhibited(ctx context.Context) (bool, error)
}

// UserIdleProbe queries user-session idle time, screensaver activation, and idle inhibitors
// across Linux desktops (GNOME Wayland/X11, KDE Plasma, XFCE, Cinnamon, LXQt, and minimal X11 WMs).
// Pure Go (zero CGO), intended to run inside the unprivileged user-session tray process.
type UserIdleProbe struct {
	dbusClient sessionIdleClient
	xprintidle func(ctx context.Context) (uint64, error)
}

// NewUserIdleProbe constructs a UserIdleProbe backed by the session D-Bus and optional xprintidle.
func NewUserIdleProbe() *UserIdleProbe {
	return &UserIdleProbe{
		dbusClient: &dbusSessionIdleClient{},
		xprintidle: runXPrintIdle,
	}
}

func newUserIdleProbeWithClients(dbusClient sessionIdleClient, xprintidle func(context.Context) (uint64, error)) *UserIdleProbe {
	return &UserIdleProbe{
		dbusClient: dbusClient,
		xprintidle: xprintidle,
	}
}

// Sample probes the best available idle source and returns (report, true) when at least one
// signal succeeded. Returns (zero, false) when running in a minimal session with no idle API.
func (p *UserIdleProbe) Sample(ctx context.Context) (domain.SessionActivityReport, bool) {
	var (
		report domain.SessionActivityReport
		gotAny bool
	)

	if p.dbusClient != nil {
		if active, err := p.dbusClient.ScreenSaverActive(ctx); err == nil {
			report.ScreensaverActive = active
			gotAny = true
			if report.Source == "" {
				report.Source = "freedesktop_screensaver"
			}
		}

		// Idle inhibition (video players, presentations blocking screen sleep).
		if inhibited, err := p.dbusClient.GNOMEIdleInhibited(ctx); err == nil && inhibited {
			report.Inhibited = true
			gotAny = true
		} else if inhibited, err := p.dbusClient.ScreenSaverInhibited(ctx); err == nil && inhibited {
			report.Inhibited = true
			gotAny = true
		}

		// Idle duration priority: Mutter (GNOME Wayland/X11) -> freedesktop ScreenSaver (KDE/XFCE/etc.).
		if ms, err := p.dbusClient.MutterIdleMillis(ctx); err == nil {
			report.IdleSeconds = ms / 1000
			report.Source = "gnome_mutter_idle"
			return report, true
		}
		if ms, err := p.dbusClient.ScreenSaverIdleMillis(ctx); err == nil {
			report.IdleSeconds = ms / 1000
			report.Source = "freedesktop_screensaver"
			return report, true
		}
	}

	// Fallback for minimal X11 WMs (i3, bspwm, dwm, openbox) when xprintidle is installed.
	if p.xprintidle != nil {
		if ms, err := p.xprintidle(ctx); err == nil {
			report.IdleSeconds = ms / 1000
			report.Source = "xprintidle"
			return report, true
		}
	}

	return report, gotAny
}

func runXPrintIdle(ctx context.Context) (uint64, error) {
	bin, err := exec.LookPath("xprintidle")
	if err != nil {
		return 0, err
	}
	out, err := exec.CommandContext(ctx, bin).Output()
	if err != nil {
		return 0, err
	}
	return strconv.ParseUint(strings.TrimSpace(string(out)), 10, 64)
}

type dbusSessionIdleClient struct {
	conn *dbus.Conn
}

func (c *dbusSessionIdleClient) ensureConn() (*dbus.Conn, error) {
	if c.conn != nil && c.conn.Connected() {
		return c.conn, nil
	}
	conn, err := dbus.ConnectSessionBus()
	if err != nil {
		return nil, err
	}
	c.conn = conn
	return conn, nil
}

func (c *dbusSessionIdleClient) ScreenSaverActive(ctx context.Context) (bool, error) {
	conn, err := c.ensureConn()
	if err != nil {
		return false, err
	}
	var active bool
	err = conn.Object(screenSaverService, screenSaverPath).CallWithContext(ctx, screenSaverIface+".GetActive", 0).Store(&active)
	return active, err
}

func (c *dbusSessionIdleClient) ScreenSaverIdleMillis(ctx context.Context) (uint64, error) {
	conn, err := c.ensureConn()
	if err != nil {
		return 0, err
	}
	var ms uint32
	if err := conn.Object(screenSaverService, screenSaverPath).CallWithContext(ctx, screenSaverIface+".GetSessionIdleTime", 0).Store(&ms); err != nil {
		var ms64 uint64
		if err64 := conn.Object(screenSaverService, screenSaverPath).CallWithContext(ctx, screenSaverIface+".GetSessionIdleTime", 0).Store(&ms64); err64 != nil {
			return 0, err
		}
		return ms64, nil
	}
	return uint64(ms), nil
}

func (c *dbusSessionIdleClient) ScreenSaverInhibited(ctx context.Context) (bool, error) {
	conn, err := c.ensureConn()
	if err != nil {
		return false, err
	}
	var inhibited bool
	err = conn.Object(screenSaverService, screenSaverPath).CallWithContext(ctx, screenSaverIface+".HasInhibit", 0).Store(&inhibited)
	return inhibited, err
}

func (c *dbusSessionIdleClient) MutterIdleMillis(ctx context.Context) (uint64, error) {
	conn, err := c.ensureConn()
	if err != nil {
		return 0, err
	}
	var ms uint64
	err = conn.Object(mutterIdleService, mutterIdlePath).CallWithContext(ctx, mutterIdleIface+".GetIdletime", 0).Store(&ms)
	return ms, err
}

func (c *dbusSessionIdleClient) GNOMEIdleInhibited(ctx context.Context) (bool, error) {
	conn, err := c.ensureConn()
	if err != nil {
		return false, err
	}
	var inhibited bool
	err = conn.Object(gnomeSessionService, gnomeSessionPath).CallWithContext(ctx, gnomeSessionIface+".IsInhibited", 0, gnomeInhibitIdleFlag).Store(&inhibited)
	return inhibited, err
}
