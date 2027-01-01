import { useCallback, useEffect, useMemo, useState } from 'react'
import { MoreHorizontal, Pencil, Wifi } from 'lucide-react'

import { Button, Card, Input, Table } from '../../../../shared/components'
import type { SortOrder, TableColumn } from '../../../../shared/components/Table'
import type { ProxyIPHealthResult, StandaloneProxyBridgeResult } from '../../types'

import { BUILTIN_PROXY_IDS, isSelectableProxyDisplay, sourceHostLabel, type ProxyDisplayInfo } from './helpers'
import {
  readProxyPoolColumnWidths,
  readProxyPoolHiddenColumns,
  writeProxyPoolColumnWidths,
  writeProxyPoolHiddenColumns,
} from './storage'
import { BrowserEditSelect } from '../../components/BrowserEditSelect'
import { ColumnVisibilityMenu } from '../../components/ColumnVisibilityMenu'
import type { ProxyExitDisplayInfo } from './useProxyChecks'

const DEFAULT_PROXY_POOL_COLUMN_WIDTHS: Record<string, number> = {
  proxyName: 280,
  source: 180,
  server: 180,
  ipHealth: 280,
}

const TOGGLEABLE_PROXY_POOL_COLUMNS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'groupName', label: '分组' },
  { key: 'source', label: '来源' },
  { key: 'dns', label: 'DNS' },
  { key: 'type', label: '类型' },
  { key: 'server', label: '服务器' },
  { key: 'port', label: '端口' },
  { key: 'latency', label: '延迟' },
  { key: 'latencyEngine', label: '测速类型' },
  { key: 'ipHealth', label: 'IP健康' },
]

const TOGGLEABLE_COLUMN_KEY_SET = new Set(TOGGLEABLE_PROXY_POOL_COLUMNS.map((item) => item.key))

interface ProxyPoolTableCardProps {
  allFilteredSelected: boolean
  checkingAllIPHealth: boolean
  checkingIPHealthIds: Set<string>
  data: ProxyDisplayInfo[]
  filterGroup: string
  filterKeyword: string
  filterProtocol: string
  filterAvailableOnly: boolean
  filterMinPurity: string
  filterExcludeHeuristic: boolean
  filterResidentialOnly: boolean
  filterNativeOnly: boolean
  globalCustomDns: string
  groups: string[]
  virtualGroupOptions: Array<{ value: string; label: string }>
  exitInfoMap: Record<string, ProxyExitDisplayInfo>
  ipHealthMap: Record<string, ProxyIPHealthResult>
  loading: boolean
  onCheckOneIPHealth: (record: ProxyDisplayInfo) => void
  onCheckSelectedIPHealth: () => void
  onClearFilters: () => void
  onDelete: (proxyId: string) => void
  onEdit: (record: ProxyDisplayInfo) => void
  onFilterGroupChange: (nextValue: string) => void
  onFilterKeywordChange: (nextValue: string) => void
  onFilterProtocolChange: (nextValue: string) => void
  onFilterAvailableOnlyChange: (checked: boolean) => void
  onFilterMinPurityChange: (nextValue: string) => void
  onFilterExcludeHeuristicChange: (checked: boolean) => void
  onFilterResidentialOnlyChange: (checked: boolean) => void
  onFilterNativeOnlyChange: (checked: boolean) => void
  onOpenBatchDelete: () => void
  onOpenIPHealthDetail: (proxyId: string) => void
  onOpenVirtualGroupMembers: (record: ProxyDisplayInfo) => void
  onManageVirtualGroup: () => void
  onRefreshSingleSource: (sourceId: string) => void
  onSort: (next: { column: string; order: SortOrder }) => void
  onTestOne: (record: ProxyDisplayInfo) => void
  onTestSelected: () => void
  onToggleAll: () => void
  onToggleOne: (proxyId: string) => void
  protocolOptions: string[]
  refreshingSourceIds: Set<string>
  selectedCount: number
  selectedIds: Set<string>
  someFilteredSelected: boolean
  sortColumn: string
  sortOrder: SortOrder
  latencyMap: Record<string, number>
  latencyEngineMap: Record<string, string>
  latencyErrorMap: Record<string, string>
  standaloneMap: Record<string, StandaloneProxyBridgeResult>
  startingStandaloneIds: Set<string>
  stoppingStandaloneIds: Set<string>
  testingAll: boolean
  totalCount: number
  onStartStandalone: (record: ProxyDisplayInfo) => void
  onStopStandalone: (proxyId: string) => void
  onShowStandaloneDetail: (result: StandaloneProxyBridgeResult) => void
}

