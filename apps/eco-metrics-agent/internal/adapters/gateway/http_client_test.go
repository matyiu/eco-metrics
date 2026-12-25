package gateway

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func sampleEvent() domain.TelemetryEvent {
	model := "Test CPU"
	return domain.TelemetryEvent{
		SchemaVersion: domain.TelemetrySchemaVersion,
		EventTime:     "2026-12-25T12:00:00.000Z",
		ClientID:      "demo-tenant-01",
		Device: domain.DeviceTelemetry{
			ID:   "dev-1",
			Name: "host-1",
			User: "alice",
		},
		Activity: &domain.ActivityTelemetry{
			IntervalSeconds: 300,
			ActiveSeconds:   200,
			AFKSeconds:      100,
		},
		Hardware: &domain.HardwareTelemetry{
			CPU: &domain.CPUTelemetry{
				Model:      &model,
				PowerWatts: nil, // must remain JSON null on the wire
			},
			Displays: []domain.DisplayTelemetry{},
		},
		Printing: []domain.PrintingEntry{},
	}
}

func TestHTTPClientSendAcceptedAndPayloadParity(t *testing.T) {
	var gotPath, gotContentType, gotBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.Path
		gotContentType = r.Header.Get("Content-Type")
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte(`{"status":"accepted"}`))
	}))
	defer srv.Close()

	client := NewHTTPClient(2 * time.Second)
	res := client.Send(context.Background(), srv.URL+"/", sampleEvent())

	if res.Outcome != domain.SendAccepted {
		t.Fatalf("expected ACCEPTED, got %s (reason=%q err=%v)", res.Outcome, res.Reason, res.Err)
	}
	if res.StatusCode != http.StatusAccepted {
		t.Fatalf("expected status 202, got %d", res.StatusCode)
	}
	if gotPath != "/v1/telemetry/events" {
		t.Fatalf("expected path /v1/telemetry/events, got %q", gotPath)
	}
	if gotContentType != "application/json" {
		t.Fatalf("expected Content-Type application/json, got %q", gotContentType)
	}
	if !strings.Contains(gotBody, `"powerWatts":null`) {
		t.Fatalf("expected explicit null powerWatts in JSON payload, got %s", gotBody)
	}
	var decoded domain.TelemetryEvent
	if err := json.Unmarshal([]byte(gotBody), &decoded); err != nil {
		t.Fatalf("payload failed to decode: %v", err)
	}
	if decoded.SchemaVersion != "1.0" {
		t.Fatalf("expected schemaVersion 1.0, got %q", decoded.SchemaVersion)
	}
}

func TestHTTPClientSendOutcomeClassification(t *testing.T) {
	tests := []struct {
		name           string
		status         int
		headers        map[string]string
		body           string
		wantOutcome    domain.SendOutcome
		wantRetryAfter time.Duration
	}{
		{
			name:        "200 ok",
			status:      http.StatusOK,
			body:        `{}`,
			wantOutcome: domain.SendAccepted,
		},
		{
			name:        "202 duplicate",
			status:      http.StatusAccepted,
			body:        `{"status":"duplicate"}`,
			wantOutcome: domain.SendDuplicateAccepted,
		},
		{
			name:           "429 with Retry-After",
			status:         http.StatusTooManyRequests,
			headers:        map[string]string{"Retry-After": "45"},
			body:           `{"status":"rate_limited"}`,
			wantOutcome:    domain.SendRetryableError,
			wantRetryAfter: 45 * time.Second,
		},
		{
			name:        "429 without Retry-After",
			status:      http.StatusTooManyRequests,
			body:        `{"status":"rate_limited"}`,
			wantOutcome: domain.SendRetryableError,
		},
		{
			name:        "503 server error",
			status:      http.StatusServiceUnavailable,
			body:        `downstream unavailable`,
			wantOutcome: domain.SendRetryableError,
		},
		{
			name:        "400 poisoned payload",
			status:      http.StatusBadRequest,
			body:        `bad json`,
			wantOutcome: domain.SendRejected,
		},
		{
			name:        "422 unprocessable payload",
			status:      http.StatusUnprocessableEntity,
			body:        `invalid field`,
			wantOutcome: domain.SendRejected,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				for k, v := range tc.headers {
					w.Header().Set(k, v)
				}
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()

			client := NewHTTPClient(2 * time.Second)
			res := client.Send(context.Background(), srv.URL, sampleEvent())
			if res.Outcome != tc.wantOutcome {
				t.Fatalf("expected outcome %s, got %s", tc.wantOutcome, res.Outcome)
			}
			if res.StatusCode != tc.status {
				t.Fatalf("expected status %d, got %d", tc.status, res.StatusCode)
			}
			if res.RetryAfter != tc.wantRetryAfter {
				t.Fatalf("expected RetryAfter %s, got %s", tc.wantRetryAfter, res.RetryAfter)
			}
		})
	}
}

func TestHTTPClientSendTimeoutIsRetryable(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-time.After(300 * time.Millisecond):
			w.WriteHeader(http.StatusAccepted)
		case <-r.Context().Done():
		}
	}))
	defer srv.Close()

	client := NewHTTPClient(40 * time.Millisecond)
	res := client.Send(context.Background(), srv.URL, sampleEvent())
	if res.Outcome != domain.SendRetryableError {
		t.Fatalf("expected RETRYABLE_ERROR on timeout, got %s", res.Outcome)
	}
	if res.Err == nil {
		t.Fatalf("expected non-nil error on timeout")
	}
}
