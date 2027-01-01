import { useMemo } from 'react'
import type { SortOrder } from '../../../../shared/components/Table'
import type { BrowserProxyVirtualGroup, ProxyIPHealthResult } from '../../types'
import type { ProxyDisplayInfo } from './helpers'

interface UseProxyPoolFilterOptions {
  displayList: ProxyDisplayInfo[]
  filterProtocol: string
  filterKeyword: string
  filterGroup: string
  filterAvailableOnly: boolean
  filterMinPurity: string
  filterExcludeHeuristic: boolean
  filterResidentialOnly: boolean
  filterNativeOnly: boolean
  virtualGroups: BrowserProxyVirtualGroup[]
  sortColumn: string
  sortOrder: SortOrder
  latencyMap: Record<string, number>
  ipHealthMap: Record<string, ProxyIPHealthResult>
}

const compareText = (a: string, b: string) => a.localeCompare(b, 'zh-CN')

function getLatencySortTuple(latencyMap: Record<string, number>, proxyId: string): [number, number] {
  const latency = latencyMap[proxyId]
  if (latency === undefined) return [5, Number.MAX_SAFE_INTEGER]
  if (latency === -1) return [1, Number.MAX_SAFE_INTEGER]
  if (latency === -2) return [2, Number.MAX_SAFE_INTEGER]
  if (latency === -3) return [3, Number.MAX_SAFE_INTEGER]
  if (latency === -4) return [4, Number.MAX_SAFE_INTEGER]
  return [0, latency]
}

function getProxyPurityScore(ipHealth?: ProxyIPHealthResult): number | null {
  if (!ipHealth || !ipHealth.ok) return null
  if (typeof ipHealth.purityScore === 'number' && Number.isFinite(ipHealth.purityScore) && ipHealth.purityScore > 0) {
    return ipHealth.purityScore
  }
  if (typeof ipHealth.fraudScore === 'number' && Number.isFinite(ipHealth.fraudScore)) {
    return Math.max(0, Math.min(100, 100 - ipHealth.fraudScore))
  }
  return null
}

function matchesPurityFilter(
  proxy: ProxyDisplayInfo,
  displayByProxyId: Map<string, ProxyDisplayInfo>,
  latencyMap: Record<string, number>,
  ipHealthMap: Record<string, ProxyIPHealthResult>,
  requireAvailable: boolean,
  hasMinPurityFilter: boolean,
  minPurity: number,
  excludeHeuristic: boolean,
  residentialOnly: boolean,
  nativeOnly: boolean,
) {
  const memberProxyIds = proxy.isVirtual ? (proxy.virtualMemberProxyIds || []) : [proxy.proxyId]
  return memberProxyIds.some(rawProxyId => {
    if (requireAvailable && !isMemberAvailable(rawProxyId, displayByProxyId, latencyMap, ipHealthMap)) {
      return false
    }
    const memberProxy = displayByProxyId.get(rawProxyId.trim().toLowerCase())
    const id = memberProxy?.proxyId || rawProxyId.trim()
    const ipHealth = ipHealthMap[id] || ipHealthMap[rawProxyId]
    if (!ipHealth || !ipHealth.ok) return false
    if (excludeHeuristic && ipHealth.heuristic) return false
    if (residentialOnly && !ipHealth.isResidential) return false
    if (nativeOnly && (ipHealth.heuristic || ipHealth.isBroadcast)) return false
    if (hasMinPurityFilter) {
      const score = getProxyPurityScore(ipHealth)
      if (score === null || score < minPurity) return false
    }
    return true
  })
}

function isMemberAvailable(
  rawProxyId: string,
  displayByProxyId: Map<string, ProxyDisplayInfo>,
  latencyMap: Record<string, number>,
  ipHealthMap: Record<string, ProxyIPHealthResult>,
) {
  const memberProxy = displayByProxyId.get(rawProxyId.trim().toLowerCase())
  const id = memberProxy?.proxyId || rawProxyId.trim()
  const latency = latencyMap[id]
  // 已有明确测速失败结果（超时/不支持/失败）时一律视为不可用，不被历史 IP 健康缓存兜底放行
  if (typeof latency === 'number' && latency < 0 && latency !== -1) {
    return false
  }
  if (typeof latency === 'number' && latency >= 0) {
    return true
  }
  const ipHealth = ipHealthMap[id] || ipHealthMap[rawProxyId]
  return Boolean(ipHealth?.ok)
}

function isProxyAvailable(
  proxy: ProxyDisplayInfo,
  displayByProxyId: Map<string, ProxyDisplayInfo>,
  latencyMap: Record<string, number>,
  ipHealthMap: Record<string, ProxyIPHealthResult>,
) {
  const memberProxyIds = proxy.isVirtual ? (proxy.virtualMemberProxyIds || []) : [proxy.proxyId]
  return memberProxyIds.some(rawProxyId => isMemberAvailable(rawProxyId, displayByProxyId, latencyMap, ipHealthMap))
}

