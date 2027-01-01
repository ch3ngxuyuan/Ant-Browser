package proxy

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/netip"
	"strings"
	"time"
)

// DefaultFallbackIPProbeURLs 多渠道探测链：
// 优先使用返回 connection.type（hosting/isp/business）的接口，再依次回退。
var DefaultFallbackIPProbeURLs = []string{
	"https://ipwho.is/",
	"https://ip.decodo.com/json?provider=IPinfo",
	"https://ipinfo.io/json",
	"https://ipwhois.app/json/",
	"https://api64.ipify.org?format=json",
	"https://checkip.amazonaws.com",
}

// DefaultSpeedExitIPProbeURLs 测速成功后用于轻量补充出口 IP 与归属地的探测地址（仅选快速稳定 JSON 接口）。
var DefaultSpeedExitIPProbeURLs = []string{
	"https://ipinfo.io/json",
	"https://ipwho.is/",
}

var datacenterKeywords = []string{
	"amazon", "aws", "digitalocean", "vultr", "choopa", "linode", "akamai connected cloud",
	"hetzner", "ovh", "contabo", "google cloud", "google llc", "microsoft", "azure",
	"alibaba", "aliyun", "tencent", "oracle", "datacamp", "m247", "tzulo", "psychz",
	"sharktech", "zenlayer", "cogent", "leaseweb", "hostinger", "kamatera", "upcloud",
	"constant company", "velia.net", "melbicom", "latitude.sh", "equinix",
	"cloudflare", "packethub", "cdn77", "serverius", "frantech", "buyvm", "gcore",
	"racknerd", "hostwinds", "bandwagon", "it7", "scaleway",
	"ionos", "colocrossing", "quadranet", "multacom", "hosthatch",
	"dmit", "xtom", "misaka", "netcup", "clawcloud", "akari", "rackspace", "softlayer",
	"ikuuu", "nearoute", "kidc",
	"datacenter", "data center", "hosting", "cloud", "vps", "colocation", "idc",
	"proxy", "vpn", "cdn",
}

var residentialISPKeywords = []string{
	"comcast", "xfinity", "at&t", "charter", "spectrum", "verizon", "cox communications",
	"frontier", "centurylink", "lumen", "optimum", "altice", "mediacom", "windstream",
	"deutsche telekom", "vodafone", "british telecommunications", "bt ", "virgin media",
	"sky uk", "orange", "free sas", "sfr", "bouygues", "telefonica", "movistar",
	"kpn", "ziggo", "swisscom", "telia", "ntt", "softbank", "kddi", "docomo",
	"korea telecom", "sk broadband", "lg uplus", "singtel", "starhub", "m1 limited",
	"chunghwa", "hinet", "rogers", "bell canada", "telus", "shaw", "telstra", "optus",
	"china telecom", "china unicom", "china mobile", "chinanet", "pccw", "hkbn",
}

var mobileCarrierKeywords = []string{
	"t-mobile", "verizon wireless", "at&t mobility", "sprint", "docomo",
	"vodafone mobile", "ee limited", "three uk", "o2 uk", "china mobile",
	"cellular", "wireless", "mobile broadband",
}

var ipTypeLabels = map[string]string{
	"mobile":          "移动蜂窝 / 4G·5G",
	"residential":     "原生家宽 / 住宅",
	"residential_isp": "本土宽带 / ISP",
	"business":        "商宽 / 企业专线",
	"datacenter":      "机房 / 云服务器",
	"unknown":         "待识别网络类型",
}

// IPPurityAssessment 启发式 IP 纯净度评估结果。
type IPPurityAssessment struct {
	IPType        string `json:"ipType"`
	IPTypeLabel   string `json:"ipTypeLabel"`
	PurityScore   int64  `json:"purityScore"`
	FraudScore    int64  `json:"fraudScore"`
	UsageLabel    string `json:"usageLabel"`
	IsResidential bool   `json:"isResidential"`
	Heuristic     bool   `json:"heuristic"`
}

// ExitIPInfo 轻量出口 IP 与归属地信息。
type ExitIPInfo struct {
	IP             string
	Country        string
	CountryCode    string
	Region         string
	City           string
	Timezone       string
	AsOrganization string
	ISP            string
	ConnectionType string
	IsHosting      *bool
	IsProxy        *bool
	IsMobile       *bool
	SourceURL      string
	Raw            map[string]interface{}
}

