package linux

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"net/url"
	"path"
	"strings"
)

const (
	ippVersionMajor = 1
	ippVersionMinor = 1

	ippOpGetJobs = 0x000A

	ippTagOperationAttrs = 0x01
	ippTagJobAttrs       = 0x02
	ippTagEnd            = 0x03

	ippTagInteger = 0x21
	ippTagEnum    = 0x23
	ippTagText    = 0x41
	ippTagName    = 0x42
	ippTagKeyword = 0x44
	ippTagURI     = 0x45
	ippTagCharset = 0x47
	ippTagLang    = 0x48
)

// cupsJob holds privacy-safe completed print job metadata returned by IPP Get-Jobs.
// By design, job-name and job-originating-user-name are never requested or parsed.
type cupsJob struct {
	ID                   int64
	PrinterName          string
	ImpressionsCompleted int
	SheetsCompleted      int
	ColorMode            string
}

func (j cupsJob) pages() int {
	if j.ImpressionsCompleted > 0 {
		return j.ImpressionsCompleted
	}
	if j.SheetsCompleted > 0 {
		return j.SheetsCompleted
	}
	return 0
}

func encodeIPPGetJobsRequest(requestID uint32) []byte {
	var buf bytes.Buffer
	buf.Grow(256)

	buf.WriteByte(ippVersionMajor)
	buf.WriteByte(ippVersionMinor)
	_ = binary.Write(&buf, binary.BigEndian, uint16(ippOpGetJobs))
	_ = binary.Write(&buf, binary.BigEndian, requestID)

	buf.WriteByte(ippTagOperationAttrs)
	writeIPPStringAttr(&buf, ippTagCharset, "attributes-charset", "utf-8")
	writeIPPStringAttr(&buf, ippTagLang, "attributes-natural-language", "en")
	writeIPPStringAttr(&buf, ippTagURI, "printer-uri", "ipp://localhost/")
	writeIPPStringAttr(&buf, ippTagKeyword, "which-jobs", "completed")

	// Privacy by Design: explicitly request only non-identifying counters and printer URI.
	writeIPPStringAttr(&buf, ippTagKeyword, "requested-attributes", "job-id")
	writeIPPStringAttr(&buf, ippTagKeyword, "", "job-printer-uri")
	writeIPPStringAttr(&buf, ippTagKeyword, "", "job-media-sheets-completed")
	writeIPPStringAttr(&buf, ippTagKeyword, "", "job-impressions-completed")
	writeIPPStringAttr(&buf, ippTagKeyword, "", "print-color-mode")

	buf.WriteByte(ippTagEnd)
	return buf.Bytes()
}

func writeIPPStringAttr(buf *bytes.Buffer, tag byte, name, value string) {
	buf.WriteByte(tag)
	_ = binary.Write(buf, binary.BigEndian, uint16(len(name)))
	buf.WriteString(name)
	_ = binary.Write(buf, binary.BigEndian, uint16(len(value)))
	buf.WriteString(value)
}

func decodeIPPGetJobsResponse(data []byte) ([]cupsJob, error) {
	if len(data) < 8 {
		return nil, fmt.Errorf("ipp response too short: %d bytes", len(data))
	}
	statusCode := binary.BigEndian.Uint16(data[2:4])
	if statusCode >= 0x0100 {
		return nil, fmt.Errorf("ipp error status: 0x%04x", statusCode)
	}

	var (
		jobs         []cupsJob
		current      cupsJob
		inJobGroup   bool
		lastAttrName string
	)
	flushJob := func() {
		if inJobGroup && current.ID > 0 {
			jobs = append(jobs, current)
		}
		current = cupsJob{}
	}

	i := 8
	for i < len(data) {
		tag := data[i]
		i++

		if tag == ippTagEnd {
			flushJob()
			break
		}
		if tag < 0x10 {
			flushJob()
			inJobGroup = (tag == ippTagJobAttrs)
			lastAttrName = ""
			continue
		}

		if i+2 > len(data) {
			return nil, fmt.Errorf("truncated ipp attribute name length")
		}
		nameLen := int(binary.BigEndian.Uint16(data[i : i+2]))
		i += 2
		if i+nameLen > len(data) {
			return nil, fmt.Errorf("truncated ipp attribute name")
		}
		if nameLen > 0 {
			lastAttrName = string(data[i : i+nameLen])
		}
		i += nameLen

		if i+2 > len(data) {
			return nil, fmt.Errorf("truncated ipp attribute value length")
		}
		valLen := int(binary.BigEndian.Uint16(data[i : i+2]))
		i += 2
		if i+valLen > len(data) {
			return nil, fmt.Errorf("truncated ipp attribute value")
		}
		val := data[i : i+valLen]
		i += valLen

		if !inJobGroup {
			continue
		}

		switch lastAttrName {
		case "job-id":
			if (tag == ippTagInteger || tag == ippTagEnum) && len(val) == 4 {
				current.ID = int64(int32(binary.BigEndian.Uint32(val)))
			}
		case "job-impressions-completed":
			if tag == ippTagInteger && len(val) == 4 {
				current.ImpressionsCompleted = int(int32(binary.BigEndian.Uint32(val)))
			}
		case "job-media-sheets-completed":
			if tag == ippTagInteger && len(val) == 4 {
				current.SheetsCompleted = int(int32(binary.BigEndian.Uint32(val)))
			}
		case "job-printer-uri":
			if isStringIPPTag(tag) {
				current.PrinterName = printerNameFromURI(string(val))
			}
		case "print-color-mode":
			if isStringIPPTag(tag) {
				current.ColorMode = strings.ToLower(strings.TrimSpace(string(val)))
			}
		}
	}

	return jobs, nil
}

func isStringIPPTag(tag byte) bool {
	return tag == ippTagURI || tag == ippTagKeyword || tag == ippTagName || tag == ippTagText
}

func printerNameFromURI(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "unknown"
	}
	u, err := url.Parse(raw)
	if err == nil && u.Path != "" {
		base := path.Base(u.Path)
		if base != "" && base != "/" && base != "." {
			return base
		}
	}
	return raw
}
