package linux

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func requireLiveBench(b *testing.B) {
	b.Helper()
	if os.Getenv("ECOM_BENCH_LIVE") != "1" {
		b.Skip("set ECOM_BENCH_LIVE=1 to run live hardware benchmarks")
	}
}

func writeBenchFile(b *testing.B, path, content string) {
	b.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		b.Fatalf("mkdir %s: %v", path, err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		b.Fatalf("write %s: %v", path, err)
	}
}

func BenchmarkReadHardwareProfile(b *testing.B) {
	path := filepath.Join(b.TempDir(), "cpuinfo")
	writeBenchFile(b, path, "processor\t: 0\nvendor_id\t: GenuineIntel\nmodel name\t: Intel(R) Core(TM) i7-12700H\n")
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = ReadHardwareProfile(path)
	}
}

func BenchmarkReadSMBIOSUUID(b *testing.B) {
	path := filepath.Join(b.TempDir(), "product_uuid")
	writeBenchFile(b, path, "4c4c4544-0050-5610-8052-b6c04f4d3333\n")
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := ReadSMBIOSUUID(path); err != nil {
			b.Fatalf("ReadSMBIOSUUID: %v", err)
		}
	}
}

func BenchmarkReadMachineID(b *testing.B) {
	path := filepath.Join(b.TempDir(), "machine-id")
	writeBenchFile(b, path, "0123456789abcdef0123456789abcdef\n")
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		if _, err := ReadMachineID(path); err != nil {
			b.Fatalf("ReadMachineID: %v", err)
		}
	}
}

func BenchmarkCpuSensor_Sample(b *testing.B) {
	base := b.TempDir()
	writeBenchFile(b, filepath.Join(base, "intel-rapl:0", "name"), "package-0\n")
	writeBenchFile(b, filepath.Join(base, "intel-rapl:0", "max_energy_range_uj"), "262143328850\n")
	e0 := filepath.Join(base, "intel-rapl:0", "energy_uj")
	writeBenchFile(b, e0, "10000000\n")

	writeBenchFile(b, filepath.Join(base, "intel-rapl:0:0", "name"), "core\n")
	writeBenchFile(b, filepath.Join(base, "intel-rapl:0:0", "energy_uj"), "5000000\n")

	writeBenchFile(b, filepath.Join(base, "intel-rapl:1", "name"), "package-1\n")
	writeBenchFile(b, filepath.Join(base, "intel-rapl:1", "max_energy_range_uj"), "262143328850\n")
	e1 := filepath.Join(base, "intel-rapl:1", "energy_uj")
	writeBenchFile(b, e1, "20000000\n")

	sensor := NewCpuSensor(base)
	t0 := time.Now()
	_, _ = sensor.Sample(t0) // baseline tick

	b.ReportAllocs()
	b.ResetTimer()
	for i := 1; i <= b.N; i++ {
		// Alternate counter writes to exercise delta calculation without hitting disk unnecessarily.
		if i&1 == 0 {
			_ = os.WriteFile(e0, []byte(fmt.Sprintf("%d\n", 10000000+i*100000)), 0o644)
			_ = os.WriteFile(e1, []byte(fmt.Sprintf("%d\n", 20000000+i*100000)), 0o644)
		}
		_, _ = sensor.Sample(t0.Add(time.Duration(i) * 5 * time.Second))
	}
}

func BenchmarkCpuSensor_Live(b *testing.B) {
	requireLiveBench(b)
	sensor := NewCpuSensor(DefaultPowercapPath)
	t0 := time.Now()
	watts, health := sensor.Sample(t0) // baseline
	b.Logf("live CpuSensor baseline: watts=%v health=%+v", watts, health)

	b.ReportAllocs()
	b.ResetTimer()
	var lastWatts *float64
	for i := 1; i <= b.N; i++ {
		lastWatts, health = sensor.Sample(t0.Add(time.Duration(i) * time.Millisecond))
	}
	b.StopTimer()
	if lastWatts != nil {
		b.Logf("live CpuSensor last: watts=%.3f health=%+v", *lastWatts, health)
	} else {
		b.Logf("live CpuSensor last: watts=nil health=%+v", health)
	}
}

func BenchmarkDisplaySensor_Sample_CacheHit(b *testing.B) {
	base := b.TempDir()
	edid1 := buildSyntheticEDID("Dell P2422H", 53, 30, 0, 0)
	edid2 := buildSyntheticEDID("HP E27 G5", 0, 0, 597, 336)
	for _, c := range []struct {
		name, status, dpms string
		edid               []byte
	}{
		{"card1-DP-1", "connected", "On", edid1},
		{"card1-HDMI-A-1", "connected", "On", edid2},
		{"card1-DP-2", "disconnected", "Off", nil},
	} {
		dir := filepath.Join(base, c.name)
		_ = os.MkdirAll(dir, 0o755)
		_ = os.WriteFile(filepath.Join(dir, "status"), []byte(c.status+"\n"), 0o644)
		_ = os.WriteFile(filepath.Join(dir, "dpms"), []byte(c.dpms+"\n"), 0o644)
		if c.edid != nil {
			_ = os.WriteFile(filepath.Join(dir, "edid"), c.edid, 0o644)
		}
	}

	sensor := NewDisplaySensor(base)
	_, _ = sensor.Sample() // populate EDID cache

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _ = sensor.Sample()
	}
}

