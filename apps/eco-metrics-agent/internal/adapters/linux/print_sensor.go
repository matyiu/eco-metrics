package linux

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync/atomic"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

// DefaultCUPSSocketPath is the standard CUPS Unix domain socket path on Linux.
const DefaultCUPSSocketPath = "/run/cups/cups.sock"

const maxIPPResponseBytes = 4 << 20 // 4 MiB safety cap

// PrintSensor queries completed print jobs from CUPS via minimal IPP over a Unix domain socket.
// It never requests job-name or originating user metadata (Privacy by Design).
type PrintSensor struct {
	socketPath string
	client     *http.Client
	reqID      atomic.Uint32
}

// NewPrintSensor creates a PrintSensor talking to CUPS over socketPath.
// When socketPath is empty, DefaultCUPSSocketPath is used.
func NewPrintSensor(socketPath string) *PrintSensor {
	if socketPath == "" {
		socketPath = DefaultCUPSSocketPath
	}
	dialer := &net.Dialer{}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return dialer.DialContext(ctx, "unix", socketPath)
		},
	}
	return &PrintSensor{
		socketPath: socketPath,
		client:     &http.Client{Transport: transport},
	}
}

// Sample queries CUPS for completed jobs newer than lastCUPSJobID and returns page deltas.
// Degrades cleanly to SensorStatusUnavailable when cupsd is stopped or unreachable.
func (s *PrintSensor) Sample(ctx context.Context, lastCUPSJobID string) ([]domain.PrintDelta, domain.SensorHealth) {
	payload := encodeIPPGetJobsRequest(s.reqID.Add(1))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://localhost/", bytes.NewReader(payload))
	if err != nil {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: fmt.Sprintf("build ipp request: %v", err),
		}
	}
	req.Header.Set("Content-Type", "application/ipp")

	resp, err := s.client.Do(req)
	if err != nil {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: fmt.Sprintf("cups unavailable: %v", err),
		}
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusUnavailable,
			Reason: fmt.Sprintf("cups http status %d", resp.StatusCode),
		}
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxIPPResponseBytes))
	if err != nil {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusDegraded,
			Reason: fmt.Sprintf("read ipp response: %v", err),
		}
	}

	jobs, err := decodeIPPGetJobsResponse(body)
	if err != nil {
		return nil, domain.SensorHealth{
			Status: domain.SensorStatusDegraded,
			Reason: fmt.Sprintf("decode ipp response: %v", err),
		}
	}

	var watermark int64
	if trimmed := strings.TrimSpace(lastCUPSJobID); trimmed != "" {
		if n, parseErr := strconv.ParseInt(trimmed, 10, 64); parseErr == nil {
			watermark = n
		}
	}

	sort.Slice(jobs, func(i, j int) bool { return jobs[i].ID < jobs[j].ID })

	var deltas []domain.PrintDelta
	for _, job := range jobs {
		if job.ID <= watermark {
			continue
		}
		pages := job.pages()
		if pages <= 0 {
			continue
		}

		printer := job.PrinterName
		if printer == "" {
			printer = "unknown"
		}

		delta := domain.PrintDelta{
			PrinterName: printer,
			JobID:       strconv.FormatInt(job.ID, 10),
		}
		// Safe fallback to bwPages when print-color-mode is absent or monochrome.
		if job.ColorMode == "color" {
			delta.ColorPages = pages
		} else {
			delta.BWPages = pages
		}
		deltas = append(deltas, delta)
	}

	return deltas, domain.SensorHealth{Status: domain.SensorStatusOK}
}
