import type { ProxyIPHealthResult } from '../../types'

import type { ClashProxy } from './helpers'
import { resolveImportedProxyName } from './helpers'


const PROXY_IP_HEALTH_CACHE_KEY = 'browser:proxyPool:ipHealthMap:v1'
const PROXY_SOURCE_IGNORED_NAMES_KEY = 'browser:proxyPool:sourceIgnoredProxyNames:v1'
// 选择弹窗、实例列表、插件管理页的历史测速结果显示窗口
export const PROXY_SPEED_RESULT_MAX_AGE_MS = 72 * 60 * 60 * 1000
export const PROXY_IP_HEALTH_RESULT_MAX_AGE_MS = 12 * 60 * 60 * 1000
// 显示端的 now 往往是挂载时/定时 tick 的快照，刚完成的测速 testedAt 会比它"新"，
// 负 age 是时钟快照滞后而非数据异常，允许 1 分钟以内的偏差，否则刚测完的结果会被误判不新鲜。
export const PROXY_SPEED_RESULT_CLOCK_SKEW_MS = 60 * 1000

export function isProxySpeedResultFresh(testedAt?: string, now = Date.now(), maxAgeMs = PROXY_SPEED_RESULT_MAX_AGE_MS): boolean {
  if (!testedAt) return false
  const timestamp = Date.parse(testedAt)
  if (!Number.isFinite(timestamp)) return false
  const age = now - timestamp
  const effectiveMaxAgeMs = maxAgeMs > 0 ? maxAgeMs : PROXY_SPEED_RESULT_MAX_AGE_MS
  return age >= -PROXY_SPEED_RESULT_CLOCK_SKEW_MS && age <= effectiveMaxAgeMs
}

export function readSourceIgnoredProxyNames(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(PROXY_SOURCE_IGNORED_NAMES_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}

    const cleaned: Record<string, string[]> = {}
    Object.entries(parsed as Record<string, unknown>).forEach(([sourceId, value]) => {
      if (!sourceId.trim() || !Array.isArray(value)) return
      const names = value
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
      if (names.length > 0) {
        cleaned[sourceId] = names
      }
    })
    return cleaned
  } catch {
    return {}
  }
}

function writeSourceIgnoredProxyNames(data: Record<string, string[]>) {
  try {
    const cleaned: Record<string, string[]> = {}
    Object.entries(data).forEach(([sourceId, names]) => {
      const key = sourceId.trim()
      if (!key || !Array.isArray(names)) return
      const validNames = names.map((name) => (name || '').trim()).filter(Boolean)
      if (validNames.length > 0) {
        cleaned[key] = validNames
      }
    })
    localStorage.setItem(PROXY_SOURCE_IGNORED_NAMES_KEY, JSON.stringify(cleaned))
  } catch {
    // ignore write failures
  }
}

export function appendSourceIgnoredProxyNames(sourceId: string, names: string[]) {
  const sourceKey = sourceId.trim()
  if (!sourceKey || names.length === 0) return
  const cleaned = names.map((name) => name.trim()).filter(Boolean)
  if (cleaned.length === 0) return

  const existing = readSourceIgnoredProxyNames()
  existing[sourceKey] = [...(existing[sourceKey] || []), ...cleaned]
  writeSourceIgnoredProxyNames(existing)
}

export function applyIgnoredProxyNamesForSource(
  parsedProxies: ClashProxy[],
  sourceNamePrefix: string,
  ignoredProxyNames: string[],
): ClashProxy[] {
  if (ignoredProxyNames.length === 0) return parsedProxies

  const ignoredCounter = new Map<string, number>()
  ignoredProxyNames.forEach((name) => {
    const key = name.trim()
    if (!key) return
    ignoredCounter.set(key, (ignoredCounter.get(key) || 0) + 1)
  })
  if (ignoredCounter.size === 0) return parsedProxies

  return parsedProxies.filter((proxy, index) => {
    const proxyName = resolveImportedProxyName(proxy, index, sourceNamePrefix)
    const count = ignoredCounter.get(proxyName) || 0
    if (count <= 0) return true
    if (count === 1) {
      ignoredCounter.delete(proxyName)
    } else {
      ignoredCounter.set(proxyName, count - 1)
    }
    return false
  })
}

export function toLatencyValue(ok: boolean, latencyMs: number, error?: string): number {
  if (ok) return latencyMs
  const message = (error || '').toLowerCase()
  if (message.includes('不支持')) return -3
  if (message.includes('timeout') || message.includes('超时') || message.includes('deadline exceeded') || message.includes('i/o timeout')) return -2
  return -4
}