func BenchmarkDisplaySensor_Sample_CacheMiss(b *testing.B) {
	base := b.TempDir()
	edid1 := buildSyntheticEDID("Dell P2422H", 53, 30, 0, 0)
	dir := filepath.Join(base, "card1-DP-1")
	_ = os.MkdirAll(dir, 0o755)
	_ = os.WriteFile(filepath.Join(dir, "status"), []byte("connected\n"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "dpms"), []byte("On\n"), 0o644)
	_ = os.WriteFile(filepath.Join(dir, "edid"), edid1, 0o644)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		sensor := NewDisplaySensor(base)
		_, _ = sensor.Sample()
	}
}

func BenchmarkDisplaySensor_Live(b *testing.B) {
	requireLiveBench(b)
	sensor := NewDisplaySensor(DefaultDRMPath)
	displays, health := sensor.Sample() // warm EDID cache
	b.Logf("live DisplaySensor: displays=%+v health=%+v", displays, health)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _ = sensor.Sample()
	}
}

type benchLogindClient struct {
	sessions []logindSessionInfo
}

func (c benchLogindClient) ListSessions(_ context.Context) ([]logindSessionInfo, error) {
	return c.sessions, nil
}

func BenchmarkSessionSensor_Sample(b *testing.B) {
	now := time.Now()
	sensor := newSessionSensorWithClient(benchLogindClient{
		sessions: []logindSessionInfo{
			{ID: "1", User: "alice", Type: "wayland", Active: true, IdleHint: true, IdleSinceHint: uint64(now.Add(-6 * time.Minute).UnixMicro())},
		},
	})
	ctx := context.Background()

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _, _ = sensor.Sample(ctx, now, 300)
	}
}

func BenchmarkSessionSensor_Live(b *testing.B) {
	requireLiveBench(b)
	sensor := NewSessionSensor()
	ctx := context.Background()
	user, isAFK, health := sensor.Sample(ctx, time.Now(), 300)
	b.Logf("live SessionSensor: user=%q isAFK=%v health=%+v", user, isAFK, health)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _, _ = sensor.Sample(ctx, time.Now(), 300)
	}
}

func BenchmarkPrintSensor_Sample(b *testing.B) {
	sockPath := filepath.Join(b.TempDir(), "cups.sock")
	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		b.Fatalf("listen unix: %v", err)
	}
	defer func() { _ = ln.Close() }()

	respBody := buildMockIPPResponse([]cupsJob{
		{ID: 10, PrinterName: "HP-Color", ImpressionsCompleted: 3, ColorMode: "color"},
		{ID: 11, PrinterName: "HP-Mono", ImpressionsCompleted: 5, ColorMode: "monochrome"},
	})
	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/ipp")
			_, _ = w.Write(respBody)
		}),
	}
	go func() { _ = srv.Serve(ln) }()
	defer func() { _ = srv.Close() }()

	sensor := NewPrintSensor(sockPath)
	ctx := context.Background()

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _ = sensor.Sample(ctx, "9")
	}
}

func BenchmarkPrintSensor_Live(b *testing.B) {
	requireLiveBench(b)
	sensor := NewPrintSensor(DefaultCUPSSocketPath)
	ctx := context.Background()
	deltas, health := sensor.Sample(ctx, "0")
	b.Logf("live PrintSensor: deltas=%d health=%+v", len(deltas), health)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _ = sensor.Sample(ctx, "0")
	}
}

func BenchmarkReadSMBIOSUUID_Live(b *testing.B) {
	requireLiveBench(b)
	id, err := ReadSMBIOSUUID(DefaultSMBIOSUUIDPath)
	if err != nil {
		b.Logf("live ReadSMBIOSUUID: err=%v", err)
	} else {
		b.Logf("live ReadSMBIOSUUID: ok (len=%d, redacted)", len(id))
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _ = ReadSMBIOSUUID(DefaultSMBIOSUUIDPath)
	}
}

func BenchmarkReadHardwareProfile_Live(b *testing.B) {
	requireLiveBench(b)
	prof := ReadHardwareProfile(DefaultCPUInfoPath)
	b.Logf("live ReadHardwareProfile: cpuModel=%q", prof.CPUModel)
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = ReadHardwareProfile(DefaultCPUInfoPath)
	}
}

func BenchmarkReadMachineID_Live(b *testing.B) {
	requireLiveBench(b)
	id, err := ReadMachineID(DefaultMachineIDPath)
	if err != nil {
		b.Logf("live ReadMachineID: err=%v", err)
	} else {
		b.Logf("live ReadMachineID: ok (len=%d, redacted)", len(id))
	}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_, _ = ReadMachineID(DefaultMachineIDPath)
	}
}

func BenchmarkLinuxSensorSuite_Live(b *testing.B) {
	requireLiveBench(b)
	suite := NewLinuxSensorSuite()
	ctx := context.Background()
	reading := suite.Sample(ctx, 300, "0") // warm caches / RAPL baseline
	b.Logf("live LinuxSensorSuite: user=%q afk=%v displays=%d cpuWatts=%v health=%+v",
		reading.ActiveUser, reading.IsAFK, len(reading.Displays), reading.CPUPowerWatts, reading.SensorHealth)

	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		_ = suite.Sample(ctx, 300, "0")
	}
}
