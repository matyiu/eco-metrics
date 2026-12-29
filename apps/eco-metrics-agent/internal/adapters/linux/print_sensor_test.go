package linux

import (
	"bytes"
	"context"
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"path/filepath"
	"testing"

	"github.com/matyiu/eco-metrics/apps/eco-metrics-agent/internal/domain"
)

func writeIPPIntAttr(buf *bytes.Buffer, name string, val int32) {
	buf.WriteByte(ippTagInteger)
	_ = binary.Write(buf, binary.BigEndian, uint16(len(name)))
	buf.WriteString(name)
	_ = binary.Write(buf, binary.BigEndian, uint16(4))
	_ = binary.Write(buf, binary.BigEndian, val)
}

func buildMockIPPResponse(jobs []cupsJob) []byte {
	var buf bytes.Buffer
	buf.WriteByte(1)
	buf.WriteByte(1)
	_ = binary.Write(&buf, binary.BigEndian, uint16(0x0000)) // successful-ok
	_ = binary.Write(&buf, binary.BigEndian, uint32(1))

	buf.WriteByte(ippTagOperationAttrs)
	writeIPPStringAttr(&buf, ippTagCharset, "attributes-charset", "utf-8")
	writeIPPStringAttr(&buf, ippTagLang, "attributes-natural-language", "en")

	for _, j := range jobs {
		buf.WriteByte(ippTagJobAttrs)
		writeIPPIntAttr(&buf, "job-id", int32(j.ID))
		if j.PrinterName != "" {
			writeIPPStringAttr(&buf, ippTagURI, "job-printer-uri", "ipp://localhost/printers/"+j.PrinterName)
		}
		if j.ImpressionsCompleted > 0 {
			writeIPPIntAttr(&buf, "job-impressions-completed", int32(j.ImpressionsCompleted))
		}
		if j.SheetsCompleted > 0 {
			writeIPPIntAttr(&buf, "job-media-sheets-completed", int32(j.SheetsCompleted))
		}
		if j.ColorMode != "" {
			writeIPPStringAttr(&buf, ippTagKeyword, "print-color-mode", j.ColorMode)
		}
	}
	buf.WriteByte(ippTagEnd)
	return buf.Bytes()
}

func TestEncodeIPPGetJobsRequest_OmitsJobName(t *testing.T) {
	req := encodeIPPGetJobsRequest(42)
	if bytes.Contains(req, []byte("job-name")) {
		t.Fatalf("privacy violation: IPP request must not ask for job-name")
	}
	if bytes.Contains(req, []byte("job-originating-user-name")) {
		t.Fatalf("privacy violation: IPP request must not ask for job-originating-user-name")
	}
}

func TestPrintSensor_WatermarkAndColorFallback(t *testing.T) {
	sockPath := filepath.Join(t.TempDir(), "cups.sock")
	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		t.Fatalf("listen unix: %v", err)
	}
	defer func() { _ = ln.Close() }()

	var receivedReq []byte
	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			receivedReq, _ = io.ReadAll(r.Body)
			w.Header().Set("Content-Type", "application/ipp")
			_, _ = w.Write(buildMockIPPResponse([]cupsJob{
				{ID: 10, PrinterName: "HP-Old", ImpressionsCompleted: 3, ColorMode: "color"},
				{ID: 11, PrinterName: "HP-Color", ImpressionsCompleted: 4, ColorMode: "color"},
				{ID: 12, PrinterName: "Brother-BW", SheetsCompleted: 7, ColorMode: ""}, // fallback to bwPages
			}))
		}),
	}
	go func() { _ = srv.Serve(ln) }()
	defer func() { _ = srv.Close() }()

	sensor := NewPrintSensor(sockPath)
	deltas, health := sensor.Sample(context.Background(), "10")
	if health.Status != domain.SensorStatusOK {
		t.Fatalf("expected OK health, got %+v", health)
	}
	if bytes.Contains(receivedReq, []byte("job-name")) {
		t.Fatalf("request leaked job-name")
	}
	if len(deltas) != 2 {
		t.Fatalf("expected 2 new print deltas (> watermark 10), got %+v", deltas)
	}
	if deltas[0].JobID != "11" || deltas[0].PrinterName != "HP-Color" || deltas[0].ColorPages != 4 || deltas[0].BWPages != 0 {
		t.Fatalf("unexpected delta 0: %+v", deltas[0])
	}
	if deltas[1].JobID != "12" || deltas[1].PrinterName != "Brother-BW" || deltas[1].BWPages != 7 || deltas[1].ColorPages != 0 {
		t.Fatalf("unexpected delta 1: %+v", deltas[1])
	}
}

func TestPrintSensor_UnavailableWhenSocketMissing(t *testing.T) {
	sensor := NewPrintSensor(filepath.Join(t.TempDir(), "missing.sock"))
	deltas, health := sensor.Sample(context.Background(), "")
	if len(deltas) != 0 || health.Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected empty + UNAVAILABLE, got deltas=%+v health=%+v", deltas, health)
	}
	ids, baseHealth := sensor.CompletedJobIDs(context.Background())
	if len(ids) != 0 || baseHealth.Status != domain.SensorStatusUnavailable {
		t.Fatalf("expected empty baseline + UNAVAILABLE, got ids=%+v health=%+v", ids, baseHealth)
	}
}

