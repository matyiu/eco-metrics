package domain

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"
)

const eventTimeLayout = "2006-01-02T15:04:05.000Z"

type displayKey struct {
	model  string
	inches float64
}

type displayAccumulator struct {
	model      string
	inches     float64
	onTicks    int
	totalTicks int
}

type printAccumulator struct {
	colorPages int
	bwPages    int
}

// SamplingWindow is the mutable single-owner accumulator held by Collector while RUNNING.
// It enforces time accounting, RAPL bounds, DPMS majority-state, and print delta invariants.
type SamplingWindow struct {
	intervalSeconds int
	ticksPerWindow  int

	totalTicks  int
	activeTicks int
	afkTicks    int

	cpuSampleCount int
	cpuSum         float64
	cpuMin         float64
	cpuMax         float64

	displays     map[displayKey]*displayAccumulator
	printTotals  map[string]*printAccumulator
	seenJobIDs   map[string]struct{}
	maxCUPSJobID string
	maxCUPSNum   int64
	hasCUPSNum   bool

	activeUser string
	timezone   string
	locale     string
}

// NewSamplingWindow creates a clean SamplingWindow for the given interval and tick cadence.
func NewSamplingWindow(intervalSeconds, ticksPerWindow int) *SamplingWindow {
	if intervalSeconds <= 0 {
		intervalSeconds = 300
	}
	if ticksPerWindow <= 0 {
		ticksPerWindow = 1
	}
	return &SamplingWindow{
		intervalSeconds: intervalSeconds,
		ticksPerWindow:  ticksPerWindow,
		displays:        make(map[displayKey]*displayAccumulator),
		printTotals:     make(map[string]*printAccumulator),
		seenJobIDs:      make(map[string]struct{}),
	}
}

// Ticks returns the number of ticks recorded so far in this window.
func (w *SamplingWindow) Ticks() int {
	return w.totalTicks
}

// IsFull reports whether the window has collected enough ticks to freeze.
func (w *SamplingWindow) IsFull() bool {
	return w.totalTicks >= w.ticksPerWindow
}

// AddTick folds one TickReading into the active window.
func (w *SamplingWindow) AddTick(r TickReading) {
	w.totalTicks++
	if r.IsAFK {
		w.afkTicks++
	} else {
		w.activeTicks++
	}

	if r.CPUPowerWatts != nil && !math.IsNaN(*r.CPUPowerWatts) && !math.IsInf(*r.CPUPowerWatts, 0) && *r.CPUPowerWatts >= 0 {
		val := *r.CPUPowerWatts
		if w.cpuSampleCount == 0 {
			w.cpuMin = val
			w.cpuMax = val
		} else {
			if val < w.cpuMin {
				w.cpuMin = val
			}
			if val > w.cpuMax {
				w.cpuMax = val
			}
		}
		w.cpuSum += val
		w.cpuSampleCount++
	}

	for _, d := range r.Displays {
		if d.Inches <= 0 {
			continue
		}
		model := strings.TrimSpace(d.Model)
		key := displayKey{model: model, inches: d.Inches}
		acc, ok := w.displays[key]
		if !ok {
			acc = &displayAccumulator{model: model, inches: d.Inches}
			w.displays[key] = acc
		}
		acc.totalTicks++
		if d.DPMSOn {
			acc.onTicks++
		}
	}

	for _, p := range r.PrintDeltas {
		name := strings.TrimSpace(p.PrinterName)
		if name == "" {
			continue
		}
		jobID := strings.TrimSpace(p.JobID)
		if jobID != "" {
			if _, seen := w.seenJobIDs[jobID]; seen {
				continue
			}
			w.seenJobIDs[jobID] = struct{}{}
		}
		color := p.ColorPages
		bw := p.BWPages
		if color < 0 {
			color = 0
		}
		if bw < 0 {
			bw = 0
		}
		acc, ok := w.printTotals[name]
		if !ok {
			acc = &printAccumulator{}
			w.printTotals[name] = acc
		}
		acc.colorPages += color
		acc.bwPages += bw

		w.recordJobID(jobID)
	}

	if user := strings.TrimSpace(r.ActiveUser); user != "" {
		w.activeUser = user
	}
	if tz := strings.TrimSpace(r.Timezone); tz != "" {
		w.timezone = tz
	}
	if loc := strings.TrimSpace(r.Locale); loc != "" {
		w.locale = loc
	}
}

func (w *SamplingWindow) recordJobID(raw string) {
	id := strings.TrimSpace(raw)
	if id == "" {
		return
	}
	if n, err := strconv.ParseInt(id, 10, 64); err == nil {
		if !w.hasCUPSNum || n > w.maxCUPSNum {
			w.hasCUPSNum = true
			w.maxCUPSNum = n
			w.maxCUPSJobID = id
		}
		return
	}
	if !w.hasCUPSNum {
		w.maxCUPSJobID = id
	}
}