export function readIPHealthCache(): Record<string, ProxyIPHealthResult> {
  try {
    const raw = localStorage.getItem(PROXY_IP_HEALTH_CACHE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as { timestamp?: number; data?: Record<string, ProxyIPHealthResult> }
    if (!parsed?.timestamp || !parsed?.data) return {}
    if (Date.now() - parsed.timestamp > PROXY_IP_HEALTH_RESULT_MAX_AGE_MS) return {}

    const cleaned: Record<string, ProxyIPHealthResult> = {}
    Object.entries(parsed.data).forEach(([proxyId, item]) => {
      if (item && typeof item === 'object') {
        cleaned[proxyId] = item
      }
    })
    return cleaned
  } catch {
    return {}
  }
}

export function writeIPHealthCache(data: Record<string, ProxyIPHealthResult>) {
  try {
    localStorage.setItem(PROXY_IP_HEALTH_CACHE_KEY, JSON.stringify({
      timestamp: Date.now(),
      data,
    }))
  } catch {
    // ignore write failures
  }
}

// 对齐工作台：每个订阅源最近一次人工对齐的记录（展示用，非权威数据）
const PROXY_SOURCE_ALIGN_RECORD_KEY = 'browser:proxyPool:sourceAlignRecord:v1'

export interface SourceAlignRecord {
  at: string
  pairs: Array<{ oldName: string; newName: string }>
  added: number
  keptMissing: number
}

export function readSourceAlignRecord(sourceId: string): SourceAlignRecord | null {
  try {
    const raw = localStorage.getItem(PROXY_SOURCE_ALIGN_RECORD_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Record<string, SourceAlignRecord>
    return parsed[sourceId] || null
  } catch {
    return null
  }
}

export function writeSourceAlignRecord(sourceId: string, record: SourceAlignRecord) {
  try {
    const raw = localStorage.getItem(PROXY_SOURCE_ALIGN_RECORD_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, SourceAlignRecord>) : {}
    parsed[sourceId] = record
    localStorage.setItem(PROXY_SOURCE_ALIGN_RECORD_KEY, JSON.stringify(parsed))
  } catch {
    // ignore write failures
  }
}

// 代理池表格列宽偏好（用户手动拖拽后持久化）
const PROXY_POOL_COLUMN_WIDTHS_KEY = 'browser:proxyPool:columnWidths:v1'

export function readProxyPoolColumnWidths(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PROXY_POOL_COLUMN_WIDTHS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const result: Record<string, number> = {}
    Object.entries(parsed as Record<string, unknown>).forEach(([key, value]) => {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 60 && value <= 1200) {
        result[key] = Math.round(value)
      }
    })
    return result
  } catch {
    return {}
  }
}

export function writeProxyPoolColumnWidths(widths: Record<string, number>) {
  try {
    localStorage.setItem(PROXY_POOL_COLUMN_WIDTHS_KEY, JSON.stringify(widths))
  } catch {
    // ignore write failures
  }
}

// 代理池表格隐藏列偏好（持久化用户取消勾选的列 key）
const PROXY_POOL_HIDDEN_COLUMNS_KEY = 'browser:proxyPool:hiddenColumns:v1'

export function readProxyPoolHiddenColumns(): string[] {
  try {
    const raw = localStorage.getItem(PROXY_POOL_HIDDEN_COLUMNS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return Array.from(
      new Set(
        parsed
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    )
  } catch {
    return []
  }
}

export function writeProxyPoolHiddenColumns(hiddenKeys: string[]) {
  try {
    const cleaned = Array.from(new Set(hiddenKeys.map((item) => item.trim()).filter(Boolean)))
    localStorage.setItem(PROXY_POOL_HIDDEN_COLUMNS_KEY, JSON.stringify(cleaned))
  } catch {
    // ignore write failures
  }
}

// 独立本地代理端口偏好：按代理节点 proxyId 独立记住是否使用固定端口与上次实际使用的端口号
const PROXY_STANDALONE_PORT_PREF_MAP_KEY = 'browser:proxyPool:standalonePortPrefByProxy:v1'

export interface StandalonePortPreference {
  useFixedPort: boolean
  lastPort: number | null
}

function readStandalonePortPreferenceMap(): Record<string, StandalonePortPreference> {
  try {
    const raw = localStorage.getItem(PROXY_STANDALONE_PORT_PREF_MAP_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}

    const cleaned: Record<string, StandalonePortPreference> = {}
    Object.entries(parsed as Record<string, { useFixedPort?: unknown; lastPort?: unknown }>).forEach(([key, value]) => {
      const normalizedKey = key.trim()
      if (!normalizedKey || !value || typeof value !== 'object') return
      const lastPort = typeof value.lastPort === 'number' && Number.isInteger(value.lastPort) && value.lastPort >= 1 && value.lastPort <= 65535
        ? value.lastPort
        : null
      cleaned[normalizedKey] = {
        useFixedPort: Boolean(value.useFixedPort),
        lastPort,
      }
    })
    return cleaned
  } catch {
    return {}
  }
}

export function readStandalonePortPreference(proxyId: string): StandalonePortPreference {
  const key = proxyId.trim()
  if (!key) return { useFixedPort: false, lastPort: null }
  const map = readStandalonePortPreferenceMap()
  return map[key] || { useFixedPort: false, lastPort: null }
}

export function writeStandalonePortPreference(proxyId: string, pref: StandalonePortPreference) {
  const key = proxyId.trim()
  if (!key) return
  try {
    const lastPort = typeof pref.lastPort === 'number' && Number.isInteger(pref.lastPort) && pref.lastPort >= 1 && pref.lastPort <= 65535
      ? pref.lastPort
      : null
    const map = readStandalonePortPreferenceMap()
    map[key] = {
      useFixedPort: Boolean(pref.useFixedPort),
      lastPort,
    }
    localStorage.setItem(PROXY_STANDALONE_PORT_PREF_MAP_KEY, JSON.stringify(map))
  } catch {
    // ignore write failures
  }
}
