package proxy

import (
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"ant-chrome/backend/internal/config"
)

func TestEvaluateIPPurity(t *testing.T) {
	t.Run("datacenter org", func(t *testing.T) {
		res := EvaluateIPPurity("AS14061 DigitalOcean, LLC", nil, nil, nil, 120)
		if res.IPType != "datacenter" || res.PurityScore != 34 || res.FraudScore != 66 || res.IsResidential {
			t.Fatalf("unexpected datacenter assessment: %+v", res)
		}
	})

	t.Run("residential org", func(t *testing.T) {
		res := EvaluateIPPurity("AS7922 Comcast Cable Communications, LLC", nil, nil, nil, 80)
		if res.IPType != "residential" || res.PurityScore != 92 || res.FraudScore != 8 || !res.IsResidential {
			t.Fatalf("unexpected residential assessment: %+v", res)
		}
	})

	t.Run("unknown isp defaults to residential_isp", func(t *testing.T) {
		res := EvaluateIPPurity("AS153371 BACK WAVES LIMITED", nil, nil, nil, 150)
		if res.IPType != "residential_isp" || res.PurityScore != 84 || res.UsageLabel != "真人使用为主" {
			t.Fatalf("unexpected residential_isp assessment: %+v", res)
		}
	})

	t.Run("proxy flag reduces score", func(t *testing.T) {
		isProxy := true
		res := EvaluateIPPurity("AS7922 Comcast Cable Communications", nil, &isProxy, nil, 3500)
		if res.PurityScore != 70 || res.UsageLabel != "真人与代理混用" {
			t.Fatalf("unexpected penalized assessment: %+v", res)
		}
	})
}

func TestParseMultiChannelProbeBody(t *testing.T) {
	t.Run("ipinfo flat json", func(t *testing.T) {
		raw := []byte(`{"ip":"142.249.39.79","city":"Los Angeles","region":"California","country":"US","org":"AS153371 BACK WAVES LIMITED"}`)
		info, err := ParseMultiChannelProbeBody(raw)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if info.IP != "142.249.39.79" || info.Country != "US" || info.Region != "California" || info.City != "Los Angeles" || info.AsOrganization != "AS153371 BACK WAVES LIMITED" {
			t.Fatalf("unexpected parsed info: %+v", info)
		}
	})

	t.Run("decodo nested json", func(t *testing.T) {
		raw := []byte(`{"ip":{"ip":"48.45.79.140"},"country":{"code":"US","name":"United States"},"region":{"name":"Texas"},"city":{"name":"Dallas"},"asn":{"name":"Microsoft Corporation"}}`)
		info, err := ParseMultiChannelProbeBody(raw)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if info.IP != "48.45.79.140" || info.CountryCode != "US" || info.Region != "Texas" || info.City != "Dallas" || info.AsOrganization != "Microsoft Corporation" {
			t.Fatalf("unexpected decodo info: %+v", info)
		}
	})

	t.Run("plain text ip", func(t *testing.T) {
		info, err := ParseMultiChannelProbeBody([]byte("1.2.3.4\n"))
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if info.IP != "1.2.3.4" {
			t.Fatalf("unexpected ip: %s", info.IP)
		}
	})
}

func TestProbeExitIPWithClientFallback(t *testing.T) {
	failSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "blocked", http.StatusForbidden)
	}))
	defer failSrv.Close()

	okSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ip":"203.0.113.5","country":"JP","region":"Tokyo","city":"Shibuya","org":"AS4713 NTT Communications"}`))
	}))
	defer okSrv.Close()

	info, _, err := probeExitIPWithClient(okSrv.Client(), []string{failSrv.URL, okSrv.URL}, 2*time.Second)
	if err != nil {
		t.Fatalf("expected fallback to succeed, got error: %v", err)
	}
	if info.IP != "203.0.113.5" || info.Country != "JP" || info.City != "Shibuya" {
		t.Fatalf("unexpected fallback info: %+v", info)
	}
}

func TestLiveLocalProxyHealthAndSpeed(t *testing.T) {
	proxyURL := os.Getenv("ANT_TEST_LOCAL_PROXY")
	if proxyURL == "" {
		t.Skip("set ANT_TEST_LOCAL_PROXY to run live proxy verification")
	}
	proxies := []config.BrowserProxy{
		{
			ProxyId:     "live-local-proxy",
			ProxyName:   "Local 7897",
			ProxyConfig: proxyURL,
		},
	}

	speed := SpeedTestWithConnector("live-local-proxy", proxies, nil, nil, nil, nil, config.BrowserConnectorXray, nil)
	t.Logf("SpeedTest => ok=%v latency=%dms engine=%s exitIP=%s loc=%s/%s/%s org=%s err=%s",
		speed.Ok, speed.LatencyMs, speed.Engine, speed.ExitIP, speed.ExitCountry, speed.ExitRegion, speed.ExitCity, speed.ExitOrg, speed.Error)
	if !speed.Ok {
		t.Fatalf("SpeedTest failed: %s", speed.Error)
	}
	if speed.ExitIP == "" {
		t.Fatalf("expected SpeedTest to populate ExitIP")
	}

	health, err := FetchIPHealthInfo("live-local-proxy", proxies, nil, nil, nil, nil, config.BrowserConnectorXray, &IPHealthConfig{
		URL:     DefaultIPHealthURL,
		Source:  "ip_health",
		Timeout: 10 * time.Second,
	})
	t.Logf("FetchIPHealthInfo => err=%v data=%+v", err, health)
	if err != nil {
		t.Fatalf("FetchIPHealthInfo failed: %v", err)
	}
	if mapString(health, "ip") == "" {
		t.Fatalf("expected ip in health result: %+v", health)
	}
}