func TestPrintSensor_CompletedJobIDsAndOutOfOrderAckedSet(t *testing.T) {
	sockPath := filepath.Join(t.TempDir(), "cups.sock")
	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		t.Fatalf("listen unix: %v", err)
	}
	defer func() { _ = ln.Close() }()

	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/ipp")
			_, _ = w.Write(buildMockIPPResponse([]cupsJob{
				{ID: 11, PrinterName: "Fast-Laser", ImpressionsCompleted: 1, ColorMode: "monochrome"},
				{ID: 9, PrinterName: "Fast-Laser", ImpressionsCompleted: 2, ColorMode: "color"},
				{ID: 10, PrinterName: "Slow-Plotter", ImpressionsCompleted: 5, ColorMode: "color"},
			}))
		}),
	}
	go func() { _ = srv.Serve(ln) }()
	defer func() { _ = srv.Close() }()

	sensor := NewPrintSensor(sockPath)
	ids, health := sensor.CompletedJobIDs(context.Background())
	if health.Status != domain.SensorStatusOK {
		t.Fatalf("expected OK health, got %+v", health)
	}
	if len(ids) != 3 || ids[0] != "9" || ids[1] != "10" || ids[2] != "11" {
		t.Fatalf("expected sorted baseline [9 10 11], got %+v", ids)
	}

	// Simulate out-of-order completion: jobs 9 and 11 were already acked, job 10 finished later.
	acked := map[string]struct{}{"9": {}, "11": {}}
	deltas, present, health := sensor.SampleWithAcked(context.Background(), acked, "")
	if health.Status != domain.SensorStatusOK {
		t.Fatalf("expected OK health, got %+v", health)
	}
	if len(present) != 3 {
		t.Fatalf("expected 3 present IDs for pruning, got %+v", present)
	}
	if len(deltas) != 1 || deltas[0].JobID != "10" || deltas[0].ColorPages != 5 {
		t.Fatalf("expected only out-of-order job 10 (5 color pages), got %+v", deltas)
	}
}

func TestPrintSensor_CountsPartialCanceledAndAbortedJobs(t *testing.T) {
	sockPath := filepath.Join(t.TempDir(), "cups.sock")
	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		t.Fatalf("listen unix: %v", err)
	}
	defer func() { _ = ln.Close() }()

	// CUPS returns completed, canceled, and aborted jobs under which-jobs=completed.
	// Encode job-state explicitly to prove we do NOT drop canceled/aborted jobs that printed pages.
	buildWithState := func() []byte {
		var buf bytes.Buffer
		buf.WriteByte(1)
		buf.WriteByte(1)
		_ = binary.Write(&buf, binary.BigEndian, uint16(0x0000))
		_ = binary.Write(&buf, binary.BigEndian, uint32(1))
		buf.WriteByte(ippTagOperationAttrs)
		writeIPPStringAttr(&buf, ippTagCharset, "attributes-charset", "utf-8")
		writeIPPStringAttr(&buf, ippTagLang, "attributes-natural-language", "en")

		addJob := func(id, state, pages int32, color string) {
			buf.WriteByte(ippTagJobAttrs)
			writeIPPIntAttr(&buf, "job-id", id)
			buf.WriteByte(ippTagEnum)
			_ = binary.Write(&buf, binary.BigEndian, uint16(len("job-state")))
			buf.WriteString("job-state")
			_ = binary.Write(&buf, binary.BigEndian, uint16(4))
			_ = binary.Write(&buf, binary.BigEndian, state)
			writeIPPStringAttr(&buf, ippTagURI, "job-printer-uri", "ipp://localhost/printers/Office-MFP")
			writeIPPIntAttr(&buf, "job-impressions-completed", pages)
			writeIPPStringAttr(&buf, ippTagKeyword, "print-color-mode", color)
		}

		addJob(20, 7, 0, "color")        // canceled before printing any page -> ignored
		addJob(21, 7, 212, "monochrome") // canceled after 212 of 500 pages -> counted
		addJob(22, 8, 87, "color")       // aborted after 87 pages -> counted

		buf.WriteByte(ippTagEnd)
		return buf.Bytes()
	}

	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/ipp")
			_, _ = w.Write(buildWithState())
		}),
	}
	go func() { _ = srv.Serve(ln) }()
	defer func() { _ = srv.Close() }()

	sensor := NewPrintSensor(sockPath)
	deltas, present, health := sensor.SampleWithAcked(context.Background(), nil, "")
	if health.Status != domain.SensorStatusOK {
		t.Fatalf("expected OK health, got %+v", health)
	}
	if len(present) != 3 {
		t.Fatalf("expected all 3 terminal IDs in present, got %+v", present)
	}
	if len(deltas) != 2 {
		t.Fatalf("expected 2 deltas (212 canceled + 87 aborted, 0-page canceled ignored), got %+v", deltas)
	}
	if deltas[0].JobID != "21" || deltas[0].BWPages != 212 || deltas[0].ColorPages != 0 {
		t.Fatalf("unexpected canceled partial delta: %+v", deltas[0])
	}
	if deltas[1].JobID != "22" || deltas[1].ColorPages != 87 || deltas[1].BWPages != 0 {
		t.Fatalf("unexpected aborted partial delta: %+v", deltas[1])
	}
}
