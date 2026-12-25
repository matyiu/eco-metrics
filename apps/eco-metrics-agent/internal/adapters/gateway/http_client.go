package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

const (
	// DefaultHTTPTimeout bounds outbound POST /v1/telemetry/events requests (Contracts - Phase 2 §4).
	DefaultHTTPTimeout = 10 * time.Second

	telemetryEventsPath = "/v1/telemetry/events"
	maxErrorBodyBytes   = 512
)

// HTTPClient implements domain.TelemetrySender against Phase 1's IngestionGateway.
type HTTPClient struct {
	httpClient *http.Client
}

// NewHTTPClient creates an HTTPClient with a bounded request timeout.
func NewHTTPClient(timeout time.Duration) *HTTPClient {
	if timeout <= 0 {
		timeout = DefaultHTTPTimeout
	}
	return &HTTPClient{
		httpClient: &http.Client{
			Timeout: timeout,
		},
	}
}

// Send posts a single TelemetryEvent v1.0 snapshot to <gatewayURL>/v1/telemetry/events
// and classifies the response per Contracts - Phase 2 §4.
func (c *HTTPClient) Send(ctx context.Context, gatewayURL string, event domain.TelemetryEvent) domain.SendResult {
	base := strings.TrimRight(strings.TrimSpace(gatewayURL), "/")
	if base == "" {
		return domain.SendResult{
			Outcome: domain.SendRetryableError,
			Reason:  "empty gatewayUrl",
		}
	}

	payload, err := json.Marshal(event)
	if err != nil {
		return domain.SendResult{
			Outcome: domain.SendRejected,
			Reason:  fmt.Sprintf("marshal telemetry event: %v", err),
			Err:     err,
		}
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+telemetryEventsPath, bytes.NewReader(payload))
	if err != nil {
		return domain.SendResult{
			Outcome: domain.SendRetryableError,
			Reason:  fmt.Sprintf("build request: %v", err),
			Err:     err,
		}
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return domain.SendResult{
			Outcome: domain.SendRetryableError,
			Reason:  err.Error(),
			Err:     err,
		}
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodyBytes))

	switch {
	case resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusAccepted:
		var ack struct {
			Status string `json:"status"`
		}
		if len(bytes.TrimSpace(body)) > 0 && json.Unmarshal(body, &ack) == nil && ack.Status == "duplicate" {
			return domain.SendResult{
				Outcome:    domain.SendDuplicateAccepted,
				StatusCode: resp.StatusCode,
				Reason:     ack.Status,
			}
		}
		return domain.SendResult{
			Outcome:    domain.SendAccepted,
			StatusCode: resp.StatusCode,
			Reason:     ack.Status,
		}

	case resp.StatusCode == http.StatusTooManyRequests:
		return domain.SendResult{
			Outcome:    domain.SendRetryableError,
			StatusCode: resp.StatusCode,
			RetryAfter: parseRetryAfterSeconds(resp.Header.Get("Retry-After")),
			Reason:     strings.TrimSpace(string(body)),
		}

	case resp.StatusCode >= 500:
		return domain.SendResult{
			Outcome:    domain.SendRetryableError,
			StatusCode: resp.StatusCode,
			Reason:     strings.TrimSpace(string(body)),
		}

	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		return domain.SendResult{
			Outcome:    domain.SendRejected,
			StatusCode: resp.StatusCode,
			Reason:     strings.TrimSpace(string(body)),
		}

	default:
		return domain.SendResult{
			Outcome:    domain.SendRetryableError,
			StatusCode: resp.StatusCode,
			Reason:     fmt.Sprintf("unexpected status %d: %s", resp.StatusCode, strings.TrimSpace(string(body))),
		}
	}
}

func parseRetryAfterSeconds(raw string) time.Duration {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 0
	}
	secs, err := strconv.Atoi(raw)
	if err != nil || secs <= 0 {
		return 0
	}
	return time.Duration(secs) * time.Second
}
