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
	deltas, _, health := s.SampleWithAcked(ctx, nil, lastCUPSJobID)
	return deltas, health
}

// CompletedJobIDs queries CUPS for all currently retained terminal jobs (completed, canceled, aborted)
// and returns their sorted job-id strings for cold-start baseline seeding.
func (s *PrintSensor) CompletedJobIDs(ctx context.Context) ([]string, domain.SensorHealth) {
	jobs, health := s.fetchCompletedJobs(ctx)
	if health.Status != domain.SensorStatusOK {
		return nil, health
	}
	sort.Slice(jobs, func(i, j int) bool { return jobs[i].ID < jobs[j].ID })
	ids := make([]string, 0, len(jobs))
	seen := make(map[string]struct{}, len(jobs))
	for _, job := range jobs {
		id := strconv.FormatInt(job.ID, 10)
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	return ids, domain.SensorHealth{Status: domain.SensorStatusOK}
}

// SampleWithAcked queries CUPS for terminal jobs (completed, canceled, aborted) and returns:
//   - deltas: jobs with pages > 0 not present in acked (and newer than legacyWatermark when set)
//   - presentIDs: all job IDs currently returned by CUPS, used to prune acked state on commit
//   - health: CUPS probe health
//
// Partially printed canceled/aborted jobs are intentionally included because CUPS reports their
// completed impression/sheet counts under which-jobs=completed.
func (s *PrintSensor) SampleWithAcked(
	ctx context.Context,
	acked map[string]struct{},
	legacyWatermark string,
) ([]domain.PrintDelta, []string, domain.SensorHealth) {
	jobs, health := s.fetchCompletedJobs(ctx)
	if health.Status != domain.SensorStatusOK {
		return nil, nil, health
	}

	var watermark int64
	hasWatermark := false
	if trimmed := strings.TrimSpace(legacyWatermark); trimmed != "" {
		if n, parseErr := strconv.ParseInt(trimmed, 10, 64); parseErr == nil {
			watermark = n
			hasWatermark = true
		}
	}

	sort.Slice(jobs, func(i, j int) bool { return jobs[i].ID < jobs[j].ID })

	presentIDs := make([]string, 0, len(jobs))
	seenPresent := make(map[string]struct{}, len(jobs))
	var deltas []domain.PrintDelta
	for _, job := range jobs {
		jobIDStr := strconv.FormatInt(job.ID, 10)
		if _, dup := seenPresent[jobIDStr]; !dup {
			seenPresent[jobIDStr] = struct{}{}
			presentIDs = append(presentIDs, jobIDStr)
		}

		if hasWatermark && job.ID <= watermark {
			continue
		}
		if _, alreadyAcked := acked[jobIDStr]; alreadyAcked {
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
			JobID:       jobIDStr,
		}
		// Safe fallback to bwPages when print-color-mode is absent or monochrome.
		if job.ColorMode == "color" {
			delta.ColorPages = pages
		} else {
			delta.BWPages = pages
		}
		deltas = append(deltas, delta)
	}

	return deltas, presentIDs, domain.SensorHealth{Status: domain.SensorStatusOK}
}

func (s *PrintSensor) fetchCompletedJobs(ctx context.Context) ([]cupsJob, domain.SensorHealth) {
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

	return jobs, domain.SensorHealth{Status: domain.SensorStatusOK}
}