// Freeze converts the accumulated samples into an immutable TelemetryEvent v1.0 snapshot
// and returns the highest CUPS job-ID watermark observed in this window (if any).
func (w *SamplingWindow) Freeze(endTime time.Time, cfg AgentConfig, identity DeviceIdentity, hw HardwareProfile) (TelemetryEvent, string) {
	activeSec := 0
	afkSec := w.intervalSeconds
	if w.totalTicks > 0 {
		activeSec = int(math.Round(float64(w.activeTicks) / float64(w.totalTicks) * float64(w.intervalSeconds)))
		if activeSec < 0 {
			activeSec = 0
		}
		if activeSec > w.intervalSeconds {
			activeSec = w.intervalSeconds
		}
		afkSec = w.intervalSeconds - activeSec
	}

	user := w.activeUser
	if user == "" {
		user = "unknown"
	}

	var cpuModelPtr *string
	if model := strings.TrimSpace(hw.CPUModel); model != "" {
		m := model
		cpuModelPtr = &m
	}

	var cpuPower *CPUPowerWatts
	if w.cpuSampleCount > 0 {
		avg := w.cpuSum / float64(w.cpuSampleCount)
		cpuPower = &CPUPowerWatts{
			Min: w.cpuMin,
			Avg: avg,
			Max: w.cpuMax,
		}
	}

	displays := w.freezeDisplays()
	printing := w.freezePrinting()

	var loc *LocationSignals
	if w.timezone != "" || w.locale != "" {
		loc = &LocationSignals{}
		if w.timezone != "" {
			tz := w.timezone
			loc.Timezone = &tz
		}
		if w.locale != "" {
			l := w.locale
			loc.Locale = &l
		}
	}

	event := TelemetryEvent{
		SchemaVersion: TelemetrySchemaVersion,
		EventTime:     endTime.UTC().Format(eventTimeLayout),
		ClientID:      cfg.ClientID,
		Device: DeviceTelemetry{
			ID:   identity.DeviceID,
			Name: identity.Hostname,
			User: user,
		},
		LocationSignals: loc,
		Activity: &ActivityTelemetry{
			IntervalSeconds: w.intervalSeconds,
			ActiveSeconds:   activeSec,
			AFKSeconds:      afkSec,
		},
		Hardware: &HardwareTelemetry{
			CPU: &CPUTelemetry{
				Model:      cpuModelPtr,
				PowerWatts: cpuPower,
			},
			Displays: displays,
		},
		Printing: printing,
	}

	return event, w.maxCUPSJobID
}

func (w *SamplingWindow) freezeDisplays() []DisplayTelemetry {
	out := make([]DisplayTelemetry, 0, len(w.displays))
	for _, acc := range w.displays {
		var modelPtr *string
		if acc.model != "" {
			m := acc.model
			modelPtr = &m
		}
		var powerWatts *float64
		// Majority-state DPMS rule: On for >= 50% of ticks => nil (backend estimates from inches).
		// Off for > 50% of ticks => 0.0.
		if acc.onTicks*2 < acc.totalTicks {
			zero := 0.0
			powerWatts = &zero
		}
		out = append(out, DisplayTelemetry{
			Model:      modelPtr,
			Inches:     acc.inches,
			PowerWatts: powerWatts,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		mi, mj := "", ""
		if out[i].Model != nil {
			mi = *out[i].Model
		}
		if out[j].Model != nil {
			mj = *out[j].Model
		}
		if mi != mj {
			return mi < mj
		}
		return out[i].Inches < out[j].Inches
	})
	return out
}

func (w *SamplingWindow) freezePrinting() []PrintingEntry {
	out := make([]PrintingEntry, 0, len(w.printTotals))
	for name, acc := range w.printTotals {
		out = append(out, PrintingEntry{
			PrinterName: name,
			ColorPages:  acc.colorPages,
			BWPages:     acc.bwPages,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].PrinterName < out[j].PrinterName
	})
	return out
}

// ReadCUPSJobIDs returns the sorted list of distinct CUPS job IDs accumulated
// (read, not yet acknowledged) in this window.
func (w *SamplingWindow) ReadCUPSJobIDs() []string {
	if len(w.seenJobIDs) == 0 {
		return nil
	}
	ids := make([]string, 0, len(w.seenJobIDs))
	for id := range w.seenJobIDs {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool {
		ni, erri := strconv.ParseInt(ids[i], 10, 64)
		nj, errj := strconv.ParseInt(ids[j], 10, 64)
		if erri == nil && errj == nil {
			return ni < nj
		}
		return ids[i] < ids[j]
	})
	return ids
}

// String formats compact debug info without leaking sensitive data.
func (w *SamplingWindow) String() string {
	return fmt.Sprintf("SamplingWindow{ticks=%d/%d, interval=%ds}", w.totalTicks, w.ticksPerWindow, w.intervalSeconds)
}
