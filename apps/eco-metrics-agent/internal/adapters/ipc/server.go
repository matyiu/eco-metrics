package ipc

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	maxJSONBodyBytes = 1 << 20 // 1 MiB safety cap for local IPC payloads
	ecometricsGroup  = "ecometrics"
)

// Service defines the application operations exposed over local HTTP/UDS IPC.
type Service interface {
	Status() domain.AgentStatus
	PatchConfig(patch domain.ConfigPatch) (domain.AgentConfig, error)
	TriggerSync() bool
	SetPaused(paused bool) (domain.AgentLifecycleState, error)
	RequestStop()
	ReportSessionActivity(report domain.SessionActivityReport)
}

// Server serves the five v1 IPC endpoints over a Unix Domain Socket.
type Server struct {
	socketPath    string
	privilegeMode domain.PrivilegeMode
	service       Service
	logger        *slog.Logger
	httpServer    *http.Server

	mu       sync.Mutex
	listener net.Listener
	closed   bool
}

// NewServer constructs an IPC Server bound to socketPath.
func NewServer(socketPath string, privilegeMode domain.PrivilegeMode, service Service, logger *slog.Logger) *Server {
	if logger == nil {
		logger = slog.Default()
	}
	s := &Server{
		socketPath:    socketPath,
		privilegeMode: privilegeMode,
		service:       service,
		logger:        logger,
	}
	s.httpServer = &http.Server{
		Handler:           s.routes(),
		ReadHeaderTimeout: 5 * time.Second,
	}
	return s
}

// SocketPath returns the Unix Domain Socket path managed by this server.
func (s *Server) SocketPath() string {
	return s.socketPath
}

// Listen prepares the socket directory, cleans up stale sockets, binds the UDS,
// and applies FHS/XDG permissions per ADR-09.
func (s *Server) Listen() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.listener != nil {
		return nil
	}

	dirPerm := os.FileMode(0o700)
	sockPerm := os.FileMode(0o600)
	if s.privilegeMode == domain.PrivilegeRoot {
		dirPerm = 0o750
		sockPerm = 0o660
	}

	dir := filepath.Dir(s.socketPath)
	if err := os.MkdirAll(dir, dirPerm); err != nil {
		return fmt.Errorf("create ipc socket dir %q: %w", dir, err)
	}

	if err := s.prepareSocketPath(); err != nil {
		return err
	}

	ln, err := net.Listen("unix", s.socketPath)
	if err != nil {
		return fmt.Errorf("listen on unix socket %q: %w", s.socketPath, err)
	}

	if err := os.Chmod(s.socketPath, sockPerm); err != nil {
		_ = ln.Close()
		_ = os.Remove(s.socketPath)
		return fmt.Errorf("chmod ipc socket %q: %w", s.socketPath, err)
	}

	if s.privilegeMode == domain.PrivilegeRoot {
		s.tryChownRootGroup(dir, s.socketPath)
	}

	s.listener = ln
	s.closed = false
	return nil
}

// Serve accepts requests until Close is called. Call Listen first.
func (s *Server) Serve() error {
	s.mu.Lock()
	ln := s.listener
	s.mu.Unlock()
	if ln == nil {
		return errors.New("ipc server not listening")
	}

	err := s.httpServer.Serve(ln)
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}

// Close gracefully shuts down the HTTP server and removes the socket file.
func (s *Server) Close(ctx context.Context) error {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.closed = true
	ln := s.listener
	s.listener = nil
	s.mu.Unlock()

	err := s.httpServer.Shutdown(ctx)
	if ln != nil {
		_ = ln.Close()
	}
	if rmErr := os.Remove(s.socketPath); rmErr != nil && !errors.Is(rmErr, os.ErrNotExist) && err == nil {
		err = rmErr
	}
	return err
}

