package backend

import (
	"fmt"
	"io"
	"net"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"ant-chrome/backend/internal/logger"
)

// StandaloneProxyBridgeResult 独立本地 SOCKS5 代理桥接结果
type StandaloneProxyBridgeResult struct {
	ProxyID   string `json:"proxyId"`
	ProxyName string `json:"proxyName"`
	Ok        bool   `json:"ok"`
	Engine    string `json:"engine"`
	SocksURL  string `json:"socksUrl"`
	Host      string `json:"host"`
	Port      int    `json:"port"`
	Error     string `json:"error,omitempty"`
	StartedAt string `json:"startedAt,omitempty"`
}

type standaloneTCPForwarder struct {
	listener   net.Listener
	targetAddr string

	mu     sync.Mutex
	closed bool
	conns  map[net.Conn]struct{}
}

func newStandaloneTCPForwarder(listener net.Listener, targetAddr string) *standaloneTCPForwarder {
	f := &standaloneTCPForwarder{
		listener:   listener,
		targetAddr: targetAddr,
		conns:      make(map[net.Conn]struct{}),
	}
	go f.serve()
	return f
}

func (f *standaloneTCPForwarder) serve() {
	for {
		conn, err := f.listener.Accept()
		if err != nil {
			return
		}
		go f.handleConn(conn)
	}
}

func (f *standaloneTCPForwarder) trackConn(conn net.Conn) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.closed {
		return false
	}
	f.conns[conn] = struct{}{}
	return true
}

func (f *standaloneTCPForwarder) untrackConn(conn net.Conn) {
	f.mu.Lock()
	delete(f.conns, conn)
	f.mu.Unlock()
}

func (f *standaloneTCPForwarder) handleConn(clientConn net.Conn) {
	if !f.trackConn(clientConn) {
		_ = clientConn.Close()
		return
	}
	defer func() {
		f.untrackConn(clientConn)
		_ = clientConn.Close()
	}()

	upstreamConn, err := net.DialTimeout("tcp", f.targetAddr, 10*time.Second)
	if err != nil {
		return
	}
	if !f.trackConn(upstreamConn) {
		_ = upstreamConn.Close()
		return
	}
	defer func() {
		f.untrackConn(upstreamConn)
		_ = upstreamConn.Close()
	}()

	done := make(chan struct{}, 2)
	go func() {
		_, _ = io.Copy(upstreamConn, clientConn)
		done <- struct{}{}
	}()
	go func() {
		_, _ = io.Copy(clientConn, upstreamConn)
		done <- struct{}{}
	}()
	<-done
	_ = clientConn.Close()
	_ = upstreamConn.Close()
}

func (f *standaloneTCPForwarder) Close() {
	if f == nil {
		return
	}
	f.mu.Lock()
	if f.closed {
		f.mu.Unlock()
		return
	}
	f.closed = true
	listener := f.listener
	conns := make([]net.Conn, 0, len(f.conns))
	for conn := range f.conns {
		conns = append(conns, conn)
	}
	f.conns = make(map[net.Conn]struct{})
	f.mu.Unlock()

	if listener != nil {
		_ = listener.Close()
	}
	for _, conn := range conns {
		_ = conn.Close()
	}
}

type standaloneBridgeItem struct {
	result    StandaloneProxyBridgeResult
	ref       profileProxyBridgeRef
	forwarder *standaloneTCPForwarder
}

var (
	standaloneBridgeMu    sync.Mutex
	standaloneBridgeItems = make(map[string]*standaloneBridgeItem)
)

