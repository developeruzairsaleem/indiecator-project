"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Area, AreaChart, ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts"
import { cn } from "@/lib/utils"

interface MetricChartCardProps {
  title: string
  data: any[]
  dataKey: string
  color?: string
  isActive?: boolean
  onClick?: () => void
  formatter?: (value: number) => string
}

export function MetricChartCard({ 
  title, 
  data, 
  dataKey,
  color = "#6366f1", // Default Indigo
  isActive = false,
  onClick,
  formatter
}: MetricChartCardProps) {

  return (
    <Card 
      className={cn(
        "overflow-hidden border-none shadow-sm transition-all cursor-pointer",
        isActive ? "ring-2 ring-blue-600 shadow-md" : "hover:shadow-md opacity-80 hover:opacity-100"
      )}
      onClick={onClick}
    >
      <CardContent className="p-6 pb-2">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h3 className="text-sm font-medium text-muted-foreground mb-1">{title}</h3>
            
          </div>
          
        </div>
        
        <div className="h-[150px] -mx-2">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart 
              data={data}
              margin={{ top: 5, right: 10, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient id={`gradient-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.1}/>
                  <stop offset="95%" stopColor={color} stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" opacity={0.5} />
              <XAxis 
                dataKey="date" 
                hide={false}
                axisLine={true}
                tickLine={true}
                tick={{ fontSize: 10, fill: '#9ca3af' }}
                minTickGap={30}
                interval="preserveStartEnd"
              />
              <YAxis 
                hide={false}
                axisLine={true}
                tickLine={true}
                tick={{ fontSize: 10, fill: '#9ca3af' }}
                width={45}
                tickFormatter={(value) => {
                  if (formatter) return formatter(value);
                  return value.toString();
                }}
              />
              <Tooltip 
                formatter={(value: number) => {
                  if (formatter) return [formatter(value), title]
                  return [value, title]
                }}
                labelFormatter={(label) => `Date: ${label}`}
                contentStyle={{ 
                  borderRadius: '8px', 
                  border: 'none', 
                  boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                  fontSize: '12px'
                }}
                cursor={{ stroke: '#e5e7eb', strokeWidth: 1 }}
              />
              <Area 
                type="monotone" 
                dataKey={dataKey} 
                stroke={color} 
                strokeWidth={2} 
                fill={`url(#gradient-${dataKey})`} 
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  )
}
