"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export function Breakdown() {
  return (
    <Card className="border-none shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base font-semibold">Breakdown</CardTitle>
        <Select defaultValue="today">
          <SelectTrigger className="w-[90px] h-8 text-xs">
            <SelectValue placeholder="Select" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="week">This Week</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground text-blue-600 font-medium">4 New trials</span>
          <span className="text-sm font-medium">-</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground text-blue-600 font-medium">1 New customer</span>
          <span className="text-sm font-medium text-emerald-600">+$50.00</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground text-blue-600 font-medium">2 Expansions</span>
          <span className="text-sm font-medium text-emerald-600">+$65.94</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">0 Reactivations</span>
          <span className="text-sm font-medium text-muted-foreground">-</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">0 Contractions</span>
          <span className="text-sm font-medium text-muted-foreground">-</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">0 Cancellations</span>
          <span className="text-sm font-medium text-muted-foreground">-</span>
        </div>
        <div className="pt-4 border-t flex items-center justify-between">
          <span className="text-sm font-medium text-muted-foreground">Total change</span>
          <span className="text-base font-bold text-emerald-600">+$115.94</span>
        </div>
      </CardContent>
    </Card>
  )
}
