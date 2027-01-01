import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SlidersHorizontal } from 'lucide-react'

import { Button } from '../../../shared/components'

export interface ToggleableColumnOption {
  key: string
  label: string
}

interface ColumnVisibilityMenuProps {
  columns: ReadonlyArray<ToggleableColumnOption>
  hiddenColumns: string[]
  onToggleColumn: (columnKey: string) => void
  onReset: () => void
  align?: 'left' | 'right'
  onOpenChange?: (open: boolean) => void
}

export function ColumnVisibilityMenu({
  columns,
  hiddenColumns,
  onToggleColumn,
  onReset,
  align = 'left',
  onOpenChange,
}: ColumnVisibilityMenuProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 })

  const hiddenColumnSet = new Set(hiddenColumns)

  const setMenuOpen = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }

  useEffect(() => {
    if (!open) return

    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const menuWidth = 176
      const estimatedHeight = 44 + columns.length * 28 + 16
      const gap = 6
      const rawLeft = align === 'right' ? rect.right - menuWidth : rect.left
      const left = Math.max(8, Math.min(rawLeft, window.innerWidth - menuWidth - 8))
      const belowTop = rect.bottom + gap
      const top = belowTop + estimatedHeight > window.innerHeight && rect.top - estimatedHeight - gap >= 8
        ? rect.top - estimatedHeight - gap
        : Math.max(8, Math.min(belowTop, window.innerHeight - estimatedHeight - 8))
      setMenuPosition({ top, left })
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setMenuOpen(false)
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
      }
    }

    updatePosition()
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [open, align, columns.length])

  return (
    <>
      <div ref={triggerRef} className="inline-flex">
        <Button
          size="sm"
          variant="secondary"
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation()
            setMenuOpen(!open)
          }}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          列显示{hiddenColumns.length > 0 ? ` (${columns.length - hiddenColumns.length}/${columns.length})` : ''}
        </Button>
      </div>
      {open && createPortal(
        <div
          ref={menuRef}
          className="fixed z-[9999] w-44 rounded-lg border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-2 shadow-xl"
          style={{ top: menuPosition.top, left: menuPosition.left }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between border-b border-[var(--color-border-muted)] pb-1.5">
            <span className="text-xs font-medium text-[var(--color-text-primary)]">显示列</span>
            <button
              type="button"
              disabled={hiddenColumns.length === 0}
              onClick={onReset}
              className="text-xs text-[var(--color-accent)] hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
            >
              恢复默认
            </button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto space-y-1">
            {columns.map((col) => {
              const visible = !hiddenColumnSet.has(col.key)
              return (
                <label
                  key={col.key}
                  className="flex items-center gap-2 rounded px-1.5 py-1 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-muted)] cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={visible}
                    onChange={() => onToggleColumn(col.key)}
                    className="w-3.5 h-3.5 rounded border-[var(--color-border-default)] accent-[var(--color-accent)] cursor-pointer"
                  />
                  <span>{col.label}</span>
                </label>
              )
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
