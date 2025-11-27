"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { formatDistanceToNow } from "date-fns"

interface LiveStreamProps {
  transactions: any[]
}

export function LiveStream({ transactions = [] }: LiveStreamProps) {
  return (
    <Card className="border-none shadow-sm h-full max-h-[600px] overflow-hidden flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2 shrink-0">
        <CardTitle className="text-base font-semibold">Live stream</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6 pt-4 overflow-y-auto flex-1">
        {transactions.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">No recent activity</p>
        ) : (
          transactions.slice(0, 8).map((tx) => (
            <div key={tx.id} className="flex gap-3">
              <div className={`h-2 w-2 mt-2 rounded-full shrink-0 ${
                tx.status === 'paid' || tx.status === 'succeeded' ? 'bg-emerald-500' : 'bg-rose-500'
              }`} />
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">
                    ${(tx.amount / 100).toFixed(2)}
                  </span>
                  {' '}
                  {tx.status === 'paid' ? 'paid by' : 'failed from'}
                  {' '}
                  <span className="text-blue-600 font-medium">
                    {tx.customerName}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatDistanceToNow(new Date(tx.date), { addSuffix: true })}
                </p>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