// BrowserProxyStartStandaloneBridge 独立启动本地代理桥接（不启动浏览器）
// localPort > 0 时在 127.0.0.1:localPort 固定监听并转发至底层代理桥接；localPort == 0 时自动分配端口
func (a *App) BrowserProxyStartStandaloneBridge(proxyId string, localPort int) (StandaloneProxyBridgeResult, error) {
	log := logger.New("ProxyStandalone")
	proxyId = strings.TrimSpace(proxyId)
	if proxyId == "" {
		return StandaloneProxyBridgeResult{Error: "代理节点 ID 不能为空"}, fmt.Errorf("代理节点 ID 不能为空")
	}
	if localPort < 0 || localPort > 65535 {
		err := fmt.Errorf("本地端口必须在 1-65535 之间")
		return StandaloneProxyBridgeResult{ProxyID: proxyId, Error: err.Error()}, err
	}

	if a == nil || a.config == nil || a.browserMgr == nil {
		return StandaloneProxyBridgeResult{ProxyID: proxyId, Error: "代理服务未就绪"}, fmt.Errorf("代理服务未就绪")
	}

	standaloneBridgeMu.Lock()
	if existing, ok := standaloneBridgeItems[proxyId]; ok && existing != nil {
		standaloneBridgeMu.Unlock()
		return existing.result, nil
	}
	standaloneBridgeMu.Unlock()

	proxies := a.getLatestProxies()
	var targetProxy *BrowserProxy
	for _, p := range proxies {
		if strings.EqualFold(strings.TrimSpace(p.ProxyId), proxyId) {
			targetCopy := p
			targetProxy = &targetCopy
			break
		}
	}

	if targetProxy == nil {
		err := fmt.Errorf("未找到代理节点配置（ID=%s）", proxyId)
		log.Error("独立代理桥接失败：节点不存在", logger.F("proxy_id", proxyId))
		return StandaloneProxyBridgeResult{ProxyID: proxyId, Error: err.Error()}, err
	}

	rawConfig := strings.TrimSpace(targetProxy.ProxyConfig)
	if rawConfig == "" || strings.EqualFold(rawConfig, "direct://") {
		err := fmt.Errorf("直连模式无需开启本地 SOCKS5 代理")
		return StandaloneProxyBridgeResult{ProxyID: proxyId, ProxyName: targetProxy.ProxyName, Error: err.Error()}, err
	}

	var fixedListener net.Listener
	if localPort > 0 {
		ln, listenErr := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", localPort))
		if listenErr != nil {
			err := fmt.Errorf("本地端口 %d 已被占用或无法监听，请更换其他端口", localPort)
			log.Error("独立代理固定端口监听失败", logger.F("proxy_id", proxyId), logger.F("local_port", localPort), logger.F("error", listenErr.Error()))
			return StandaloneProxyBridgeResult{ProxyID: proxyId, ProxyName: targetProxy.ProxyName, Error: err.Error()}, err
		}
		fixedListener = ln
	}

	connectorType := a.defaultProxyConnectorType()
	proxyURL, bridgeRef, _, err := a.acquireBrowserProxyBridge(
		"standalone:"+proxyId,
		"独立代理:"+targetProxy.ProxyName,
		proxyId,
		rawConfig,
		proxies,
		connectorType,
	)

	if err != nil {
		if fixedListener != nil {
			_ = fixedListener.Close()
		}
		log.Error("独立代理桥接启动失败", logger.F("proxy_id", proxyId), logger.F("error", err.Error()))
		return StandaloneProxyBridgeResult{
			ProxyID:   proxyId,
			ProxyName: targetProxy.ProxyName,
			Error:     err.Error(),
		}, err
	}

	// 解析 host 和 port
	host := "127.0.0.1"
	port := 0
	displayURL := proxyURL
	var forwarder *standaloneTCPForwarder

	parsedURL, parseErr := url.Parse(proxyURL)
	if parseErr == nil {
		h, pStr, splitErr := net.SplitHostPort(parsedURL.Host)
		if splitErr == nil {
			host = h
			port, _ = strconv.Atoi(pStr)
		}
	}

	if fixedListener != nil {
		targetAddr := ""
		if parseErr == nil && strings.TrimSpace(parsedURL.Host) != "" {
			targetAddr = parsedURL.Host
		}
		if targetAddr == "" {
			_ = fixedListener.Close()
			a.releaseProxyBridgeRef(bridgeRef)
			err := fmt.Errorf("无法解析底层代理地址，固定端口转发启动失败")
			return StandaloneProxyBridgeResult{ProxyID: proxyId, ProxyName: targetProxy.ProxyName, Error: err.Error()}, err
		}

		forwarder = newStandaloneTCPForwarder(fixedListener, targetAddr)
		host = "127.0.0.1"
		port = localPort

		scheme := "socks5"
		if parseErr == nil && strings.TrimSpace(parsedURL.Scheme) != "" {
			scheme = parsedURL.Scheme
		}
		fixedURL := &url.URL{
			Scheme: scheme,
			Host:   fmt.Sprintf("127.0.0.1:%d", localPort),
		}
		if parseErr == nil && parsedURL.User != nil {
			fixedURL.User = parsedURL.User
		}
		displayURL = fixedURL.String()
	}

	result := StandaloneProxyBridgeResult{
		ProxyID:   proxyId,
		ProxyName: targetProxy.ProxyName,
		Ok:        true,
		Engine:    bridgeRef.Engine,
		SocksURL:  displayURL,
		Host:      host,
		Port:      port,
		StartedAt: time.Now().Format(time.RFC3339),
	}

	standaloneBridgeMu.Lock()
	if existing, ok := standaloneBridgeItems[proxyId]; ok && existing != nil {
		standaloneBridgeMu.Unlock()
		if forwarder != nil {
			forwarder.Close()
		}
		a.releaseProxyBridgeRef(bridgeRef)
		return existing.result, nil
	}
	standaloneBridgeItems[proxyId] = &standaloneBridgeItem{
		result:    result,
		ref:       bridgeRef,
		forwarder: forwarder,
	}
	standaloneBridgeMu.Unlock()

	log.Info("独立代理桥接已启动",
		logger.F("proxy_id", proxyId),
		logger.F("proxy_name", targetProxy.ProxyName),
		logger.F("socks_url", displayURL),
		logger.F("port", port),
		logger.F("fixed_port", localPort > 0),
	)

	return result, nil
}

