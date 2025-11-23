"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Area, AreaChart, ResponsiveContainer } from "recharts"
import { ArrowUp, ArrowDown } from "lucide-react"

interface SparklineCardProps {
  title: string
  value: string
  prevValue?: string
  trend: number
  data: any[]
  dataKey: string
  color?: string
}

export function SparklineCard({ 
  title, 
  value, 
  prevValue, 
  trend, 
  data, 
  dataKey,
  color = "#6366f1" // Default Indigo
}: SparklineCardProps) {
  const isPositive = trend >= 0

  return (
    <Card className="overflow-hidden border-none shadow-sm hover:shadow-md transition-shadow">
      <CardContent className="p-6 pb-0">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h3 className="text-sm font-medium text-muted-foreground mb-1">{title}</h3>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-foreground">{value}</span>
              {prevValue && (
                <span className="text-xs text-muted-foreground">from {prevValue}</span>
              )}
            </div>
          </div>
          <div className={`flex items-center px-2 py-1 rounded-full text-xs font-medium ${
            isPositive ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"
          }`}>
            {isPositive ? <ArrowUp className="h-3 w-3 mr-1" /> : <ArrowDown className="h-3 w-3 mr-1" />}
            {Math.abs(trend)}%
          </div>
        </div>
        
        <div className="h-[120px] -mx-6 -mb-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data}>
              <defs>
                <linearGradient id={`gradient-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.1}/>
                  <stop offset="95%" stopColor={color} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <Area 
                type="monotone" 
                dataKey={dataKey} 
                stroke={color} 
                strokeWidth={2} 
                fill={`url(#gradient-${dataKey})`} 
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}
