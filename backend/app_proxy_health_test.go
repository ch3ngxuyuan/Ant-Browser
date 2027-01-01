package backend

import (
	"ant-chrome/backend/internal/config"
	"testing"
)

func TestProxySpeedBatchConcurrencyClamp(t *testing.T) {
	app := NewApp("")
	app.config = config.DefaultConfig()
	app.config.ProxyCheck.SpeedConcurrency = 8

	cases := []struct {
		name      string
		requested int
		total     int
		want      int
	}{
		{"zero uses configured speedConcurrency", 0, 100, 8},
		{"zero never exceeds total", 0, 3, 3},
		{"explicit 20 runs at 20", 20, 100, 20},
		{"oversized request clamps to 20", 100, 100, 20},
		{"never exceeds total", 20, 3, 3},
		{"empty total", 20, 0, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := app.proxySpeedBatchConcurrency(tc.requested, tc.total); got != tc.want {
				t.Fatalf("proxySpeedBatchConcurrency(%d, %d) = %d, want %d", tc.requested, tc.total, got, tc.want)
			}
		})
	}
}
