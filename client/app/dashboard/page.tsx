"use client"

import { useEffect, useState } from "react"
import { SparklineCard } from "@/components/dashboard/sparkline-card"
import { Breakdown } from "@/components/dashboard/breakdown"
import { LiveStream } from "@/components/dashboard/live-stream"
import { Button } from "@/components/ui/button"
import { Calendar as CalendarIcon, ChevronDown } from "lucide-react"

// Types
interface SummaryStats {
  mrr: number
  arr: number
  activeCustomers: number
  churnRate: number
  mrrGrowth: number
}

interface DailyMetric {
  date: string
  mrr: number
  activeCustomers: number
  churnedCustomers: number
  newCustomers: number
}

export default function DashboardPage() {
  const [summary, setSummary] = useState<SummaryStats | null>(null)
  const [history, setHistory] = useState<DailyMetric[]>([])
  const [loading, setLoading] = useState(true)

  const projectId = "test-project-id"

  useEffect(() => {
    async function fetchData() {
      try {
        setLoading(true)
        const summaryRes = await fetch(`http://localhost:3001/api/metrics/${projectId}/summary`)
        const summaryData = await summaryRes.json()
        setSummary(summaryData)

        const endDate = new Date()
        const startDate = new Date()
        startDate.setDate(startDate.getDate() - 30)
        
        const historyRes = await fetch(`http://localhost:3001/api/metrics/${projectId}?startDate=${startDate.toISOString()}&endDate=${endDate.toISOString()}`)
        const historyData = await historyRes.json()
        
        const formattedHistory = historyData.map((item: any) => ({
          ...item,
          date: new Date(item.date).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        }))
        setHistory(formattedHistory)

      } catch (err) {
        console.error(err)
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [])

  // Mock data for other charts since we only have MRR history real data
  const mockData = history.map(h => ({ ...h, fees: h.mrr * 0.03, other: h.mrr * 0.01 }))

  return (
    <div className="flex-1 bg-[#f5f7fa] min-h-screen p-8">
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
           <Button variant="outline" className="bg-white border-gray-200 text-gray-600 font-medium">
              <CalendarIcon className="mr-2 h-4 w-4" />
              May 15, 2024 – Jun 13, 2024
           </Button>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-6">
        {/* Main Grid (Left) */}
        <div className="col-span-8 grid grid-cols-2 gap-6">
           <SparklineCard 
             title="Monthly Recurring Revenue"
             value={summary ? `$${(summary.mrr / 100).toLocaleString()}` : "$0"}
             prevValue="$174,730"
             trend={1.5}
             data={history}
             dataKey="mrr"
             color="#6366f1"
           />
           <SparklineCard 
             title="Net Revenue"
             value={summary ? `$${((summary.mrr * 0.9) / 100).toLocaleString()}` : "$0"}
             prevValue="$147,661"
             trend={11.7}
             data={history}
             dataKey="mrr" // Using MRR as proxy
             color="#10b981" // Emerald
           />
           <SparklineCard 
             title="Fees"
             value="$5,514"
             prevValue="$5,402"
             trend={-2.1}
             data={mockData}
             dataKey="fees"
             color="#ef4444" // Red
           />
           <SparklineCard 
             title="Other Revenue"
             value="$200"
             prevValue="$0"
             trend={100.0}
             data={mockData}
             dataKey="other"
             color="#3b82f6" // Blue
           />
        </div>

        {/* Sidebar (Right) */}
        <div className="col-span-4 space-y-6">
           <Breakdown />
        </div>
      </div>
    </div>
  )
}
