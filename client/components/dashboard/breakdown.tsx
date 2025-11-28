"use client"

import { useState, useMemo } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { isSameDay, subDays, isAfter, startOfDay } from "date-fns"

interface BreakdownProps {
  data?: any[]
}

export function Breakdown({ data = [] }: BreakdownProps) {
  const [period, setPeriod] = useState("week")

  const stats = useMemo(() => {
    if (!data.length) return { newCustomers: 0, churnedCustomers: 0, netChange: 0 }

    const now = new Date()
    const today = startOfDay(now)
    const yesterday = subDays(today, 1)
    const weekAgo = subDays(today, 7)

    let filteredData = []
    if (period === "yesterday") { 
      filteredData = data.filter(d => isSameDay(new Date(d.fullDate), yesterday))
    } else {
      // Week
      filteredData = data.filter(d => isAfter(new Date(d.fullDate), weekAgo))
    }

    const newCustomers = filteredData.reduce((acc, curr) => acc + (curr.newCustomers || 0), 0)
    const churnedCustomers = filteredData.reduce((acc, curr) => acc + (curr.churnedCustomers || 0), 0)
    
    // We don't have revenue impact of churn/new yet in daily metrics, so we'll just show counts for now
    // or estimate if we had ARPU. For now, let's just show counts.
    
    return {
      newCustomers,
      churnedCustomers,
      netChange: newCustomers - churnedCustomers
    }
  }, [data, period])

  return (
    <Card className="border-none shadow-sm h-full flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base font-semibold">Breakdown</CardTitle>
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="w-[110px] h-8 text-xs">
            <SelectValue placeholder="Select" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="week">Last 7 Days</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-4 pt-4 flex-1 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground text-blue-600 font-medium">
             New customers
          </span>
          <span className="text-md font-medium" style={{color:stats.newCustomers > 0 ? "green" : "black"}}>{stats.newCustomers > 0 ? "+" : ""}{stats.newCustomers}</span>
        </div>
        
        {/* Hidden until we have data
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground text-blue-600 font-medium">2 Expansions</span>
          <span className="text-sm font-medium text-emerald-600">+$65.94</span>
        </div>
        */}

        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-muted-foreground">
            Churned customers
          </span>
          <span className="text-md font-medium" style={{color:stats.churnedCustomers > 0 ? "red" : "black"}} >{stats.churnedCustomers > 0 ? "-" : ""}{stats.churnedCustomers}</span>
        </div>
        
        {/* Hidden until we have data
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">0 Reactivations</span>
          <span className="text-sm font-medium text-muted-foreground">-</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">0 Contractions</span>
          <span className="text-sm font-medium text-muted-foreground">-</span>
        </div>
        */}

        <div className="pt-4 border-t flex items-center justify-between mt-auto">
          <span className="text-md font-medium text-muted-foreground">Net Customers</span>
          <span className={`text-md font-bold ${stats.netChange >= 0 ? "text-emerald-600" : "text-rose-600"}`}> 
            {stats.netChange > 0 ? "+" : ""}{stats.netChange}
          </span>
        </div>
      </CardContent>
    </Card>
  )
}
