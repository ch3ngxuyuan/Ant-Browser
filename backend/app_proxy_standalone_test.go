package backend

import (
	"ant-chrome/backend/internal/browser"
	"ant-chrome/backend/internal/config"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"
	"time"
)

func TestStandaloneProxyBridgeValidations(t *testing.T) {
	app := NewApp(t.TempDir())
	app.config = config.DefaultConfig()
	app.browserMgr = browser.NewManager(app.config, app.appRoot)

	// 1. 空 ID 测试
	_, err := app.BrowserProxyStartStandaloneBridge("", 0)
	if err == nil || !strings.Contains(err.Error(), "不能为空") {
		t.Fatalf("expected error for empty proxyId, got: %v", err)
	}

	// 2. 非法端口测试
	_, err = app.BrowserProxyStartStandaloneBridge("proxy-1", -1)
	if err == nil || !strings.Contains(err.Error(), "1-65535") {
		t.Fatalf("expected error for negative port, got: %v", err)
	}
	_, err = app.BrowserProxyStartStandaloneBridge("proxy-1", 70000)
	if err == nil || !strings.Contains(err.Error(), "1-65535") {
		t.Fatalf("expected error for port > 65535, got: %v", err)
	}

	// 3. 节点不存在测试
	_, err = app.BrowserProxyStartStandaloneBridge("non-existent-id", 0)
	if err == nil || !strings.Contains(err.Error(), "未找到") {
		t.Fatalf("expected error for non-existent proxy, got: %v", err)
	}

	// 4. 停止不存在的桥接
	stopped, err := app.BrowserProxyStopStandaloneBridge("non-existent-id")
	if err != nil {
		t.Fatalf("unexpected error when stopping non-existent bridge: %v", err)
	}
	if stopped {
		t.Fatalf("expected stopped=false for non-existent bridge, got true")
	}

	// 5. 空列表测试
	list := app.BrowserProxyListStandaloneBridges()
	if len(list) != 0 {
		t.Fatalf("expected empty list, got %d items", len(list))
	}
}

func TestStandaloneProxyBridgeFixedPortForwardAndRelease(t *testing.T) {
	// 启动模拟上游 TCP 回显服务
	upstreamLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen upstream failed: %v", err)
	}
	defer upstreamLn.Close()
	go func() {
		for {
			c, acceptErr := upstreamLn.Accept()
			if acceptErr != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				_, _ = io.Copy(conn, conn)
			}(c)
		}
	}()

	// 预先申请一个空闲固定端口
	probeLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("allocate fixed port failed: %v", err)
	}
	fixedPort := probeLn.Addr().(*net.TCPAddr).Port
	_ = probeLn.Close()

	app := NewApp(t.TempDir())
	app.config = config.DefaultConfig()
	app.config.Browser.Proxies = []config.BrowserProxy{
		{
			ProxyId:     "fixed-port-test",
			ProxyName:   "测试直连SOCKS5节点",
			ProxyConfig: fmt.Sprintf("socks5://%s", upstreamLn.Addr().String()),
		},
	}
	app.browserMgr = browser.NewManager(app.config, app.appRoot)
	defer app.clearStandaloneProxyBridges()

	res, err := app.BrowserProxyStartStandaloneBridge("fixed-port-test", fixedPort)
	if err != nil {
		t.Fatalf("start standalone bridge with fixed port failed: %v", err)
	}
	if !res.Ok || res.Port != fixedPort || res.Host != "127.0.0.1" {
		t.Fatalf("unexpected standalone bridge result: %+v", res)
	}

	// 验证固定端口确实可以转发流量到上游
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", fixedPort), 2*time.Second)
	if err != nil {
		t.Fatalf("dial fixed port failed: %v", err)
	}
	_ = conn.SetDeadline(time.Now().Add(2 * time.Second))
	if _, err := conn.Write([]byte("ping")); err != nil {
		t.Fatalf("write failed: %v", err)
	}
	buf := make([]byte, 4)
	if _, err := io.ReadFull(conn, buf); err != nil {
		t.Fatalf("read failed: %v", err)
	}
	_ = conn.Close()
	if string(buf) != "ping" {
		t.Fatalf("expected echo 'ping', got %q", string(buf))
	}

	// 停止桥接并验证固定端口已释放
	stopped, err := app.BrowserProxyStopStandaloneBridge("fixed-port-test")
	if err != nil || !stopped {
		t.Fatalf("stop standalone bridge failed: stopped=%v err=%v", stopped, err)
	}
	rebindLn, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", fixedPort))
	if err != nil {
		t.Fatalf("expected fixed port %d to be released after stop, got: %v", fixedPort, err)
	}
	_ = rebindLn.Close()
}
