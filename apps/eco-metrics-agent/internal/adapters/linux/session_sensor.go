package linux

import (
	"context"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/godbus/dbus/v5"
	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	logindSessionIface = "org.freedesktop.login1.Session"
	logindListMethod   = "org.freedesktop.login1.Manager.ListSessions"
)

type logindSessionInfo struct {
	ID            string
	User          string
	Type          string
	Active        bool
	LockedHint    bool
	IdleHint      bool
	IdleSinceHint uint64 // microseconds since Unix epoch (CLOCK_REALTIME)
}

type logindSessionClient interface {
	ListSessions(ctx context.Context) ([]logindSessionInfo, error)
}

// SessionSensor queries systemd-logind over the system D-Bus (godbus/dbus/v5) for the active
// graphical user, lock state, and idle hint.
//
// Note on minimal WMs / Wayland compositors (e.g., i3, Sway, Hyprland): systemd-logind's
// IdleHint and IdleSinceHint only update when the compositor or an idle daemon publishes
// idle state to logind. When D-Bus/logind is unavailable, Sample degrades gracefully to the
// USER environment variable with IsAFK=false and SensorStatusUnavailable.
//
// It is not safe for concurrent use; Collector owns it in a single goroutine (ADR-05).
type SessionSensor struct {
	client logindSessionClient
}

// NewSessionSensor creates a SessionSensor backed by systemd-logind over system D-Bus.
func NewSessionSensor() *SessionSensor {
	return &SessionSensor{
		client: &dbusLogindClient{},
	}
}

func newSessionSensorWithClient(client logindSessionClient) *SessionSensor {
	return &SessionSensor{client: client}
}

// Sample returns the active graphical username, AFK state, and sensor health.
func (s *SessionSensor) Sample(ctx context.Context, now time.Time, afkThresholdSec int) (user string, isAFK bool, health domain.SensorHealth) {
	sessions, err := s.client.ListSessions(ctx)
	if err != nil {
		return fallbackUser(), false, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: fmt.Sprintf("systemd-logind unavailable: %v", err),
		}
	}

	selected, ok := selectActiveSession(sessions)
	if !ok {
		return fallbackUser(), false, domain.SensorHealth{
			Status: domain.SensorStatusDegraded,
			Reason: "no active graphical session found in systemd-logind",
		}
	}

	user = strings.TrimSpace(selected.User)
	if user == "" {
		user = fallbackUser()
	}

	isAFK = evaluateAFK(selected, now, afkThresholdSec)
	return user, isAFK, domain.SensorHealth{Status: domain.SensorStatusOK}
}

func selectActiveSession(sessions []logindSessionInfo) (logindSessionInfo, bool) {
	var (
		bestGraphical *logindSessionInfo
		bestFallback  *logindSessionInfo
	)
	for i := range sessions {
		sess := &sessions[i]
		if !sess.Active {
			continue
		}
		typ := strings.ToLower(strings.TrimSpace(sess.Type))
		if typ == "x11" || typ == "wayland" {
			if bestGraphical == nil {
				bestGraphical = sess
			}
			continue
		}
		if bestFallback == nil && strings.TrimSpace(sess.User) != "" && sess.User != "root" {
			bestFallback = sess
		}
	}
	if bestGraphical != nil {
		return *bestGraphical, true
	}
	if bestFallback != nil {
		return *bestFallback, true
	}
	return logindSessionInfo{}, false
}

func evaluateAFK(sess logindSessionInfo, now time.Time, afkThresholdSec int) bool {
	if sess.LockedHint {
		return true
	}
	if !sess.IdleHint {
		return false
	}
	if sess.IdleSinceHint == 0 {
		return true
	}
	if afkThresholdSec <= 0 {
		return true
	}
	idleMicros := now.UTC().UnixMicro() - int64(sess.IdleSinceHint)
	return idleMicros >= int64(afkThresholdSec)*1_000_000
}

func fallbackUser() string {
	if user := strings.TrimSpace(os.Getenv("USER")); user != "" {
		return user
	}
	return "unknown"
}

type dbusLogindClient struct {
	conn *dbus.Conn
}

func (c *dbusLogindClient) ListSessions(ctx context.Context) ([]logindSessionInfo, error) {
	conn, err := c.ensureConn()
	if err != nil {
		return nil, err
	}

	var rows [][]any
	obj := conn.Object("org.freedesktop.login1", logindPath)
	if err := obj.CallWithContext(ctx, logindListMethod, 0).Store(&rows); err != nil {
		c.resetConn()
		return nil, err
	}

	sessions := make([]logindSessionInfo, 0, len(rows))
	for _, row := range rows {
		if len(row) < 5 {
			continue
		}
		id, _ := row[0].(string)
		user, _ := row[2].(string)
		path, ok := row[4].(dbus.ObjectPath)
		if !ok || path == "" {
			continue
		}

		sessObj := conn.Object("org.freedesktop.login1", path)
		info := logindSessionInfo{
			ID:   id,
			User: user,
		}
		if v, err := sessObj.GetProperty(logindSessionIface + ".Type"); err == nil {
			info.Type, _ = v.Value().(string)
		}
		if v, err := sessObj.GetProperty(logindSessionIface + ".Active"); err == nil {
			info.Active, _ = v.Value().(bool)
		}
		if v, err := sessObj.GetProperty(logindSessionIface + ".LockedHint"); err == nil {
			info.LockedHint, _ = v.Value().(bool)
		}
		if v, err := sessObj.GetProperty(logindSessionIface + ".IdleHint"); err == nil {
			info.IdleHint, _ = v.Value().(bool)
		}
		if v, err := sessObj.GetProperty(logindSessionIface + ".IdleSinceHint"); err == nil {
			info.IdleSinceHint, _ = v.Value().(uint64)
		}
		sessions = append(sessions, info)
	}
	return sessions, nil
}

func (c *dbusLogindClient) ensureConn() (*dbus.Conn, error) {
	if c.conn != nil && c.conn.Connected() {
		return c.conn, nil
	}
	conn, err := dbus.ConnectSystemBus()
	if err != nil {
		return nil, err
	}
	c.conn = conn
	return conn, nil
}

func (c *dbusLogindClient) resetConn() {
	if c.conn != nil {
		_ = c.conn.Close()
		c.conn = nil
	}
}