func (s *Server) prepareSocketPath() error {
	info, err := os.Stat(s.socketPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("stat ipc socket %q: %w", s.socketPath, err)
	}
	if info.Mode()&os.ModeSocket == 0 {
		return fmt.Errorf("ipc path %q exists and is not a unix socket", s.socketPath)
	}

	conn, dialErr := net.DialTimeout("unix", s.socketPath, 300*time.Millisecond)
	if dialErr == nil {
		_ = conn.Close()
		return fmt.Errorf("ipc socket %q is already in use by a live process", s.socketPath)
	}

	if err := os.Remove(s.socketPath); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("remove stale ipc socket %q: %w", s.socketPath, err)
	}
	s.logger.Debug("removed stale ipc socket", "path", s.socketPath)
	return nil
}

func (s *Server) tryChownRootGroup(dir, sock string) {
	grp, err := user.LookupGroup(ecometricsGroup)
	if err != nil {
		s.logger.Warn("group not found; leaving ipc socket group unchanged", "group", ecometricsGroup, "error", err)
		return
	}
	gid, err := strconv.Atoi(grp.Gid)
	if err != nil {
		return
	}
	if err := os.Chown(dir, 0, gid); err != nil {
		s.logger.Warn("could not chown ipc directory", "dir", dir, "group", ecometricsGroup, "error", err)
	}
	if err := os.Chown(sock, 0, gid); err != nil {
		s.logger.Warn("could not chown ipc socket", "socket", sock, "group", ecometricsGroup, "error", err)
	}
}

func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/status", s.handleStatus)
	mux.HandleFunc("PATCH /v1/config", s.handlePatchConfig)
	mux.HandleFunc("POST /v1/sync", s.handleSync)
	mux.HandleFunc("POST /v1/pause", s.handlePause)
	mux.HandleFunc("POST /v1/stop", s.handleStop)
	mux.HandleFunc("POST /v1/session/activity", s.handleSessionActivity)
	return mux
}

func (s *Server) handleStatus(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.service.Status())
}

func (s *Server) handlePatchConfig(w http.ResponseWriter, r *http.Request) {
	var patch domain.ConfigPatch
	if err := decodeStrictJSON(w, r, &patch); err != nil {
		writeJSON(w, http.StatusBadRequest, domain.ErrorResponse{Error: err.Error()})
		return
	}

	cfg, err := s.service.PatchConfig(patch)
	if err != nil {
		var vErrs domain.ValidationErrors
		if errors.As(err, &vErrs) {
			writeJSON(w, http.StatusUnprocessableEntity, domain.ValidationErrorResponse{Errors: vErrs})
			return
		}
		s.logger.Error("patch config failed", "error", err)
		writeJSON(w, http.StatusInternalServerError, domain.ErrorResponse{Error: err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, domain.ConfigPatchResponse{
		Applied: true,
		Config:  cfg,
	})
}

func (s *Server) handleSync(w http.ResponseWriter, _ *http.Request) {
	triggered := s.service.TriggerSync()
	writeJSON(w, http.StatusAccepted, domain.SyncResponse{Triggered: triggered})
}

func (s *Server) handlePause(w http.ResponseWriter, r *http.Request) {
	var req domain.PauseRequest
	if err := decodeStrictJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, domain.ErrorResponse{Error: err.Error()})
		return
	}
	if req.Paused == nil {
		writeJSON(w, http.StatusBadRequest, domain.ErrorResponse{Error: "field 'paused' (boolean) is required"})
		return
	}

	state, err := s.service.SetPaused(*req.Paused)
	if err != nil {
		writeJSON(w, http.StatusConflict, domain.ErrorResponse{Error: err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, domain.PauseResponse{State: state})
}

func (s *Server) handleStop(w http.ResponseWriter, _ *http.Request) {
	s.service.RequestStop()
	writeJSON(w, http.StatusAccepted, domain.StopResponse{Stopping: true})
}

func (s *Server) handleSessionActivity(w http.ResponseWriter, r *http.Request) {
	var report domain.SessionActivityReport
	if err := decodeStrictJSON(w, r, &report); err != nil {
		writeJSON(w, http.StatusBadRequest, domain.ErrorResponse{Error: err.Error()})
		return
	}
	s.service.ReportSessionActivity(report)
	writeJSON(w, http.StatusAccepted, domain.SessionActivityResponse{Accepted: true})
}

func decodeStrictJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxJSONBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return fmt.Errorf("invalid JSON body: %w", err)
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("invalid JSON body: unexpected trailing data")
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
