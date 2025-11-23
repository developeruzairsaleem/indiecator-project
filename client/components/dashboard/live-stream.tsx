"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"

export function LiveStream() {
  return (
    <Card className="border-none shadow-sm">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base font-semibold">Live stream</CardTitle>
        <Select defaultValue="everything">
          <SelectTrigger className="w-[110px] h-8 text-xs">
            <SelectValue placeholder="Select" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="everything">Everything</SelectItem>
            <SelectItem value="charges">Charges</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-6 pt-4">
        <div className="flex gap-3">
           <div className="h-2 w-2 mt-2 rounded-full bg-emerald-500 shrink-0" />
           <div className="space-y-1">
             <p className="text-sm text-muted-foreground">
               <span className="font-medium text-foreground">$2,249</span> paid by <span className="text-blue-600 font-medium">A Person</span>
             </p>
             <p className="text-xs text-muted-foreground">16min ago</p>
           </div>
        </div>
        <div className="flex gap-3">
           <div className="h-2 w-2 mt-2 rounded-full bg-emerald-500 shrink-0" />
           <div className="space-y-1">
             <p className="text-sm text-muted-foreground">
               <span className="font-medium text-foreground">$49</span> paid by <span className="text-blue-600 font-medium">Another User</span>
             </p>
             <p className="text-xs text-muted-foreground">2 hours ago</p>
           </div>
        </div>
        <div className="flex gap-3">
           <div className="h-2 w-2 mt-2 rounded-full bg-blue-500 shrink-0" />
           <div className="space-y-1">
             <p className="text-sm text-muted-foreground">
               New customer <span className="text-blue-600 font-medium">Startup Inc.</span>
             </p>
             <p className="text-xs text-muted-foreground">5 hours ago</p>
           </div>
        </div>
      </CardContent>
    </Card>
  )
}
