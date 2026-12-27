//go:build !linux || !cgo

package main

import (
	"context"

	wailsRuntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

func showAsDialogWindow(ctx context.Context) {
	if ctx != nil {
		wailsRuntime.WindowShow(ctx)
	}
}