// BrowserProxyStopStandaloneBridge 停止独立启动的本地代理桥接，释放端口与内核进程
func (a *App) BrowserProxyStopStandaloneBridge(proxyId string) (bool, error) {
	log := logger.New("ProxyStandalone")
	proxyId = strings.TrimSpace(proxyId)
	if proxyId == "" {
		return false, fmt.Errorf("代理节点 ID 不能为空")
	}

	standaloneBridgeMu.Lock()
	item, ok := standaloneBridgeItems[proxyId]
	if !ok || item == nil {
		standaloneBridgeMu.Unlock()
		return false, nil
	}
	delete(standaloneBridgeItems, proxyId)
	standaloneBridgeMu.Unlock()

	if item.forwarder != nil {
		item.forwarder.Close()
	}
	a.releaseProxyBridgeRef(item.ref)
	log.Info("独立代理桥接已停止", logger.F("proxy_id", proxyId), logger.F("port", item.result.Port))
	return true, nil
}

// BrowserProxyListStandaloneBridges 获取当前正在运行的所有独立代理桥接列表
func (a *App) BrowserProxyListStandaloneBridges() []StandaloneProxyBridgeResult {
	standaloneBridgeMu.Lock()
	defer standaloneBridgeMu.Unlock()

	results := make([]StandaloneProxyBridgeResult, 0, len(standaloneBridgeItems))
	for _, item := range standaloneBridgeItems {
		if item != nil && item.result.Ok {
			results = append(results, item.result)
		}
	}
	return results
}

// clearStandaloneProxyBridges 应用退出时清理所有独立代理桥接
func (a *App) clearStandaloneProxyBridges() {
	standaloneBridgeMu.Lock()
	items := make([]*standaloneBridgeItem, 0, len(standaloneBridgeItems))
	for _, item := range standaloneBridgeItems {
		if item != nil {
			items = append(items, item)
		}
	}
	standaloneBridgeItems = make(map[string]*standaloneBridgeItem)
	standaloneBridgeMu.Unlock()

	for _, item := range items {
		if item.forwarder != nil {
			item.forwarder.Close()
		}
		a.releaseProxyBridgeRef(item.ref)
	}
}
