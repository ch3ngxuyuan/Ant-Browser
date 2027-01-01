import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, RotateCcw, GripVertical, RefreshCw, Folder, FolderPlus, Pencil, ReplaceAll } from 'lucide-react'
import { Button, Card, ConfirmModal, Input, Modal, toast } from '../../../shared/components'
import type { BrowserBookmark } from '../types'
import { fetchBookmarks, overwriteSyncBookmarksToProfiles, resetBookmarks, saveBookmarks, syncBookmarksToProfiles } from '../api'

const fingerprintCheckBookmarkUrl = 'ant://fingerprint-check'
const FILTER_ALL = '__ALL__'
const FILTER_ROOT = '__ROOT__'

const isProtectedBookmark = (item: BrowserBookmark) =>
  item.url.trim().toLowerCase() === fingerprintCheckBookmarkUrl

const normalizeFolderName = (raw?: string) => {
  if (!raw) return ''
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/')
}

export function BookmarkSettingsPage() {
  const [items, setItems] = useState<BrowserBookmark[]>([])
  const [customFolders, setCustomFolders] = useState<string[]>([])
  const [activeFolder, setActiveFolder] = useState<string>(FILTER_ALL)
  const [saving, setSaving] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [overwriting, setOverwriting] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [overwriteOpen, setOverwriteOpen] = useState(false)
  const [folderModalMode, setFolderModalMode] = useState<'create' | 'rename' | null>(null)
  const [folderInput, setFolderInput] = useState('')
  const [dragIndex, setDragIndex] = useState<number | null>(null)

  useEffect(() => {
    fetchBookmarks().then((list) => {
      setItems(list.map((item) => ({ ...item, folder: normalizeFolderName(item.folder) })))
    })
  }, [])

  const protectedItems = useMemo(
    () => items.map((item, index) => ({ item, index })).filter(({ item }) => isProtectedBookmark(item)),
    [items],
  )
  const regularItems = useMemo(
    () => items.map((item, index) => ({ item, index })).filter(({ item }) => !isProtectedBookmark(item)),
    [items],
  )

  // 合并书签中已使用的文件夹与用户新建的空文件夹，按出现顺序去重
  const folders = useMemo(() => {
    const result: string[] = []
    const seen = new Set<string>()
    const pushFolder = (raw?: string) => {
      const name = normalizeFolderName(raw)
      if (!name) return
      const key = name.toLowerCase()
      if (seen.has(key)) return
      seen.add(key)
      result.push(name)
    }
    regularItems.forEach(({ item }) => pushFolder(item.folder))
    customFolders.forEach((folder) => pushFolder(folder))
    return result
  }, [regularItems, customFolders])

  // 若当前选中的文件夹已不存在，自动回到“全部”
  useEffect(() => {
    if (activeFolder !== FILTER_ALL && activeFolder !== FILTER_ROOT) {
      const exists = folders.some((f) => f.toLowerCase() === activeFolder.toLowerCase())
      if (!exists) {
        setActiveFolder(FILTER_ALL)
      }
    }
  }, [activeFolder, folders])

  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>()
    let rootCount = 0
    regularItems.forEach(({ item }) => {
      const folder = normalizeFolderName(item.folder)
      if (!folder) {
        rootCount++
        return
      }
      const key = folder.toLowerCase()
      counts.set(key, (counts.get(key) || 0) + 1)
    })
    return { counts, rootCount }
  }, [regularItems])

  const visibleRegularItems = useMemo(() => {
    if (activeFolder === FILTER_ALL) return regularItems
    if (activeFolder === FILTER_ROOT) {
      return regularItems.filter(({ item }) => !normalizeFolderName(item.folder))
    }
    const target = activeFolder.toLowerCase()
    return regularItems.filter(({ item }) => normalizeFolderName(item.folder).toLowerCase() === target)
  }, [activeFolder, regularItems])

  const handleChange = (index: number, field: keyof BrowserBookmark, value: string) => {
    if (field !== 'openOnStart' && isProtectedBookmark(items[index])) return
    setItems(prev => prev.map((item, i) => i === index ? { ...item, [field]: value } : item))
  }

  const handleAdd = () => {
    const defaultFolder = activeFolder !== FILTER_ALL && activeFolder !== FILTER_ROOT ? activeFolder : ''
    setItems(prev => [...prev, { name: '', url: '', folder: defaultFolder, openOnStart: false }])
  }

  const handleDelete = (index: number) => {
    if (isProtectedBookmark(items[index])) return
    setItems(prev => prev.filter((_, i) => i !== index))
  }

  const handleOpenOnStartChange = (index: number, checked: boolean) => {
    setItems(prev => prev.map((item, i) => i === index ? { ...item, openOnStart: checked } : item))
  }

  const openCreateFolderModal = () => {
    setFolderInput('')
    setFolderModalMode('create')
  }

  const openRenameFolderModal = () => {
    if (activeFolder === FILTER_ALL || activeFolder === FILTER_ROOT) return
    setFolderInput(activeFolder)
    setFolderModalMode('rename')
  }

  const handleConfirmFolderModal = () => {
    const normalized = normalizeFolderName(folderInput)
    if (!normalized) {
      toast.error('请输入文件夹名称')
      return
    }
    if (folderModalMode === 'create') {
      const exists = folders.some((f) => f.toLowerCase() === normalized.toLowerCase())
      if (exists) {
        toast.warning('该文件夹已存在')
        setActiveFolder(folders.find((f) => f.toLowerCase() === normalized.toLowerCase()) || normalized)
        setFolderModalMode(null)
        return
      }
      setCustomFolders((prev) => [...prev, normalized])
      setActiveFolder(normalized)
      setFolderModalMode(null)
      toast.success(`已创建文件夹「${normalized}」`)
      return
    }
    if (folderModalMode === 'rename' && activeFolder !== FILTER_ALL && activeFolder !== FILTER_ROOT) {
      const oldLower = activeFolder.toLowerCase()
      const conflict = folders.some((f) => f.toLowerCase() === normalized.toLowerCase() && f.toLowerCase() !== oldLower)
      if (conflict) {
        toast.error('已存在同名文件夹，请更换名称')
        return
      }
      setItems((prev) => prev.map((item) => (
        normalizeFolderName(item.folder).toLowerCase() === oldLower
          ? { ...item, folder: normalized }
          : item
      )))
      setCustomFolders((prev) => prev.map((f) => (f.toLowerCase() === oldLower ? normalized : f)))
      setActiveFolder(normalized)
      setFolderModalMode(null)
      toast.success(`文件夹已重命名为「${normalized}」`)
    }
  }

  const handleDissolveActiveFolder = () => {
    if (activeFolder === FILTER_ALL || activeFolder === FILTER_ROOT) return
    const targetLower = activeFolder.toLowerCase()
    const targetName = activeFolder
    setItems((prev) => prev.map((item) => (
      normalizeFolderName(item.folder).toLowerCase() === targetLower
        ? { ...item, folder: '' }
        : item
    )))
    setCustomFolders((prev) => prev.filter((f) => f.toLowerCase() !== targetLower))
    setActiveFolder(FILTER_ALL)
    toast.success(`已解散文件夹「${targetName}」，书签已移回书签栏根目录`)
  }

  const validateItems = () => {
    const valid = items.filter(i => i.name.trim() && i.url.trim())
    if (valid.length !== items.length) {
      toast.error('存在空的名称或 URL，请填写完整后操作')
      return false
    }
    return true
  }

  const buildPayload = () =>
    items.map((item) => ({
      ...item,
      name: item.name.trim(),
      url: item.url.trim(),
      folder: isProtectedBookmark(item) ? '' : normalizeFolderName(item.folder),
    }))

  const handleSave = async () => {
    if (!validateItems()) return
    setSaving(true)
    try {
      const payload = buildPayload()
      await saveBookmarks(payload)
      setItems(payload)
      const result = await syncBookmarksToProfiles()
      const parts = ['书签已保存']
      if (result.synced > 0) parts.push(`已同步 ${result.synced} 个已有实例`)
      if (result.skipped > 0) parts.push(`跳过运行中 ${result.skipped} 个，停止后再同步`)
      if (result.failed > 0) parts.push(`失败 ${result.failed} 个`)
      const message = parts.join('，')
      if (result.failed > 0 || result.skipped > 0) {
        toast.warning(message)
      } else {
        toast.success(message)
      }
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    await resetBookmarks()
    const fresh = await fetchBookmarks()
    setItems(fresh.map((item) => ({ ...item, folder: normalizeFolderName(item.folder) })))
    setCustomFolders([])
    setActiveFolder(FILTER_ALL)
    toast.success('已恢复默认书签')
  }

  const handleSync = async () => {
    setSyncing(true)
    try {
      const result = await syncBookmarksToProfiles()
      const parts = [`已增量同步 ${result.synced} 个实例`]
      if (result.skipped > 0) parts.push(`跳过运行中 ${result.skipped} 个，停止后再同步`)
      if (result.failed > 0) parts.push(`失败 ${result.failed} 个`)
      const message = parts.join('，')
      if (result.failed > 0 || result.skipped > 0) {
        toast.warning(message)
      } else {
        toast.success(message)
      }
      setSyncOpen(false)
    } catch (error: any) {
      toast.error(error?.message || '同步失败')
    } finally {
      setSyncing(false)
    }
  }

  const handleOverwriteSync = async () => {
    if (!validateItems()) {
      setOverwriteOpen(false)
      return
    }
    setOverwriting(true)
    try {
      const payload = buildPayload()
      await saveBookmarks(payload)
      setItems(payload)
      const result = await overwriteSyncBookmarksToProfiles()
      const parts = [`已同步覆盖 ${result.synced} 个实例的书签`]
      if (result.skipped > 0) parts.push(`跳过运行中 ${result.skipped} 个，停止后再覆盖同步`)
      if (result.failed > 0) parts.push(`失败 ${result.failed} 个`)
      const message = parts.join('，')
      if (result.failed > 0 || result.skipped > 0) {
        toast.warning(message)
      } else {
        toast.success(message)
      }
      setOverwriteOpen(false)
    } catch (error: any) {
      toast.error(error?.message || '覆盖同步失败')
    } finally {
      setOverwriting(false)
    }
  }

  // 拖拽排序
  const handleDragStart = (index: number) => {
    if (isProtectedBookmark(items[index])) return
    setDragIndex(index)
  }
  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault()
    if (dragIndex === null || dragIndex === index) return
    if (isProtectedBookmark(items[dragIndex]) || isProtectedBookmark(items[index])) return
    setItems(prev => {
      const next = [...prev]
      const [moved] = next.splice(dragIndex, 1)
      next.splice(index, 0, moved)
      return next
    })
    setDragIndex(index)
  }
  const handleDragEnd = () => setDragIndex(null)

  const isSpecificFolderActive = activeFolder !== FILTER_ALL && activeFolder !== FILTER_ROOT

  return (
    <div className="space-y-4 animate-fade-in">
      <Card padding="none" className="shadow-[var(--shadow-sm)]">
        <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-xl font-semibold text-[var(--color-text-primary)]">默认书签</h1>
          <div className="flex flex-wrap gap-2 sm:justify-end">
            <Button variant="secondary" size="sm" onClick={() => setSyncOpen(true)} loading={syncing}>
              <RefreshCw className="w-4 h-4 mr-1.5" />
              增量同步
            </Button>
            <Button variant="danger" size="sm" onClick={() => setOverwriteOpen(true)} loading={overwriting}>
              <ReplaceAll className="w-4 h-4 mr-1.5" />
              同步覆盖书签
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setResetOpen(true)}>
              <RotateCcw className="w-4 h-4 mr-1.5" />
              恢复默认
            </Button>
            <Button size="sm" onClick={handleSave} loading={saving}>保存</Button>
          </div>
        </div>
      </Card>

      <Card title={`内置检测（${protectedItems.length} 项）`}>
        <div className="space-y-2">
          {protectedItems.map(({ item, index }) => (
            <div
              key={`${item.url}-${index}`}
              className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--color-bg-muted)] shadow-[var(--shadow-sm)]"
            >
              <GripVertical className="w-4 h-4 text-[var(--color-text-muted)] opacity-40 shrink-0" />
              <Input
                value={item.name}
                readOnly
                className="w-36 shrink-0 bg-[var(--color-bg-subtle)]"
              />
              <Input
                value={item.url}
                readOnly
                className="flex-1 bg-[var(--color-bg-subtle)]"
              />
              <label className="flex items-center gap-1.5 px-2 text-xs text-[var(--color-text-secondary)] whitespace-nowrap select-none">
                <input
                  type="checkbox"
                  checked={Boolean(item.openOnStart)}
                  onChange={e => handleOpenOnStartChange(index, e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)]"
                />
                启动打开
              </label>
              <span className="px-2 py-1 rounded-lg bg-[var(--color-bg-subtle)] text-xs text-[var(--color-text-muted)] shrink-0">
                内置
              </span>
            </div>
          ))}
        </div>
      </Card>

      <Card
        title={`书签列表（${regularItems.length} 项）`}
        actions={
          <div className="flex items-center gap-2">
            {isSpecificFolderActive && (
              <>
                <Button variant="ghost" size="sm" onClick={openRenameFolderModal}>
                  <Pencil className="w-3.5 h-3.5 mr-1" />
                  重命名文件夹
                </Button>
                <Button variant="ghost" size="sm" onClick={handleDissolveActiveFolder}>
                  解散文件夹
                </Button>
              </>
            )}
            <Button variant="secondary" size="sm" onClick={openCreateFolderModal}>
              <FolderPlus className="w-4 h-4 mr-1.5" />
              新建文件夹
            </Button>
          </div>
        }
      >
        {/* 文件夹分组筛选栏 */}
        <div className="flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-[var(--color-border-muted)]">
          <button
            type="button"
            onClick={() => setActiveFolder(FILTER_ALL)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeFolder === FILTER_ALL
                ? 'bg-[var(--color-accent)] text-white'
                : 'bg-[var(--color-bg-muted)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
            }`}
          >
            全部 ({regularItems.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveFolder(FILTER_ROOT)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeFolder === FILTER_ROOT
                ? 'bg-[var(--color-accent)] text-white'
                : 'bg-[var(--color-bg-muted)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
            }`}
          >
            书签栏根目录 ({folderCounts.rootCount})
          </button>
          {folders.map((folder) => {
            const selected = activeFolder.toLowerCase() === folder.toLowerCase()
            const count = folderCounts.counts.get(folder.toLowerCase()) || 0
            return (
              <button
                key={folder}
                type="button"
                onClick={() => setActiveFolder(folder)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  selected
                    ? 'bg-[var(--color-accent)] text-white'
                    : 'bg-[var(--color-bg-muted)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-subtle)]'
                }`}
              >
                <Folder className="w-3.5 h-3.5 shrink-0" />
                <span>{folder}</span>
                <span className="opacity-80">({count})</span>
              </button>
            )
          })}
        </div>

        <div className="space-y-2">
          {visibleRegularItems.map(({ item, index }) => (
            <div
              key={`${item.url}-${index}`}
              draggable
              onDragStart={() => handleDragStart(index)}
              onDragOver={e => handleDragOver(e, index)}
              onDragEnd={handleDragEnd}
              className={`flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-xl shadow-[var(--shadow-sm)] transition-all duration-150 ${
                dragIndex === index
                  ? 'bg-[var(--color-accent-muted)] ring-1 ring-[var(--color-border-strong)]'
                  : 'bg-[var(--color-bg-muted)] hover:bg-[var(--color-bg-subtle)]'
              }`}
            >
              <GripVertical className="w-4 h-4 text-[var(--color-text-muted)] cursor-grab shrink-0" />
              <select
                value={normalizeFolderName(item.folder)}
                onChange={e => handleChange(index, 'folder', e.target.value)}
                title="所属书签文件夹"
                className="h-9 w-36 shrink-0 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-2.5 text-xs text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]/30"
              >
                <option value="">书签栏根目录</option>
                {folders.map((folder) => (
                  <option key={folder} value={folder}>
                    {folder}
                  </option>
                ))}
              </select>
              <Input
                value={item.name}
                onChange={e => handleChange(index, 'name', e.target.value)}
                placeholder="名称，如 Google"
                className="w-36 shrink-0"
              />
              <Input
                value={item.url}
                onChange={e => handleChange(index, 'url', e.target.value)}
                placeholder="https://..."
                className="flex-1 min-w-[180px]"
              />
              <label className="flex items-center gap-1.5 px-2 text-xs text-[var(--color-text-secondary)] whitespace-nowrap select-none">
                <input
                  type="checkbox"
                  checked={Boolean(item.openOnStart)}
                  onChange={e => handleOpenOnStartChange(index, e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--color-border-default)] accent-[var(--color-accent)]"
                />
                启动打开
              </label>
              <button
                type="button"
                onClick={() => handleDelete(index)}
                className="p-1.5 rounded text-[var(--color-text-muted)] hover:text-red-500 hover:bg-red-50 transition-colors shrink-0"
                title="删除书签"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}

          {visibleRegularItems.length === 0 && (
            <p className="text-sm text-[var(--color-text-muted)] text-center py-6">
              {isSpecificFolderActive ? `文件夹「${activeFolder}」下暂无书签，点击下方按钮添加` : '暂无书签，点击下方按钮添加'}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={handleAdd}
          className="mt-3 w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--color-bg-muted)] text-sm text-[var(--color-text-primary)] shadow-[var(--shadow-sm)] hover:bg-[var(--color-bg-subtle)] transition-colors"
        >
          <Plus className="w-4 h-4" />
          {isSpecificFolderActive ? `添加书签到「${activeFolder}」` : '添加书签'}
        </button>
      </Card>

      <Modal
        open={folderModalMode !== null}
        onClose={() => setFolderModalMode(null)}
        title={folderModalMode === 'rename' ? '重命名文件夹' : '新建书签文件夹'}
        width="440px"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setFolderModalMode(null)}>
              取消
            </Button>
            <Button size="sm" onClick={handleConfirmFolderModal}>
              确定
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            value={folderInput}
            onChange={e => setFolderInput(e.target.value)}
            placeholder="例如：AI 工具 或 工作/开发"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleConfirmFolderModal()
            }}
          />
          <p className="text-xs text-[var(--color-text-muted)]">
            同步到浏览器后将在书签栏自动创建对应文件夹；使用斜杠 <code className="font-mono">/</code> 可创建多级子文件夹。
          </p>
        </div>
      </Modal>

      <ConfirmModal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={handleReset}
        title="恢复默认书签"
        content="将清除当前所有自定义书签及文件夹分组，恢复为内置默认列表。确定继续？"
        confirmText="确定恢复"
        danger
      />

      <ConfirmModal
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        onConfirm={handleSync}
        title="增量同步已有实例"
        content="只会增量追加缺失的默认书签（含对应文件夹），不会删除、改名或移动用户已有书签。运行中的实例会跳过。"
        confirmText="开始同步"
      />

      <ConfirmModal
        open={overwriteOpen}
        onClose={() => setOverwriteOpen(false)}
        onConfirm={handleOverwriteSync}
        title="一键同步覆盖原有书签"
        content="将先保存当前默认书签配置（含文件夹分组与排序），并用其完全覆盖所有未运行实例的原有书签。实例内原有的自定义书签和旧文件夹将被清空，运行中的实例会跳过。确定继续？"
        confirmText="确认覆盖同步"
        danger
      />
    </div>
  )
}
