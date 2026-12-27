package ipc

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

type fakeService struct {
	mu       sync.Mutex
	cfg      domain.AgentConfig
	state    domain.AgentLifecycleState
	synced   int
	stopped  bool
	activity *domain.SessionActivityReport
}

func (f *fakeService) ReportSessionActivity(report domain.SessionActivityReport) {
	f.mu.Lock()
	defer f.mu.Unlock()
	cp := report
	f.activity = &cp
}

func (f *fakeService) Status() domain.AgentStatus {
	f.mu.Lock()
	defer f.mu.Unlock()
	last := "2026-12-25T10:00:00Z"
	return domain.AgentStatus{
		State:         f.state,
		PrivilegeMode: domain.PrivilegeUnprivilegedFallback,
		SensorHealth: map[string]domain.SensorHealth{
			"CPU_RAPL": {Status: domain.SensorStatusOK},
		},
		PendingCount: 2,
		LastSyncTime: &last,
	}
}

func (f *fakeService) PatchConfig(patch domain.ConfigPatch) (domain.AgentConfig, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	next, err := patch.ApplyTo(f.cfg)
	if err != nil {
		return domain.AgentConfig{}, err
	}
	f.cfg = next
	return next, nil
}

func (f *fakeService) TriggerSync() bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.synced++
	return true
}

func (f *fakeService) SetPaused(paused bool) (domain.AgentLifecycleState, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if paused {
		f.state = domain.StatePaused
	} else {
		f.state = domain.StateRunning
	}
	return f.state, nil
}

func (f *fakeService) RequestStop() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.stopped = true
	f.state = domain.StateStopping
}

func startTestServer(t *testing.T, svc Service) (string, *Server) {
	t.Helper()
	sock := filepath.Join(t.TempDir(), "agent.sock")
	srv := NewServer(sock, domain.PrivilegeUnprivilegedFallback, svc, nil)
	if err := srv.Listen(); err != nil {
		t.Fatalf("Listen: %v", err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = srv.Serve()
	}()
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Close(ctx)
		<-done
	})
	return sock, srv
}

func TestIPCServerAndClient_AllEndpointsRoundTrip(t *testing.T) {
	svc := &fakeService{
		cfg:   domain.DefaultAgentConfig(),
		state: domain.StateRunning,
	}
	sock, _ := startTestServer(t, svc)

	info, err := os.Stat(sock)
	if err != nil {
		t.Fatalf("stat socket: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("socket perm = %o, want 0600", perm)
	}

	client := NewClient(sock, 2*time.Second)
	ctx := context.Background()

	// GET /v1/status
	st, err := client.Status(ctx)
	if err != nil {
		t.Fatalf("Status: %v", err)
	}
	if st.State != domain.StateRunning || st.PendingCount != 2 {
		t.Fatalf("unexpected status: %+v", st)
	}

	// PATCH /v1/config (valid partial)
	newSec := 120
	patchResp, err := client.PatchConfig(ctx, domain.ConfigPatch{AFKThresholdSec: &newSec})
	if err != nil {
		t.Fatalf("PatchConfig valid: %v", err)
	}
	if !patchResp.Applied || patchResp.Config.AFKThresholdSec != 120 {
		t.Fatalf("unexpected patch response: %+v", patchResp)
	}

	// PATCH /v1/config (invalid -> 422 with field errors, config untouched)
	badURL := "not-a-url"
	_, err = client.PatchConfig(ctx, domain.ConfigPatch{GatewayURL: &badURL})
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("expected *APIError, got %T (%v)", err, err)
	}
	if apiErr.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("status = %d, want 422", apiErr.StatusCode)
	}
	if apiErr.Errors["gatewayUrl"] == "" {
		t.Fatalf("expected gatewayUrl error in %+v", apiErr.Errors)
	}
	if svc.cfg.GatewayURL != "http://localhost:3001" {
		t.Fatalf("active config was mutated on 422: %+v", svc.cfg)
	}

	// POST /v1/sync
	syncResp, err := client.TriggerSync(ctx)
	if err != nil || !syncResp.Triggered {
		t.Fatalf("TriggerSync: %+v, err=%v", syncResp, err)
	}

	// POST /v1/pause
	pauseResp, err := client.SetPaused(ctx, true)
	if err != nil || pauseResp.State != domain.StatePaused {
		t.Fatalf("SetPaused(true): %+v, err=%v", pauseResp, err)
	}
	resumeResp, err := client.SetPaused(ctx, false)
	if err != nil || resumeResp.State != domain.StateRunning {
		t.Fatalf("SetPaused(false): %+v, err=%v", resumeResp, err)
	}

	// POST /v1/stop
	stopResp, err := client.Stop(ctx)
	if err != nil || !stopResp.Stopping {
		t.Fatalf("Stop: %+v, err=%v", stopResp, err)
	}
}