// ClassifyIPOrg 根据 ASN/ISP 组织名称识别 IP 网络类型。
// 未命中明确家宽/移动/机房特征时保守返回 unknown，避免将小众机房误判为高纯净家宽。
func ClassifyIPOrg(org string) (string, string) {
	clean := strings.TrimSpace(org)
	if clean == "" {
		return "unknown", ipTypeLabels["unknown"]
	}
	low := strings.ToLower(clean)
	for _, kw := range datacenterKeywords {
		if strings.Contains(low, kw) {
			return "datacenter", ipTypeLabels["datacenter"]
		}
	}
	for _, kw := range mobileCarrierKeywords {
		if strings.Contains(low, kw) {
			return "mobile", ipTypeLabels["mobile"]
		}
	}
	for _, kw := range residentialISPKeywords {
		if strings.Contains(low, kw) {
			return "residential", ipTypeLabels["residential"]
		}
	}
	return "unknown", ipTypeLabels["unknown"]
}

// EvaluateIPPurity 根据组织名、网络标志位和延迟计算 0-100 纯净度评分及标签。
func EvaluateIPPurity(org string, isHosting *bool, isProxy *bool, isMobile *bool, latencyMs int64) IPPurityAssessment {
	return evaluateIPPurityWithContext(org, "", "", isHosting, isProxy, isMobile, latencyMs)
}

func evaluateIPPurityWithContext(org string, isp string, connType string, isHosting *bool, isProxy *bool, isMobile *bool, latencyMs int64) IPPurityAssessment {
	combinedOrg := strings.TrimSpace(strings.Join([]string{org, isp}, " "))
	ipType, _ := ClassifyIPOrg(combinedOrg)

	switch strings.ToLower(strings.TrimSpace(connType)) {
	case "hosting", "datacenter":
		ipType = "datacenter"
	case "mobile", "cellular":
		if ipType != "datacenter" {
			ipType = "mobile"
		}
	case "business", "corporate", "education":
		if ipType != "datacenter" {
			ipType = "business"
		}
	case "isp":
		if ipType == "unknown" {
			ipType = "residential_isp"
		}
	}

	if isHosting != nil && *isHosting {
		ipType = "datacenter"
	} else if isMobile != nil && *isMobile && ipType != "datacenter" {
		ipType = "mobile"
	}

	var score int64
	switch ipType {
	case "mobile":
		score = 94
	case "residential":
		score = 92
	case "residential_isp":
		score = 84
	case "business":
		score = 58
	case "datacenter":
		score = 34
	default:
		score = 58
	}

	if isProxy != nil && *isProxy {
		if ipType != "datacenter" {
			score -= 18
		} else {
			score -= 12
		}
	}
	if latencyMs > 3000 {
		score -= 4
	}
	if score < 5 {
		score = 5
	}
	if score > 99 {
		score = 99
	}

	usageLabel := "机器 / 爬虫高频段"
	if score >= 80 {
		usageLabel = "真人使用为主"
	} else if score >= 55 {
		usageLabel = "真人与代理混用"
	}

	label, ok := ipTypeLabels[ipType]
	if !ok {
		label = ipTypeLabels["unknown"]
	}

	return IPPurityAssessment{
		IPType:        ipType,
		IPTypeLabel:   label,
		PurityScore:   score,
		FraudScore:    100 - score,
		UsageLabel:    usageLabel,
		IsResidential: ipType == "residential" || ipType == "residential_isp" || ipType == "mobile",
		Heuristic:     true,
	}
}

