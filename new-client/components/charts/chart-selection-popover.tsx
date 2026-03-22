'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode, RefObject } from 'react'
import { Pin, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { ChartSelectionPoint } from '@/components/charts/use-chart-selection'

export interface ChartSelectionAction {
  label: string
  onClick: () => void
  variant?: 'primary' | 'secondary'
}

interface ChartSelectionPopoverProps {
  anchor: ChartSelectionPoint
  containerRef: RefObject<HTMLElement | null>
  label: string
  subtitle?: string
  details?: ReactNode
  actions: ChartSelectionAction[]
  onClose: () => void
}

interface ContainerBounds {
  width: number
  height: number
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

export function ChartSelectionPopover({
  anchor,
  containerRef,
  label,
  subtitle,
  details,
  actions,
  onClose,
}: ChartSelectionPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const [containerBounds, setContainerBounds] = useState<ContainerBounds>({ width: 0, height: 0 })

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) {
        return
      }

      if (popoverRef.current?.contains(target)) {
        return
      }

      if (containerRef.current?.contains(target)) {
        return
      }

      onClose()
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [containerRef, onClose])

  useEffect(() => {
    const element = containerRef.current
    if (!element) {
      return
    }

    const updateBounds = () => {
      setContainerBounds({
        width: element.clientWidth,
        height: element.clientHeight,
      })
    }

    updateBounds()

    const observer = new ResizeObserver(updateBounds)
    observer.observe(element)

    return () => observer.disconnect()
  }, [containerRef])

  const layout = useMemo(() => {
    const containerWidth = containerBounds.width
    const containerHeight = containerBounds.height
    const preferLeft = containerWidth > 0 ? anchor.x > containerWidth * 0.58 : false
    const safeY = containerHeight > 0 ? clamp(anchor.y, 48, Math.max(containerHeight - 48, 48)) : anchor.y
    const style: CSSProperties = {
      top: safeY,
      transform: 'translateY(-50%)',
      maxWidth: 'min(18rem, calc(100% - 1rem))',
    }

    if (preferLeft) {
      style.right = Math.max(8, containerWidth - anchor.x + 14)
    } else {
      style.left = Math.max(8, anchor.x + 14)
    }

    if (containerHeight > 0 && anchor.y < 88) {
      style.top = 8
      style.transform = 'none'
    } else if (containerHeight > 0 && anchor.y > containerHeight - 88) {
      style.bottom = 8
      style.top = 'auto'
      style.transform = 'none'
    }

    return {
      preferLeft,
      style,
    }
  }, [anchor.x, anchor.y, containerBounds.height, containerBounds.width])

  return (
    <div
      ref={popoverRef}
      className="absolute z-30 w-72 rounded-xl border border-zinc-200 bg-background/95 shadow-2xl backdrop-blur dark:border-zinc-800"
      style={layout.style}
    >
      <div
        className={cn(
          'absolute top-1/2 h-3 w-3 -translate-y-1/2 rotate-45 border border-zinc-200 bg-background/95 dark:border-zinc-800',
          layout.preferLeft ? '-right-1.5 border-l-0 border-t-0' : '-left-1.5 border-b-0 border-r-0'
        )}
      />
      <div className="relative flex items-start justify-between gap-3 border-b border-zinc-200 px-3 py-3 dark:border-zinc-800">
        <div className="min-w-0">
          <div className="mb-1 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <Pin className="h-3 w-3" />
            Pinned bucket
          </div>
          <p className="truncate text-sm font-semibold text-foreground">{label}</p>
          {subtitle ? (
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
        <button
          type="button"
          className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
          onClick={onClose}
          aria-label="Close pinned bucket"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="relative p-3">
        {details ? (
          <div className="mb-3 rounded-lg border border-zinc-200/70 bg-muted/20 p-3 dark:border-zinc-800/80">
            {details}
          </div>
        ) : null}
        <div className="space-y-2">
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            className={cn(
              'w-full rounded-lg px-3 py-2 text-sm font-semibold transition',
              action.variant === 'secondary'
                ? 'border border-border bg-background text-foreground hover:bg-muted'
                : 'bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200'
            )}
            onClick={action.onClick}
          >
            {action.label}
          </button>
        ))}
        </div>
        <p className="pt-1 text-[11px] leading-5 text-muted-foreground">
          Click another point or bar to move this pinned selection.
        </p>
      </div>
    </div>
  )
}