export function ProxyPoolTableCard({
  allFilteredSelected,
  checkingAllIPHealth,
  checkingIPHealthIds,
  data,
  filterGroup,
  filterKeyword,
  filterProtocol,
  filterAvailableOnly,
  filterMinPurity,
  filterExcludeHeuristic,
  filterResidentialOnly,
  filterNativeOnly,
  globalCustomDns,
  groups,
  virtualGroupOptions,
  exitInfoMap,
  ipHealthMap,
  loading,
  onCheckOneIPHealth,
  onCheckSelectedIPHealth,
  onClearFilters,
  onDelete,
  onEdit,
  onFilterGroupChange,
  onFilterKeywordChange,
  onFilterProtocolChange,
  onFilterAvailableOnlyChange,
  onFilterMinPurityChange,
  onFilterExcludeHeuristicChange,
  onFilterResidentialOnlyChange,
  onFilterNativeOnlyChange,
  onOpenBatchDelete,
  onOpenIPHealthDetail,
  onOpenVirtualGroupMembers,
  onManageVirtualGroup,
  onRefreshSingleSource,
  onSort,
  onTestOne,
  onTestSelected,
  onToggleAll,
  onToggleOne,
  protocolOptions,
  refreshingSourceIds,
  selectedCount,
  selectedIds,
  someFilteredSelected,
  sortColumn,
  sortOrder,
  latencyMap,
  latencyEngineMap,
  latencyErrorMap,
  standaloneMap,
  startingStandaloneIds,
  stoppingStandaloneIds,
  testingAll,
  totalCount,
  onStartStandalone,
  onStopStandalone,
  onShowStandaloneDetail,
}: ProxyPoolTableCardProps) {
  const hasActiveFilters = filterProtocol !== 'all' || !!filterKeyword || filterGroup !== 'all' || filterAvailableOnly || !!filterMinPurity.trim() || filterExcludeHeuristic || filterResidentialOnly || filterNativeOnly
  const [openMoreProxyId, setOpenMoreProxyId] = useState<string | null>(null)
  const [moreMenuPlacement, setMoreMenuPlacement] = useState<'up' | 'down'>('down')
  const [hiddenColumns, setHiddenColumns] = useState<string[]>(() =>
    readProxyPoolHiddenColumns().filter((key) => TOGGLEABLE_COLUMN_KEY_SET.has(key)),
  )
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => ({
    ...DEFAULT_PROXY_POOL_COLUMN_WIDTHS,
    ...readProxyPoolColumnWidths(),
  }))

  const hiddenColumnSet = useMemo(() => new Set(hiddenColumns), [hiddenColumns])

  const handleToggleColumnVisibility = useCallback((columnKey: string) => {
    if (!TOGGLEABLE_COLUMN_KEY_SET.has(columnKey)) return
    setHiddenColumns((prev) => {
      const next = prev.includes(columnKey)
        ? prev.filter((key) => key !== columnKey)
        : [...prev, columnKey]
      writeProxyPoolHiddenColumns(next)
      return next
    })
  }, [])

  const handleResetHiddenColumns = useCallback(() => {
    setHiddenColumns([])
    writeProxyPoolHiddenColumns([])
  }, [])

  const handleColumnResize = useCallback((columnKey: string, width: number) => {
    setColumnWidths((prev) => {
      if (prev[columnKey] === width) return prev
      const next = { ...prev, [columnKey]: width }
      writeProxyPoolColumnWidths(next)
      return next
    })
  }, [])

  const handleColumnResizeReset = useCallback((columnKey: string) => {
    const defaultWidth = DEFAULT_PROXY_POOL_COLUMN_WIDTHS[columnKey]
    if (!defaultWidth) return
    setColumnWidths((prev) => {
      const next = { ...prev, [columnKey]: defaultWidth }
      writeProxyPoolColumnWidths(next)
      return next
    })
  }, [])

  useEffect(() => {
    const closeMoreMenu = () => {
      setOpenMoreProxyId(null)
      setMoreMenuPlacement('down')
    }
    document.addEventListener('click', closeMoreMenu)
    return () => document.removeEventListener('click', closeMoreMenu)
  }, [])

  const resolveMoreMenuPlacement = (button: HTMLElement, menuHeight: number) => {
    const buttonRect = button.getBoundingClientRect()
    const scrollParent = button.closest('.overflow-auto')
    const scrollParentRect = scrollParent?.getBoundingClientRect()
    const boundaryTop = Math.max(0, scrollParentRect?.top ?? 0)
    const boundaryBottom = Math.min(window.innerHeight, scrollParentRect?.bottom ?? window.innerHeight)
    const availableAbove = buttonRect.top - boundaryTop
    const availableBelow = boundaryBottom - buttonRect.bottom
    return availableBelow < menuHeight && availableAbove > availableBelow ? 'up' : 'down'
  }

  const renderLatency = (record: ProxyDisplayInfo) => {
    if (record.isVirtual) return '\u6309\u6210\u5458\u8282\u70b9'
    if (record.proxyConfig === 'direct://') {
      return <span className="text-[var(--color-text-muted)] text-xs">不适用</span>
    }
    const value = latencyMap[record.proxyId]
    // 状态列不允许空白/含糊占位：没有结果时明确显示“未测速”。
    if (value === undefined) return <span className="text-[var(--color-text-muted)] text-xs">未测速</span>
    if (value === -1) return <span className="text-[var(--color-text-muted)] text-xs animate-pulse">测试中...</span>
    const error = latencyErrorMap[record.proxyId] || ''
    if (value === -2) return <span className="text-red-500 text-xs" title={error || '测速超时'}>超时</span>
    if (value === -3) return <span className="text-gray-400 text-xs" title={error || '协议不支持'}>不支持</span>
    if (value === -4) return <span className="text-red-500 text-xs" title={error || '测速失败'}>失败</span>
    const color = value < 200 ? 'text-green-500' : value < 500 ? 'text-yellow-500' : 'text-red-500'
    return <span className={`text-xs font-medium ${color}`}>{value} ms</span>
  }

  const renderLatencyEngine = (record: ProxyDisplayInfo) => {
    if (record.isVirtual) return '\u865a\u62df\u5206\u7ec4'
    if (record.proxyConfig === 'direct://') {
      return <span className="text-[var(--color-text-muted)] text-xs">不适用</span>
    }
    const value = latencyMap[record.proxyId]
    if (value === undefined) return <span className="text-[var(--color-text-muted)] text-xs">-</span>
    if (value === -1) return <span className="text-[var(--color-text-muted)] text-xs animate-pulse">-</span>
    return latencyEngineMap[record.proxyId]
      ? <span className="text-xs text-[var(--color-text-secondary)] whitespace-nowrap">{latencyEngineMap[record.proxyId]}</span>
      : <span className="text-[var(--color-text-muted)] text-xs">-</span>
  }

  const renderIPHealth = (record: ProxyDisplayInfo) => {
    if (record.isVirtual) return '\u6309\u6210\u5458\u8282\u70b9'
    if (record.proxyConfig === 'direct://') {
      return <span className="text-[var(--color-text-muted)] text-xs">不适用</span>
    }
    if (checkingIPHealthIds.has(record.proxyId)) {
      return <span className="text-[var(--color-text-muted)] text-xs animate-pulse">检测中...</span>
    }

    const result = ipHealthMap[record.proxyId]
    if (!result) return <span className="text-[var(--color-text-muted)] text-xs">未检测</span>
    if (!result.ok) {
      return (
        <div className="flex items-center gap-2">
          <span className="text-xs text-red-500 truncate max-w-[120px]" title={result.error || '检测失败'}>失败</span>
          <Button size="sm" variant="ghost" onClick={(event) => { event.stopPropagation(); onOpenIPHealthDetail(record.proxyId) }}>原始</Button>
        </div>
      )
    }

    const location = [result.country, result.region, result.city].filter(Boolean).join(' / ')
    const purityScore = typeof result.purityScore === 'number' && result.purityScore > 0
      ? result.purityScore
      : Math.max(0, Math.min(100, 100 - (result.fraudScore || 0)))
    const typeLabel = result.ipTypeLabel || (result.isResidential ? '住宅' : '机房')
    const shortType = result.isResidential ? '住宅' : '机房'
    const originLabel = result.isBroadcast ? '广播' : '原生'
    const detailLine = result.heuristic
      ? `估算 ${purityScore} | ${typeLabel}${result.usageLabel ? ` | ${result.usageLabel}` : ''}`
      : `纯净度 ${purityScore} (fraud ${result.fraudScore}) | ${shortType}·${originLabel}${location ? ` | ${location}` : ''}`
    const titleParts = [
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
      <div className="flex items-center gap-2 min-w-0" title={titleParts}>
        <div className="min-w-0">
          <div className="text-xs text-[var(--color-text-primary)] truncate">{result.ip || '-'}</div>
          <div className="text-[11px] text-[var(--color-text-muted)] truncate">
            {detailLine}
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={(event) => { event.stopPropagation(); onOpenIPHealthDetail(record.proxyId) }}>原始</Button>
      </div>
    )
  }

  const columns = useMemo<TableColumn<ProxyDisplayInfo>[]>(() => [
    {
      key: 'checkbox',
      title: '',
      width: '40px',
      render: (_, record) => (
        <input
          type="checkbox"
          checked={selectedIds.has(record.proxyId)}
          disabled={!isSelectableProxyDisplay(record)}
          onChange={() => onToggleOne(record.proxyId)}
          onClick={event => event.stopPropagation()}
          className="w-4 h-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
        />
      ),
    },
    {
      key: 'proxyName',
      title: '代理名称',
      width: `${columnWidths.proxyName ?? DEFAULT_PROXY_POOL_COLUMN_WIDTHS.proxyName}px`,
      minWidth: 160,
      maxWidth: 720,
      resizable: true,
      sortable: true,
      render: (value, record) => (
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="truncate" title={value}>{value}</span>
          {standaloneMap[record.proxyId] && (
            <span
              onClick={(e) => {
                e.stopPropagation()
                onShowStandaloneDetail(standaloneMap[record.proxyId])
              }}
              className="shrink-0 px-1.5 py-0.5 text-[11px] rounded bg-green-500/10 text-green-600 font-mono font-medium cursor-pointer hover:bg-green-500/20 whitespace-nowrap flex items-center gap-1"
              title="已在本地开启 SOCKS5 代理，点击查看/复制连接信息"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
              SOCKS5:{standaloneMap[record.proxyId].port}
            </span>
          )}
          {record.sourceMissing && (
            <span
              className="shrink-0 px-1.5 py-0.5 text-[11px] rounded bg-red-500/10 text-red-500 whitespace-nowrap"
              title={[
                '订阅中已无此节点（名称/国家都未匹配，或导入时被取消勾选加入忽略名单）',
                '节点保留、实例绑定不变，订阅里重新出现时自动恢复',
                record.sourceMissingSince ? `失效自 ${record.sourceMissingSince}` : '',
              ].filter(Boolean).join('；')}
            >
              已失效
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'groupName',
      title: '分组',
      width: '100px',
      sortable: true,
      render: (value) => value ? <span className="px-1.5 py-0.5 text-xs rounded bg-[var(--color-accent)]/10 text-[var(--color-accent)] whitespace-nowrap">{value}</span> : '-',
    },
    {
      key: 'source',
      title: '来源',
      width: `${columnWidths.source ?? DEFAULT_PROXY_POOL_COLUMN_WIDTHS.source}px`,
      minWidth: 120,
      maxWidth: 420,
      resizable: true,
      render: (_, record) => {
        if (!record.sourceUrl) return '-'
        const host = sourceHostLabel(record.sourceUrl)
        // 显示行级订阅配置的真值：自动更新开关与间隔都来自该行自身，
        // 与后端调度器（app_proxy_source_refresh_scheduler.go）的判定口径一致。
        const intervalM = record.sourceRefreshIntervalM > 0 ? record.sourceRefreshIntervalM : 60
        return (
          <div className="text-xs leading-5">
            <div className="text-[var(--color-text-primary)] truncate" title={record.sourceUrl}>{host}</div>
            <div className="text-[var(--color-text-muted)]">
              {record.sourceAutoRefresh ? `自动刷新 ${intervalM} 分钟` : '手动刷新'}
            </div>
          </div>
        )
      },
    },
    {
      key: 'dns',
      title: 'DNS',
      width: '90px',
      render: (_, record) => {
        if (globalCustomDns.trim()) {
          return (
            <span className="px-1.5 py-0.5 text-xs rounded bg-[var(--color-accent)]/10 text-[var(--color-accent)] whitespace-nowrap"
              title="全局自定义桥接 DNS，覆盖所有节点">
              自定义
            </span>
          )
        }
        if (record.dnsServers?.trim()) {
          return (
            <span className="px-1.5 py-0.5 text-xs rounded bg-[var(--color-bg-subtle)] text-[var(--color-text-secondary)] whitespace-nowrap"
              title="节点 DNS 来自订阅或手动填写；订阅刷新会同步">
              节点
            </span>
          )
        }
        return <span className="text-[var(--color-text-muted)]" title="未配置 DNS，桥接回退系统/公共 DNS">-</span>
      },
    },
    {
      key: 'type',
      title: '类型',
      width: '90px',
      sortable: true,
      render: value => value === 'virtual' ? '\u865a\u62df' : value || '-',
    },
    {
      key: 'server',
      title: '服务器',
      width: `${columnWidths.server ?? DEFAULT_PROXY_POOL_COLUMN_WIDTHS.server}px`,
      minWidth: 120,
      maxWidth: 420,
      resizable: true,
      sortable: true,
      render: (value, record) => {
        const serverText = (value || '').trim()
        const exitInfo = record.isVirtual || record.proxyConfig === 'direct://' ? undefined : exitInfoMap[record.proxyId]
        const exitIp = exitInfo?.ip || ''
        const exitLocation = exitInfo?.location || ''
        const subParts: string[] = []
        if (exitIp && exitIp !== serverText) {
          subParts.push(exitIp)
        }
        if (exitLocation) {
          subParts.push(exitLocation)
        }
        const subLine = subParts.join(' · ')
        const tooltip = [
          serverText ? `服务器: ${serverText}` : '',
          exitIp ? `出口IP: ${exitIp}` : '',
          exitLocation ? `归属地: ${exitLocation}` : '',
        ].filter(Boolean).join('\n')
        return (
          <div className="min-w-0 leading-5" title={tooltip}>
            <div className="truncate">{serverText || '-'}</div>
            {subLine && (
              <div className="text-[11px] text-[var(--color-text-muted)] truncate">
                {subLine}
              </div>
            )}
          </div>
        )
      },
    },
    { key: 'port', title: '端口', width: '80px', sortable: true, render: (value) => value || '-' },
    {
      key: 'latency',
      title: '延迟',
      width: '90px',
      sortable: true,
      render: (_, record) => renderLatency(record),
    },
    {
      key: 'latencyEngine',
      title: '测速类型',
      width: '90px',
      render: (_, record) => renderLatencyEngine(record),
    },
    {
      key: 'ipHealth',
      title: (
        <div className="leading-tight">
          <div>IP健康</div>
          <div className="mt-0.5 text-[10px] font-normal text-[var(--color-text-muted)]">
            仅供参考
          </div>
        </div>
      ),
      width: `${columnWidths.ipHealth ?? DEFAULT_PROXY_POOL_COLUMN_WIDTHS.ipHealth}px`,
      minWidth: 180,
      maxWidth: 520,
      resizable: true,
      render: (_, record) => renderIPHealth(record),
    },
    {
      key: 'actions',
      title: '操作',
      width: '132px',
      render: (_, record) => {
        if (record.isVirtual) return <Button size='sm' variant='secondary' onClick={event => { event.stopPropagation(); onManageVirtualGroup() }}>管理</Button>
        const isBuiltin = BUILTIN_PROXY_IDS.has(record.proxyId)
        const sourceId = record.sourceId || ''
        const hasSource = !!sourceId && !!record.sourceUrl
        const moreOpen = openMoreProxyId === record.proxyId
        const closeMore = () => setOpenMoreProxyId(null)
        return (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              className="px-2"
              title="测速"
              onClick={(event) => { event.stopPropagation(); closeMore(); onTestOne(record) }}
              loading={latencyMap[record.proxyId] === -1}
              disabled={record.proxyConfig === 'direct://'}
            >
              {latencyMap[record.proxyId] !== -1 && <Wifi className="w-3.5 h-3.5" />}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="px-2"
              disabled={isBuiltin}
              title={isBuiltin ? '内置代理不可编辑' : '编辑'}
              onClick={(event) => {
                event.stopPropagation()
                closeMore()
                if (!isBuiltin) onEdit(record)
              }}
            >
              <Pencil className="w-3.5 h-3.5" />
            </Button>
            <div className="relative" onClick={(event) => event.stopPropagation()}>
              <Button
                size="sm"
                variant="ghost"
                className="px-2"
                title="更多"
                aria-expanded={moreOpen}
                onClick={(event) => {
                  event.stopPropagation()
                  if (moreOpen) {
                    closeMore()
                    return
                  }
                  const isStandalone = !!standaloneMap[record.proxyId]
                  setMoreMenuPlacement(resolveMoreMenuPlacement(event.currentTarget, (hasSource ? 132 : 96) + (isStandalone ? 72 : 36)))
                  setOpenMoreProxyId(record.proxyId)
                }}
              >
                <MoreHorizontal className="w-3.5 h-3.5" />
              </Button>
              {moreOpen && (
                <div className={`absolute right-0 z-30 w-32 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-1 shadow-lg ${moreMenuPlacement === 'up' ? 'bottom-9' : 'top-9'}`}>
                  {/* 独立本地代理控制 */}
                  {standaloneMap[record.proxyId] ? (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="w-full justify-start text-green-600 font-medium"
                        onClick={(event) => {
                          event.stopPropagation()
                          closeMore()
                          onShowStandaloneDetail(standaloneMap[record.proxyId])
                        }}
                      >
                        本地SOCKS5详情
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        className="w-full justify-start"
                        loading={stoppingStandaloneIds.has(record.proxyId)}
                        onClick={(event) => {
                          event.stopPropagation()
                          closeMore()
                          onStopStandalone(record.proxyId)
                        }}
                      >
                        停止本地代理
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="w-full justify-start"
                      disabled={record.proxyConfig === 'direct://'}
                      loading={startingStandaloneIds.has(record.proxyId)}
                      title={record.proxyConfig === 'direct://' ? '直连无需开启本地代理' : '无需启动浏览器，在本地启动 SOCKS5 代理端口供外部软件连接'}
                      onClick={(event) => {
                        event.stopPropagation()
                        closeMore()
                        onStartStandalone(record)
                      }}
                    >
                      开启本地代理
                    </Button>
                  )}
                  {hasSource && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="w-full justify-start"
                      onClick={(event) => { event.stopPropagation(); closeMore(); onRefreshSingleSource(sourceId) }}
                      loading={refreshingSourceIds.has(sourceId)}
                    >
                      刷新订阅
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={(event) => { event.stopPropagation(); closeMore(); onCheckOneIPHealth(record) }}
                    loading={checkingIPHealthIds.has(record.proxyId)}
                    disabled={record.proxyConfig === 'direct://'}
                  >
                    IP健康
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    className="w-full justify-start"
                    disabled={isBuiltin}
                    title={isBuiltin ? '内置代理不可删除' : undefined}
                    onClick={(event) => {
                      event.stopPropagation()
                      closeMore()
                      if (!isBuiltin) onDelete(record.proxyId)
                    }}
                  >
                    删除
                  </Button>
                </div>
              )}
            </div>
          </div>
        )
      },
    },
  ], [
    checkingIPHealthIds,
    columnWidths,
    exitInfoMap,
    ipHealthMap,
    latencyMap,
    latencyEngineMap,
    onCheckOneIPHealth,
    onDelete,
    onEdit,
    onOpenIPHealthDetail,
    onOpenVirtualGroupMembers,
    onManageVirtualGroup,
    onRefreshSingleSource,
    openMoreProxyId,
    moreMenuPlacement,
    onTestOne,
    onToggleOne,
    refreshingSourceIds,
    selectedIds,
    standaloneMap,
    startingStandaloneIds,
    stoppingStandaloneIds,
    onStartStandalone,
    onStopStandalone,
    onShowStandaloneDetail,
  ])

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenColumnSet.has(col.key)),
    [columns, hiddenColumnSet],
  )

  return (
    <Card className="w-full min-w-0 max-w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-4 min-w-0">
        <Input
          value={filterKeyword}
          onChange={event => onFilterKeywordChange(event.target.value)}
          placeholder="搜索名称或服务器..."
          style={{ width: '220px' }}
        />
        <div className="w-40 shrink-0">
          <BrowserEditSelect
            label="代理协议筛选"
            value={filterProtocol}
            onChange={onFilterProtocolChange}
            options={protocolOptions.map(protocol => ({
              value: protocol,
              label: protocol === 'all' ? '全部协议' : protocol.toUpperCase(),
            }))}
          />
        </div>
        <div className="w-48 shrink-0">
          <BrowserEditSelect
            label="代理分组筛选"
            value={filterGroup}
            onChange={onFilterGroupChange}
            options={[
              { value: 'all', label: '全部分组' },
              ...groups.map(group => ({ value: group, label: group })),
              ...virtualGroupOptions,
            ]}
          />
        </div>
        {hasActiveFilters && (
          <Button size="sm" variant="ghost" onClick={onClearFilters}>清除筛选</Button>
        )}
        <label className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={filterAvailableOnly}
            onChange={event => onFilterAvailableOnlyChange(event.target.checked)}
            className="w-4 h-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer"
          />
          只展示可用
        </label>
        <label className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] select-none">
          <span className="whitespace-nowrap">纯净度 ≥</span>
          <input
            type="number"
            min={0}
            max={100}
            value={filterMinPurity}
            onChange={event => onFilterMinPurityChange(event.target.value)}
            placeholder="不限"
            className="w-16 h-8 px-2 text-xs rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] placeholder-[var(--color-text-muted)] focus:outline-none focus:border-[var(--color-accent)]"
          />
        </label>
        <label
          className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] cursor-pointer select-none"
          title="仅保留主接口实测 IP 健康结果，排除多渠道启发式估算与未检测节点"
        >
          <input
            type="checkbox"
            checked={filterExcludeHeuristic}
            onChange={event => onFilterExcludeHeuristicChange(event.target.checked)}
            className="w-4 h-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer"
          />
          排除估算
        </label>
        <label
          className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] cursor-pointer select-none"
          title="仅展示住宅/家宽/移动 IP，排除机房与未检测节点"
        >
          <input
            type="checkbox"
            checked={filterResidentialOnly}
            onChange={event => onFilterResidentialOnlyChange(event.target.checked)}
            className="w-4 h-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer"
          />
          仅住宅
        </label>
        <label
          className="flex items-center gap-1.5 text-sm text-[var(--color-text-secondary)] cursor-pointer select-none"
          title="仅展示主接口实测为原生 IP（非广播 IP）的节点"
        >
          <input
            type="checkbox"
            checked={filterNativeOnly}
            onChange={event => onFilterNativeOnlyChange(event.target.checked)}
            className="w-4 h-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer"
          />
          仅原生
        </label>
        <ColumnVisibilityMenu
          columns={TOGGLEABLE_PROXY_POOL_COLUMNS}
          hiddenColumns={hiddenColumns}
          onToggleColumn={handleToggleColumnVisibility}
          onReset={handleResetHiddenColumns}
          align="left"
          onOpenChange={(nextOpen) => {
            if (nextOpen) setOpenMoreProxyId(null)
          }}
        />
        <div className="flex-1" />
        {data.some(isSelectableProxyDisplay) && (
          <label className="flex items-center gap-1.5 text-sm text-[var(--color-text-muted)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              ref={(element) => {
                if (element) {
                  element.indeterminate = someFilteredSelected && !allFilteredSelected
                }
              }}
              onChange={onToggleAll}
              className="w-4 h-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer"
            />
            全选
          </label>
        )}
        {selectedCount > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={testingAll}
              onClick={onTestSelected}
            >
              测试所选 ({selectedCount})
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={checkingAllIPHealth}
              onClick={onCheckSelectedIPHealth}
            >
              检测IP健康 ({selectedCount})
            </Button>
            <Button size="sm" variant="danger" onClick={onOpenBatchDelete}>
              删除所选 ({selectedCount})
            </Button>
          </div>
        )}
      </div>
      <Table
        columns={visibleColumns}
        data={data}
        rowKey="proxyId"
        loading={loading}
        emptyText="暂无代理配置，点击上方按钮添加或导入"
        sortColumn={sortColumn}
        sortOrder={sortOrder}
        onSort={onSort}
        onColumnResize={handleColumnResize}
        onColumnResizeReset={handleColumnResizeReset}
        onRowClick={record => {
          if (record.isVirtual) onOpenVirtualGroupMembers(record)
        }}
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-muted)] pt-3 text-xs text-[var(--color-text-muted)]">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            {data.length === totalCount
              ? `共 ${totalCount} 条代理`
              : `当前显示 ${data.length} 条，共 ${totalCount} 条代理`}
          </span>
          {selectedCount > 0 && (
            <span className="text-[var(--color-text-secondary)]">
              已选 {selectedCount} 条
            </span>
          )}
        </div>
      </div>
    </Card>
  )
}