// ParseMultiChannelProbeBody 统一解析 IPinfo / Decodo / ipwho.is / ipwhois.app / ipify / checkip 响应。
func ParseMultiChannelProbeBody(body []byte) (*ExitIPInfo, error) {
	text := strings.TrimSpace(string(body))
	if text == "" {
		return nil, fmt.Errorf("探测接口返回空内容")
	}

	if strings.HasPrefix(text, "{") {
		var payload map[string]interface{}
		if err := json.Unmarshal(body, &payload); err != nil {
			return nil, err
		}
		if success, ok := payload["success"].(bool); ok && !success {
			msg := mapString(payload, "message")
			if msg == "" {
				msg = "探测接口返回失败状态"
			}
			return nil, fmt.Errorf("%s", msg)
		}
		if strings.EqualFold(mapString(payload, "status"), "fail") {
			msg := mapString(payload, "message")
			if msg == "" {
				msg = "探测接口返回失败状态"
			}
			return nil, fmt.Errorf("%s", msg)
		}

		rawIP := extractProbeIP(payload)
		if idx := strings.Index(rawIP, ","); idx >= 0 {
			rawIP = strings.TrimSpace(rawIP[:idx])
		}
		addr, err := netip.ParseAddr(rawIP)
		if err != nil {
			return nil, fmt.Errorf("无效出口 IP: %q", rawIP)
		}

		country, countryCode := extractProbeCountry(payload)
		region := extractProbeRegion(payload)
		city := extractProbeCity(payload)
		timezone := extractProbeTimezone(payload)
		org := extractProbeOrg(payload)

		info := &ExitIPInfo{
			IP:             addr.String(),
			Country:        country,
			CountryCode:    countryCode,
			Region:         region,
			City:           city,
			Timezone:       timezone,
			AsOrganization: org,
			ISP:            extractProbeISP(payload),
			ConnectionType: extractProbeConnectionType(payload),
			IsHosting:      extractOptionalBool(payload, "hosting"),
			IsProxy:        extractOptionalBool(payload, "proxy"),
			IsMobile:       extractOptionalBool(payload, "mobile"),
			Raw:            payload,
		}
		// 兼容 ipwho.is 的 connection.type（hosting / isp / business / mobile）
		if info.IsHosting == nil {
			switch strings.ToLower(info.ConnectionType) {
			case "hosting", "datacenter":
				v := true
				info.IsHosting = &v
			}
		}
		if info.IsMobile == nil {
			switch strings.ToLower(info.ConnectionType) {
			case "mobile", "cellular":
				v := true
				info.IsMobile = &v
			}
		}
		// 兼容 ipwho.is 的 security 子对象
		if sec, ok := payload["security"].(map[string]interface{}); ok {
			if info.IsProxy == nil {
				if v := extractOptionalBool(sec, "proxy"); v != nil {
					info.IsProxy = v
				} else if v := extractOptionalBool(sec, "vpn"); v != nil {
					info.IsProxy = v
				}
			}
			if info.IsHosting == nil {
				info.IsHosting = extractOptionalBool(sec, "hosting")
			}
		}
		return info, nil
	}

	firstLine := strings.TrimSpace(strings.SplitN(text, "\n", 2)[0])
	addr, err := netip.ParseAddr(firstLine)
	if err != nil {
		return nil, fmt.Errorf("无法解析纯文本出口 IP: %q", firstLine)
	}
	return &ExitIPInfo{
		IP:  addr.String(),
		Raw: map[string]interface{}{"ip": addr.String()},
	}, nil
}

func extractProbeIP(payload map[string]interface{}) string {
	if ipObj, ok := payload["ip"].(map[string]interface{}); ok {
		if v := firstNonEmpty(mapString(ipObj, "ip"), mapString(ipObj, "address")); v != "" {
			return v
		}
	}
	return firstNonEmpty(
		mapString(payload, "ip"),
		mapString(payload, "query"),
		mapString(payload, "origin"),
	)
}

func extractProbeCountry(payload map[string]interface{}) (country string, countryCode string) {
	if cObj, ok := payload["country"].(map[string]interface{}); ok {
		countryCode = strings.ToUpper(firstNonEmpty(mapString(cObj, "code"), mapString(cObj, "iso_code")))
		country = firstNonEmpty(mapString(cObj, "name"), countryCode)
		return country, countryCode
	}
	countryCode = strings.ToUpper(firstNonEmpty(
		mapString(payload, "country_code"),
		mapString(payload, "countryCode"),
	))
	rawCountry := mapString(payload, "country")
	if countryCode == "" && len(rawCountry) == 2 {
		countryCode = strings.ToUpper(rawCountry)
	}
	country = firstNonEmpty(rawCountry, countryCode)
	return country, countryCode
}

