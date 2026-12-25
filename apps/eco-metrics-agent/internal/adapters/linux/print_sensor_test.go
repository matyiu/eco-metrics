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
}
