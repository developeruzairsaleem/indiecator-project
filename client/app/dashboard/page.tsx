"use client"

import { useState } from "react"
import { MetricChartCard } from "@/components/dashboard/metric-chart-card"
import { Breakdown } from "@/components/dashboard/breakdown"

import { Button } from "@/components/ui/button"
import { useDashboardData, DateRange } from "@/hooks/use-dashboard-data"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Area, AreaChart, ResponsiveContainer, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts"
import { Loader2 } from "lucide-react"

export default function DashboardPage() {
  const projectId = "test-project-id"
  const { data, dateRange, setDateRange } = useDashboardData(projectId)
  const [selectedMetric, setSelectedMetric] = useState<"mrr" | "netRevenue" | "activeCustomers" | "churnRate">("mrr")


  // static config for metrics.
  
  const metricConfig = {
    mrr: { label: "Monthly Recurring Revenue", color: "#6366f1", formatter: (v: number) => `$${(v / 100).toLocaleString()}` },
    netRevenue: { label: "Net Revenue", color: "#10b981", formatter: (v: number) => `$${(v / 100).toLocaleString()}` },
    activeCustomers: { label: "Active Customers", color: "#3b82f6", formatter: (v: number) => v.toString() },
    churnRate: { label: "Churn Rate", color: "#ef4444", formatter: (v: number) => `${v.toFixed(1)}%` },
  }

  if (data.loading && !data.summary) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[#f5f7fa]">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    )
  }

  return (
    <div className="flex-1 bg-[#f5f7fa] min-h-full p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-4">
           <div className="h-10 w-10 bg-blue-600 rounded-full flex items-center justify-center text-white font-bold text-xl">
             <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
               <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
             </svg>
           </div>
           <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
        </div>
        
        <div className="flex gap-2">
           {(["30d", "3m", "6m", "12m", "all"] as DateRange[]).map((range) => (
             <Button 
               key={range}
               variant={dateRange === range ? "default" : "outline"}
               className={dateRange === range 
                 ? "bg-blue-600 text-white hover:bg-blue-700" 
                 : "bg-white border-gray-200 text-gray-600 hover:bg-gray-50"}
               onClick={() => setDateRange(range)}
             >
               {range === "30d" ? "Last 30 Days" : 
                range === "3m" ? "Last 3 Months" :
                range === "6m" ? "Last 6 Months" :
                range === "12m" ? "Last 12 Months" : "All Time"}
             </Button>
           ))}
        </div>
      </div>

      {/* Main Chart Section */}
      <div className="mb-8">
        <Card className="border-none shadow-sm">
          <CardHeader>
            <CardTitle>{metricConfig[selectedMetric].label}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.history} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="mainGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={metricConfig[selectedMetric].color} stopOpacity={0.1}/>
                      <stop offset="95%" stopColor={metricConfig[selectedMetric].color} stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" opacity={0.5} />
                  <XAxis 
                    dataKey="date" 
                    stroke="#888888" 
                    fontSize={14} 
                    tickLine={false} 
                    axisLine={false}
                    minTickGap={30}
                  />
                  <YAxis 
                    stroke="#888888" 
                    fontSize={14} 
                    tickLine={false} 
                    axisLine={false}
                    tickFormatter={(value) => {
                      if (selectedMetric === 'mrr' || selectedMetric === 'netRevenue') {
                         if (value >= 100000) return `$${(value / 100000).toFixed(0)}k` // Cents -> K
                         return `$${(value / 100).toFixed(0)}`
                      }
                      return value.toString()
                    }}
                  />
                  <Tooltip 
                    formatter={(value: number) => [metricConfig[selectedMetric].formatter(value), metricConfig[selectedMetric].label]}
                    labelFormatter={(label) => `Date: ${label}`}
                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                  />
                  <Area 
                    type="monotone" 
                    dataKey={selectedMetric} 
                    stroke={metricConfig[selectedMetric].color} 
                    strokeWidth={3} 
                    fill="url(#mainGradient)" 
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-12 gap-6">
        {/* Metric Cards (Left) */}
        <div className="col-span-8 grid grid-cols-2 gap-6 content-start">
           <MetricChartCard 
             title="Monthly Recurring Revenue"
             value={data.summary ? `$${(data.summary.mrr / 100).toLocaleString()}` : "$0"}
             trend={data.summary?.mrrGrowth || 0}
             data={data.history}
             dataKey="mrr"
             color="#6366f1"
             isActive={selectedMetric === "mrr"}
             onClick={() => setSelectedMetric("mrr")}
             formatter={(v) => {
               if (v >= 100000) return `$${(v/100000).toFixed(1)}k`
               return `$${(v/100).toFixed(0)}`
             }}
           />
           <MetricChartCard 
             title="Net Revenue"
             value={data.summary ? `$${(data.summary.netRevenue / 100).toLocaleString()}` : "$0"}
             trend={11.7} // TODO: Calculate real trend
             data={data.history}
             dataKey="netRevenue"
             color="#10b981"
             isActive={selectedMetric === "netRevenue"}
             onClick={() => setSelectedMetric("netRevenue")}
             formatter={(v) => {
               if (v >= 100000) return `$${(v/100000).toFixed(1)}k`
               return `$${(v/100).toFixed(0)}`
             }}
           />
           <MetricChartCard 
             title="Active Customers"
             value={data.summary ? data.summary.activeCustomers.toString() : "0"}
             trend={-11.2} // TODO: Calculate real trend
             data={data.history}
             dataKey="activeCustomers"
             color="#3b82f6"
             isActive={selectedMetric === "activeCustomers"}
             onClick={() => setSelectedMetric("activeCustomers")}
             formatter={(v) => v.toString()}
           />
           <MetricChartCard 
             title="Churn Rate"
             value={data.summary ? `${data.summary.churnRate.toFixed(1)}%` : "0%"}
             trend={-2.1} // TODO: Calculate real trend
             data={data.history}
             dataKey="churnRate"
             color="#ef4444"
             isActive={selectedMetric === "churnRate"}
             onClick={() => setSelectedMetric("churnRate")}
             formatter={(v) => `${v.toFixed(1)}%`}
           />
        </div>

        {/* Sidebar (Right) */}
        <div className="col-span-4 space-y-6">
           <Breakdown data={data.history} />
        </div>
      </div>
    </div>
  )
}