func extractProbeRegion(payload map[string]interface{}) string {
	if rObj, ok := payload["region"].(map[string]interface{}); ok {
		return firstNonEmpty(mapString(rObj, "name"), mapString(rObj, "code"))
	}
	return firstNonEmpty(mapString(payload, "region"), mapString(payload, "regionName"))
}

func extractProbeCity(payload map[string]interface{}) string {
	if cObj, ok := payload["city"].(map[string]interface{}); ok {
		return mapString(cObj, "name")
	}
	return mapString(payload, "city")
}

func extractProbeTimezone(payload map[string]interface{}) string {
	if tzStr, ok := payload["timezone"].(string); ok && strings.TrimSpace(tzStr) != "" {
		return strings.TrimSpace(tzStr)
	}
	if tzObj, ok := payload["timezone"].(map[string]interface{}); ok {
		if v := firstNonEmpty(mapString(tzObj, "id"), mapString(tzObj, "name")); v != "" {
			return v
		}
	}
	if locObj, ok := payload["location"].(map[string]interface{}); ok {
		return firstNonEmpty(mapString(locObj, "time_zone"), mapString(locObj, "timezone"))
	}
	return ""
}

func extractProbeOrg(payload map[string]interface{}) string {
	if v := firstNonEmpty(
		mapString(payload, "asOrganization"),
		mapString(payload, "org"),
		mapString(payload, "isp"),
		mapString(payload, "as"),
	); v != "" {
		return v
	}
	if asnObj, ok := payload["asn"].(map[string]interface{}); ok {
		if v := firstNonEmpty(mapString(asnObj, "name"), mapString(asnObj, "org")); v != "" {
			return v
		}
	}
	if connObj, ok := payload["connection"].(map[string]interface{}); ok {
		return firstNonEmpty(mapString(connObj, "org"), mapString(connObj, "isp"))
	}
	return ""
}

func extractProbeISP(payload map[string]interface{}) string {
	if v := mapString(payload, "isp"); v != "" {
		return v
	}
	if connObj, ok := payload["connection"].(map[string]interface{}); ok {
		return mapString(connObj, "isp")
	}
	return ""
}

func extractProbeConnectionType(payload map[string]interface{}) string {
	if connObj, ok := payload["connection"].(map[string]interface{}); ok {
		if v := mapString(connObj, "type"); v != "" {
			return v
		}
	}
	if asnObj, ok := payload["asn"].(map[string]interface{}); ok {
		if v := mapString(asnObj, "type"); v != "" {
			return v
		}
	}
	return ""
}

