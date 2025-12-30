"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, Terminal, Book, Download, Shield, Zap, LayoutDashboard, Search, BarChart3, TrendingUp, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

export default function DocsPage() {
  const [activeTab, setActiveTab] = useState("introduction");

  const sidebarItems = [
    { title: "Platform", items: [
      { id: "introduction", label: "Introduction", icon: Book },
      { id: "metrics", label: "Metric Definitions", icon: BarChart3 },
      { id: "reports", label: "Reporting Logic", icon: LayoutDashboard },
    ]},
    { title: "Legal & Data", items: [
      { id: "privacy", label: "Data Privacy", icon: Shield },
      { id: "export", label: "Data Export", icon: Download },
    ]}
  ];

  return (
    <div className="min-h-screen bg-background font-sans text-foreground flex flex-col">
      {/* Header */}
      <header className="fixed top-0 w-full z-50 border-b border-border/40 bg-background/80 backdrop-blur-md">
        <div className="flex h-16 items-center justify-between px-6 max-w-7xl mx-auto w-full">
           <div className="flex items-center gap-2">
               <Link href="/" className="flex items-center gap-2 group">
                  <div className="font-mono text-xl font-bold tracking-tighter flex items-center gap-0.5">
                     <span className="text-primary group-hover:animate-pulse">/</span>
                     <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
                  </div>
               </Link>
              <Badge variant="outline" className="ml-2 font-mono text-[10px] text-muted-foreground">DOCS</Badge>
           </div>
           
           <div className="flex items-center gap-4">
              <Link href="/">
                 <Button size="sm" variant="default">
                    Back to App
                 </Button>
              </Link>
           </div>
        </div>
      </header>

      <div className="flex-1 pt-16 max-w-7xl mx-auto w-full flex">
         {/* Sidebar */}
         <aside className="w-64 border-r border-border/40 hidden md:block fixed h-[calc(100vh-64px)] overflow-y-auto py-8 pr-6">
            <div className="space-y-8">
               {sidebarItems.map((group) => (
                  <div key={group.title}>
                     <h4 className="font-mono text-xs font-bold text-muted-foreground uppercase tracking-wider mb-4 px-2">{group.title}</h4>
                     <div className="space-y-1">
                        {group.items.map((item) => (
                           <button
                              key={item.id}
                              onClick={() => setActiveTab(item.id)}
                              className={`w-full flex items-center gap-2 px-2 py-2 text-sm rounded-md transition-colors ${
                                 activeTab === item.id 
                                 ? "bg-primary/10 text-primary font-medium" 
                                 : "text-muted-foreground hover:bg-muted hover:text-foreground"
                              }`}
                           >
                              <item.icon className="w-4 h-4" />
                              {item.label}
                           </button>
                        ))}
                     </div>
                  </div>
               ))}
            </div>
         </aside>

         {/* Content */}
         <main className="flex-1 md:ml-64 py-12 px-6 sm:px-12 max-w-3xl">
            {activeTab === "introduction" && (
               <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div>
                     <h1 className="text-4xl font-bold mb-4">Introduction</h1>
                     <p className="text-xl text-muted-foreground leading-relaxed">
                        Indiecator is an analytics platform that helps you understand your SaaS business health. We focus on "North Star" metrics that actually matter for growth.
                     </p>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                     <div className="p-6 border border-border rounded-lg bg-card hover:border-primary/50 transition-colors">
                        <TrendingUp className="w-6 h-6 text-primary mb-4" />
                        <h3 className="font-bold mb-2">Growth Tracking</h3>
                        <p className="text-sm text-muted-foreground">Monitor MRR, ARR, and Net Revenue in real-time.</p>
                     </div>
                     <div className="p-6 border border-border rounded-lg bg-card hover:border-primary/50 transition-colors">
                        <Users className="w-6 h-6 text-primary mb-4" />
                        <h3 className="font-bold mb-2">Customer Health</h3>
                        <p className="text-sm text-muted-foreground">Track Churn, LTV, and Active vs Cancellations.</p>
                     </div>
                  </div>
               </div>
            )}

            {activeTab === "metrics" && (
               <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                   <div>
                     <h1 className="text-4xl font-bold mb-4">Metric Definitions</h1>
                     <p className="text-lg text-muted-foreground">
                        How we calculate your numbers.
                     </p>
                   </div>
                   
                   <div className="space-y-8">
                      <div className="bg-card border border-border rounded-lg p-6">
                         <h3 className="font-bold text-lg mb-2 flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-blue-500" />
                            Monthly Recurring Revenue (MRR)
                         </h3>
                         <p className="text-muted-foreground text-sm mb-4">
                            The normalized monthly revenue from all active subscriptions.
                         </p>
                         <div className="bg-muted p-3 rounded text-xs font-mono text-muted-foreground">
                            MRR = Σ (Subscription Amount / Billing Period in Months)
                         </div>
                      </div>

                      <div className="bg-card border border-border rounded-lg p-6">
                         <h3 className="font-bold text-lg mb-2 flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-red-500" />
                            Churn Rate
                         </h3>
                         <p className="text-muted-foreground text-sm mb-4">
                            The percentage of revenue lost due to cancellations in a given period.
                         </p>
                         <div className="bg-muted p-3 rounded text-xs font-mono text-muted-foreground">
                            Churn % = (Lost MRR / Starting MRR) * 100
                         </div>
                      </div>
                   </div>
               </div>
            )}

            {activeTab === "reports" && (
               <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <h1 className="text-4xl font-bold mb-4">Reporting Logic</h1>
                  <p className="text-muted-foreground">
                     Indiecator generates reports daily at 00:00 UTC. Historical data is immutable once finalized.
                  </p>
                  <div className="bg-primary/5 border border-primary/20 rounded-lg p-6">
                     <h3 className="font-bold text-primary mb-2">Data Freshness</h3>
                     <p className="text-sm text-muted-foreground">
                        Data is processed instantly. Dashboard charts update immediately upon receipt of events.
                     </p>
                  </div>
               </div>
            )}
            
            {/* Fallback for empty tabs */}
            {(activeTab === "privacy" || activeTab === "export") && (
               <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <h1 className="text-4xl font-bold mb-4">Coming Soon</h1>
                  <p className="text-muted-foreground">
                     This documentation section is currently being updated.
                  </p>
               </div>
            )}
         </main>
      </div>
    </div>
  );
}
