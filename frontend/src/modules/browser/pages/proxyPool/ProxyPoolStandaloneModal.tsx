import { useEffect, useState } from 'react'
import { Copy, Check, Play, PowerOff, ShieldCheck, Network } from 'lucide-react'
import { Button, Input, Modal, toast } from '../../../../shared/components'
import type { StandaloneProxyBridgeResult } from '../../types'
import type { ProxyDisplayInfo } from './helpers'
import { readStandalonePortPreference } from './storage'

interface ProxyPoolStandaloneModalProps {
  /** 准备开启本地代理的目标节点（未开启状态下弹出） */
  targetProxy: ProxyDisplayInfo | null
  /** 当前选中的独立本地代理信息（已开启状态下展示详情） */
  result: StandaloneProxyBridgeResult | null
  /** 是否正在开启该代理 */
  starting?: boolean
  /** 是否正在停止该代理 */
  stopping?: boolean
  /** 开启失败时的错误信息 */
  errorMessage?: string
  /** 关闭弹窗回调 */
  onClose: () => void
  /** 在弹窗中点击开启本地代理回调 */
  onStart: (record: ProxyDisplayInfo, localPort: number, useFixedPort: boolean) => void
  /** 停止该代理回调 */
  onStop: (proxyId: string) => void
}

/**
 * 独立本地 SOCKS5 代理开启确认与详情弹窗
 * - 未开启状态：展示节点说明与固定端口选项（默认自动加载上次使用的端口），点击开启按钮启动
 * - 已开启状态：展示本地监听的 127.0.0.1:PORT，提供一键复制配置与停止服务功能
 */
