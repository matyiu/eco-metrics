package domain

import (
	"context"
	"time"
)

// SendOutcome classifies the result of delivering a single TelemetryEvent to IngestionGateway.
type SendOutcome string

const (
	SendAccepted          SendOutcome = "ACCEPTED"
	SendDuplicateAccepted SendOutcome = "DUPLICATE_ACCEPTED"
	SendRetryableError    SendOutcome = "RETRYABLE_ERROR"
	SendRejected          SendOutcome = "REJECTED"
)

// SendResult captures the outcome and metadata returned by TelemetrySender.Send.
type SendResult struct {
	Outcome    SendOutcome
	StatusCode int
	RetryAfter time.Duration
	Reason     string
	Err        error
}

// TelemetrySender delivers frozen TelemetryEvent v1.0 payloads to IngestionGateway.
type TelemetrySender interface {
	Send(ctx context.Context, gatewayURL string, event TelemetryEvent) SendResult
}
