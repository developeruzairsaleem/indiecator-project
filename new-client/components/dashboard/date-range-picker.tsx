'use client'

import { useEffect, useRef, useState } from 'react'
import { CalendarRange, Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  PRESET_PERIODS,
  formatDateRangeButtonLabel,
  getPresetDateBounds,
  type MetricsDateRange,
  type PresetPeriod,
} from '@/lib/date-range'
import { cn } from '@/lib/utils'

interface DateRangePickerProps {
  value: MetricsDateRange
  onPresetSelect: (period: PresetPeriod) => void
  onCustomApply: (startDate: string, endDate: string) => void
  className?: string
}

export function DateRangePicker({
  value,
  onPresetSelect,
  onCustomApply,
  className,
}: DateRangePickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [draftStartDate, setDraftStartDate] = useState('')
  const [draftEndDate, setDraftEndDate] = useState('')
  const [error, setError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)

  function syncDraftWithValue() {
    const nextDraft =
      value.period === 'custom' && value.startDate && value.endDate
        ? { startDate: value.startDate, endDate: value.endDate }
        : getPresetDateBounds(value.period === 'custom' ? '30d' : value.period)

    setDraftStartDate(nextDraft.startDate || '')
    setDraftEndDate(nextDraft.endDate || '')
    setError(null)
  }

  useEffect(() => {
    if (!isOpen) return

    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleEscape)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isOpen])

  const buttonLabel = formatDateRangeButtonLabel(value)

  function handleApply() {
    if (!draftStartDate || !draftEndDate) {
      setError('Choose both a start and end date.')
      return
    }

    if (draftStartDate > draftEndDate) {
      setError('Start date must be before end date.')
      return
    }

    onCustomApply(draftStartDate, draftEndDate)
    setIsOpen(false)
  }

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          if (isOpen) {
            setIsOpen(false)
            return
          }
          syncDraftWithValue()
          setIsOpen(true)
        }}
        className="h-9 min-w-[150px] justify-between rounded-lg px-3 text-xs font-medium"
      >
        <span className="flex items-center gap-2">
          <CalendarRange className="h-4 w-4" />
          <span className="truncate">{buttonLabel}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 transition-transform', isOpen && 'rotate-180')} />
      </Button>

      {isOpen && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,360px)] rounded-xl border border-border bg-popover p-4 shadow-2xl">
          <div className="mb-4">
            <p className="text-sm font-semibold">Date range</p>
            <p className="text-xs text-muted-foreground">
              Presets apply instantly. Custom dates are interpreted in UTC.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {PRESET_PERIODS.map((preset) => {
              const isActive = value.period === preset.value
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => {
                    onPresetSelect(preset.value)
                    setIsOpen(false)
                  }}
                  className={cn(
                    'flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                    isActive
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border hover:bg-muted'
                  )}
                >
                  <span>{preset.label}</span>
                  {isActive && <Check className="h-3.5 w-3.5 text-primary" />}
                </button>
              )
            })}
          </div>

          <div className="my-4 border-t border-border" />

          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Custom range
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Start date</span>
                <Input
                  type="date"
                  value={draftStartDate}
                  onChange={(event) => setDraftStartDate(event.target.value)}
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">End date</span>
                <Input
                  type="date"
                  value={draftEndDate}
                  onChange={(event) => setDraftEndDate(event.target.value)}
                />
              </label>
            </div>

            {error ? (
              <p className="text-xs text-destructive">{error}</p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Useful when you want to audit a specific launch, billing cycle, or recovery window.
              </p>
            )}
          </div>

          <div className="mt-4 flex items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 px-3 text-xs"
              onClick={() => setIsOpen(false)}
            >
              Cancel
            </Button>
            <Button size="sm" className="h-8 px-3 text-xs" onClick={handleApply}>
              Apply custom range
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
