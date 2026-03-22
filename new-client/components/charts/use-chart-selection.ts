'use client'

import { useCallback, useRef, useState } from 'react'
import type { MouseHandlerDataParam } from 'recharts/types/synchronisation/types'

interface UseChartSelectionOptions<T> {
  getKey: (value: T) => string
}

export interface ChartSelectionPoint {
  x: number
  y: number
}

interface ChartSelectionValue<T> {
  data: T
  point: ChartSelectionPoint | null
}

function extractSelection<T>(chartState: MouseHandlerDataParam, chartData?: T[]): ChartSelectionValue<T> | null {
  const state = chartState as MouseHandlerDataParam & {
    activePayload?: Array<{ payload: T }>
    activeCoordinate?: { x?: number; y?: number }
  }

  let payload = state.activePayload?.[0]?.payload

  if (!payload && chartData) {
    const activeIndexRaw = state.activeTooltipIndex ?? state.activeIndex
    const activeIndex =
      typeof activeIndexRaw === 'number'
        ? activeIndexRaw
        : typeof activeIndexRaw === 'string'
          ? Number.parseInt(activeIndexRaw, 10)
          : Number.NaN

    if (Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < chartData.length) {
      payload = chartData[activeIndex]
    }
  }

  if (!payload) {
    return null
  }

  const x = state.activeCoordinate?.x
  const y = state.activeCoordinate?.y

  return {
    data: payload,
    point:
      typeof x === 'number' && typeof y === 'number'
        ? { x, y }
        : null,
  }
}

export function useChartSelection<T>({ getKey }: UseChartSelectionOptions<T>) {
  const hoveredSelectionRef = useRef<ChartSelectionValue<T> | null>(null)
  const [pinnedSelection, setPinnedSelection] = useState<ChartSelectionValue<T> | null>(null)

  const handleHoverChange = useCallback((nextData: T | null) => {
    if (!nextData) {
      hoveredSelectionRef.current = null
      return
    }

    const previous = hoveredSelectionRef.current
    if (!previous) {
      hoveredSelectionRef.current = { data: nextData, point: null }
      return
    }

    hoveredSelectionRef.current =
      getKey(previous.data) === getKey(nextData)
        ? { data: previous.data, point: previous.point }
        : { data: nextData, point: null }
  }, [getKey])

  const handleChartMouseMove = useCallback((chartState: MouseHandlerDataParam, chartData?: T[]) => {
    const nextSelection = extractSelection<T>(chartState, chartData)

    if (!nextSelection) {
      hoveredSelectionRef.current = null
      return
    }

    const previous = hoveredSelectionRef.current
    if (!previous) {
      hoveredSelectionRef.current = nextSelection
      return
    }

    const previousKey = getKey(previous.data)
    const nextKey = getKey(nextSelection.data)
    if (previousKey === nextKey) {
      hoveredSelectionRef.current = {
        data: previous.data,
        point: nextSelection.point ?? previous.point,
      }
      return
    }

    hoveredSelectionRef.current = nextSelection
  }, [getKey])

  const handleChartClick = useCallback((chartState: MouseHandlerDataParam, chartData?: T[]) => {
    const nextSelection = extractSelection<T>(chartState, chartData) ?? hoveredSelectionRef.current

    if (!nextSelection) {
      setPinnedSelection(null)
      return
    }

    const isSamePinned = pinnedSelection
      ? getKey(pinnedSelection.data) === getKey(nextSelection.data)
      : false

    if (isSamePinned) {
      setPinnedSelection(null)
      return
    }

    setPinnedSelection(nextSelection)
    hoveredSelectionRef.current = nextSelection
  }, [getKey, pinnedSelection])

  const setPinnedData = useCallback((nextData: T | null) => {
    if (!nextData) {
      setPinnedSelection(null)
      return
    }

    setPinnedSelection((previous) => {
      const hoveredPoint =
        hoveredSelectionRef.current && getKey(hoveredSelectionRef.current.data) === getKey(nextData)
          ? hoveredSelectionRef.current.point
          : null
      const previousPoint =
        previous && getKey(previous.data) === getKey(nextData)
          ? previous.point
          : null

      return {
        data: nextData,
        point: hoveredPoint ?? previousPoint ?? null,
      }
    })
  }, [getKey])

  const clearPinned = useCallback(() => {
    setPinnedSelection(null)
  }, [])

  const handleMouseLeave = useCallback(() => {
    hoveredSelectionRef.current = null
  }, [])

  return {
    activeData: pinnedSelection?.data ?? null,
    activePoint: pinnedSelection?.point ?? null,
    hoveredData: null,
    hoveredPoint: null,
    pinnedData: pinnedSelection?.data ?? null,
    pinnedPoint: pinnedSelection?.point ?? null,
    setPinnedData,
    clearPinned,
    cancelHide: () => {},
    scheduleHide: handleMouseLeave,
    handleMouseLeave,
    handleChartMouseMove,
    handleHoverChange,
    handleChartClick,
  }
}
