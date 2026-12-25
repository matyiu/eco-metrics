package tray

// IconPixmap matches the D-Bus signature (iiay) used by org.kde.StatusNotifierItem.
type IconPixmap struct {
	Width  int32
	Height int32
	Data   []byte // ARGB32 big-endian (network byte order)
}

const iconSize = 22

// buildCircleIcon generates a crisp anti-aliased 22x22 ARGB32 filled circle icon.
func buildCircleIcon(r, g, b byte) []IconPixmap {
	data := make([]byte, iconSize*iconSize*4)
	const cx = (float64(iconSize) - 1) / 2.0
	const cy = (float64(iconSize) - 1) / 2.0
	const radius = 8.0

	for y := range iconSize {
		for x := range iconSize {
			dx := float64(x) - cx
			dy := float64(y) - cy
			dist := dx*dx + dy*dy

			var alpha byte
			outer := (radius + 0.8) * (radius + 0.8)
			inner := (radius - 0.8) * (radius - 0.8)
			switch {
			case dist <= inner:
				alpha = 255
			case dist < outer:
				frac := 1.0 - (dist-inner)/(outer-inner)
				alpha = byte(frac * 255)
			default:
				alpha = 0
			}

			// Subtle white inner ring for crisp readability on light and dark panels.
			pr, pg, pb := r, g, b
			if dist >= 4.0*4.0 && dist <= 5.2*5.2 && alpha > 0 {
				pr, pg, pb = 255, 255, 255
			}

			off := (y*iconSize + x) * 4
			data[off+0] = alpha
			data[off+1] = pr
			data[off+2] = pg
			data[off+3] = pb
		}
	}

	return []IconPixmap{{
		Width:  iconSize,
		Height: iconSize,
		Data:   data,
	}}
}

func iconForState(state TrayState) []IconPixmap {
	switch state {
	case TrayStateRunning:
		return buildCircleIcon(0x10, 0xb9, 0x81) // emerald-500
	case TrayStatePaused, TrayStateSuspended:
		return buildCircleIcon(0xf5, 0x9e, 0x0b) // amber-500
	case TrayStateSetupRequired:
		return buildCircleIcon(0x3b, 0x82, 0xf6) // blue-500
	default:
		return buildCircleIcon(0x64, 0x74, 0x8b) // slate-500
	}
}
