package domain

import "context"

// TelemetrySchemaVersion is the frozen Phase 1 event contract version.
const TelemetrySchemaVersion = "1.0"

// LifecycleSignal represents urgent control transitions sent on lifecycleCh (ADR-05).
type LifecycleSignal string

const (
	SignalSleep  LifecycleSignal = "SLEEP"
	SignalWake   LifecycleSignal = "WAKE"
	SignalPause  LifecycleSignal = "PAUSE"
	SignalResume LifecycleSignal = "RESUME"
	SignalStop   LifecycleSignal = "STOP"
)

// CPUPowerWatts holds aggregated CPU power draw across valid RAPL ticks in watts.
type CPUPowerWatts struct {
	Min float64 `json:"min"`
	Avg float64 `json:"avg"`
	Max float64 `json:"max"`
}

// CPUTelemetry carries static CPU model and aggregated power watts.
// PowerWatts must NOT use omitempty so nil marshals as JSON null when RAPL is unavailable.
type CPUTelemetry struct {
	Model      *string        `json:"model"`
	PowerWatts *CPUPowerWatts `json:"powerWatts"`
}

// DisplayTelemetry carries monitor metadata and majority-state DPMS power watts.
// PowerWatts must NOT use omitempty: nil => DPMS On (backend estimates from inches); 0.0 => DPMS Off.
type DisplayTelemetry struct {
	Model      *string  `json:"model"`
	Inches     float64  `json:"inches"`
	PowerWatts *float64 `json:"powerWatts"`
}

// HardwareTelemetry groups CPU and connected display telemetry.
type HardwareTelemetry struct {
	CPU      *CPUTelemetry      `json:"cpu"`
	Displays []DisplayTelemetry `json:"displays"`
}

// LocationSignals holds optional client location hints derived from OS environment.
type LocationSignals struct {
	PublicIP *string `json:"publicIp,omitempty"`
	Timezone *string `json:"timezone,omitempty"`
	Locale   *string `json:"locale,omitempty"`
}

// ActivityTelemetry holds tick-accumulated active vs AFK seconds for the window.
type ActivityTelemetry struct {
	IntervalSeconds int `json:"intervalSeconds"`
	ActiveSeconds   int `json:"activeSeconds"`
	AFKSeconds      int `json:"afkSeconds"`
}

// PrintingEntry represents completed print page deltas for a single printer.
type PrintingEntry struct {
	PrinterName string `json:"printerName"`
	ColorPages  int    `json:"colorPages"`
	BWPages     int    `json:"bwPages"`
}

// DeviceTelemetry identifies the reporting device and active graphical seat user.
type DeviceTelemetry struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	User string `json:"user"`
}

// TelemetryEvent matches the frozen Phase 1 POST /v1/telemetry/events v1.0 contract.
type TelemetryEvent struct {
	SchemaVersion   string             `json:"schemaVersion"`
	EventTime       string             `json:"eventTime"`
	ClientID        string             `json:"clientId"`
	Device          DeviceTelemetry    `json:"device"`
	LocationSignals *LocationSignals   `json:"locationSignals,omitempty"`
	Activity        *ActivityTelemetry `json:"activity,omitempty"`
	Hardware        *HardwareTelemetry `json:"hardware,omitempty"`
	Printing        []PrintingEntry    `json:"printing"`
}

// DisplayReading is a single-tick observation from DisplaySensor.
type DisplayReading struct {
	Model  string
	Inches float64
	DPMSOn bool
}

// PrintDelta carries completed print job page deltas observed since the last watermark.
type PrintDelta struct {
	PrinterName string
	ColorPages  int
	BWPages     int
	JobID       string
}

// TickReading aggregates one parallel sensor sample across all four probes.
type TickReading struct {
	ActiveUser    string
	IsAFK         bool
	CPUPowerWatts *float64
	Displays      []DisplayReading
	PrintDeltas   []PrintDelta
	Timezone      string
	Locale        string
	SensorHealth  map[string]SensorHealth
}

// SensorSuite isolates hardware/OS probes behind a timeout-bounded interface.
type SensorSuite interface {
	Sample(ctx context.Context, afkThresholdSec int, lastCUPSJobID string) TickReading
}