export function ProxyPoolStandaloneModal({
  targetProxy,
  result,
  starting = false,
  stopping = false,
  errorMessage = '',
  onClose,
  onStart,
  onStop,
}: ProxyPoolStandaloneModalProps) {
  const [copiedType, setCopiedType] = useState<string | null>(null)
  const [useFixedPort, setUseFixedPort] = useState(false)
  const [fixedPortInput, setFixedPortInput] = useState('')
  const [lastUsedPort, setLastUsedPort] = useState<number | null>(null)
  const [validationError, setValidationError] = useState('')

  const open = Boolean(result || targetProxy)

  // 每次打开“准备开启”弹窗时，自动加载当前代理节点上次使用的端口偏好
  useEffect(() => {
    if (!targetProxy || result) return
    const pref = readStandalonePortPreference(targetProxy.proxyId)
    setUseFixedPort(pref.useFixedPort)
    setLastUsedPort(pref.lastPort)
    setFixedPortInput(pref.lastPort ? String(pref.lastPort) : '')
    setValidationError('')
  }, [targetProxy?.proxyId, result])

  if (!open) return null

  // 复制文本到系统剪贴板，并提供临时高亮反馈
  const copyToClipboard = async (text: string, type: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedType(type)
      toast.success(`已复制${label}到剪贴板`)
      setTimeout(() => setCopiedType(null), 2000)
    } catch {
      toast.error('复制失败，请手动选择复制')
    }
  }

  const handleStartClick = () => {
    if (!targetProxy) return
    setValidationError('')

    let localPort = 0
    if (useFixedPort) {
      const trimmed = fixedPortInput.trim()
      if (!trimmed) {
        setValidationError('请输入固定端口号（1-65535），或取消勾选以自动分配端口')
        return
      }
      const parsed = Number(trimmed)
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        setValidationError('端口号必须是 1-65535 之间的整数')
        return
      }
      localPort = parsed
    }

    onStart(targetProxy, localPort, useFixedPort)
  }

  // 场景一：尚未开启，展示开启前提示框与固定端口设置
  if (!result && targetProxy) {
    const displayError = validationError || errorMessage
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="开启本地 SOCKS5 代理"
        width="520px"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={starting}>
              取消
            </Button>
            <Button
              size="sm"
              loading={starting}
              onClick={handleStartClick}
              className="flex items-center gap-1.5"
            >
              {!starting && <Play className="w-3.5 h-3.5" />}
              开启本地代理
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-sm">
          {/* 功能说明横幅 */}
          <div className="flex items-start gap-3 p-3 rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border-default)]">
            <Network className="w-5 h-5 text-[var(--color-accent)] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-medium text-[var(--color-text-primary)]">
                无需启动浏览器，在本地开启独立 SOCKS5 代理端口
              </p>
              <p className="text-xs text-[var(--color-text-muted)]">
                开启后可在本地通过 127.0.0.1 访问该节点，供 Telegram、Git、终端或其它客户端软件直接使用。
              </p>
            </div>
          </div>

          {/* 节点摘要 */}
          <div className="space-y-2 bg-[var(--color-bg-surface)] p-3 rounded-lg border border-[var(--color-border-default)]">
            <div className="flex items-center justify-between gap-3 py-1 border-b border-[var(--color-border-default)]">
              <span className="text-[var(--color-text-secondary)] shrink-0">代理节点</span>
              <span className="font-medium text-[var(--color-text-primary)] truncate" title={targetProxy.proxyName}>
                {targetProxy.proxyName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 py-1">
              <span className="text-[var(--color-text-secondary)] shrink-0">协议 / 服务器</span>
              <span className="font-mono text-xs text-[var(--color-text-primary)] truncate">
                {(targetProxy.type || '-').toUpperCase()} · {targetProxy.server || '-'}{targetProxy.port ? `:${targetProxy.port}` : ''}
              </span>
            </div>
          </div>

          {/* 固定端口选项 */}
          <div className="space-y-3 bg-[var(--color-bg-surface)] p-3 rounded-lg border border-[var(--color-border-default)]">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm font-medium text-[var(--color-text-primary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useFixedPort}
                  onChange={(event) => {
                    const checked = event.target.checked
                    setUseFixedPort(checked)
                    setValidationError('')
                    if (checked && !fixedPortInput.trim() && lastUsedPort) {
                      setFixedPortInput(String(lastUsedPort))
                    }
                  }}
                  className="w-4 h-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer"
                />
                固定端口
              </label>
              {lastUsedPort && (
                <span className="text-xs text-[var(--color-text-muted)] font-mono">
                  上次使用端口：{lastUsedPort}
                </span>
              )}
            </div>

            {useFixedPort ? (
              <div className="space-y-1.5">
                <Input
                  type="number"
                  min={1}
                  max={65535}
                  value={fixedPortInput}
                  onChange={(event) => {
                    setFixedPortInput(event.target.value)
                    if (validationError) setValidationError('')
                  }}
                  placeholder="请输入本地端口（1-65535），如 10808"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !starting) {
                      handleStartClick()
                    }
                  }}
                />
                <p className="text-xs text-[var(--color-text-muted)]">
                  监听地址固定为 <code className="font-mono">127.0.0.1:{fixedPortInput.trim() || '端口'}</code>，开启成功后会自动记住该端口。
                </p>
              </div>
            ) : (
              <p className="text-xs text-[var(--color-text-muted)]">
                未勾选固定端口时，系统将自动分配一个空闲的本地端口。
              </p>
            )}
          </div>

          {displayError && (
            <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-500">
              {displayError}
            </div>
          )}
        </div>
      </Modal>
    )
  }

  if (!result) return null

  // 场景二：已开启，展示本地 SOCKS5 代理详情与连接指导
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="本地 SOCKS5 代理已就绪"
      width="560px"
      footer={
        <div className="flex items-center justify-between w-full">
          <Button
            variant="danger"
            size="sm"
            loading={stopping}
            onClick={() => onStop(result.proxyId)}
            className="flex items-center gap-1.5"
          >
            <PowerOff className="w-3.5 h-3.5" />
            停止本地代理
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => copyToClipboard(result.socksUrl, 'all', '完整代理地址')}
              className="flex items-center gap-1.5"
            >
              {copiedType === 'all' ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
              复制完整地址
            </Button>
            <Button size="sm" onClick={onClose}>
              完成
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-sm">
        {/* 提示横幅 */}
        <div className="flex items-start gap-3 p-3 rounded-lg bg-[var(--color-bg-secondary)] border border-[var(--color-border-default)]">
          <ShieldCheck className="w-5 h-5 text-green-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-medium text-[var(--color-text-primary)]">
              本地代理内核已在后台稳定运行（无需开启浏览器）
            </p>
            <p className="text-xs text-[var(--color-text-muted)]">
              您可以直接把下方的 SOCKS5 代理信息填入 Telegram、Git、Navicat、Python 或各类外部客户端的网络设置中。
            </p>
          </div>
        </div>

        {/* 核心代理配置列表 */}
        <div className="space-y-2.5 bg-[var(--color-bg-surface)] p-3 rounded-lg border border-[var(--color-border-default)]">
          {/* 节点名称 */}
          <div className="flex items-center justify-between py-1 border-b border-[var(--color-border-default)]">
            <span className="text-[var(--color-text-secondary)]">绑定节点</span>
            <span className="font-medium text-[var(--color-text-primary)]">{result.proxyName || result.proxyId}</span>
          </div>

          {/* 转发内核 */}
          <div className="flex items-center justify-between py-1 border-b border-[var(--color-border-default)]">
            <span className="text-[var(--color-text-secondary)]">转发内核</span>
            <span className="text-xs uppercase px-2 py-0.5 rounded bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)]">
              {result.engine || 'xray'}
            </span>
          </div>

          {/* 服务器地址 */}
          <div className="flex items-center justify-between py-1 border-b border-[var(--color-border-default)]">
            <span className="text-[var(--color-text-secondary)]">本地服务器 (Host)</span>
            <div className="flex items-center gap-2">
              <code className="px-1.5 py-0.5 rounded bg-[var(--color-bg-secondary)] font-mono text-[var(--color-accent)] font-bold">
                {result.host || '127.0.0.1'}
              </code>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2"
                onClick={() => copyToClipboard(result.host || '127.0.0.1', 'host', '主机地址')}
                title="复制主机"
              >
                {copiedType === 'host' ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>

          {/* 本地端口 */}
          <div className="flex items-center justify-between py-1 border-b border-[var(--color-border-default)]">
            <span className="text-[var(--color-text-secondary)]">本地端口 (Port)</span>
            <div className="flex items-center gap-2">
              <code className="px-1.5 py-0.5 rounded bg-[var(--color-bg-secondary)] font-mono text-[var(--color-accent)] font-bold text-base">
                {result.port}
              </code>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2"
                onClick={() => copyToClipboard(String(result.port), 'port', '端口号')}
                title="复制端口"
              >
                {copiedType === 'port' ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>

          {/* 完整 URL */}
          <div className="flex items-center justify-between py-1">
            <span className="text-[var(--color-text-secondary)]">完整代理链接</span>
            <div className="flex items-center gap-2">
              <code className="px-1.5 py-0.5 rounded bg-[var(--color-bg-secondary)] font-mono text-xs text-[var(--color-text-primary)] max-w-[260px] truncate" title={result.socksUrl}>
                {result.socksUrl}
              </code>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2"
                onClick={() => copyToClipboard(result.socksUrl, 'url', '代理链接')}
                title="复制链接"
              >
                {copiedType === 'url' ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>
        </div>

        {/* 软件设置提示 */}
        <div className="p-2.5 rounded bg-[var(--color-bg-secondary)] text-xs text-[var(--color-text-muted)] space-y-1">
          <div className="font-medium text-[var(--color-text-secondary)]">常用软件填入示例：</div>
          <div className="font-mono">类型：SOCKS5 | 服务器：127.0.0.1 | 端口：{result.port}</div>
          <div>（用户名与密码留空即可）</div>
        </div>
      </div>
    </Modal>
  )
}

