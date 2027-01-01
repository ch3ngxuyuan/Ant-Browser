import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ConfirmModal, toast } from '../../../shared/components'
import type { SortOrder } from '../../../shared/components/Table'
import type { BrowserProxy, BrowserProxyVirtualGroup, ProxyIPHealthResult, ProxyMissingCleanupResult, StandaloneProxyBridgeResult } from '../types'
import { cleanupMissingProxies, fetchBrowserProxies, fetchBrowserProxyGroups, fetchBrowserProxyVirtualGroups, fetchBrowserSettings, listStandaloneProxyBridges, saveBrowserProxies, startStandaloneProxyBridge, stopStandaloneProxyBridge, updateProxySourceConfig } from '../api'
import {
  buildChainImportCandidate,
  buildDirectImportCandidate,
  buildVirtualProxyGroupFilterValue,
  createInitialChainImportForm,
  INITIAL_DIRECT_IMPORT_FORM,
  ensureBuiltinProxies,
  toVirtualDisplayList,
  toChainImportForm,
  toDirectImportForm,
  toDisplayList,
  type ChainImportForm,
  type DirectImportForm,
  type ProxyDisplayInfo,
} from './proxyPool/helpers'
import {
  ProxyPoolEditModal,
  ProxyPoolIPHealthDetailModal,
  ProxyPoolImportModal,
  ProxyPoolPreviewModal,
  ProxyPoolStandaloneModal,
  type ProxyEditFormValue,
} from './proxyPool/ProxyPoolModals'
import { MieruKernelBanner } from './proxyPool/MieruKernelBanner'
import { ProxyPoolHeader } from './proxyPool/ProxyPoolHeader'
import { InstanceProxyChangeLogModal } from './proxyPool/InstanceProxyChangeLogModal'
import { ProxyPoolTableCard } from './proxyPool/ProxyPoolTableCard'
import { ProxyVirtualGroupMembersModal } from './proxyPool/ProxyVirtualGroupMembersModal'
import { ProxyPoolCheckSettingsModal } from './proxyPool/ProxyPoolCheckSettingsModal'
import { ProxyPoolUsageGuideModal } from './proxyPool/ProxyPoolUsageGuideModal'
import { ProxySourceRefreshModal } from './proxyPool/ProxySourceRefreshModal'
import { ProxyCoreDownloadModal } from './proxyPool/ProxyCoreDownloadModal'
import { useProxySourceRefresh } from './proxyPool/useProxySourceRefresh'
import { useProxyImportFlow } from './proxyPool/useProxyImportFlow'
import { selectUsableProxies, useProxySpeedStore } from '../proxySpeedStore'
import { useProxyChecks } from './proxyPool/useProxyChecks'
import { useProxySelection } from './proxyPool/useProxySelection'
import { useProxyCheckSettingsModal } from './proxyPool/useProxyCheckSettingsModal'
import { useProxyDeleteFlow } from './proxyPool/useProxyDeleteFlow'
import { useProxyCoreDownload } from './proxyPool/useProxyCoreDownload'
import { useProxyPoolFilter } from './proxyPool/useProxyPoolFilter'
import { writeStandalonePortPreference } from './proxyPool/storage'

