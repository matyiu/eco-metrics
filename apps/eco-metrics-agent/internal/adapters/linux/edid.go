package linux

import (
	"bytes"
	"math"
	"strings"
)

var edidHeader = []byte{0x00, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x00}

// parseEDID extracts monitor model name (descriptor tag 0xFC) and diagonal size in inches
// from a standard EDID v1.3/v1.4 byte slice (at least 128 bytes).
func parseEDID(raw []byte) (model string, inches float64, ok bool) {
	if len(raw) < 128 || !bytes.Equal(raw[:8], edidHeader) {
		return "", 0, false
	}

	// Primary physical dimensions: bytes 21 (horizontal cm) and 22 (vertical cm).
	wCm := raw[21]
	hCm := raw[22]
	if wCm > 0 && hCm > 0 {
		inches = roundOneDecimal(math.Hypot(float64(wCm), float64(hCm)) / 2.54)
	}

	// Parse the 4 standard 18-byte descriptor blocks starting at offsets 54, 72, 90, 108.
	for offset := 54; offset <= 108; offset += 18 {
		block := raw[offset : offset+18]
		if block[0] == 0x00 && block[1] == 0x00 {
			// Monitor descriptor: tag 0xFC is Monitor Name.
			if block[3] == 0xFC && model == "" {
				name := strings.TrimSpace(string(bytes.TrimRight(block[5:18], "\x00\n\r ")))
				if name != "" {
					model = name
				}
			}
			continue
		}

		// Detailed Timing Descriptor fallback for physical size (mm) when cm bytes are 0.
		if inches == 0 {
			wMM := int(block[12]) | (int(block[14]>>4) << 8)
			hMM := int(block[13]) | (int(block[14]&0x0F) << 8)
			if wMM > 0 && hMM > 0 {
				inches = roundOneDecimal(math.Hypot(float64(wMM), float64(hMM)) / 25.4)
			}
		}
	}

	return model, inches, model != "" || inches > 0
}

func roundOneDecimal(v float64) float64 {
	return math.Round(v*10) / 10
}