func TestIPCServer_BadMethodAndMalformedJSON(t *testing.T) {
	svc := &fakeService{cfg: domain.DefaultAgentConfig(), state: domain.StateRunning}
	sock, _ := startTestServer(t, svc)

	hc := &http.Client{
		Transport: &http.Transport{
			DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
				return (&net.Dialer{}).DialContext(ctx, "unix", sock)
			},
		},
	}

	resp, err := hc.Post(udsBaseURL+"/v1/status", "application/json", nil)
	if err != nil {
		t.Fatalf("POST /v1/status: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("POST /v1/status status = %d, want 405", resp.StatusCode)
	}

	req, _ := http.NewRequest(http.MethodPatch, udsBaseURL+"/v1/config", strings.NewReader(`{"unknown": 1}`))
	resp2, err := hc.Do(req)
	if err != nil {
		t.Fatalf("PATCH bad json: %v", err)
	}
	_ = resp2.Body.Close()
	if resp2.StatusCode != http.StatusBadRequest {
		t.Fatalf("PATCH unknown field status = %d, want 400", resp2.StatusCode)
	}
}

func TestIPCServer_StaleSocketRecoveryAndUnreachableClient(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "stale.sock")
	ln, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatalf("create stale socket: %v", err)
	}
	_ = ln.Close()
	// Ensure a stale socket file exists on disk.
	if _, err := os.Stat(sock); errors.Is(err, os.ErrNotExist) {
		f, _ := net.Listen("unix", sock)
		defer f.Close()
		t.Skip("OS auto-unlinked closed unix socket; stale recovery not needed here")
	}

	svc := &fakeService{cfg: domain.DefaultAgentConfig(), state: domain.StateRunning}
	srv := NewServer(sock, domain.PrivilegeUnprivilegedFallback, svc, nil)
	if err := srv.Listen(); err != nil {
		t.Fatalf("Listen over stale socket failed: %v", err)
	}
	_ = srv.Close(context.Background())

	// After close, client should receive ErrUnreachable.
	client := NewClient(sock, 500*time.Millisecond)
	_, err = client.Status(context.Background())
	if !errors.Is(err, ErrUnreachable) {
		t.Fatalf("expected ErrUnreachable, got %v", err)
	}
}

func TestIPCServerAndClient_ReportSessionActivity(t *testing.T) {
	svc := &fakeService{cfg: domain.DefaultAgentConfig(), state: domain.StateRunning}
	sock, _ := startTestServer(t, svc)
	client := NewClient(sock, 2*time.Second)

	resp, err := client.ReportSessionActivity(context.Background(), domain.SessionActivityReport{
		IdleSeconds:       312,
		ScreensaverActive: false,
		Inhibited:         false,
		Source:            "x11_screensaver",
	})
	if err != nil {
		t.Fatalf("ReportSessionActivity: %v", err)
	}
	if !resp.Accepted {
		t.Fatalf("expected Accepted=true")
	}
	svc.mu.Lock()
	got := svc.activity
	svc.mu.Unlock()
	if got == nil || got.IdleSeconds != 312 || got.Source != "x11_screensaver" {
		t.Fatalf("unexpected stored activity: %+v", got)
	}
}
