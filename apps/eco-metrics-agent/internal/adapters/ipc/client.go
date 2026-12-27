package ipc

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const udsBaseURL = "http://ecometrics.local"

// ErrUnreachable is returned when the IPC Unix Domain Socket cannot be reached.
var ErrUnreachable = errors.New("ipc server unreachable")

// APIError represents a non-2xx JSON response returned by the IPC server.
type APIError struct {
	StatusCode int
	Message    string
	Errors     map[string]string
}

func (e *APIError) Error() string {
	if e.Message != "" {
		return fmt.Sprintf("ipc error (%d): %s", e.StatusCode, e.Message)
	}
	return fmt.Sprintf("ipc error (%d)", e.StatusCode)
}

// Client calls AgentDaemon's HTTP-over-UDS IPC endpoints.
type Client struct {
	socketPath string
	httpClient *http.Client
}

// NewClient constructs a Client targeting socketPath with the given request timeout.
func NewClient(socketPath string, timeout time.Duration) *Client {
	if timeout <= 0 {
		timeout = 3 * time.Second
	}
	dialer := &net.Dialer{Timeout: timeout}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return dialer.DialContext(ctx, "unix", socketPath)
		},
	}
	return &Client{
		socketPath: socketPath,
		httpClient: &http.Client{
			Transport: transport,
			Timeout:   timeout,
		},
	}
}

// SocketPath returns the Unix Domain Socket path this client dials.
func (c *Client) SocketPath() string {
	return c.socketPath
}

// Status calls GET /v1/status.
func (c *Client) Status(ctx context.Context) (domain.AgentStatus, error) {
	var out domain.AgentStatus
	if err := c.doJSON(ctx, http.MethodGet, "/v1/status", nil, &out); err != nil {
		return domain.AgentStatus{}, err
	}
	return out, nil
}

// PatchConfig calls PATCH /v1/config with only the fields set in patch.
func (c *Client) PatchConfig(ctx context.Context, patch domain.ConfigPatch) (domain.ConfigPatchResponse, error) {
	body := make(map[string]any, 5)
	if patch.GatewayURL != nil {
		body["gatewayUrl"] = *patch.GatewayURL
	}
	if patch.ClientID != nil {
		body["clientId"] = *patch.ClientID
	}
	if patch.AFKThresholdSec != nil {
		body["afkThresholdSec"] = *patch.AFKThresholdSec
	}
	if patch.DeviceIDOverride.Set {
		if patch.DeviceIDOverride.Value == nil {
			body["deviceIdOverride"] = nil
		} else {
			body["deviceIdOverride"] = *patch.DeviceIDOverride.Value
		}
	}
	if patch.LogLevel != nil {
		body["logLevel"] = *patch.LogLevel
	}

	var out domain.ConfigPatchResponse
	if err := c.doJSON(ctx, http.MethodPatch, "/v1/config", body, &out); err != nil {
		return domain.ConfigPatchResponse{}, err
	}
	return out, nil
}

// TriggerSync calls POST /v1/sync.
func (c *Client) TriggerSync(ctx context.Context) (domain.SyncResponse, error) {
	var out domain.SyncResponse
	if err := c.doJSON(ctx, http.MethodPost, "/v1/sync", nil, &out); err != nil {
		return domain.SyncResponse{}, err
	}
	return out, nil
}

// SetPaused calls POST /v1/pause.
func (c *Client) SetPaused(ctx context.Context, paused bool) (domain.PauseResponse, error) {
	var out domain.PauseResponse
	if err := c.doJSON(ctx, http.MethodPost, "/v1/pause", map[string]bool{"paused": paused}, &out); err != nil {
		return domain.PauseResponse{}, err
	}
	return out, nil
}

// Stop calls POST /v1/stop.
func (c *Client) Stop(ctx context.Context) (domain.StopResponse, error) {
	var out domain.StopResponse
	if err := c.doJSON(ctx, http.MethodPost, "/v1/stop", nil, &out); err != nil {
		return domain.StopResponse{}, err
	}
	return out, nil
}

// ReportSessionActivity calls POST /v1/session/activity.
func (c *Client) ReportSessionActivity(ctx context.Context, report domain.SessionActivityReport) (domain.SessionActivityResponse, error) {
	var out domain.SessionActivityResponse
	if err := c.doJSON(ctx, http.MethodPost, "/v1/session/activity", report, &out); err != nil {
		return domain.SessionActivityResponse{}, err
	}
	return out, nil
}

func (c *Client) doJSON(ctx context.Context, method, path string, reqBody, dst any) error {
	var reader io.Reader
	if reqBody != nil {
		data, err := json.Marshal(reqBody)
		if err != nil {
			return fmt.Errorf("marshal request: %w", err)
		}
		reader = bytes.NewReader(data)
	}

	req, err := http.NewRequestWithContext(ctx, method, udsBaseURL+path, reader)
	if err != nil {
		return err
	}
	if reqBody != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("%w: %v", ErrUnreachable, err)
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxJSONBodyBytes))
	if err != nil {
		return fmt.Errorf("read ipc response: %w", err)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		apiErr := &APIError{StatusCode: resp.StatusCode}
		var vErr domain.ValidationErrorResponse
		if json.Unmarshal(raw, &vErr) == nil && len(vErr.Errors) > 0 {
			apiErr.Errors = vErr.Errors
			apiErr.Message = domain.ValidationErrors(vErr.Errors).Error()
			return apiErr
		}
		var gErr domain.ErrorResponse
		if json.Unmarshal(raw, &gErr) == nil && gErr.Error != "" {
			apiErr.Message = gErr.Error
			return apiErr
		}
		apiErr.Message = http.StatusText(resp.StatusCode)
		return apiErr
	}

	if dst != nil && len(bytes.TrimSpace(raw)) > 0 {
		if err := json.Unmarshal(raw, dst); err != nil {
			return fmt.Errorf("decode ipc response: %w", err)
		}
	}
	return nil
}
