'use client'

import { DefaultTooltipContent } from 'recharts'
import type { ReactNode } from 'react'
import type { DefaultTooltipContentProps, TooltipPayloadEntry } from 'recharts'

type TooltipValue = number | string | ReadonlyArray<number | string>
type TooltipName = string | number

interface RechartsHoverTooltipProps {
  active?: boolean
  payload?: ReadonlyArray<TooltipPayloadEntry<TooltipValue, TooltipName>>
  label?: string | number
  formatter?: DefaultTooltipContentProps<TooltipValue, TooltipName>['formatter']
  labelFormatter?: (label: string | number | undefined, payload?: ReadonlyArray<TooltipPayloadEntry<TooltipValue, TooltipName>>) => ReactNode
  itemSorter?: DefaultTooltipContentProps<TooltipValue, TooltipName>['itemSorter']
}

const contentStyle = {
  backgroundColor: 'transparent',
  border: 'none',
  borderRadius: 0,
  boxShadow: 'none',
  padding: 0,
  margin: 0,
}

const labelStyle = {
  color: 'hsl(var(--foreground))',
  fontSize: '0.75rem',
  fontWeight: 600,
  marginBottom: '0.35rem',
}

const itemStyle = {
  color: 'hsl(var(--foreground))',
  fontSize: '0.8125rem',
  paddingTop: '0.15rem',
  paddingBottom: '0.15rem',
}

export function RechartsHoverTooltip({
  active,
  payload,
  label,
  formatter,
  labelFormatter,
  itemSorter,
}: RechartsHoverTooltipProps) {
  if (!active || !payload?.length) {
    return null
  }

  return (
    <div className="rounded-xl border border-border bg-background/95 px-3 py-3 shadow-2xl backdrop-blur supports-[backdrop-filter]:bg-background/90">
      <DefaultTooltipContent
        payload={payload}
        label={labelFormatter ? labelFormatter(label, payload) : label}
        formatter={formatter}
        itemSorter={itemSorter}
        contentStyle={contentStyle}
        labelStyle={labelStyle}
        itemStyle={itemStyle}
      />
    </div>
  )
}
