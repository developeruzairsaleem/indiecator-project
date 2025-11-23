"use client"

import Link from "next/link"
import Image from "next/image"
import { usePathname } from "next/navigation"
import { cn } from "@/lib/utils"
import {
  LayoutDashboard,
  BarChart3,
  Settings,
  LogOut,
  CreditCard,
  Users,
  Mail
} from "lucide-react"

const sidebarItems = [
  {
    title: "Control Center",
    href: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    title: "Analytics",
    href: "/dashboard/analytics",
    icon: BarChart3,
  },
  {
    title: "Customers",
    href: "/dashboard/customers",
    icon: Users,
  },
  {
    title: "Billing",
    href: "/dashboard/billing",
    icon: CreditCard,
  },
  {
    title: "Email",
    href: "/dashboard/email",
    icon: Mail,
  },
  {
    title: "Settings",
    href: "/dashboard/settings",
    icon: Settings,
  },
]

export function Sidebar() {
  const pathname = usePathname()

  return (
    <div className="flex h-full w-64 flex-col border-r bg-white py-6">
      <div className="mb-8 px-6 flex justify-center w-full">
        <Link href="/dashboard">
           <div className="relative h-16 block w-[280px] overflow-hidden rounded-xl">
             <Image 
               src="/logo-indie.png" 
               alt="Indiecator Logo" 
               fill
               className="object-contain"
             />
           </div>
        </Link>
      </div>
      
      <div className="flex-1 w-full px-4 space-y-2">
          {sidebarItems.map((item, index) => (
            <Link
              key={index}
              href={item.href}
              className={cn(
                "flex items-center w-full px-4 py-3 rounded-xl transition-all hover:bg-gray-100 group",
                pathname === item.href
                  ? "bg-indigo-50 text-indigo-600 font-medium"
                  : "text-gray-500 hover:text-gray-900"
              )}
            >
              <item.icon className="h-5 w-5 mr-3" />
              <span className="text-sm">{item.title}</span>
            </Link>
          ))}
      </div>

      <div className="mt-auto px-4 w-full">
        <div className="flex items-center w-full px-4 py-3 rounded-xl text-gray-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-all">
            <LogOut className="h-5 w-5 mr-3" />
            <span className="text-sm font-medium">Sign Out</span>
        </div>
      </div>
    </div>
  )
}
