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

	t.Run("unknown org conservatively rated as unknown", func(t *testing.T) {
		res := EvaluateIPPurity("AS153371 BACK WAVES LIMITED", nil, nil, nil, 150)
		if res.IPType != "unknown" || res.PurityScore != 58 || res.IsResidential || res.UsageLabel != "真人与代理混用" {
			t.Fatalf("unexpected unknown org assessment: %+v", res)
		}
	})

	t.Run("ipwho.is hosting connection type detected as datacenter", func(t *testing.T) {
		raw := []byte(`{
			"ip": "103.151.173.207",
			"success": true,
			"country": "Japan",
			"country_code": "JP",
			"region": "Tokyo",
			"city": "Tokyo",
			"connection": {
				"asn": 134972,
				"org": "KIDC LIMITED",
				"isp": "IKUUU NETWORK LTD",
				"type": "hosting"
			}
		}`)
		info, err := ParseMultiChannelProbeBody(raw)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if info.ConnectionType != "hosting" || info.IsHosting == nil || !*info.IsHosting {
			t.Fatalf("expected hosting flag from connection.type, got: %+v", info)
		}
		result := map[string]interface{}{}
		enrichIPHealthMapWithPurity(result, info, 120)
		if result["ipType"] != "datacenter" || result["purityScore"] != int64(34) || result["isResidential"] != false {
			t.Fatalf("expected datacenter purity=34, got: %+v", result)
		}
	})

	t.Run("ipwho.is isp connection type rated as residential_isp", func(t *testing.T) {
		raw := []byte(`{
			"ip": "198.51.100.20",
			"success": true,
			"country": "Japan",
			"country_code": "JP",
			"connection": {
				"org": "Regional Fiber Co",
				"isp": "Regional Fiber Co",
				"type": "isp"
			}
		}`)
		info, err := ParseMultiChannelProbeBody(raw)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		result := map[string]interface{}{}
		enrichIPHealthMapWithPurity(result, info, 100)
		if result["ipType"] != "residential_isp" || result["purityScore"] != int64(84) || result["isResidential"] != true {
			t.Fatalf("expected residential_isp purity=84, got: %+v", result)
		}
	})

	t.Run("proxy flag reduces score", func(t *testing.T) {
		isProxy := true
		res := EvaluateIPPurity("AS7922 Comcast Cable Communications", nil, &isProxy, nil, 3500)
		if res.PurityScore != 70 || res.UsageLabel != "真人与代理混用" {
			t.Fatalf("unexpected penalized assessment: %+v", res)
		}
	})

	t.Run("ippure datacenter broadcast penalized", func(t *testing.T) {
		result := map[string]interface{}{
			"ip":             "172.233.84.72",
			"asOrganization": "Linode",
			"fraudScore":     float64(30),
			"isResidential":  false,
			"isBroadcast":    true,
		}
		enrichIPHealthMapWithPurity(result, nil, 100)
		if result["purityScore"] != int64(35) || result["ipType"] != "datacenter" || result["_heuristic"] != false {
			t.Fatalf("expected penalized datacenter broadcast purity=35, got: %+v", result)
		}
	})

	t.Run("ippure native residential keeps score", func(t *testing.T) {
		result := map[string]interface{}{
			"ip":             "198.51.100.88",
			"asOrganization": "Comcast",
			"fraudScore":     float64(15),
			"isResidential":  true,
			"isBroadcast":    false,
		}
		enrichIPHealthMapWithPurity(result, nil, 100)
		if result["purityScore"] != int64(85) || result["ipType"] != "residential" || result["_heuristic"] != false {
			t.Fatalf("expected native residential purity=85, got: %+v", result)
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
