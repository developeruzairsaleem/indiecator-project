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
    { name: "Churn Analysis", indiecator: true, baremetrics: true, chartmogul: true, profitwell: true },
    { name: "Multi-Currency", indiecator: true, baremetrics: true, chartmogul: true, profitwell: true },
    { name: "Revenue Recognition", indiecator: true, baremetrics: true, chartmogul: true, profitwell: false },
    { name: "No Usage Limits", indiecator: true, baremetrics: false, chartmogul: false, profitwell: false },
    { name: "LemonSqueezy Support", indiecator: "Soon", baremetrics: false, chartmogul: false, profitwell: false },
    { name: "Self-Host Option", indiecator: "Planned", baremetrics: false, chartmogul: false, profitwell: false },
  ];

  return (
    <div className="min-h-screen bg-background font-sans">
      {/* Navigation */}
      <nav className="fixed top-0 left-0 right-0 z-50 glass">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex h-16 items-center justify-between">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center bg-primary rounded-lg">
                <IndieLogo className="h-5 w-5 text-primary-foreground" />
              </div>
              <span className="text-lg font-semibold">
                indie<span className="text-primary">cator</span>
              </span>
            </Link>

            <div className="hidden md:flex items-center gap-8">
              <Link
                href="#integrations"
                className={`text-sm transition-colors relative ${
                  activeSection === "integrations" 
                    ? "text-primary nav-link-active" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Integrations
              </Link>
              <Link
                href="#how-it-works"
                className={`text-sm transition-colors relative ${
                  activeSection === "how-it-works" 
                    ? "text-primary nav-link-active" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                How It Works
              </Link>
              <Link
                href="#features"
                className={`text-sm transition-colors relative ${
                  activeSection === "features" 
                    ? "text-primary nav-link-active" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Features
              </Link>
              <Link
                href="#comparison"
                className={`text-sm transition-colors relative ${
                  activeSection === "comparison" 
                    ? "text-primary nav-link-active" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Compare
              </Link>
              <Link
                href="#changelog"
                className={`text-sm transition-colors relative ${
                  activeSection === "changelog" 
                    ? "text-primary nav-link-active" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Changelog
              </Link>
              <Link
                href="#pricing"
                className={`text-sm transition-colors relative ${
                  activeSection === "pricing" 
                    ? "text-primary nav-link-active" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Pricing
              </Link>
              <Link
                href="#faq"
                className={`text-sm transition-colors relative ${
                  activeSection === "faq" 
                    ? "text-primary nav-link-active" 
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                FAQ
              </Link>
              <Link
                href="/docs"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors relative"
              >
                Docs
              </Link>
            </div>

            <div className="flex items-center gap-2">
              {/* Theme Toggle */}
              {mounted && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {theme === "dark" ? (
                    <Sun className="h-4 w-4" />
                  ) : (
                    <Moon className="h-4 w-4" />
                  )}
                </Button>
              )}
              <Link href="/connect">
                <Button variant="ghost" size="sm">
                  Sign In
                </Button>
              </Link>
              <Link href="/connect">
                <Button size="sm" className="glow-primary">
                  Get Started
                  <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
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

        <div className="mx-auto max-w-6xl px-6">
          <div className="text-center max-w-3xl mx-auto mb-20">
            <div className="fade-init animate-slide-up inline-flex">
              <Badge
                variant="outline"
                className="mb-8 border-primary/20 bg-primary/5 text-primary px-4 py-1.5 rounded-full backdrop-blur-sm"
              >
                <Terminal className="h-3.5 w-3.5 mr-2" />
                Built by indie devs, for indie devs
              </Badge>
            </div>

            <h1 className="text-5xl sm:text-7xl font-bold tracking-tight mb-8 fade-init animate-slide-up delay-1 leading-[1.1]">
              <span className="text-foreground">Stop guessing.</span>
              <br />
              <span className="bg-clip-text text-transparent bg-gradient-to-r from-primary via-primary/80 to-chart-3 glow-text pb-2">
                Know your numbers.
              </span>
            </h1>

            <p className="text-xl text-muted-foreground max-w-xl mx-auto mb-10 fade-init animate-slide-up delay-2 leading-relaxed">
              MRR, churn, LTV—the metrics that matter. Built for solo founders
              and bootstrapped teams who ship fast.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 fade-init animate-slide-up delay-3">
              <Link href="/connect">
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
            <div className="transform-3d rotate-x-12 transition-transform duration-700 ease-out hover:rotate-x-0 group">
              <div className="border border-border bg-card shadow-2xl shadow-primary/10 dark:shadow-primary/5 dark:border-border/60 rounded-xl overflow-hidden ring-1 ring-white/10">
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
                      indiecator.app/dashboard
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
                       $42,500.00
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
                  <div className="absolute inset-0 z-0 opacity-20 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]"></div>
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
            <Badge variant="outline" className="mb-4 border-border/50">
              <Zap className="h-3 w-3 mr-1.5" />
              2-Minute Setup
            </Badge>
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              The Data Pipeline
            </h2>
            <p className="text-muted-foreground max-w-xl mx-auto">
              We allow you to connect any provider.
            </p>
          </div>

          <div className="relative max-w-4xl mx-auto">
            {/* Connector Line (Desktop) */}
            <div className="hidden md:block absolute top-1/2 left-0 w-full h-px border-t-2 border-dashed border-border/60 -z-10 -translate-y-1/2" />

            <div className="grid md:grid-cols-3 gap-8 md:gap-12">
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
                   Secure OAuth or API Key. Read-only access ensures safety.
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

      {/* System Capabilities */}
      <section id="features" className="py-24 border-b border-border/40">
        <div className="mx-auto max-w-6xl px-6">
           <div className="mb-16">
              <h2 className="text-2xl font-bold font-mono tracking-tight mb-2">System Capabilities</h2>
              <p className="text-muted-foreground font-mono text-sm">Technical specifications.</p>
           </div>
           
           <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
              {[
                 { title: "One-Click Connect", desc: "Connect Stripe securely in seconds. No coding required." },
                 { title: "Full Data Export", desc: "Your data is yours. Export to CSV/Excel anytime." },
                 { title: "Instant Live Sync", desc: "See transactions on your dashboard the moment they happen." },
                 { title: "Audit-Ready Logs", desc: "Complete history of every dollar. Perfect for accounting." },
                 { title: "Bank-Grade Security", desc: "AES-256 Encryption. SOC2 Compliant standards." },
                 { title: "99.99% Uptime", desc: "Always available. Global edge network distribution." },
                 { title: "Privacy First", desc: "GDPR/CCPA compliant. No tracking pixels." },
                 { title: "Transparent Logic", desc: "See exactly how every metric is calculated." }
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

          <div className="border border-border font-mono text-sm bg-card">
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
          
          <p className="text-xs font-mono text-muted-foreground mt-4 text-right">
            [STATUS: OPTIMAL EFFICIENCY]
          </p>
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



      {/* Pricing - Bold & Simple */}
      <section id="pricing" className="py-24 relative border-t border-border/40 animate-in fade-in slide-in-from-bottom-8 duration-1000 delay-300">
        <div className="mx-auto max-w-lg px-6">
          <div className="text-center mb-10">
            <h2 className="text-3xl font-bold mb-4">Simple, transparent pricing</h2>
            <p className="text-muted-foreground">
              One plan. All features. Unlimited everything.
            </p>
          </div>

          {/* Billing Toggle */}
          <div className="flex items-center justify-center gap-4 mb-10">
            <span
              className={`text-sm font-medium ${
                billingPeriod === "monthly"
                  ? "text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              Monthly
            </span>
            <button
              onClick={() =>
                setBillingPeriod(
                  billingPeriod === "monthly" ? "annual" : "monthly"
                )
              }
              className={`relative w-12 h-6 border border-border transition-colors rounded-full ${
                billingPeriod === "annual" ? "bg-primary" : "bg-muted"
              }`}
            >
              <div
                className={`absolute top-0.5 w-5 h-5 bg-background border border-border transition-transform rounded-full ${
                  billingPeriod === "annual"
                    ? "translate-x-6"
                    : "translate-x-0.5"
                }`}
              />
            </button>
            <span
              className={`text-sm font-medium ${
                billingPeriod === "annual"
                  ? "text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              Annual <span className="text-primary text-xs ml-1 font-bold">-20%</span>
            </span>
          </div>

          {/* Pricing Card - The Receipt */}
          <Card className="max-w-md mx-auto border border-border bg-card shadow-sm rounded-none font-mono text-sm">
            <div className="border-b border-dashed border-border p-6 text-center">
               <div className="w-12 h-12 mx-auto bg-primary/10 rounded-full flex items-center justify-center mb-4">
                  <div className="w-3 h-3 bg-primary rounded-full animate-pulse" />
               </div>
               <h3 className="text-lg font-bold uppercase tracking-widest mb-1">Receipt</h3>
               <p className="text-muted-foreground text-xs">ID: PRO-PLAN-001</p>
            </div>
            
            <CardContent className="p-0">
               <div className="p-6 space-y-4">
                  <div className="flex justify-between items-end border-b border-dashed border-border/50 pb-4">
                     <span className="text-muted-foreground">Item</span>
                     <span className="text-muted-foreground">Price</span>
                  </div>
                  
                  <div className="flex justify-between items-center">
                     <div>
                        <p className="font-bold">Pro Plan License</p>
                        <p className="text-xs text-muted-foreground">Monthly subscription</p>
                     </div>
                     <p className="font-bold text-lg">
                        ${billingPeriod === "monthly" ? "29.00" : "24.00"}
                     </p>
                  </div>
                  
                  {billingPeriod === "annual" && (
                    <div className="flex justify-between items-center text-primary">
                       <div>
                          <p className="font-bold">Annual Discount</p>
                          <p className="text-xs opacity-80">20% off applied</p>
                       </div>
                       <p className="font-bold">-$5.00/mo</p>
                    </div>
                  )}

                  <div className="pt-4 border-t border-dashed border-border flex justify-between items-center">
                     <span className="font-bold">Total</span>
                     <div className="text-right">
                        <span className="text-2xl font-bold block">
                           ${billingPeriod === "monthly" ? "29.00" : "24.00"}
                        </span>
                        <span className="text-xs text-muted-foreground">/ per month</span>
                     </div>
                  </div>
               </div>
               
               <div className="p-6 bg-muted/20 border-t border-dashed border-border">
                  <Link href="/connect">
                    <Button size="lg" className="w-full h-12 font-bold rounded-md bg-foreground text-background hover:bg-foreground/90 mb-6">
                      Confirm Purchase
                    </Button>
                  </Link>
                  
                  <div className="space-y-2 text-xs text-muted-foreground">
                    {[
                      "Unlimited revenue metrics",
                      "Unlimited historical data",
                      "Priority support channel",
                    ].map((feature, i) => (
                      <div key={i} className="flex items-center gap-2">
                         <div className="w-3 h-3 border border-primary flex items-center justify-center">
                           <div className="w-1.5 h-1.5 bg-primary" />
                         </div>
                         {feature}
                      </div>
                    ))}
                  </div>
                  <p className="text-center text-[10px] uppercase tracking-widest mt-6 opacity-50">
                     Thank you for your business
                  </p>
               </div>
            </CardContent>
          </Card>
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
                  "Finally, metrics that make sense without the enterprise price tag. Indiecator is exactly what I needed for my open startups."
               </p>
               <div className="mt-auto flex items-center gap-3">
                  <div className="w-8 h-8 rounded bg-muted flex items-center justify-center font-bold text-xs">PL</div>
                  <div>
                     <p className="text-xs font-bold">@pieterlevels</p>
                     <p className="text-[10px] text-muted-foreground">Founder, Nomad List</p>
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
                  "Ditched Baremetrics for this. Half the price, all the insights I need. My investors love the clean reports."
               </p>
               <div className="mt-auto flex items-center gap-3">
                  <div className="w-8 h-8 rounded bg-muted flex items-center justify-center font-bold text-xs">MC</div>
                  <div>
                     <p className="text-xs font-bold">@marc_shipfast</p>
                     <p className="text-[10px] text-muted-foreground">Founder, ShipFast</p>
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
                  "Setup took 2 minutes. Now I actually understand my churn instead of guessing. Absolute game changer!"
               </p>
               <div className="mt-auto flex items-center gap-3">
                  <div className="w-8 h-8 rounded bg-muted flex items-center justify-center font-bold text-xs">SK</div>
                  <div>
                     <p className="text-xs font-bold">@swyx_io</p>
                     <p className="text-[10px] text-muted-foreground">Founder, Smol.ai</p>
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
              <Link href="/connect">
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
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center bg-primary rounded-lg">
                <IndieLogo className="h-4 w-4 text-primary-foreground" />
              </div>
              <span className="font-semibold">
                indie<span className="text-primary">cator</span>
              </span>
            </div>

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
              >
                <Twitter className="h-4 w-4" />
              </Link>
              <Link
                href="#"
                className="text-muted-foreground hover:text-foreground transition-colors"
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

function MetricCard({
  label,
  value,
  change,
  trend,
  icon: Icon,
}: {
  label: string;
  value: string;
  change: string;
  trend: "up" | "down";
  icon: React.ElementType;
}) {
  return (
    <div className="p-4 bg-muted/30 border border-border/30">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Icon className="h-4 w-4 text-muted-foreground/50" />
      </div>
      <div className="text-2xl font-bold mb-1">{value}</div>
      <div
        className={`text-xs font-medium flex items-center gap-1 ${
          trend === "up" ? "text-primary" : "text-chart-4"
        }`}
      >
        <ArrowUpRight
          className={`h-3 w-3 ${trend === "down" ? "rotate-180" : ""}`}
        />
        {change}
      </div>
    </div>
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
      className={`group relative p-6 border border-dashed transition-all duration-300 flex flex-col h-full ${
        isConnected
          ? "border-primary/50 bg-primary/5"
          : "border-border/60 bg-card/20 hover:border-primary/30"
      }`}
    >
      {/* Connector Pins Visual */}
      <div className="absolute -bottom-[1px] left-1/2 -translate-x-1/2 flex gap-1 px-4 bg-background">
        {[...Array(6)].map((_, i) => (
          <div key={i} className={`w-1 h-1.5 rounded-t-sm ${isConnected ? "bg-primary/40" : "bg-border"}`} />
        ))}
      </div>

      {/* Mounting Screw Visuals */}
      <div className="absolute top-2 left-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50" />
      <div className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50" />
      <div className="absolute bottom-2 left-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50" />
      <div className="absolute bottom-2 right-2 w-1.5 h-1.5 rounded-full border border-border/50 bg-muted/50" />

      <div className="flex items-start justify-between mb-4">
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
      
      <div className="flex-1">
        <h3 className="font-mono font-bold text-sm mb-2 uppercase tracking-tight">{name}</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
      </div>
      
      {/* Static Specs Footer (No Hover Shift) */}
      <div className="mt-4 pt-3 border-t border-dashed border-border/50 flex justify-between text-[10px] font-mono text-muted-foreground opacity-70">
         <span>VER: 2.1.0</span>
         <span>LAT: 12ms</span>
      </div>
    </div>
  );
}

function ComparisonCell({
  value,
  highlight = false,
}: {
  value: boolean | string;
  highlight?: boolean;
}) {
  if (typeof value === "boolean") {
    return value ? (
      <div className={`inline-flex items-center justify-center w-6 h-6 rounded-full ${highlight ? "bg-primary/20" : "bg-muted"}`}>
        <Check className={`h-4 w-4 ${highlight ? "text-primary" : "text-muted-foreground"}`} />
      </div>
    ) : (
      <div className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-muted/50">
        <X className="h-4 w-4 text-muted-foreground/50" />
      </div>
    );
  }

  return (
    <span className={`text-sm ${highlight ? "text-primary font-semibold" : "text-muted-foreground"}`}>
      {value}
    </span>
  );
}
