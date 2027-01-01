import { Check, Loader2, Pencil, ShieldCheck, Trash2, Wifi } from 'lucide-react'
import type { BrowserProxy, ProxyIPHealthResult } from '../types'
import { DIRECT_PROXY_ID, type SpeedResult } from './ProxyPickerModal.helpers'

export function GroupItem({ label, active, count, onClick }: { label: string; active: boolean; count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between gap-2 transition-colors ${
        active
          ? 'bg-[var(--color-primary)]/10 text-[var(--color-primary)] font-medium'
          : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-hover)]'
      }`}
    >
      <span className="truncate">{label}</span>
      <span className="text-xs opacity-60 shrink-0">{count}</span>
    </button>
  )
}

interface ProxyRowProps {
  proxy: BrowserProxy
  selected: boolean
  testing: boolean
  speedResult?: SpeedResult
  checkingIPHealth?: boolean
  ipHealthResult?: ProxyIPHealthResult
  displayConfig: string
  /** 测速失败的节点已降级，不允许再被选中。 */
  unavailable?: boolean
  onSelect: () => void
  onTest: (e: React.MouseEvent) => void
  onCheckIPHealth: (e: React.MouseEvent) => void
  onEdit: (e: React.MouseEvent) => void
  onDelete: (e: React.MouseEvent) => void
}

function IPHealthBadge({ isDirect, checking, result }: { isDirect: boolean; checking?: boolean; result?: ProxyIPHealthResult }) {
  if (isDirect) {
    return <span className="w-[210px] shrink-0 text-right text-xs text-[var(--color-text-muted)]">不适用</span>
  }
  if (checking) {
    return <span className="w-[210px] shrink-0 text-right text-xs text-[var(--color-text-muted)] animate-pulse">IP检测中...</span>
  }
  if (!result) {
    return <span className="w-[210px] shrink-0 text-right text-xs text-[var(--color-text-muted)]">IP未检测</span>
  }
  if (!result.ok) {
    return (
      <span
        className="w-[210px] shrink-0 text-right text-xs text-red-500 truncate"
        title={result.error || 'IP健康检测失败'}
      >
        IP检测失败
      </span>
    )
  }

  const location = [result.country, result.region, result.city].filter(Boolean).join(' / ')
  const purityScore = typeof result.purityScore === 'number' && result.purityScore > 0
    ? result.purityScore
    : Math.max(0, Math.min(100, 100 - (result.fraudScore || 0)))
  const typeLabel = result.ipTypeLabel || (result.isResidential ? '住宅' : '机房')
  const shortType = result.isResidential ? '住宅' : '机房'
  const originLabel = result.isBroadcast ? '广播' : '原生'
  const scoreColor = purityScore >= 80 ? 'text-green-500' : purityScore >= 50 ? 'text-yellow-500' : 'text-red-500'
  const subText = [result.ip, location].filter(Boolean).join(' · ')
  const tooltip = [
    result.ip ? `出口IP: ${result.ip}` : '',
    `综合纯净度: ${purityScore} (fraud ${result.fraudScore})`,
    `属性: ${typeLabel}`,
    !result.heuristic ? `IP来源: ${result.isBroadcast ? '广播IP' : '原生IP'}` : '',
    result.usageLabel ? `使用特征: ${result.usageLabel}` : '',
    location ? `归属地: ${location}` : '',
    result.asOrganization ? `ISP: ${result.asOrganization}` : '',
    result.heuristic ? '来源: 多渠道启发式估算（仅供参考）' : `来源: ${result.source || 'ip_health'}`,
  ].filter(Boolean).join('\n')

  return (
    <div className="w-[210px] shrink-0 text-right leading-4 min-w-0" title={tooltip}>
      <div className={`text-xs font-medium truncate ${scoreColor}`}>
        {result.heuristic ? `估算 ${purityScore} · ${typeLabel}` : `纯净度 ${purityScore} · ${shortType}·${originLabel}`}
      </div>
      {subText && (
        <div className="text-[11px] text-[var(--color-text-muted)] truncate">
          {subText}
        </div>
      )}
    </div>
  )
}

function SpeedBadge({ testing, result }: { testing: boolean; result?: SpeedResult }) {
  if (testing) return <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--color-text-muted)] shrink-0" />
  // 状态列不允许空白：没有结果时明确显示“未测速”。
  if (!result) return <span className="text-xs text-[var(--color-text-muted)] shrink-0 whitespace-nowrap">未测速</span>
  const suffix = result.engine ? ` (${result.engine})` : ''
  if (!result.ok) return <span className="text-xs text-red-500 shrink-0 whitespace-nowrap" title={result.error || '测速失败'}>失败{suffix}</span>
  const color = result.latencyMs < 200 ? 'text-green-500' : result.latencyMs < 500 ? 'text-yellow-500' : 'text-red-500'
  return <span className={`text-xs font-medium shrink-0 whitespace-nowrap ${color}`}>{result.latencyMs}ms{suffix}</span>
}

export function ProxyRow({ proxy, selected, testing, speedResult, checkingIPHealth, ipHealthResult, displayConfig, unavailable, onSelect, onTest, onCheckIPHealth, onEdit, onDelete }: ProxyRowProps) {
  const isDirect = proxy.proxyId === DIRECT_PROXY_ID
  const disableDelete = isDirect

  return (
    <div
      onClick={onSelect}
      className={`w-full px-4 py-2.5 flex items-center gap-3 cursor-pointer transition-colors border-b border-[var(--color-border)]/40 last:border-0 overflow-hidden ${
        unavailable ? 'opacity-60' : ''
      } ${selected ? 'bg-[var(--color-primary)]/10' : 'hover:bg-[var(--color-bg-hover)]'}`}
    >
      <div className="flex-1 min-w-0 overflow-hidden">
        <div className="text-sm font-medium text-[var(--color-text-primary)] truncate">
          {proxy.proxyName || proxy.proxyId}
          {proxy.groupName && <span className="ml-2 text-xs text-[var(--color-primary)]/70 font-normal">[{proxy.groupName}]</span>}
        </div>
        <div className="text-xs text-[var(--color-text-muted)] truncate mt-0.5 w-0 min-w-full">
          {displayConfig}
        </div>
      </div>
      <IPHealthBadge isDirect={isDirect} checking={checkingIPHealth} result={ipHealthResult} />
      <SpeedBadge testing={testing} result={speedResult} />
      <button
        onClick={onTest}
        disabled={testing}
        title="测速"
        className="shrink-0 p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary)]/10 disabled:opacity-40 transition-colors"
      >
        <Wifi className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={onCheckIPHealth}
        disabled={isDirect || !!checkingIPHealth}
        title={isDirect ? '直连无需检测IP健康' : '检测IP健康'}
        className="shrink-0 p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary)]/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        {checkingIPHealth ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
      </button>
      <button
        onClick={onEdit}
        disabled={isDirect}
        title={isDirect ? '直连不可编辑' : '编辑代理'}
        className="shrink-0 p-1 rounded text-[var(--color-text-muted)] hover:text-[var(--color-primary)] hover:bg-[var(--color-primary)]/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={onDelete}
        disabled={disableDelete}
        title={isDirect ? '直连不可删除' : '删除代理'}
        className="shrink-0 p-1 rounded text-[var(--color-text-muted)] hover:text-red-500 hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
      {selected && <Check className="w-4 h-4 text-[var(--color-primary)] shrink-0" />}
    </div>
  )
}