function compareByColumn(
  latencyMap: Record<string, number>,
  a: ProxyDisplayInfo,
  b: ProxyDisplayInfo,
  column: string,
) {
  switch (column) {
    case 'proxyName':
      return compareText(a.proxyName || '', b.proxyName || '')
    case 'groupName':
      return compareText(a.groupName || '', b.groupName || '')
    case 'type':
      return compareText(a.type || '', b.type || '')
    case 'server':
      return compareText(a.server || '', b.server || '')
    case 'port': {
      const portValue = (port: number | string) => {
        if (typeof port === 'number') return port
        const start = parseInt(port, 10)
        return Number.isFinite(start) ? start : 0
      }
      return portValue(a.port || 0) - portValue(b.port || 0)
    }
    case 'latency': {
      const [rankA, valA] = getLatencySortTuple(latencyMap, a.proxyId)
      const [rankB, valB] = getLatencySortTuple(latencyMap, b.proxyId)
      if (rankA !== rankB) return rankA - rankB
      if (valA !== valB) return valA - valB
      return compareText(a.proxyName || '', b.proxyName || '')
    }
    default:
      return 0
  }
}

export function useProxyPoolFilter(options: UseProxyPoolFilterOptions) {
  const {
    displayList,
    filterProtocol,
    filterKeyword,
    filterGroup,
    filterAvailableOnly,
    filterMinPurity,
    filterExcludeHeuristic,
    filterResidentialOnly,
    filterNativeOnly,
    virtualGroups,
    sortColumn,
    sortOrder,
    latencyMap,
    ipHealthMap,
  } = options

  const protocolOptions = useMemo(
    () => ['all', ...Array.from(new Set(displayList.map(p => p.type).filter(t => t !== '-')))],
    [displayList],
  )

  const filteredList = useMemo(() => {
    const keyword = filterKeyword.toLowerCase()
    const trimmedMinPurity = filterMinPurity.trim()
    const parsedMinPurity = trimmedMinPurity === '' ? Number.NaN : Number(trimmedMinPurity)
    const hasMinPurityFilter = Number.isFinite(parsedMinPurity) && parsedMinPurity > 0
    const displayByProxyId = new Map(
      displayList
        .filter(record => !record.isVirtual)
        .map(record => [record.proxyId.trim().toLowerCase(), record] as const),
    )
    const selectedVirtualGroup = virtualGroups.find(group => {
      const key = group.groupId.trim() || group.groupName.trim().toLowerCase()
      return filterGroup === `__virtual_proxy_group__:${key}`
    })
    const virtualMemberIDs = new Set((selectedVirtualGroup?.memberProxyIds || []).map(proxyId => proxyId.trim().toLowerCase()))
    const virtualMemberGroupNames = new Set((selectedVirtualGroup?.memberGroupNames || []).map(groupName => groupName.trim().toLowerCase()))
    const filtered = displayList.filter(p => {
      const matchProtocol = filterProtocol === 'all' || p.type === filterProtocol
      const matchKeyword = !keyword || p.proxyName.toLowerCase().includes(keyword) || p.server.toLowerCase().includes(keyword)
      const matchGroup = selectedVirtualGroup
        ? p.proxyConfig !== 'direct://'
          && (virtualMemberIDs.has(p.proxyId.trim().toLowerCase()) || virtualMemberGroupNames.has(p.groupName.trim().toLowerCase()))
        : filterGroup === 'all' || p.groupName === filterGroup
      const matchAvailable = !filterAvailableOnly || isProxyAvailable(p, displayByProxyId, latencyMap, ipHealthMap)
      const needsHealthFilter = hasMinPurityFilter || filterExcludeHeuristic || filterResidentialOnly || filterNativeOnly
      const matchPurity = !needsHealthFilter
        || matchesPurityFilter(p, displayByProxyId, latencyMap, ipHealthMap, filterAvailableOnly, hasMinPurityFilter, parsedMinPurity, filterExcludeHeuristic, filterResidentialOnly, filterNativeOnly)
      return matchProtocol && matchKeyword && matchGroup && matchAvailable && matchPurity
    })

    if (!sortColumn || !sortOrder) return filtered
    return [...filtered].sort((a, b) => {
      const cmp = compareByColumn(latencyMap, a, b, sortColumn)
      return sortOrder === 'asc' ? cmp : -cmp
    })
  }, [
    displayList,
    filterProtocol,
    filterKeyword,
    filterGroup,
    filterAvailableOnly,
    filterMinPurity,
    filterExcludeHeuristic,
    filterResidentialOnly,
    filterNativeOnly,
    sortColumn,
    sortOrder,
    latencyMap,
    ipHealthMap,
    virtualGroups,
  ])

  return { protocolOptions, filteredList }
}
