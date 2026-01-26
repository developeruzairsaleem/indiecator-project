"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import { useEffect, useState, useRef } from "react";
import {
  BarChart3,
  TrendingUp,
  Users,
  Zap,
  Shield,
  ArrowRight,
  Check,
  Github,
  Twitter,
  ChevronRight,
  LineChart,
  PieChart,
  Activity,
  ArrowUpRight,
  DollarSign,
  Moon,
  Sun,
  Clock,
  Rocket,
  Code2,
  Terminal,
  ChevronDown,
  Link as LinkIcon,
  RefreshCw,
  LayoutDashboard,
  X,
  Minus,
  CreditCard,
  AppWindow,
  Briefcase,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

// Indie Dev Logo Component
// Indie Dev Logo Component - "The Code Box"
function IndieLogo({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Box Container */}
      <rect 
        x="2" 
        y="2" 
        width="28" 
        height="28" 
        rx="6" 
        className="fill-primary" 
      />
      
      {/* Text Content */}
      <text 
        x="16" 
        y="23" 
        className="fill-primary-foreground font-sans font-black tracking-tighter" 
        fontSize="20" 
        textAnchor="middle"
      >
        &lt;/&gt;
      </text>
    </svg>
  );
}


export default function LandingPage() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "annual">(
    "monthly"
  );
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [activeSection, setActiveSection] = useState<string>("");
  const [chartVisible, setChartVisible] = useState(false);
  const chartRef = useRef<HTMLDivElement>(null);
  // Command Palette State
  const [showCmd, setShowCmd] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setShowCmd((open) => !open);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);



  // Easter Egg (Konami Code)
  const [debugMode, setDebugMode] = useState(false);
  useEffect(() => {
    const sequence = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"];
    let history: string[] = [];
    const down = (e: KeyboardEvent) => {
      history.push(e.key);
      history = history.slice(-10);
      if (JSON.stringify(history) === JSON.stringify(sequence)) {
        setDebugMode(prev => !prev);
      }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  // Live Simulation state
  const [mrr, setMrr] = useState(24580);
  const [activeUsers, setActiveUsers] = useState(1247);

  useEffect(() => {
    // Simulate live data updates
    const interval = setInterval(() => {
      if (Math.random() > 0.4) {
        setMrr((prev) => prev + Math.floor(Math.random() * 45) + 5);
        if (Math.random() > 0.6) setActiveUsers((prev) => prev + 1);
      }
    }, 2500);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Scroll tracking for active section
  useEffect(() => {
    const sections = ["integrations", "how-it-works", "features", "comparison", "changelog", "pricing", "faq"];
    
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        });
      },
      { rootMargin: "-10% 0px -80% 0px", threshold: 0 }
    );

    sections.forEach((id) => {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    });

    return () => observer.disconnect();
  }, []);

  // Chart animation trigger
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setChartVisible(true);
        }
      },
      { threshold: 0.3 }
    );

    if (chartRef.current) {
      observer.observe(chartRef.current);
    }

    return () => observer.disconnect();
  }, []);

  const faqItems = [
    {
      question: "What payment providers do you support?",
      answer:
        "Currently we fully support Stripe with real-time webhooks and automatic sync. LemonSqueezy, Paddle, and Shopify integrations are coming soon. We prioritize the tools indie devs actually use.",
    },
    {
      question: "How is this different from Stripe's dashboard?",
      answer:
        "Stripe shows transactions. We show insights. Indiecator calculates true MRR, tracks churn patterns, monitors customer lifetime value, and gives you the metrics VCs and acquirers want to see—without manual spreadsheet work.",
    },
    {
      question: "Can I connect multiple Stripe accounts?",
      answer:
        "Absolutely. Whether you're running multiple products or managing a portfolio of indie projects, connect all your Stripe accounts and see consolidated or individual metrics.",
    },
    {
      question: "Is my data secure?",
      answer:
        "We take security seriously. All data is encrypted in transit and at rest. We use read-only Stripe access, never touch your customers' payment info, and are GDPR compliant.",
    },
    {
      question: "What happens after the 14-day trial?",
      answer:
        "You can continue on the paid plan or your account becomes read-only. No credit card required to start, and you can export all your data anytime.",
    },
    {
      question: "Do you offer refunds?",
      answer:
        "Yes! We offer a 30-day money-back guarantee. If Indiecator isn't helping you understand your business better, we'll refund you—no questions asked.",
    },
  ];

  const comparisonFeatures = [
    { name: "Starting Price", indiecator: "$29/mo", baremetrics: "$108/mo", chartmogul: "$99/mo", profitwell: "Free*" },
    { name: "Real-time Sync", indiecator: true, baremetrics: true, chartmogul: true, profitwell: true },
    { name: "Indie-Focused", indiecator: true, baremetrics: false, chartmogul: false, profitwell: false },
    { name: "MRR Tracking", indiecator: true, baremetrics: true, chartmogul: true, profitwell: true },
    { name: "Self-Host Option", indiecator: "Planned", baremetrics: false, chartmogul: false, profitwell: false },
  ];

  if (!mounted) return null;

  return (
    <div className="min-h-screen bg-background font-sans selection:bg-primary/20 selection:text-primary">


      {/* Navigation - Sticky Full Width */}
      <nav className="fixed top-0 left-0 right-0 z-50 w-full border-b border-border/40 bg-background/70 backdrop-blur-xl shadow-sm transition-all duration-300">
        <div className="mx-auto max-w-7xl px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-6">
            {/* Logo */}
            <Link href="/" className="flex items-center gap-2 group">
               <div className="font-mono text-xl font-bold tracking-tighter flex items-center gap-0.5">
                  <span className="text-primary group-hover:animate-pulse">/</span>
                  <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
               </div>
            </Link>

            {/* Desktop Nav */}
            <div className="hidden md:flex items-center gap-1 bg-muted/50 p-1 rounded-full border border-white/5">
                {[
                  { name: "Integrations", id: "integrations" },
                  { name: "Pipeline", id: "how-it-works" },
                  { name: "Specs", id: "comparison" },
                  { name: "Pricing", id: "pricing" },
                  { name: "FAQ", id: "faq" },
                ].map((item) => (
                  <Link
                    key={item.id}
                    href={`#${item.id}`}
                    className={`px-4 py-1.5 text-xs font-medium rounded-full transition-all duration-300 ${
                      activeSection === item.id 
                        ? "bg-background text-foreground shadow-sm" 
                        : "text-muted-foreground hover:text-foreground hover:bg-background/50"
                    }`}
                  >
                    {item.name}
                  </Link>
                ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
             <Link href="/docs" className="text-xs font-medium text-muted-foreground hover:text-foreground hidden sm:block">
               Docs
             </Link>
             <div className="w-px h-4 bg-border hidden sm:block" />
             
            {/* Theme Toggle */}
            {mounted && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className="text-muted-foreground hover:text-foreground rounded-full h-8 w-8"
                aria-label="Toggle theme"
              >
                {theme === "dark" ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Moon className="h-3.5 w-3.5" />
                )}
              </Button>
            )}
            
            <Link href="/login" className="text-sm font-medium text-muted-foreground hover:text-foreground hidden sm:block mr-2">
              Sign In
            </Link>
            <Link href="/signup">
              <Button size="sm" className="h-8 px-4 rounded-full text-xs font-medium glow-primary">
                Get Started
              </Button>
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative pt-32 pb-32 overflow-hidden">
        {/* Grid Background */}
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:14px_24px]">
          <div className="absolute left-0 right-0 top-0 -z-10 m-auto h-[310px] w-[310px] rounded-full bg-primary/20 opacity-20 blur-[100px]" />
        </div>

        {/* Floating Code Snippets (Subtle) */}
        <div className="absolute inset-0 -z-5 overflow-hidden pointer-events-none">
          <div className="absolute top-24 left-[15%] opacity-10 animate-float-slow">
            <Code2 className="h-8 w-8 text-primary" />
          </div>
          <div className="absolute top-48 right-[15%] opacity-10 animate-float-medium decoration-slice">
            <Terminal className="h-10 w-10 text-chart-2" />
          </div>
        </div>

        <div className="mx-auto max-w-7xl px-6 grid lg:grid-cols-2 gap-16 items-center pt-10 pb-20">
          <div className="text-left mb-0">
            <div className="fade-init animate-slide-up inline-flex">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary mb-8 border border-primary/20">
                <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                <span className="text-sm font-medium">Built for indie developers</span>
              </div>
            </div>

            <h1 className="relative text-5xl sm:text-7xl font-bold tracking-tight mb-8 fade-init animate-slide-up delay-1 leading-[1.1]">
              <span className="text-foreground">Stop guessing.</span>
              <br />
              <span className="bg-clip-text text-transparent bg-gradient-to-r from-primary via-primary/80 to-chart-3 pb-2">
                Know your numbers.
              </span>
            </h1>

            <p className="text-xl text-muted-foreground mr-auto mb-10 fade-init animate-slide-up delay-2 leading-relaxed max-w-xl">
              All apps. All revenue. One source of truth. <br/>
              Built for <span className="text-foreground font-bold">accuracy</span>, not pretty dashboards.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-start gap-4 fade-init animate-slide-up delay-3">
              <Link href="/signup">
                <Button size="lg" className="h-12 px-8 glow-primary text-base font-medium rounded-full">
                  <Code2 className="mr-2 h-4 w-4" />
                  Start for Free
                </Button>
              </Link>
              <Button
                variant="outline"
                size="lg"
                className="h-12 px-8 text-base border-border/50 hover:bg-muted font-medium rounded-full"
              >
                <Github className="mr-2 h-4 w-4" />
                Star on GitHub
              </Button>
            </div>

            <p className="text-xs text-muted-foreground mt-6 fade-init animate-slide-up delay-3 font-medium">
              No credit card required • 14-day free trial • 2 min setup
            </p>
          </div>

          {/* 3D Dashboard Preview */}
          <div className="relative fade-init animate-slide-up delay-4 perspective-1000">
            {/* Node.js Style Green Glow - Full Centered */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full bg-emerald-500/15 blur-[80px] -z-10 rounded-full pointer-events-none mix-blend-screen" />
            <div className="transform-3d transition-transform duration-1000 ease-out group [transform:rotateY(-12deg)_rotateX(6deg)_scale(0.9)]">
              <div className="border border-border bg-card shadow-2xl shadow-primary/10 dark:shadow-primary/5 dark:border-border/60 rounded-xl overflow-hidden ring-1 ring-white/10 relative">
                <div className="bg-card overflow-hidden">
                {/* Top bar */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-border/50">
                  <div className="flex items-center gap-3">
                    <div className="flex gap-1.5">
                      <div className="w-3 h-3 rounded-full bg-destructive/70" />
                      <div className="w-3 h-3 rounded-full bg-chart-4/70" />
                      <div className="w-3 h-3 rounded-full bg-primary/70" />
                    </div>
                    <span className="text-xs text-muted-foreground font-mono">
                      indiecator.com/dashboard
                    </span>
                  </div>
                  <Badge variant="secondary" className="text-xs border-primary/20 bg-primary/5 text-primary">
                    <span className="relative flex h-2 w-2 mr-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-primary"></span>
                    </span>
                    Live Demo
                  </Badge>
                </div>

                {/* Dashboard Content - Multi-Level Hierarchy */}
                <div className="p-6 relative min-h-[420px] flex flex-col items-center justify-center bg-gradient-to-b from-transparent to-muted/20">
                  
                  {/* Level 1: Portfolio Overview */}
                  <div className="z-20 w-full max-w-sm border border-primary/20 bg-background/90 backdrop-blur-md rounded-xl p-5 shadow-2xl shadow-primary/5 mb-10 relative animate-in fade-in slide-in-from-top-4 duration-700 delay-100 group">
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-primary/10 text-primary border border-primary/20 px-3 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider">
                      Portfolio Level
                    </div>
                    <div className="flex justify-between items-center mb-1">
                      <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Total MRR</span>
                      <div className="flex items-center gap-1 text-emerald-500 bg-emerald-500/10 px-1.5 py-0.5 rounded text-[10px] font-medium border border-emerald-500/20">
                        <TrendingUp className="w-3 h-3" />
                        +12.5%
                      </div>
                    </div>
                     <div className="text-4xl font-bold tracking-tight text-foreground">
                        <NumberTicker value={mrr} prefix="$" />
                     </div>
                    {/* Connectors */}
                    <div className="absolute -bottom-10 left-1/2 w-px h-10 bg-gradient-to-b from-primary/50 to-border/50"></div>
                    <div className="absolute -bottom-[20px] left-[25%] right-[25%] h-px bg-border/50"></div>
                    <div className="absolute -bottom-[20px] left-[25%] w-px h-[20px] bg-border/50"></div>
                    <div className="absolute -bottom-[20px] right-[25%] w-px h-[20px] bg-border/50"></div>
                  </div>

                  {/* Level 2: Apps Container */}
                  <div className="grid grid-cols-2 gap-4 sm:gap-8 w-full z-10">
                     {/* App 1 */}
                     <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-4 duration-700 delay-300">
                         {/* App Card */}
                         <div className="border border-border bg-card/80 backdrop-blur-sm rounded-lg p-4 relative hover:border-primary/40 transition-colors shadow-sm">
                            <div className="flex items-center gap-3 mb-3">
                               <div className="p-2 bg-blue-500/10 rounded-lg border border-blue-500/20">
                                 <AppWindow className="w-4 h-4 text-blue-500"/>
                               </div>
                               <div>
                                  <h4 className="text-sm font-bold leading-none mb-1">SaaS App</h4>
                                  <p className="text-[10px] text-muted-foreground font-mono">$30,000 MRR</p>
                               </div>
                            </div>
                            
                            {/* Level 3: Gateways */}
                            <div className="space-y-2 pl-3 border-l-2 border-dashed border-border/40 ml-1.5">
                               <div className="flex items-center justify-between text-[10px] p-2 bg-muted/40 rounded border border-transparent hover:border-border transition-colors">
                                  <div className="flex items-center gap-2">
                                     <div className="w-1.5 h-1.5 rounded-full bg-[#635BFF]"></div>
                                     <span className="text-muted-foreground font-medium">Stripe</span>
                                  </div>
                                  <span className="font-mono text-foreground">$20.0k</span>
                               </div>
                               <div className="flex items-center justify-between text-[10px] p-2 bg-muted/40 rounded border border-transparent hover:border-border transition-colors">
                                  <div className="flex items-center gap-2">
                                     <div className="w-1.5 h-1.5 rounded-full bg-[#00457C]"></div>
                                     <span className="text-muted-foreground font-medium">PayPal</span>
                                  </div>
                                  <span className="font-mono text-foreground">$10.0k</span>
                               </div>
                            </div>
                         </div>
                     </div>

                     {/* App 2 */}
                     <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-bottom-4 duration-700 delay-500">
                         <div className="border border-border bg-card/80 backdrop-blur-sm rounded-lg p-4 relative hover:border-primary/40 transition-colors shadow-sm">
                            <div className="flex items-center gap-3 mb-3">
                               <div className="p-2 bg-amber-500/10 rounded-lg border border-amber-500/20">
                                 <Briefcase className="w-4 h-4 text-amber-500"/>
                               </div>
                               <div>
                                  <h4 className="text-sm font-bold leading-none mb-1">Job Board</h4>
                                  <p className="text-[10px] text-muted-foreground font-mono">$12,500 MRR</p>
                               </div>
                            </div>

                            {/* Level 3: Gateways */}
                            <div className="space-y-2 pl-3 border-l-2 border-dashed border-border/40 ml-1.5">
                               <div className="flex items-center justify-between text-[10px] p-2 bg-muted/40 rounded border border-transparent hover:border-border transition-colors">
                                  <div className="flex items-center gap-2">
                                     <div className="w-1.5 h-1.5 rounded-full bg-[#7047EB]"></div>
                                     <span className="text-muted-foreground font-medium">Lemon..</span>
                                  </div>
                                  <span className="font-mono text-foreground">$12.5k</span>
                               </div>
                            </div>
                         </div>
                     </div>
                  </div>
                  
                  {/* Background Grid Accent */}
                  <div 
                    className="absolute inset-0 z-0 opacity-20 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]"
                    style={{
                      maskImage: "radial-gradient(ellipse 60% 50% at 50% 50%, #000 70%, transparent 100%)",
                      WebkitMaskImage: "radial-gradient(ellipse 60% 50% at 50% 50%, #000 70%, transparent 100%)"
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
        </div>
      </section>

      {/* Integrations */}
      <section id="integrations" className="py-24 relative animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-200">
        <div className="absolute inset-0 -z-10">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[400px] bg-primary/5 rounded-full blur-[120px]" />
        </div>

        <div className="mx-auto max-w-5xl px-6">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Connect your payment provider
            </h2>
            <p className="text-muted-foreground max-w-xl mx-auto">
              We integrate with the tools you already use. More coming soon.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Stripe - Connected */}
            <IntegrationCard
              name="Stripe"
              description="Full integration with webhooks, subscriptions, and real-time sync."
              status="connected"
              logo={
                <svg
                  viewBox="0 0 24 24"
                  className="h-8 w-8"
                  fill="currentColor"
                >
                  <path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" />
                </svg>
              }
            />

            {/* Shopify - Coming Soon */}
            <IntegrationCard
              name="Shopify"
              description="E-commerce analytics and subscription tracking."
              status="coming-soon"
              logo={
                <svg
                  viewBox="0 0 24 24"
                  className="h-8 w-8"
                  fill="currentColor"
                >
                  <path d="M11.17.83c.136 0 .271.038.405.135-.984.465-2.064 1.639-2.508 3.992-.656.213-1.293.405-1.889.578C7.697 3.75 8.951.84 11.17.84V.83zm1.235 2.949v.135c-.754.232-1.583.484-2.394.736.466-1.777 1.333-2.645 2.085-2.971.193.501.309 1.176.309 2.1zm.539-2.234c.694.074 1.141.867 1.429 1.755-.349.114-.735.231-1.158.366v-.252c0-.752-.096-1.371-.271-1.871v.002zm2.992 1.289c-.02 0-.06.021-.078.021s-.289.075-.714.21c-.423-1.233-1.176-2.37-2.508-2.37h-.115C12.135.209 11.669 0 11.265 0 8.159 0 6.675 3.877 6.21 5.846c-1.194.365-2.063.636-2.16.674-.675.213-.694.232-.772.87-.075.462-1.83 14.063-1.83 14.063L15.009 24l.927-21.166zM11.71 11.305s-.81-.424-1.774-.424c-1.447 0-1.504.906-1.504 1.141 0 1.232 3.24 1.715 3.24 4.629 0 2.295-1.44 3.76-3.406 3.76-2.354 0-3.54-1.465-3.54-1.465l.646-2.086s1.245 1.066 2.28 1.066c.675 0 .975-.545.975-.932 0-1.619-2.654-1.694-2.654-4.359-.034-2.237 1.571-4.416 4.827-4.416 1.257 0 1.875.361 1.875.361l-.945 2.715-.02.01zM15.337 23.979l7.216-1.561s-2.604-17.613-2.625-17.73c-.018-.116-.114-.192-.211-.192s-1.929-.136-1.929-.136-1.275-1.274-1.439-1.411c-.045-.037-.075-.057-.121-.074l-.914 21.104h.023z" />
                </svg>
              }
            />

            {/* LemonSqueezy - Coming Soon */}
            <IntegrationCard
              name="LemonSqueezy"
              description="Digital products and SaaS subscription analytics."
              status="coming-soon"
              logo={
                <svg
                  viewBox="0 0 24 24"
                  className="h-8 w-8"
                  fill="currentColor"
                >
                  <path d="m7.4916 10.835 2.3748-6.5114a3.1497 3.1497 0 0 0-.065-2.3418C9.0315.183 6.9427-.398 5.2928.265 3.643.929 2.71 2.4348 3.512 4.3046l2.8197 6.5615c.219.509.97.489 1.16-.03m1.6798 1.0969 6.5334-2.7758c2.1699-.9219 2.7218-3.6907 1.022-5.2905l-.068-.063c-1.6669-1.5469-4.4217-1.002-5.3706 1.0359L8.3566 11.135c-.234.503.295 1.0199.8159.7979m.373.87 6.6454-2.5119c2.2078-.8349 4.6206.745 4.5886 3.0398l-.002.09c-.048 2.2358-2.3938 3.7376-4.5536 2.9467l-6.6724-2.4418a.595.595 0 0 1-.006-1.1229m-.386 1.9269 6.4375 2.9767a3.2997 3.2997 0 0 1 1.6658 1.6989c.769 1.7998-.283 3.6396-1.9328 4.3016-1.6499.662-3.4097.235-4.2097-1.6359l-2.8027-6.5694c-.217-.509.328-1.009.8419-.772" />
                </svg>
              }
            />

            {/* Paddle - Coming Soon */}
            <IntegrationCard
              name="Paddle"
              description="Global payments and subscription management."
              status="coming-soon"
              logo={
                <svg
                  viewBox="0 0 24 24"
                  className="h-8 w-8"
                  fill="currentColor"
                >
                  <path d="M2.363 7.904v.849a3.95 3.95 0 0 1 3.65 2.425c.198.476.3.987.299 1.502h.791c0-1.04.416-2.037 1.157-2.772a3.962 3.962 0 0 1 2.792-1.149V7.91a3.959 3.959 0 0 1-3.65-2.425 3.893 3.893 0 0 1-.299-1.502h-.791c0 1.04-.416 2.037-1.157 2.772a3.96 3.96 0 0 1-2.792 1.149M13.105 2.51H6.312V0h6.793c4.772 0 8.532 3.735 8.532 8.314 0 4.58-3.76 8.314-8.532 8.314H9.156V24H6.312v-9.882h6.793c3.319 0 5.688-2.352 5.688-5.804 0-3.451-2.37-5.804-5.688-5.804" />
                </svg>
              }
            />
          </div>

          <p className="text-center text-sm text-muted-foreground mt-8">
            Want us to support another payment provider?{" "}
            <Link href="#" className="text-primary hover:underline">
              Let us know
            </Link>
          </p>
        </div>
      </section>



      {/* How it works - The Pipeline */}
      <section id="how-it-works" className="py-24 relative animate-in fade-in slide-in-from-bottom-8 duration-1000">
        <div className="mx-auto max-w-6xl px-6">
          <div className="text-center mb-20 px-4">
             <div className="text-center mb-16 max-w-2xl mx-auto">
            <h2 className="text-3xl font-bold mb-4">All your revenue sources, unified.</h2>
            <p className="text-muted-foreground max-w-xl mx-auto">
              Same metrics. Same accuracy. Every source. Normalized into one consistent revenue model.
            </p>
          </div>

            {/* <Badge variant="outline" className="mb-4 border-border/50">
              <Zap className="h-3 w-3 mr-1.5" />
              2-Minute Setup
            </Badge>
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              The Data Pipeline
            </h2>
            <p className="text-muted-foreground max-w-xl mx-auto">
              We allow you to connect any provider.
            </p> */}
          </div>

          <div className="relative max-w-4xl mx-auto">
            {/* Connector Line (Desktop) */}
            {/* Animated Pipeline Beam (Desktop) */}
            <div className="hidden md:block absolute top-1/2 left-0 w-full h-24 -translate-y-1/2 -z-10 overflow-hidden">
               <PipelineBeam />
            </div>
            
            {/* Directional Arrows */}
            <div className="hidden md:flex absolute top-1/2 left-0 w-full justify-between px-[31%] -translate-y-1/2 z-0 pointer-events-none text-emerald-500">
               <ChevronRight className="w-8 h-8 font-bold animate-pulse text-emerald-500 drop-shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
               <ChevronRight className="w-8 h-8 font-bold animate-pulse delay-700 text-emerald-500 drop-shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
            </div>

            <div className="grid md:grid-cols-3 gap-8 md:gap-12 relative z-10">
              {/* Node 1: Source */}
              <div className="bg-card border border-border p-6 flex flex-col items-center text-center relative group hover:border-primary/50 transition-colors duration-500">
                 <div className="bg-background border-2 border-primary/20 p-1 rounded-full absolute -top-3 left-1/2 -translate-x-1/2">
                    <div className="w-4 h-4 bg-primary rounded-full animate-pulse" />
                 </div>
                 <div className="h-16 flex items-center gap-[-8px] mb-4">
                    {/* Stacked Logos for "Providers" */}
                    <div className="w-12 h-12 bg-white rounded-full border border-border shadow-sm flex items-center justify-center z-30 relative ml-0">
                       <svg viewBox="0 0 24 24" className="w-6 h-6 fill-[#635BFF]"><path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z"/></svg>
                    </div>
                    <div className="w-12 h-12 bg-white rounded-full border border-border shadow-sm flex items-center justify-center z-20 relative -ml-4">
                       <Shield className="w-6 h-6 text-emerald-500" />
                    </div>
                    <div className="w-12 h-12 bg-white rounded-full border border-border shadow-sm flex items-center justify-center z-10 relative -ml-4">
                       <span className="text-xs font-bold text-muted-foreground">+3</span>
                    </div>
                 </div>
                 <h3 className="font-bold text-lg mb-2">Connect Provider</h3>
                 <p className="text-sm text-muted-foreground">
                   Secure OAuth Connection. Read-only access ensures safety.
                 </p>
              </div>

              {/* Node 2: Process */}
              <div className="bg-card border border-border p-1 w-full relative group hover:shadow-lg transition-all duration-500">
                 <div className="bg-muted/50 border-b border-border p-2 flex gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-red-400/50" />
                    <div className="w-2 h-2 rounded-full bg-yellow-400/50" />
                    <div className="w-2 h-2 rounded-full bg-green-400/50" />
                 </div>
                 <div className="p-4 bg-background font-mono text-[10px] text-muted-foreground leading-relaxed h-[140px] overflow-hidden">
                    <p className="text-primary">&gt; initiating_sync...</p>
                    <p>&gt; fetching_transactions</p>
                    <p>&gt; found_records: 1,402</p>
                    <p>&gt; calculating_mrr...</p>
                    <p>&gt; factoring_discounts...</p>
                    <p>&gt; <span className="animate-pulse">processing_churn_events_</span></p>
                 </div>
                 <div className="absolute -bottom-4 left-1/2 -translate-x-1/2 bg-background border border-border px-3 py-1 rounded-full text-xs font-mono font-bold shadow-sm">
                    PROCESSING
                 </div>
              </div>

              {/* Node 3: Result */}
              <div className="bg-card border border-border p-6 flex flex-col items-center text-center relative group hover:border-primary/50 transition-colors duration-500">
                 <div className="w-full h-24 bg-gradient-to-t from-primary/10 to-transparent rounded-lg mb-4 flex items-end justify-center pb-2 relative border-b border-primary/20">
                    <div className="text-2xl font-bold text-primary flex items-baseline gap-1">
                      $12,402
                      <span className="text-xs font-normal text-muted-foreground">MRR</span>
                    </div>
                    {/* Tiny Trend Line */}
                    <svg className="absolute bottom-0 w-full h-12 text-primary opacity-30" viewBox="0 0 100 40" preserveAspectRatio="none">
                       <path d="M0 30 C 20 20, 40 35, 60 15 S 80 5, 100 0 V 40 H 0 Z" fill="currentColor" />
                    </svg>
                 </div>
                 <h3 className="font-bold text-lg mb-2">Visualize</h3>
                 <p className="text-sm text-muted-foreground">
                   Instant access to your dashboard. Metrics calculated for you.
                 </p>
              </div>
            </div>
          </div>
        </div>
      </section>



      {/* ROI Calculator */}
      <section className="py-24 border-b border-border/40 bg-muted/20 dark:bg-zinc-950 relative overflow-hidden transition-colors duration-300">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]"></div>
        <div className="mx-auto max-w-4xl px-6 relative z-10">
           <RoiCalculator />
        </div>
      </section>
      <section id="features" className="py-24 border-b border-border/40">
        <div className="mx-auto max-w-6xl px-6">
           <div className="mb-16">
              <h2 className="text-2xl font-bold font-mono tracking-tight mb-2">System Capabilities</h2>
              <p className="text-muted-foreground font-mono text-sm">Portfolio-grade features.</p>
           </div>
           
           <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                 { title: "Portfolio-Level View", desc: "Track multiple apps and revenue streams in one place." },
                 { title: "Universal CSV Support", desc: "Import revenue from any platform. Same metrics. Same accuracy." },
                 { title: "Revenue Recognition", desc: "Earned vs Deferred revenue. See true performance for the period." },
                 { title: "MRR, Computed Correctly", desc: "No estimates. No inferred math. Just correct MRR you can trust." },
                 { title: "Take-Home Revenue", desc: "See revenue after processor and platform fees. Often 10–20% lower than gross." },
                 { title: "FX Done Right", desc: "Consistent foreign currency normalization to a single base currency." },
                 { title: "Audit Trail", desc: "Every number ties back to raw events. Reconcile with confidence." },
                 { title: "Diligence Ready", desc: "Exports that match what buyers ask for. Ready for review." }
              ].map((f) => (
                 <div key={f.title} className="space-y-2 group">
                    <div className="h-1 w-8 bg-primary/20 group-hover:bg-primary transition-colors mb-4 rounded-full" />
                    <h3 className="font-bold text-sm font-mono">{f.title}</h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">{f.desc}</p>
                 </div>
              ))}
           </div>
        </div>
      </section>

      {/* Comparison - System Specs */}
      <section id="comparison" className="py-24 relative animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-200">
        <div className="mx-auto max-w-5xl px-6">
          <div className="mb-12">
            <h2 className="text-3xl font-bold mb-4 font-mono">System Specification</h2>
            <p className="text-muted-foreground font-mono text-sm">
              // Comparing Indiecator v1.0 against enterprise alternatives
            </p>
          </div>

          <div className="border border-border font-mono text-sm bg-card overflow-hidden">
             <div className="overflow-x-auto">
               <div className="min-w-[600px]">
                 {/* Header */}
                 <div className="grid grid-cols-12 border-b border-border bg-muted/50">
               <div className="col-span-6 p-4 border-r border-border font-semibold text-muted-foreground">Parameter</div>
               <div className="col-span-3 p-4 border-r border-border text-center font-semibold text-muted-foreground">Enterprise</div>
               <div className="col-span-3 p-4 text-center font-bold text-primary bg-primary/5">Indiecator</div>
             </div>

             {/* Rows */}
             {[
               { name: "Real-time Sync", ent: "1-24h Delay", me: "Instant (Live Sync)" },
               { name: "Historical Data", ent: "Paid / Limited", me: "Unlimited" },
               { name: "Pricing Model", ent: "Revenue % Cut", me: "Flat Fee" },
               { name: "Setup Time", ent: "Days/Weeks", me: "< 2 Minutes" },
               { name: "Data Ownership", ent: "Vendor Lock-in", me: "Full Export" },
               { name: "UX Design", ent: "Complex", me: "Minimalist" },
             ].map((row, i) => (
               <div key={i} className="grid grid-cols-12 border-b border-border/50 group hover:bg-muted/20 transition-colors">
                  <div className="col-span-6 p-4 border-r border-border/50 flex items-center gap-3">
                    <div className="w-1.5 h-1.5 bg-border rounded-full group-hover:bg-foreground transition-colors" />
                    {row.name}
                  </div>
                  <div className="col-span-3 p-4 border-r border-border/50 text-center text-muted-foreground/70">
                    {row.ent}
                  </div>
                  <div className="col-span-3 p-4 text-center font-bold text-primary bg-primary/5 flex items-center justify-center gap-2">
                    {row.me === "Minimalist" || row.me === "Full Export" || row.me === "Unlimited" ? <Check className="h-3 w-3" /> : null}
                    {row.me}
                  </div>
               </div>
             ))}
             
             {/* Summary Row */}
             <div className="grid grid-cols-12 bg-muted/10">
                <div className="col-span-6 p-4 border-r border-border font-bold">Total Cost of Ownership</div>
                <div className="col-span-3 p-4 border-r border-border text-center text-red-500/80 line-through decoration-red-500/50">
                  $200+/mo
                </div>
                <div className="col-span-3 p-4 text-center font-bold text-primary bg-primary/10">
                  $29/mo
                </div>
             </div>
           </div>
         </div>
      </div>
          
          <p className="text-xs font-mono text-muted-foreground mt-4 text-right">
            [STATUS: OPTIMAL EFFICIENCY]
          </p>
        </div>
      </section>

      {/* Ready to Sell - Exit Strategy */}
      <section className="py-24 border-b border-border/40 bg-muted/30 dark:bg-zinc-950/50 relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,#10b98110_0%,transparent_50%)]" />
        
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid lg:grid-cols-2 gap-16 items-center">
             {/* Left: Diligence Preview Card */}
             <div className="relative group perspective-1000">
                <div className="absolute inset-0 bg-gradient-to-tr from-emerald-500/20 to-primary/20 blur-[60px] -z-10 rounded-full opacity-100" />
                
                <div className="bg-card border border-border shadow-2xl rounded-xl overflow-hidden transform-3d [transform:rotateY(-12deg)_rotateX(6deg)_scale(0.9)] transition-transform duration-1000 ease-out">
                   {/* Fake Browser Bar */}
                   <div className="h-10 border-b border-border bg-muted/30 flex items-center px-4 gap-2">
                      <div className="flex gap-1.5">
                         <div className="w-2.5 h-2.5 rounded-full bg-border" />
                         <div className="w-2.5 h-2.5 rounded-full bg-border" />
                      </div>
                      <div className="ml-4 h-6 bg-background border border-border rounded w-48 mx-auto opacity-50 text-[10px] flex items-center justify-center font-mono text-muted-foreground">
                         Confidential Information Memorandum
                      </div>
                   </div>

                   {/* Report Content */}
                   <div className="p-8 space-y-8 bg-background/50 backdrop-blur-sm">
                      <div className="flex justify-between items-start">
                         <div>
                            <div className="h-2 w-24 bg-foreground/10 rounded mb-2" />
                            <div className="h-8 w-48 bg-foreground/10 rounded" />
                         </div>
                         <div className="px-3 py-1 bg-emerald-500/10 text-emerald-500 text-xs font-bold rounded border border-emerald-500/20 uppercase tracking-wider">
                            Verified
                         </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                         <div className="p-4 bg-muted/30 rounded border border-border/50">
                            <div className="text-xs text-muted-foreground font-mono mb-1">TTM Revenue</div>
                            <div className="text-2xl font-bold">$342,000</div>
                         </div>
                         <div className="p-4 bg-muted/30 rounded border border-border/50">
                            <div className="text-xs text-muted-foreground font-mono mb-1">Growth (YoY)</div>
                            <div className="text-2xl font-bold text-emerald-500">+124%</div>
                         </div>
                      </div>

                      <div className="space-y-3">
                         <div className="flex justify-between text-sm py-2 border-b border-border/50 border-dashed">
                            <span className="text-muted-foreground">Churn Rate (Avg)</span>
                            <span className="font-mono">2.4%</span>
                         </div>
                         <div className="flex justify-between text-sm py-2 border-b border-border/50 border-dashed">
                            <span className="text-muted-foreground">LTV</span>
                            <span className="font-mono">$840</span>
                         </div>
                         <div className="flex justify-between text-sm py-2 border-b border-border/50 border-dashed">
                            <span className="text-muted-foreground">Profit Margin</span>
                            <span className="font-mono">82%</span>
                         </div>
                      </div>

                      <div className="pt-4 flex justify-between items-center group/btn cursor-pointer">
                         <div className="flex items-center gap-2">
                             <div className="h-8 w-8 rounded-full bg-emerald-500/20 flex items-center justify-center">
                                <Badge className="w-4 h-4 text-emerald-500" /> 
                             </div>
                             <div>
                                <div className="text-xs font-bold">Acquire.com Offer</div>
                                <div className="text-[10px] text-muted-foreground">Received 2h ago</div>
                             </div>
                         </div>
                         <Button size="sm" variant="outline" className="h-7 text-xs">View Term Sheet</Button>
                      </div>
                   </div>
                </div>
             </div>

             {/* Right: Text Content */}
             <div>
                <Badge variant="outline" className="mb-6 border-emerald-500/20 bg-emerald-500/5 text-emerald-500">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-2 animate-pulse" />
                  Exit Strategy
                </Badge>
                
                <h2 className="text-3xl md:text-5xl font-bold mb-6 tracking-tight">
                   When you're ready to sell
                </h2>
                <p className="text-xl text-muted-foreground mb-8 leading-relaxed">
                   Because your revenue is already recognized, normalized, and reconciled, your financials are ready for buyer review without extra cleanup.
                </p>

                <div className="space-y-6 mb-10">
                   {[
                      "See how buyers typically value businesses like yours",
                      "Export revenue breakdowns for diligence",
                      "Get help reviewing your numbers if questions come up"
                   ].map((item, i) => (
                      <div key={i} className="flex items-start gap-4 group">
                         <div className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0 mt-0.5 transition-colors">
                            <Check className="w-3.5 h-3.5" />
                         </div>
                         <span className="text-foreground/80">{item}</span>
                      </div>
                   ))}
                </div>

                <div className="flex items-center gap-4 text-xs font-mono text-muted-foreground border-t border-border/50 pt-6">
                   <span className="flex items-center gap-1.5">
                      <Shield className="w-3 h-3" />
                      NDA-protected
                   </span>
                   <span className="w-1 h-1 rounded-full bg-border" />
                   <span>M&A Advisor Network</span>
                </div>
             </div>
          </div>
        </div>
      </section>

      {/* Changelog - Velocity */}
      <section id="changelog" className="py-24 border-b border-border/40 bg-background relative overflow-hidden">
        <div className="mx-auto max-w-2xl px-6">
           <div className="flex items-center justify-between mb-12">
              <div className="flex items-center gap-3">
                 <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                 <h2 className="font-mono font-bold text-lg tracking-tight uppercase">Velocity Log</h2>
              </div>
              <Badge variant="outline" className="font-mono text-xs">v2.4.0-beta</Badge>
           </div>

           <div className="space-y-8 relative before:absolute before:left-[7px] before:top-2 before:bottom-0 before:w-[1px] before:bg-border before:content-['']">
              {[
                 { hash: "8a2f19", date: "2d ago", msg: "Added dark mode support for charts", tag: "feat" },
                 { hash: "3b1c42", date: "4d ago", msg: "Optimized dashboard latency (120ms -> 45ms)", tag: "perf" },
                 { hash: "9d4e11", date: "1w ago", msg: "Stripe Connect integration v2", tag: "feat" },
                 { hash: "7f2a99", date: "1w ago", msg: "Fixed mobile responsive layout issues", tag: "fix" }
              ].map((commit, i) => (
                 <div key={i} className="relative pl-8 group">
                    <div className="absolute left-0 top-1.5 w-4 h-4 rounded-full bg-background border border-border group-hover:border-primary transition-colors flex items-center justify-center">
                       <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground group-hover:bg-primary transition-colors" />
                    </div>
                    <div className="flex items-baseline justify-between mb-1">
                       <div className="flex items-center gap-3">
                          <code className="text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded font-mono">{commit.hash}</code>
                          <span className={`text-[10px] font-bold uppercase ${
                             commit.tag === 'feat' ? 'text-blue-500' : 
                             commit.tag === 'perf' ? 'text-amber-500' : 'text-green-500'
                          }`}>{commit.tag}</span>
                       </div>
                       <span className="text-xs text-muted-foreground font-mono">{commit.date}</span>
                    </div>
                    <p className="text-sm font-medium text-foreground/80 font-mono text-xs">{commit.msg}</p>
                 </div>
              ))}
           </div>
           

        </div>
      </section>



      {/* Pricing - Compact Ticket */}
      <section id="pricing" className="py-24 relative border-t border-border/40 animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-300">
        <div className="mx-auto max-w-4xl px-6">
           {/* Header */}
           <div className="text-center mb-12">
             <h2 className="text-3xl font-bold mb-3">Accuracy for your entire portfolio</h2>
             <p className="text-muted-foreground">Start 14-day trial. No credit card required.</p>
           </div>
 
           <div className="border border-border bg-card shadow-sm rounded-none overflow-hidden flex flex-col md:flex-row relative group hover:border-border/80 transition-colors">
              
              {/* Left: Value & Price */}
              <div className="flex-1 p-8 md:p-12 flex flex-col justify-center relative">
                 {/* Decorative Cutouts (Ticket Look) */}
                 <div className="absolute -right-3 top-1/2 -translate-y-1/2 w-6 h-6 bg-background rounded-full border border-border z-10 hidden md:block clip-ticket-left" />
 
                 <div className="mb-6">
                    <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold uppercase tracking-wider mb-4">
                       <Zap className="w-3 h-3" />
                       Pro Plan
                    </div>
                    <h3 className="text-2xl font-bold mb-2">Portfolio License</h3>
                    <p className="text-muted-foreground text-sm leading-relaxed">
                       Regular price will be $59/month. Lock in early access pricing now.
                    </p>
                 </div>
 
                 <div className="flex items-baseline gap-1 mb-8">
                    <span className="text-5xl font-bold tracking-tighter">
                       ${billingPeriod === "monthly" ? "29" : "24"}
                    </span>
                    <span className="text-muted-foreground font-medium">/mo</span>
                 </div>
 
                 {/* Billing Toggle */}
                 <div className="flex items-center gap-4">
                    <span className={`text-sm font-medium ${billingPeriod === "monthly" ? "text-foreground" : "text-muted-foreground"}`}>Monthly</span>
                    <button
                      onClick={() => setBillingPeriod(billingPeriod === "monthly" ? "annual" : "monthly")}
                      className={`relative w-12 h-6 border border-border transition-colors rounded-full ${billingPeriod === "annual" ? "bg-primary" : "bg-muted"}`}
                    >
                      <div className={`absolute top-0.5 w-5 h-5 bg-background border border-border transition-transform rounded-full ${billingPeriod === "annual" ? "translate-x-6" : "translate-x-0.5"}`} />
                    </button>
                    <span className={`text-sm font-medium ${billingPeriod === "annual" ? "text-foreground" : "text-muted-foreground"}`}>
                       Yearly <span className="text-emerald-500 text-xs font-bold ml-1">-20%</span>
                    </span>
                 </div>
              </div>
 
              {/* Divider */}
              <div className="w-full h-px md:w-px md:h-auto border-t md:border-t-0 md:border-l border-dashed border-border relative">
                  <div className="absolute -left-3 top-1/2 -translate-y-1/2 w-6 h-6 bg-background rounded-full border border-border z-10 hidden md:block" />
              </div>
 
              {/* Right: Features & CTA */}
              <div className="md:w-[40%] bg-muted/30 p-8 md:p-12 flex flex-col justify-between border-l border-dashed border-border/50">
                 <ul className="space-y-4 mb-8">
                    {[
                       "Portfolio, app, & gateway metrics",
                       "Revenue recognition (earned vs deferred)",
                       "Take-home revenue after fees",
                       "Diligence-ready exports",
                       "FX normalization",
                       "Audit trail & reconciliation"
                    ].map((feat) => (
                       <li key={feat} className="flex items-center gap-3 text-sm">
                          <div className="w-5 h-5 rounded-full bg-primary/20 text-primary flex items-center justify-center">
                             <Check className="w-3 h-3" />
                          </div>
                          <span className="text-foreground/80">{feat}</span>
                       </li>
                    ))}
                 </ul>
                 
                 <Link href="/signup" className="w-full">
                   <Button size="lg" className="w-full h-12 font-bold text-base shadow-lg shadow-primary/20 hover:shadow-primary/40 transition-shadow">
                     Start 14-day trial
                   </Button>
                 </Link>
                 <p className="text-center text-[10px] text-muted-foreground mt-4">
                   No credit card required.
                 </p>
              </div>
          </div>
        </div>
      </section>



      {/* Social Proof - Feedback Logs */}
      <section className="py-24 border-t border-border/40 bg-muted/10 relative overflow-hidden">
        {/* Background Pattern */}
        <div className="absolute inset-0 -z-10 opacity-30 bg-[radial-gradient(#808080_1px,transparent_1px)] [background-size:16px_16px]"></div>
        
        <div className="mx-auto max-w-6xl px-6">
          <div className="text-center mb-16">
            <Badge variant="outline" className="mb-4 border-primary/20 bg-primary/5 text-primary">
              <span className="w-1.5 h-1.5 rounded-full bg-primary mr-2 animate-pulse" />
               Live Feedback
            </Badge>
            <h2 className="text-3xl font-bold mb-4 font-mono tracking-tight">
              User Logs
            </h2>
            <p className="text-muted-foreground font-mono text-xs uppercase tracking-widest opacity-70">
              Verified reviews from indie hackers
            </p>
          </div>
          
            <div className="grid md:grid-cols-3 gap-6">
              {/* Review 1 */}
              <div className="bg-card border border-border/60 p-6 flex flex-col h-full hover:border-border transition-colors rounded-lg">
                 <div className="flex items-center gap-1 mb-4 text-emerald-500">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span className="text-xs font-mono font-bold uppercase tracking-wide">Customer</span>
                 </div>
                 <p className="text-sm leading-relaxed mb-6 text-foreground/90 font-medium">
                    "For the first time, I can see all my apps in one place and actually trust the roll-up numbers. Portfolio MRR finally makes sense."
                 </p>
                 <div className="mt-auto flex items-center gap-3">
                    <div className="w-8 h-8 rounded bg-muted flex items-center justify-center font-bold text-xs">IS</div>
                    <div>
                       <p className="text-xs font-bold">Indie SaaS Founder</p>
                       <p className="text-[10px] text-muted-foreground">4 products</p>
                    </div>
                 </div>
              </div>
  
              {/* Review 2 */}
              <div className="bg-card border border-border/60 p-6 flex flex-col h-full hover:border-border transition-colors rounded-lg">
                 <div className="flex items-center gap-1 mb-4 text-emerald-500">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span className="text-xs font-mono font-bold uppercase tracking-wide">Customer</span>
                 </div>
                 <p className="text-sm leading-relaxed mb-6 text-foreground/90 font-medium">
                    "This was the first dashboard where MRR actually matched my records. The earned vs deferred view replaced multiple spreadsheets."
                 </p>
                 <div className="mt-auto flex items-center gap-3">
                    <div className="w-8 h-8 rounded bg-muted flex items-center justify-center font-bold text-xs">MP</div>
                    <div>
                       <p className="text-xs font-bold">Founder</p>
                       <p className="text-[10px] text-muted-foreground">Multi-product subscription SaaS</p>
                    </div>
                 </div>
              </div>
  
              {/* Review 3 */}
              <div className="bg-card border border-border/60 p-6 flex flex-col h-full hover:border-border transition-colors rounded-lg">
                 <div className="flex items-center gap-1 mb-4 text-emerald-500">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span className="text-xs font-mono font-bold uppercase tracking-wide">Customer</span>
                 </div>
                 <p className="text-sm leading-relaxed mb-6 text-foreground/90 font-medium">
                    "Seeing take-home revenue across my entire portfolio completely changed how I think about growth. Stripe showed payments. This shows reality."
                 </p>
                 <div className="mt-auto flex items-center gap-3">
                    <div className="w-8 h-8 rounded bg-muted flex items-center justify-center font-bold text-xs">SF</div>
                    <div>
                       <p className="text-xs font-bold">Solo Founder</p>
                       <p className="text-[10px] text-muted-foreground">Global SaaS portfolio</p>
                    </div>
                 </div>
              </div>
            </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-24 relative">
        <div className="mx-auto max-w-3xl px-6">
          <div className="text-center mb-16">
            <Badge variant="outline" className="mb-4 border-border/50">
              FAQ
            </Badge>
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Frequently asked questions
            </h2>
            <p className="text-muted-foreground">
              Got questions? We&apos;ve got answers.
            </p>
          </div>

          <div className="space-y-4 font-mono text-sm max-w-4xl mx-auto">
            {faqItems.map((item, index) => (
              <div
                key={index}
                className="group border border-border bg-card/50 overflow-hidden hover:border-primary/40 transition-colors"
              >
                <button
                  onClick={() => setOpenFaq(openFaq === index ? null : index)}
                  className="w-full flex items-center justify-between p-4 text-left hover:bg-muted/50 transition-colors group-hover:text-foreground"
                >
                  <div className="flex items-center gap-4">
                    <span className="text-muted-foreground opacity-50 text-xs w-6">{`0${index + 1}`}</span>
                    <span className="font-semibold">{`> ${item.question}`}</span>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform duration-200 ${
                      openFaq === index ? "rotate-180 text-primary" : ""
                    }`}
                  />
                </button>
                <div
                  className={`overflow-hidden transition-all duration-300 ease-in-out ${
                    openFaq === index ? "max-h-96 opacity-100" : "max-h-0 opacity-0"
                  }`}
                >
                  <div className="px-4 pb-4 pl-14 text-muted-foreground leading-relaxed">
                    <div className="border-l-2 border-primary/20 pl-4 py-1">
                       {item.answer}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          
          <div className="text-center mt-12">
            <p className="font-mono text-xs text-muted-foreground mb-4 opacity-70">
              // still_initializing?
            </p>
            <Button variant="outline" size="sm" className="font-mono text-xs h-8">
               sales@indiecator.com
            </Button>
          </div>
        </div>
      </section>

      {/* CTA - The Mirror (Minimalist Grid) */}
      <section className="py-32 relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:14px_24px] mask-gradient-b" />
        
        <div className="mx-auto max-w-4xl px-6 text-center">
            <h2 className="text-5xl sm:text-7xl font-bold mb-8 tracking-tighter text-foreground">
              Ready to grow?
            </h2>
            <p className="text-xl text-muted-foreground mb-12 max-w-xl mx-auto leading-relaxed">
              Join 1,000+ indie hackers building profitable businesses with Indiecator.
            </p>
            
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link href="/signup">
                <Button
                  size="lg"
                  className="h-14 px-8 text-lg font-bold rounded-full glow-primary"
                >
                  Start for Free
                  <ArrowRight className="ml-2 h-5 w-5" />
                </Button>
              </Link>
              <Link href="/docs">
                <Button
                  variant="outline" 
                  size="lg"
                  className="h-14 px-8 text-lg font-medium rounded-full hover:bg-muted"
                >
                  Read the Docs
                </Button>
              </Link>
            </div>
            <p className="text-xs text-muted-foreground mt-8">
              No credit card required. Cancel anytime.
            </p>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 border-t border-border/30">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <Link href="/" className="flex items-center gap-2 group">
               <div className="font-mono text-xl font-bold tracking-tighter flex items-center gap-0.5">
                  <span className="text-primary group-hover:animate-pulse">/</span>
                  <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
               </div>
            </Link>

            <div className="flex items-center gap-6 text-sm text-muted-foreground">
              <Link
                href="#features"
                className="hover:text-foreground transition-colors"
              >
                Features
              </Link>
              <Link
                href="#pricing"
                className="hover:text-foreground transition-colors"
              >
                Pricing
              </Link>
              <Link
                href="#"
                className="hover:text-foreground transition-colors"
              >
                Docs
              </Link>
              
              {/* System Status Indicator */}
              <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-green-500/10 border border-green-500/20 ml-4">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
                </span>
                <span className="text-xs font-mono font-medium text-green-600 dark:text-green-400 uppercase tracking-wider">Operational</span>
              </div>
            </div>

            <div className="flex items-center gap-4">
              <Link
                href="#"
                className="text-muted-foreground hover:text-foreground transition-colors"
                aria-label="Twitter"
              >
                <Twitter className="h-4 w-4" />
              </Link>
              <Link
                href="#"
                className="text-muted-foreground hover:text-foreground transition-colors"
                aria-label="GitHub"
              >
                <Github className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <Separator className="my-8 bg-border/30" />

          <p className="text-center text-xs text-muted-foreground">
            © 2024 Indiecator. Built for indie hackers, by indie hackers.
          </p>
        </div>
      </footer>

      {/* Debug Mode Overlay */}
      {debugMode && (
        <div className="fixed inset-0 z-[200] pointer-events-none mix-blend-hard-light overflow-hidden flex flex-col justify-between p-4">
           <div className="absolute inset-0 bg-green-500/10" />
           <div className="font-mono text-xs text-green-500 flex justify-between animate-pulse">
              <span>DEBUG_MODE_ENABLED</span>
              <span>FRAMERATE: 60FPS</span>
           </div>
           
           {/* Matrix Rain Effect (Simulated via grid) */}
           <div className="absolute inset-0 opacity-10 flex justify-between text-[10px] text-green-500 font-mono select-none">
              {Array.from({length: 20}).map((_, i) => (
                 <div key={i} className="flex flex-col gap-1 items-center animate-pulse" style={{animationDuration: `${Math.random() + 0.5}s`}}>
                    {Array.from({length: 20}).map((_, j) => (
                       <span key={j}>{Math.random() > 0.5 ? '1' : '0'}</span>
                    ))}
                 </div>
              ))}
           </div>

           <div className="font-mono text-xs text-green-500 text-right animate-pulse">
              <span>MEMORY_USAGE: 24MB</span>
           </div>
        </div>
      )}

      {/* Command Palette / Search Modal */}
      {showCmd && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[20vh] px-4 font-sans">
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm transition-opacity" onClick={() => setShowCmd(false)} />
          <div className="relative w-full max-w-lg bg-popover border border-border rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
             <div className="flex items-center border-b border-border px-4">
                <Terminal className="w-5 h-5 text-muted-foreground mr-3" />
                <input 
                  autoFocus
                  placeholder="Type a command or search..."
                  className="flex h-14 w-full rounded-md bg-transparent text-sm outline-none placeholder:text-muted-foreground font-mono text-foreground"
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setShowCmd(false);
                  }}
                />
                <div className="hidden sm:flex text-[10px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded border border-border">ESC</div>
             </div>
             <div className="p-2 space-y-1">
                <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground font-mono">Navigation</div>
                {['Features', 'How it Works', 'Pricing', 'Documentation', 'Login'].map((item) => (
                   <div key={item} 
                        className="flex items-center px-2 py-2 rounded-md hover:bg-muted/50 cursor-pointer text-sm group transition-colors text-foreground"
                        onClick={() => setShowCmd(false)}
                   >
                      <ArrowRight className="w-4 h-4 mr-2 opacity-0 group-hover:opacity-100 transition-opacity text-primary" />
                      {item}
                   </div>
                ))}
             </div>
             <div className="p-2 border-t border-border bg-muted/20">
                <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono">
                   <span>Pro Tip: Use arrow keys to navigate</span>
                   <span>v1.0.4 - stable</span>
                </div>
             </div>
          </div>
        </div>
      )}
    </div>
  );

}

function NumberTicker({ value, prefix = "" }: { value: number, prefix?: string }) {
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
     let start = displayValue;
     let end = value;
     if (start === end) return;
     
     const duration = 1000;
     const startTime = performance.now();
     
     const animate = (currentTime: number) => {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const ease = 1 - Math.pow(1 - progress, 4); // quart out
        
        const current = start + (end - start) * ease;
        setDisplayValue(current);
        
        if (progress < 1) {
           requestAnimationFrame(animate);
        }
     };
     
     requestAnimationFrame(animate);
  }, [value]);

  return (
    <span>
      {prefix}{displayValue.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 })}
    </span>
  );
}

function RoiCalculator() {
   const [transactions, setTransactions] = useState(1500);
   const manualTimePerTx = 2; // minutes
   const hourlyRate = 100; // $
   
   const hoursSaved = Math.round((transactions * manualTimePerTx) / 60);
   const moneySaved = hoursSaved * hourlyRate;
   const costIndiecator = 29;
   const roi = Math.round(((moneySaved - costIndiecator) / costIndiecator) * 100);

   // Calculate heights for visualization (max $5000 scale)
   const maxScale = 5000;
   const manualHeight = Math.min((moneySaved / maxScale) * 100, 100);
   const indiecatorHeight = Math.min((costIndiecator / maxScale) * 100, 100);

   return (
      <div className="w-full">
         {/* 1. Header Section - Centered & Balanced */}
         <div className="text-center mb-16 max-w-2xl mx-auto">
            <div className="inline-flex items-center gap-2 text-primary font-mono text-xs font-bold uppercase tracking-wider mb-6">
               <div className="w-2 h-2 bg-primary rounded-full animate-pulse" />
               Value Estimator
            </div>
            <h2 className="text-3xl md:text-5xl font-bold mb-6 font-mono tracking-tight text-foreground">
               Stop wasting time on spreadsheets.
            </h2>
            <p className="text-muted-foreground text-lg leading-relaxed">
               Manual reconciliation takes forever. See how much Indiecator saves you instantly.
            </p>
         </div>

         {/* 2. Interactive Grid - Control Center */}
         <div className="grid lg:grid-cols-2 gap-0 border border-primary/20 shadow-2xl shadow-primary/5 mx-auto max-w-5xl">
            
            {/* Left: Input Panel */}
            <div className="p-8 md:p-12 bg-card/50 border-b lg:border-b-0 lg:border-r border-primary/20 relative group">
                <div className="absolute top-0 left-0 w-1 h-full bg-primary/0 group-hover:bg-primary transition-colors duration-500"></div>
                
                <h3 className="font-mono text-sm font-bold uppercase tracking-wider text-muted-foreground mb-8">
                  Configure Scale
                </h3>

                <div className="space-y-12">
                   <div>
                     <label className="flex justify-between items-end mb-4 font-mono">
                        <span className="text-foreground font-medium">Monthly Transactions</span>
                        <div className="text-right">
                           <span className="text-3xl font-bold text-primary block leading-none">{transactions.toLocaleString()}</span>
                        </div>
                     </label>
                     
                     <div className="relative h-12 flex items-center">
                        <input 
                           type="range" 
                           min="0" 
                           max="3000" 
                           step="50"
                           value={transactions}
                           onChange={(e) => setTransactions(Number(e.target.value))}
                           className="w-full h-8 bg-transparent rounded-none appearance-none cursor-pointer z-20 relative [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:rounded-none [&::-webkit-slider-thumb]:bg-primary [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-background [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:shadow-xl [&::-webkit-slider-thumb]:hover:scale-110 [&::-webkit-slider-thumb]:transition-transform"
                        />
                        <div className="absolute top-1/2 left-0 w-full h-1 bg-muted -translate-y-1/2 rounded-full overflow-hidden pointer-events-none">
                           <div className="h-full bg-primary" style={{ width: `${(transactions / 3000) * 100}%` }} />
                        </div>
                     </div>
                     <div className="flex justify-between text-[10px] text-muted-foreground font-mono uppercase tracking-widest mt-2">
                        <span>Hobbyist</span>
                        <span>Enterprise</span>
                     </div>
                   </div>

                   <div className="p-4 bg-primary/5 border border-primary/10 rounded-none flex items-start gap-3">
                      <div className="p-1 bg-primary/10 rounded mt-0.5">
                        <TrendingUp className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-foreground mb-1">Assumption</p>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                           Calculated at 2 mins/tx manual effort and ${hourlyRate}/hr operator cost.
                        </p>
                      </div>
                   </div>
                </div>
            </div>

            {/* Right: The Result (The Ledger) */}
            <div className="p-8 md:p-12 bg-card relative overflow-hidden flex flex-col justify-center">
               {/* Grid Texture */}
               <div className="absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:24px_24px] pointer-events-none"></div>
               
               <div className="relative z-10 max-w-sm mx-auto w-full">
                  <h3 className="font-mono text-xs font-bold uppercase tracking-widest text-muted-foreground mb-8 text-center border-b border-border pb-4">
                     Monthly P&L Statement
                  </h3>

                  {/* Ledger Items */}
                  <div className="space-y-6 font-mono text-sm">
                     
                     {/* Manual Cost */}
                     <div className="flex justify-between items-center group">
                        <div className="flex items-center gap-3">
                           <div className="w-8 h-8 rounded bg-destructive/10 text-destructive flex items-center justify-center">
                              <Minus className="w-4 h-4" />
                           </div>
                           <div>
                              <div className="font-bold text-foreground">Manual Labor</div>
                              <div className="text-[10px] text-muted-foreground">{hoursSaved} hrs @ ${hourlyRate}/hr</div>
                           </div>
                        </div>
                        <div className="text-right">
                           <div className="font-bold text-destructive">-${moneySaved.toLocaleString()}</div>
                           <div className="w-16 h-1 bg-destructive/20 mt-1 rounded-full overflow-hidden">
                              <div className="h-full bg-destructive" style={{ width: '100%' }}></div>
                           </div>
                        </div>
                     </div>

                     {/* Indiecator Cost */}
                     <div className="flex justify-between items-center group">
                        <div className="flex items-center gap-3">
                           <div className="w-8 h-8 rounded bg-primary/10 text-primary flex items-center justify-center">
                              <Minus className="w-4 h-4" />
                           </div>
                           <div>
                              <div className="font-bold text-foreground">Indiecator</div>
                              <div className="text-[10px] text-muted-foreground">Portfolio License</div>
                           </div>
                        </div>
                        <div className="text-right">
                           <div className="font-bold text-primary">-${costIndiecator}</div>
                           <div className="w-16 h-1 bg-primary/20 mt-1 rounded-full overflow-hidden">
                               <div className="h-full bg-primary" style={{ width: `${(costIndiecator / Math.max(moneySaved, 29)) * 100}%` }}></div>
                           </div>
                        </div>
                     </div>

                     <Separator className="bg-border/50" />

                     {/* Net Profit */}
                     <div className="flex justify-between items-center pt-2">
                        <div className="flex items-center gap-3">
                           <div className="w-8 h-8 rounded bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                              <DollarSign className="w-4 h-4" />
                           </div>
                           <div>
                              <div className="font-bold text-emerald-500">Net Profit</div>
                              <div className="text-[10px] text-muted-foreground">Cash Savings</div>
                           </div>
                        </div>
                        <div className="text-3xl font-bold font-mono text-emerald-500">
                           +${(moneySaved - 29).toLocaleString()}
                        </div>
                     </div>
                  </div>

                  {/* ROI Badge */}
                  <div className="mt-10 flex justify-center">
                     <Badge variant="outline" className="text-xs font-mono text-muted-foreground font-normal border-dashed border-border py-1.5 px-3">
                        <Rocket className="w-3 h-3 mr-2 text-primary" />
                        Efficiency ROI: <span className="font-bold text-primary ml-1">{roi.toLocaleString()}%</span>
                     </Badge>
                  </div>

               </div>
            </div>
         </div>
      </div>
   );
}

function PipelineBeam() {
  return (
    <svg className="w-full h-full" preserveAspectRatio="none">
      <defs>
        <linearGradient id="beam-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="transparent" />
          <stop offset="20%" stopColor="#10b981" stopOpacity="0.2" />
          <stop offset="50%" stopColor="#10b981" stopOpacity="0.8" />
          <stop offset="80%" stopColor="#10b981" stopOpacity="0.2" />
          <stop offset="100%" stopColor="transparent" />
        </linearGradient>
        <mask id="beam-mask">
          <rect x="0" y="0" width="100%" height="100%" fill="url(#beam-mask-gradient)" />
        </mask>
        <linearGradient id="beam-mask-gradient" x1="0%" y1="0%" x2="100%" y2="0%">
           <stop offset="0%" stopColor="black" />
           <stop offset="100%" stopColor="white" />
        </linearGradient>
      </defs>
      
      {/* Base Line */}
      <line x1="0" y1="50%" x2="100%" y2="50%" stroke="var(--border)" strokeWidth="1" strokeDasharray="4 4" />
      
      {/* Moving Beam */}
      <rect 
         x="-100%" 
         y="48%" 
         width="50%" 
         height="4%" 
         fill="url(#beam-gradient)"
         style={{ filter: "blur(4px)", animation: "shimmer 3s infinite linear" }}
      />
      <rect 
         x="-100%" 
         y="49.5%" 
         width="50%" 
         height="1%" 
         fill="#10b981"
         style={{ animation: "shimmer 3s infinite linear" }}
      />
    </svg>
  );
}

function IntegrationCard({
  name,
  description,
  status,
  logo,
}: {
  name: string;
  description: string;
  status: "connected" | "coming-soon";
  logo: React.ReactNode;
}) {
  const isConnected = status === "connected";

  return (
    <div
      className={`group relative p-6 border border-dashed transition-all duration-300 flex flex-col h-full overflow-hidden ${
        isConnected
          ? "border-primary/50 bg-primary/5"
          : "border-border/60 bg-card/20 hover:border-primary/30"
      }`}
    >
      {/* Connector Pins Visual */}
      <div className="absolute -bottom-[1px] left-1/2 -translate-x-1/2 flex gap-1 px-4 bg-background z-10">
        {[...Array(6)].map((_, i) => (
          <div key={i} className={`w-1 h-1.5 rounded-t-sm ${isConnected ? "bg-primary/40" : "bg-border"}`} />
        ))}
      </div>

      {/* Mounting Screw Visuals */}
      <div className="absolute top-2 left-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50 z-10" />
      <div className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50 z-10" />
      <div className="absolute bottom-2 left-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50 z-10" />
      <div className="absolute bottom-2 right-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50 z-10" />

      <div className="flex items-start justify-between mb-4 relative z-10">
        <div className={`p-2 rounded-md ${isConnected ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
          {logo}
        </div>
        <div className="flex items-center gap-2">
          {isConnected ? (
             <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-green-500/10 border border-green-500/20">
               <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
               <span className="text-[10px] uppercase font-bold text-green-500 tracking-wider">Active</span>
             </div>
          ) : (
             <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-amber-500/10 border border-amber-500/20">
               <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
               <span className="text-[10px] uppercase font-bold text-amber-500 tracking-wider">Standby</span>
             </div>
          )}
        </div>
      </div>
      
      <div className="flex-1 relative z-10">
        <h3 className="font-mono font-bold text-sm mb-2 uppercase tracking-tight">{name}</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
      </div>
      
      {/* Static Specs Footer (No Hover Shift) */}
      <div className="mt-4 pt-3 border-t border-dashed border-border/50 flex justify-between text-[10px] font-mono text-muted-foreground opacity-70 relative z-10">
         <span>VER: 2.1.0</span>
         <span>LAT: 12ms</span>
      </div>
    </div>
  );
}