func extractOptionalBool(payload map[string]interface{}, key string) *bool {
	raw, ok := payload[key]
	if !ok || raw == nil {
		return nil
	}
	if b, ok := raw.(bool); ok {
		val := b
		return &val
	}
	return nil
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

// enrichIPHealthMapWithPurity 为已解析的 IP 健康结果补齐纯净度字段。
// 若结果已含上游 fraudScore（如 ippure），保留上游数值并补充 purityScore；
// 否则使用 Moltskin 启发式评估并填充 fraudScore / isResidential / purityScore 等字段。
func enrichIPHealthMapWithPurity(result map[string]interface{}, info *ExitIPInfo, latencyMs int64) {
	if result == nil {
		return
	}
	if info != nil {
		if strings.TrimSpace(mapString(result, "ip")) == "" && info.IP != "" {
			result["ip"] = info.IP
		}
		if strings.TrimSpace(mapString(result, "country")) == "" && info.Country != "" {
			result["country"] = info.Country
		}
		if strings.TrimSpace(mapString(result, "countryCode")) == "" && info.CountryCode != "" {
			result["countryCode"] = info.CountryCode
		}
		if strings.TrimSpace(mapString(result, "region")) == "" && info.Region != "" {
			result["region"] = info.Region
		}
		if strings.TrimSpace(mapString(result, "city")) == "" && info.City != "" {
			result["city"] = info.City
		}
		if strings.TrimSpace(mapString(result, "timezone")) == "" && info.Timezone != "" {
			result["timezone"] = info.Timezone
		}
		if strings.TrimSpace(mapString(result, "asOrganization")) == "" && info.AsOrganization != "" {
			result["asOrganization"] = info.AsOrganization
		}
	}

	_, hasFraudScore := result["fraudScore"]
	org := mapString(result, "asOrganization")
	if hasFraudScore {
		fraud := extractInt64FromAny(result["fraudScore"])
		purity := 100 - fraud
		if purity < 0 {
			purity = 0
		}
		if purity > 100 {
			purity = 100
		}
		isRes, hasIsRes := result["isResidential"].(bool)
		isBroadcast, _ := result["isBroadcast"].(bool)
		if hasIsRes && !isRes {
			purity -= 25
			if purity > 55 {
				purity = 55
			}
		}
		if isBroadcast {
			purity -= 10
		}
		if fraud >= 100 {
			purity = 0
		} else if purity < 5 {
			purity = 5
		}
		result["purityScore"] = purity
		ipType, label := ClassifyIPOrg(org)
		if hasIsRes {
			if isRes && ipType == "datacenter" {
				ipType = "residential"
				label = ipTypeLabels["residential"]
			} else if !isRes && ipType != "datacenter" {
				ipType = "datacenter"
				label = ipTypeLabels["datacenter"]
			}
		}
		result["ipType"] = ipType
		result["ipTypeLabel"] = label
		if purity >= 80 {
			result["usageLabel"] = "真人使用为主"
		} else if purity >= 55 {
			result["usageLabel"] = "真人与代理混用"
		} else {
			result["usageLabel"] = "机器 / 爬虫高频段"
		}
		result["_heuristic"] = false
		return
	}

	var isHosting, isProxy, isMobile *bool
	var isp, connType string
	if info != nil {
		isHosting = info.IsHosting
		isProxy = info.IsProxy
		isMobile = info.IsMobile
		isp = info.ISP
		connType = info.ConnectionType
	}
	assessment := evaluateIPPurityWithContext(org, isp, connType, isHosting, isProxy, isMobile, latencyMs)
	result["fraudScore"] = assessment.FraudScore
	result["purityScore"] = assessment.PurityScore
	result["isResidential"] = assessment.IsResidential
	if _, ok := result["isBroadcast"]; !ok {
		result["isBroadcast"] = false
	}
	result["ipType"] = assessment.IPType
	result["ipTypeLabel"] = assessment.IPTypeLabel
	result["usageLabel"] = assessment.UsageLabel
	result["_heuristic"] = true
}

func extractInt64FromAny(v interface{}) int64 {
	switch item := v.(type) {
	case int:
		return int64(item)
	case int64:
		return item
	case float64:
		return int64(math.Round(item))
	case json.Number:
		if n, err := item.Int64(); err == nil {
			return n
		}
	}
	return 0
}

// probeExitIPWithClient 复用已建立的代理 http.Client，轻量探测出口 IP 与归属地。
// 用于测速成功后的补充信息，单次请求严格限时，失败不影响主测速结果。
func probeExitIPWithClient(client *http.Client, urls []string, perRequestTimeout time.Duration) (*ExitIPInfo, int64, error) {
	if client == nil {
		return nil, 0, fmt.Errorf("HTTP 客户端为空")
	}
	if len(urls) == 0 {
		urls = DefaultSpeedExitIPProbeURLs
	}
	if perRequestTimeout <= 0 {
		perRequestTimeout = 3 * time.Second
	}

	var lastErr error
	for _, targetURL := range urls {
		targetURL = strings.TrimSpace(targetURL)
		if targetURL == "" {
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), perRequestTimeout)
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		req.Header.Set("Accept", "application/json")
		req.Header.Set("User-Agent", "curl/8.7.1")

		start := time.Now()
		resp, err := client.Do(req)
		latency := time.Since(start).Milliseconds()
		if err != nil {
			cancel()
			lastErr = err
			continue
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 64*1024))
		_ = resp.Body.Close()
		cancel()
		if readErr != nil {
			lastErr = readErr
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			lastErr = fmt.Errorf("HTTP %d (%s)", resp.StatusCode, targetURL)
			continue
		}
		info, parseErr := ParseMultiChannelProbeBody(body)
		if parseErr != nil {
			lastErr = parseErr
			continue
		}
		info.SourceURL = targetURL
		return info, latency, nil
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("无可用探测地址")
	}
	return nil, 0, lastErr
}