export function ProxyPoolPage() {
  const navigate = useNavigate()
  const [proxies, setProxies] = useState<BrowserProxy[]>([])
  const [displayList, setDisplayList] = useState<ProxyDisplayInfo[]>([])
  const [globalCustomDns, setGlobalCustomDns] = useState('')
  const [virtualGroupMembersModal, setVirtualGroupMembersModal] = useState<{
    groupName: string
    strategy?: string
    members: ProxyDisplayInfo[]
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [usageGuideOpen, setUsageGuideOpen] = useState(false)
  const [sourceManagerOpen, setSourceManagerOpen] = useState(false)
  const {
    coreDownloadOpen,
    coreDownloadType,
    setCoreDownloadType,
    coreDownloadGOOS,
    setCoreDownloadGOOS,
    coreDownloadGOARCH,
    setCoreDownloadGOARCH,
    coreDownloadProxy,
    setCoreDownloadProxy,
    coreDownloadProgress,
    currentCoreStatus,
    downloadCoreStatus,
    downloadCoreStatusLoading,
    loadBrowserSettings,
    handleStartCoreDownload,
    openCoreDownload,
    closeCoreDownload,
  } = useProxyCoreDownload()
  const [groups, setGroups] = useState<string[]>([])
  const [virtualGroups, setVirtualGroups] = useState<BrowserProxyVirtualGroup[]>([])

  const [filterProtocol, setFilterProtocol] = useState<string>('all')
  const [filterKeyword, setFilterKeyword] = useState('')
  const [filterGroup, setFilterGroup] = useState<string>('all')
  const [filterAvailableOnly, setFilterAvailableOnly] = useState(false)
  const [filterMinPurity, setFilterMinPurity] = useState('')
  const [filterExcludeHeuristic, setFilterExcludeHeuristic] = useState(false)
  const [filterResidentialOnly, setFilterResidentialOnly] = useState(false)
  const [filterNativeOnly, setFilterNativeOnly] = useState(false)
  const [sortColumn, setSortColumn] = useState<string>('') // 默认不排序
  const [sortOrder, setSortOrder] = useState<SortOrder>(undefined)

  const {
    checkSettingsOpen,
    setCheckSettingsOpen,
    checkSettings,
    setCheckSettings,
    checkTargetsText,
    setCheckTargetsText,
    savingCheckSettings,
    openCheckSettings,
    saveCheckSettings,
  } = useProxyCheckSettingsModal()

  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editingProxy, setEditingProxy] = useState<BrowserProxy | null>(null)
  const [chainEditMode, setChainEditMode] = useState(false)
  const [chainEditForm, setChainEditForm] = useState<ChainImportForm>(() => createInitialChainImportForm())
  const [directEditMode, setDirectEditMode] = useState(false)
  const [directEditForm, setDirectEditForm] = useState<DirectImportForm>({ ...INITIAL_DIRECT_IMPORT_FORM })
  const [editForm, setEditForm] = useState<ProxyEditFormValue>({
    proxyName: '',
    proxyConfig: '',
    preferredKernel: 'auto',
    dnsServers: '',
    groupName: '',
  })
  const [saving, setSaving] = useState(false)
  const saveProxies = useCallback(async (list: BrowserProxy[]) => {
    await saveBrowserProxies(list)
    const [savedList, grps, nextVirtualGroups] = await Promise.all([
      fetchBrowserProxies(),
      fetchBrowserProxyGroups(),
      fetchBrowserProxyVirtualGroups(),
    ])
    const finalList = await ensureBuiltinProxies(savedList)
    setProxies(finalList)
    setGroups(grps)
    setVirtualGroups(nextVirtualGroups)
    setDisplayList([...toDisplayList(finalList), ...toVirtualDisplayList(nextVirtualGroups, finalList)])
  }, [])

  const {
    importModalOpen, setImportModalOpen, importMode, importUrl, importFetchProxyId, importAutoRefresh, setImportAutoRefresh, importRefreshIntervalM, setImportRefreshIntervalM, importResolvedUrl, importText,
    importDnsServers, importNamePrefix, importGroupName, importOverwriteByName, setImportOverwriteByName,
    chainImportText, directImportText,
    chainImportForm, directImportForm, previewModalOpen, setPreviewModalOpen, previewList, removedPreviewProxyNames,
    importing, fetchingImportUrl, canParseImport, setImportText, setImportDnsServers,
    setImportNamePrefix, setImportGroupName, setImportFetchProxyId, setChainImportText, setDirectImportText,
    setChainImportForm, setDirectImportForm, handleRemovePreviewProxy, updateChainImportHop,
    handleImportModeChange, handleFillChainTemplate, handleFillDirectTemplate, handleCopyChainTemplate,
    handleCopyDirectTemplate, handleApplyChainJSON, handleApplyDirectText, handleImportUrlChange,
    handleFetchImportURL, handleParseImport, handleConfirmImport,
  } = useProxyImportFlow({
    proxies,
    saveProxies,
  })

  // 订阅刷新后的池重载：仅拉取并应用最新状态，不做 IP 健康缓存清理。
  const reloadPoolState = useCallback(async () => {
    const [list, groupList, virtualGroupList] = await Promise.all([
      fetchBrowserProxies(),
      fetchBrowserProxyGroups(),
      fetchBrowserProxyVirtualGroups(),
    ])
    const finalList = await ensureBuiltinProxies(list)
    setProxies(finalList)
    setGroups(groupList)
    setVirtualGroups(virtualGroupList)
    setDisplayList([...toDisplayList(finalList), ...toVirtualDisplayList(virtualGroupList, finalList)])
  }, [])

  const {
    sourceMetas,
    hasURLImportSources,
    refreshingAllSources,
    refreshingSourceIds,
    refreshSingleSource,
    handleRefreshAllSources,
  } = useProxySourceRefresh({
    proxies,
    reloadProxies: reloadPoolState,
  })

  const {
    latencyMap,
    latencyEngineMap,
    latencyErrorMap,
    exitInfoMap,
    testingAll,
    ipHealthMap,
    checkingIPHealthIds,
    checkingAllIPHealth,
    ipHealthDetailOpen,
    setIPHealthDetailOpen,
    currentIPHealthDetail,

    setIPHealthMap,
    handleTestOne,
    handleTestAll,
    handleCheckOneIPHealth,
    handleCheckAllIPHealth,
    openIPHealthDetail,
  } = useProxyChecks({ proxies })

  const loadProxies = useCallback(async () => {
    setLoading(true)
    try {
      const [list, groupList, virtualGroupList] = await Promise.all([
        fetchBrowserProxies(),
        fetchBrowserProxyGroups(),
        fetchBrowserProxyVirtualGroups(),
      ])
      const finalList = await ensureBuiltinProxies(list)
      setProxies(finalList)
      setGroups(groupList)
      setVirtualGroups(virtualGroupList)
      setDisplayList([...toDisplayList(finalList), ...toVirtualDisplayList(virtualGroupList, finalList)])

      setIPHealthMap(prev => {
        const validIds = new Set(finalList.map(p => p.proxyId))
        const next: Record<string, ProxyIPHealthResult> = {}
        Object.entries(prev).forEach(([proxyId, health]) => {
          if (validIds.has(proxyId)) next[proxyId] = health
        })
        finalList.forEach(p => {
          const raw = (p.lastIPHealthJson || '').trim()
          if (!raw) return
          try {
            const parsed = JSON.parse(raw) as ProxyIPHealthResult
            if (!parsed || !parsed.proxyId) return
            const existing = next[p.proxyId]
            if (!existing || ((parsed.updatedAt || '') > (existing.updatedAt || ''))) {
              next[p.proxyId] = parsed
            }
          } catch {
            // 忽略损坏的历史 JSON
          }
        })
        return next
      })
    } catch (error: any) {
      toast.error(error?.message || '加载代理失败')
    } finally {
      setLoading(false)
    }
  }, [setIPHealthMap])

  // 独立本地 SOCKS5 代理状态管理（无需启动浏览器）
  const [standaloneMap, setStandaloneMap] = useState<Record<string, StandaloneProxyBridgeResult>>({})
  const [startingStandaloneIds, setStartingStandaloneIds] = useState<Set<string>>(new Set())
  const [stoppingStandaloneIds, setStoppingStandaloneIds] = useState<Set<string>>(new Set())
  const [standaloneModalProxy, setStandaloneModalProxy] = useState<ProxyDisplayInfo | null>(null)
  const [standaloneModalResult, setStandaloneModalResult] = useState<StandaloneProxyBridgeResult | null>(null)
  const [standaloneModalError, setStandaloneModalError] = useState('')

  // 读取当前已启动的本地代理桥接列表
  const loadStandaloneBridges = useCallback(async () => {
    try {
      const list = await listStandaloneProxyBridges()
      const map: Record<string, StandaloneProxyBridgeResult> = {}
      list.forEach((item) => {
        if (item.ok && item.proxyId) {
          map[item.proxyId] = item
        }
      })
      setStandaloneMap(map)
    } catch {
      // 容错处理
    }
  }, [])

  // 点击“开启本地代理”时先弹出提示框，供用户确认并选择固定端口后再开启
  const handleOpenStandaloneModal = useCallback((record: ProxyDisplayInfo) => {
    const existing = standaloneMap[record.proxyId]
    if (existing) {
      setStandaloneModalProxy(null)
      setStandaloneModalResult(existing)
      setStandaloneModalError('')
      return
    }
    setStandaloneModalResult(null)
    setStandaloneModalError('')
    setStandaloneModalProxy(record)
  }, [standaloneMap])

  // 在提示框内点击“开启本地代理”后正式启动桥接
  const handleStartStandalone = useCallback(async (record: ProxyDisplayInfo, localPort: number, useFixedPort: boolean) => {
    const proxyId = record.proxyId
    setStartingStandaloneIds((prev) => new Set(prev).add(proxyId))
    setStandaloneModalError('')
    try {
      const res = await startStandaloneProxyBridge(proxyId, useFixedPort ? localPort : 0)
      if (res.ok) {
        writeStandalonePortPreference(proxyId, {
          useFixedPort,
          lastPort: res.port || (useFixedPort ? localPort : null),
        })
        setStandaloneMap((prev) => ({ ...prev, [proxyId]: res }))
        setStandaloneModalProxy(null)
        setStandaloneModalResult(res)
        toast.success(`已在本地开启 SOCKS5 代理：127.0.0.1:${res.port}`)
      } else {
        const msg = res.error || '未知错误'
        setStandaloneModalError(msg)
        toast.error(`开启本地代理失败：${msg}`)
      }
    } catch (err: any) {
      const msg = err?.message || String(err)
      setStandaloneModalError(msg)
      toast.error(`开启本地代理失败：${msg}`)
    } finally {
      setStartingStandaloneIds((prev) => {
        const next = new Set(prev)
        next.delete(proxyId)
        return next
      })
    }
  }, [])

  // 停止本地代理桥接
  const handleStopStandalone = useCallback(async (proxyId: string) => {
    setStoppingStandaloneIds((prev) => new Set(prev).add(proxyId))
    try {
      await stopStandaloneProxyBridge(proxyId)
      setStandaloneMap((prev) => {
        const next = { ...prev }
        delete next[proxyId]
        return next
      })
      if (standaloneModalResult?.proxyId === proxyId) {
        setStandaloneModalResult(null)
      }
      toast.success('已停止本地代理并释放端口')
    } catch (err: any) {
      toast.error(`停止本地代理失败：${err?.message || String(err)}`)
    } finally {
      setStoppingStandaloneIds((prev) => {
        const next = new Set(prev)
        next.delete(proxyId)
        return next
      })
    }
  }, [standaloneModalResult])

  const handleSaveCheckSettings = async () => {
    const saved = await saveCheckSettings()
    if (!saved) return
    await loadProxies()
  }

  useEffect(() => {
    void loadProxies()
    void loadBrowserSettings()
    void loadStandaloneBridges()
    void fetchBrowserSettings()
      .then(settings => setGlobalCustomDns(settings.bridgeCustomDns || ''))
      .catch(() => setGlobalCustomDns(''))
  }, [loadProxies, loadBrowserSettings, loadStandaloneBridges])

  const { protocolOptions, filteredList } = useProxyPoolFilter({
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
  })

  const virtualGroupOptions = virtualGroups.map(group => ({
    value: buildVirtualProxyGroupFilterValue(group.groupId, group.groupName),
    label: `虚拟：${group.groupName}`,
  }))

  // 订阅拉取代理选项：只给测速成功（延迟为正）的节点，按延迟升序；
  // 失败/未测速的节点拉订阅大概率也不可用，不再出现在下拉里。
  // 延迟合入测速 store 的最新值（store 未覆盖时回落行上持久化的上次结果），
  // 导入弹窗与更新管理弹窗共用这份选项展示延迟。
  const speedResults = useProxySpeedStore(state => state.results)
  const fetchProxyOptions = useMemo(
    () => selectUsableProxies(proxies, speedResults).map(proxy => ({
      ...proxy,
      lastLatencyMs: speedResults[proxy.proxyId]?.latencyMs ?? proxy.lastLatencyMs,
    })),
    [proxies, speedResults],
  )

  // 可用下载代理选项：测速成功（latency > 0）的节点，按延迟升序；
  // 数据来自全局测速 store 派生的 latencyMap（与表格展示同源）。
  const downloadProxyOptions = useMemo(() => {
    return proxies
      .filter(proxy => {
        if (!proxy.proxyId || proxy.proxyConfig === 'direct://') return false
        const latency = latencyMap[proxy.proxyId]
        return typeof latency === 'number' && latency > 0
      })
      .sort((a, b) => (latencyMap[a.proxyId] || 0) - (latencyMap[b.proxyId] || 0))
      .slice(0, 20)
      .map(proxy => ({
        value: proxy.proxyConfig,
        label: `${proxy.proxyName} · ${latencyMap[proxy.proxyId]}ms`,
      }))
  }, [proxies, latencyMap])

  const {
    selectedIds,
    selectedCount,
    allFilteredSelected,
    someFilteredSelected,
    batchDeleteConfirmOpen,
    setBatchDeleteConfirmOpen,
    handleToggleAll,
    handleToggleOne,
    handleBatchDeleteConfirm,
    removeSelectedId,
  } = useProxySelection({ proxies, filteredList, saveProxies })

  const selectedProxies = useMemo(
    () => displayList.filter(record => selectedIds.has(record.proxyId) && !record.isVirtual && record.proxyConfig !== 'direct://'),
    [displayList, selectedIds],
  )

  const [cleanupPreview, setCleanupPreview] = useState<ProxyMissingCleanupResult | null>(null)
  const [cleaningMissing, setCleaningMissing] = useState(false)
  const [changeLogOpen, setChangeLogOpen] = useState(false)
  const missingCount = useMemo(() => proxies.filter(proxy => proxy.sourceMissing).length, [proxies])
  const proxyNames = useMemo(() => {
    const names: Record<string, string> = {}
    proxies.forEach(proxy => {
      const id = (proxy.proxyId || '').trim()
      if (id) names[id] = proxy.proxyName || id
    })
    return names
  }, [proxies])

  const handleCleanupMissingClick = async () => {
    try {
      const preview = await cleanupMissingProxies('', true)
      if (preview.scanned === 0) {
        toast.info('当前没有标记为已失效的订阅节点')
        return
      }
      if (preview.deletable === 0) {
        toast.warning(`已失效节点全部被实例或虚拟分组引用（共 ${preview.scanned} 个），请先重新绑定后再清理`)
        return
      }
      setCleanupPreview(preview)
    } catch (error: any) {
      toast.error(error?.message || '检查已失效节点失败')
    }
  }

  const handleCleanupMissingConfirm = async () => {
    setCleaningMissing(true)
    try {
      const result = await cleanupMissingProxies('', false)
      const message = result.skipped.length > 0
        ? `已清理 ${result.deleted} 个已失效节点，${result.skipped.length} 个仍被实例/分组引用已跳过`
        : `已清理 ${result.deleted} 个已失效节点`
      if (result.deleted > 0) {
        toast.success(message)
      } else {
        toast.warning(message)
      }
      await reloadPoolState()
    } catch (error: any) {
      toast.error(error?.message || '清理已失效节点失败')
    } finally {
      setCleaningMissing(false)
    }
  }

  const updateChainEditHop = (hop: 'first' | 'second', field: keyof ChainImportForm['first'], value: string) => {
    setChainEditForm(prev => ({
      ...prev,
      [hop]: {
        ...prev[hop],
        [field]: value,
      },
    }))
  }

  const handleEdit = (record: ProxyDisplayInfo) => {
    const proxy = proxies.find(p => p.proxyId === record.proxyId)
    if (proxy) {
      setEditingProxy(proxy)
      setEditForm({
        proxyName: proxy.proxyName,
        proxyConfig: proxy.proxyConfig,
        preferredKernel: proxy.preferredKernel || 'auto',
        dnsServers: proxy.dnsServers || '',
        groupName: proxy.groupName || '',
      })
      const nextChainForm = toChainImportForm(proxy.proxyName, proxy.proxyConfig)
      const nextDirectForm = nextChainForm ? null : toDirectImportForm(proxy.proxyName, proxy.proxyConfig)
      if (nextChainForm) {
        setChainEditMode(true)
        setChainEditForm(nextChainForm)
        setDirectEditMode(false)
        setDirectEditForm({ ...INITIAL_DIRECT_IMPORT_FORM })
      } else if (nextDirectForm) {
        setChainEditMode(false)
        setChainEditForm(createInitialChainImportForm())
        setDirectEditMode(true)
        setDirectEditForm(nextDirectForm)
      } else {
        setChainEditMode(false)
        setChainEditForm(createInitialChainImportForm())
        setDirectEditMode(false)
        setDirectEditForm({ ...INITIAL_DIRECT_IMPORT_FORM })
      }
      setEditModalOpen(true)
    }
  }

  const handleSaveProxy = async () => {
    if (!editingProxy) return

    let nextProxyName = editForm.proxyName.trim()
    let nextProxyConfig = editForm.proxyConfig
    if (chainEditMode) {
      try {
        const candidate = buildChainImportCandidate(chainEditForm)
        nextProxyName = candidate.proxyName
        nextProxyConfig = candidate.proxyConfig
      } catch (error: any) {
        toast.error(error?.message || '链式代理配置无效')
        return
      }
    } else if (directEditMode) {
      try {
        const candidate = buildDirectImportCandidate(directEditForm)
        nextProxyName = candidate.proxyName
        nextProxyConfig = candidate.proxyConfig
      } catch (error: any) {
        toast.error(error?.message || '代理配置无效')
        return
      }
    } else if (!nextProxyName) {
      toast.error('请输入代理名称')
      return
    }

    setSaving(true)
    try {
      const newProxies = proxies.map(p =>
        p.proxyId === editingProxy.proxyId
          ? {
            ...p,
            proxyName: nextProxyName,
            proxyConfig: nextProxyConfig,
            preferredKernel: editForm.preferredKernel === 'auto' ? undefined : editForm.preferredKernel,
            dnsServers: editForm.dnsServers.trim() || undefined,
            groupName: editForm.groupName.trim() || undefined,
          }
          : p
      )
      await saveProxies(newProxies)
      setEditModalOpen(false)
      toast.success('代理已更新')
    } catch (error: any) {
      toast.error(error?.message || '保存失败')
    } finally {
      setSaving(false)
    }
  }
  const {
    deleteConfirmOpen,
    setDeleteConfirmOpen,
    handleDeleteClick,
    handleDeleteConfirm,
  } = useProxyDeleteFlow({ proxies, saveProxies, removeSelectedId })

  const openVirtualGroupMembers = (record: ProxyDisplayInfo) => {
    if (!record.isVirtual) return
    const displayById = new Map(
      toDisplayList(proxies).map(proxy => [proxy.proxyId.trim().toLowerCase(), proxy] as const),
    )
    const members = (record.virtualMemberProxyIds || [])
      .map(proxyId => displayById.get(proxyId.trim().toLowerCase()))
      .filter((proxy): proxy is ProxyDisplayInfo => !!proxy)
    setVirtualGroupMembersModal({
      groupName: record.proxyName,
      strategy: record.virtualStrategy,
      members,
    })
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <MieruKernelBanner
        proxies={proxies}
        onDownload={() => openCoreDownload('mieru')}
      />
      <ProxyPoolHeader
        checkingAllIPHealth={checkingAllIPHealth}
        cleaningMissing={cleaningMissing}
        currentConnectorStatus={currentCoreStatus?.message || '未知'}
        hasURLImportSources={hasURLImportSources}
        missingCount={missingCount}
        onCheckAllIPHealth={() => void handleCheckAllIPHealth(filteredList.filter(record => !record.isVirtual))}
        onCleanupMissing={() => void handleCleanupMissingClick()}
        onOpenSettings={() => void openCheckSettings()}
        onOpenSourceManager={() => setSourceManagerOpen(true)}
        onOpenUsageGuide={() => setUsageGuideOpen(true)}
        onOpenImport={() => setImportModalOpen(true)}
        onOpenVirtualGroups={() => navigate('/browser/proxy-virtual-groups')}
        onOpenChangeLog={() => setChangeLogOpen(true)}
        onOpenCoreDownload={() => openCoreDownload()}
        onRefreshAllSources={() => void handleRefreshAllSources(false)}
        onTestAll={() => void handleTestAll(filteredList.filter(record => !record.isVirtual))}
        refreshingAllSources={refreshingAllSources}
        testingAll={testingAll}
        testableCount={filteredList.filter(record => record.proxyConfig !== 'direct://' && !record.isVirtual).length}
      />

      <ProxyPoolTableCard
        allFilteredSelected={allFilteredSelected}
        checkingAllIPHealth={checkingAllIPHealth}
        checkingIPHealthIds={checkingIPHealthIds}
        data={filteredList}
        filterGroup={filterGroup}
        filterKeyword={filterKeyword}
        filterProtocol={filterProtocol}
        filterAvailableOnly={filterAvailableOnly}
        filterMinPurity={filterMinPurity}
        filterExcludeHeuristic={filterExcludeHeuristic}
        filterResidentialOnly={filterResidentialOnly}
        filterNativeOnly={filterNativeOnly}
        globalCustomDns={globalCustomDns}
        groups={groups}
        virtualGroupOptions={virtualGroupOptions}
        exitInfoMap={exitInfoMap}
        ipHealthMap={ipHealthMap}
        latencyMap={latencyMap}
        latencyEngineMap={latencyEngineMap}
        latencyErrorMap={latencyErrorMap}
        loading={loading}
        onCheckOneIPHealth={(record) => void handleCheckOneIPHealth(record)}
        onCheckSelectedIPHealth={() => void handleCheckAllIPHealth(selectedProxies)}
        onClearFilters={() => {
          setFilterProtocol('all')
          setFilterKeyword('')
          setFilterGroup('all')
          setFilterAvailableOnly(false)
          setFilterMinPurity('')
          setFilterExcludeHeuristic(false)
          setFilterResidentialOnly(false)
          setFilterNativeOnly(false)
        }}
        onDelete={handleDeleteClick}
        onEdit={handleEdit}
        onFilterGroupChange={setFilterGroup}
        onFilterKeywordChange={setFilterKeyword}
        onFilterProtocolChange={setFilterProtocol}
        onFilterAvailableOnlyChange={setFilterAvailableOnly}
        onFilterMinPurityChange={setFilterMinPurity}
        onFilterExcludeHeuristicChange={setFilterExcludeHeuristic}
        onFilterResidentialOnlyChange={setFilterResidentialOnly}
        onFilterNativeOnlyChange={setFilterNativeOnly}
        onOpenBatchDelete={() => setBatchDeleteConfirmOpen(true)}
        onOpenIPHealthDetail={openIPHealthDetail}
        onOpenVirtualGroupMembers={openVirtualGroupMembers}
        onManageVirtualGroup={() => navigate('/browser/proxy-virtual-groups')}
        onRefreshSingleSource={(sourceId) => void refreshSingleSource(sourceId, false)}
        onSort={({ column, order }) => {
          setSortColumn(column)
          setSortOrder(order)
        }}
        onTestOne={(record) => void handleTestOne(record)}
        onTestSelected={() => void handleTestAll(selectedProxies)}
        onToggleAll={handleToggleAll}
        onToggleOne={handleToggleOne}
        protocolOptions={protocolOptions}
        refreshingSourceIds={refreshingSourceIds}
        selectedCount={selectedCount}
        selectedIds={selectedIds}
        someFilteredSelected={someFilteredSelected}
        sortColumn={sortColumn}
        sortOrder={sortOrder}
        standaloneMap={standaloneMap}
        startingStandaloneIds={startingStandaloneIds}
        stoppingStandaloneIds={stoppingStandaloneIds}
        testingAll={testingAll}
        totalCount={displayList.length}
        onStartStandalone={handleOpenStandaloneModal}
        onStopStandalone={(proxyId) => void handleStopStandalone(proxyId)}
        onShowStandaloneDetail={(result) => {
          setStandaloneModalProxy(null)
          setStandaloneModalError('')
          setStandaloneModalResult(result)
        }}
      />

      <ProxyPoolStandaloneModal
        targetProxy={standaloneModalProxy}
        result={standaloneModalResult}
        starting={standaloneModalProxy ? startingStandaloneIds.has(standaloneModalProxy.proxyId) : false}
        stopping={standaloneModalResult ? stoppingStandaloneIds.has(standaloneModalResult.proxyId) : false}
        errorMessage={standaloneModalError}
        onClose={() => {
          setStandaloneModalProxy(null)
          setStandaloneModalResult(null)
          setStandaloneModalError('')
        }}
        onStart={(record, localPort, useFixedPort) => void handleStartStandalone(record, localPort, useFixedPort)}
        onStop={(proxyId) => void handleStopStandalone(proxyId)}
      />

      <ProxyVirtualGroupMembersModal
        open={virtualGroupMembersModal !== null}
        groupName={virtualGroupMembersModal?.groupName || ''}
        strategy={virtualGroupMembersModal?.strategy}
        members={virtualGroupMembersModal?.members || []}
        onClose={() => setVirtualGroupMembersModal(null)}
      />

      <ProxyPoolUsageGuideModal
        open={usageGuideOpen}
        onClose={() => setUsageGuideOpen(false)}
      />

      <ProxySourceRefreshModal
        open={sourceManagerOpen}
        sources={sourceMetas}
        proxies={proxies}
        refreshingAll={refreshingAllSources}
        refreshingSourceIds={refreshingSourceIds}
        fetchProxyOptions={fetchProxyOptions}
        onClose={() => setSourceManagerOpen(false)}
        onRefreshAll={() => void handleRefreshAllSources(false)}
        onRefreshOne={(sourceId) => void refreshSingleSource(sourceId, false)}
        onReloadProxies={() => reloadPoolState()}
        onSaveSourceConfig={async (sourceId, autoRefresh, intervalM, fetchProxyId) => {
          try {
            await updateProxySourceConfig(sourceId, autoRefresh, intervalM, fetchProxyId)
            await reloadPoolState()
            toast.success('订阅源配置已更新')
          } catch (error: any) {
            toast.error(error?.message || '保存订阅源配置失败')
            throw error
          }
        }}
      />

      <ProxyPoolImportModal
        open={importModalOpen}
        groups={groups}
        importMode={importMode}
        importUrl={importUrl}
        importFetchProxyId={importFetchProxyId}
        importAutoRefresh={importAutoRefresh}
        importRefreshIntervalM={importRefreshIntervalM}
        importResolvedUrl={importResolvedUrl}
        importText={importText}
        importDnsServers={importDnsServers}
        importNamePrefix={importNamePrefix}
        importGroupName={importGroupName}
        importOverwriteByName={importOverwriteByName}
        chainImportText={chainImportText}
        directImportText={directImportText}
        chainImportForm={chainImportForm}
        directImportForm={directImportForm}
        fetchingImportUrl={fetchingImportUrl}
        fetchProxyOptions={fetchProxyOptions}
        canParseImport={canParseImport}
        onClose={() => setImportModalOpen(false)}
        onParse={handleParseImport}
        onFetchImportUrl={handleFetchImportURL}
        onImportModeChange={handleImportModeChange}
        onImportUrlChange={handleImportUrlChange}
        onImportFetchProxyIdChange={setImportFetchProxyId}
        onImportAutoRefreshChange={setImportAutoRefresh}
        onImportRefreshIntervalMChange={setImportRefreshIntervalM}
        onImportTextChange={setImportText}
        onImportDnsServersChange={setImportDnsServers}
        onImportNamePrefixChange={setImportNamePrefix}
        onImportGroupNameChange={setImportGroupName}
        onImportOverwriteByNameChange={setImportOverwriteByName}
        onChainImportTextChange={setChainImportText}
        onDirectImportTextChange={setDirectImportText}
        onApplyChainJSON={handleApplyChainJSON}
        onApplyDirectText={handleApplyDirectText}
        onChainImportFormChange={(patch) => setChainImportForm((prev) => ({ ...prev, ...patch }))}
        onChainImportHopChange={updateChainImportHop}
        onFillChainTemplate={handleFillChainTemplate}
        onCopyChainTemplate={() => void handleCopyChainTemplate()}
        onFillDirectTemplate={handleFillDirectTemplate}
        onCopyDirectTemplate={() => void handleCopyDirectTemplate()}
        onDirectImportFormChange={(patch) => setDirectImportForm((prev) => ({ ...prev, ...patch }))}
      />

      <ProxyPoolPreviewModal
        open={previewModalOpen}
        importMode={importMode}
        importDnsServers={importDnsServers}
        overwriteByName={importOverwriteByName}
        previewList={previewList}
        removedPreviewProxyNames={removedPreviewProxyNames}
        importing={importing}
        onClose={() => setPreviewModalOpen(false)}
        onBack={() => {
          setPreviewModalOpen(false)
          setImportModalOpen(true)
        }}
        onConfirm={handleConfirmImport}
        onRemoveProxy={handleRemovePreviewProxy}
      />

      <ProxyPoolEditModal
        open={editModalOpen}
        saving={saving}
        groups={groups}
        editForm={editForm}
        chainEditMode={chainEditMode}
        chainEditForm={chainEditForm}
        directEditMode={directEditMode}
        directEditForm={directEditForm}
        onClose={() => setEditModalOpen(false)}
        onSave={handleSaveProxy}
        onChange={(patch) => setEditForm((prev) => ({ ...prev, ...patch }))}
        onChainEditFormChange={(patch) => setChainEditForm((prev) => ({ ...prev, ...patch }))}
        onDirectEditFormChange={(patch) => setDirectEditForm((prev) => ({ ...prev, ...patch }))}
        onChainEditHopChange={updateChainEditHop}
      />

      <ProxyPoolIPHealthDetailModal
        open={ipHealthDetailOpen}
        detail={currentIPHealthDetail}
        onClose={() => setIPHealthDetailOpen(false)}
      />

      <ProxyPoolCheckSettingsModal
        open={checkSettingsOpen}
        checkSettings={checkSettings}
        checkTargetsText={checkTargetsText}
        filterAvailableOnly={filterAvailableOnly}
        saving={savingCheckSettings}
        onClose={() => setCheckSettingsOpen(false)}
        onSave={handleSaveCheckSettings}
        onFilterAvailableOnlyChange={setFilterAvailableOnly}
        onCheckSettingsChange={setCheckSettings}
        onCheckTargetsTextChange={setCheckTargetsText}
      />

      <ProxyCoreDownloadModal
        open={coreDownloadOpen}
        core={coreDownloadType}
        goos={coreDownloadGOOS}
        goarch={coreDownloadGOARCH}
        downloadProxy={coreDownloadProxy}
        proxyOptions={downloadProxyOptions}
        progress={coreDownloadProgress}
        status={downloadCoreStatus}
        statusLoading={downloadCoreStatusLoading}
        onCoreChange={setCoreDownloadType}
        onGOOSChange={setCoreDownloadGOOS}
        onGOARCHChange={setCoreDownloadGOARCH}
        onDownloadProxyChange={setCoreDownloadProxy}
        onClose={closeCoreDownload}
        onStart={handleStartCoreDownload}
      />

      <ConfirmModal open={deleteConfirmOpen} onClose={() => setDeleteConfirmOpen(false)} onConfirm={handleDeleteConfirm}
        title="确认删除" content="确定要删除这个代理吗？此操作不可恢复。" confirmText="删除" danger />

      <ConfirmModal open={batchDeleteConfirmOpen} onClose={() => setBatchDeleteConfirmOpen(false)} onConfirm={handleBatchDeleteConfirm}
        title="批量删除" content={`确定要删除选中的 ${selectedCount} 个代理吗？此操作不可恢复。`} confirmText="删除" danger />

      <ConfirmModal
        open={!!cleanupPreview}
        onClose={() => setCleanupPreview(null)}
        onConfirm={() => void handleCleanupMissingConfirm()}
        title="清理已失效节点"
        confirmText="删除"
        danger
        content={cleanupPreview ? (
          <div className="space-y-2 text-sm">
            <p>
              将删除 <span className="font-medium text-red-500">{cleanupPreview.deletable}</span> 个标记为「已失效」的订阅节点（订阅刷新后已不存在）。
            </p>
            {cleanupPreview.skipped.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-lg bg-[var(--color-bg-muted)] px-3 py-2 text-xs text-[var(--color-text-muted)]">
                <p className="font-medium text-[var(--color-text-primary)]">
                  以下 {cleanupPreview.skipped.length} 个节点仍被实例或虚拟分组引用，将跳过：
                </p>
                <ul className="mt-1 space-y-0.5">
                  {cleanupPreview.skipped.map(item => (
                    <li key={item.proxyId} className="truncate" title={item.proxyName || item.proxyId}>
                      {item.proxyName || item.proxyId}
                      {item.reason === 'instance'
                        ? `（实例：${item.detail}）`
                        : item.reason === 'fetch_proxy'
                          ? `（订阅拉取代理：${item.detail}）`
                          : `（虚拟分组：${item.detail}）`}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-[var(--color-text-muted)]">实例与虚拟分组绑定的节点不会被删除；删除后不可恢复。</p>
          </div>
        ) : null}
      />
      <InstanceProxyChangeLogModal
        open={changeLogOpen}
        onClose={() => setChangeLogOpen(false)}
        proxyNames={proxyNames}
      />
    </div>
  )
}
