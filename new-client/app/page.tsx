"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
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
  Star,
  ArrowUpRight,
  DollarSign,
  Moon,
  Sun,
  Clock,
  Rocket,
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

export default function LandingPage() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "annual">(
    "monthly"
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="min-h-screen bg-background font-sans">
      {/* Navigation */}
      <nav className="fixed top-0 left-0 right-0 z-50 glass">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex h-16 items-center justify-between">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center bg-primary">
                <BarChart3 className="h-4 w-4 text-primary-foreground" />
              </div>
              <span className="text-lg font-semibold">
                indie<span className="text-primary">cator</span>
              </span>
            </Link>

            <div className="hidden md:flex items-center gap-8">
              <Link
                href="#features"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Features
              </Link>
              <Link
                href="#integrations"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Integrations
              </Link>
              <Link
                href="#pricing"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Pricing
              </Link>
              <Link
                href="/docs"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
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
              <Button variant="ghost" size="sm">
                Sign In
              </Button>
              <Button size="sm" className="glow-primary">
                Get Started
                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative pt-32 pb-24 overflow-hidden">
        {/* Background effects */}
        <div className="absolute inset-0 -z-10">
          <div className="absolute top-20 left-1/2 -translate-x-1/2 w-[800px] h-[500px] bg-primary/20 rounded-full blur-[150px] animate-pulse-glow" />
          <div className="absolute top-60 right-20 w-[300px] h-[300px] bg-chart-2/15 rounded-full blur-[100px]" />
          <div className="absolute top-80 left-20 w-[200px] h-[200px] bg-chart-5/10 rounded-full blur-[80px]" />
        </div>

        <div className="mx-auto max-w-6xl px-6">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <div className="fade-init animate-slide-up">
              <Badge
                variant="outline"
                className="mb-6 border-primary/30 bg-primary/10 text-primary"
              >
                <Star className="h-3 w-3 mr-1.5 fill-primary" />
                Built for indie hackers
              </Badge>
            </div>

            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-bold tracking-tight mb-6 fade-init animate-slide-up delay-1">
              <span className="text-primary glow-text">Revenue metrics</span>
              <br />
              <span className="text-foreground">that make sense</span>
            </h1>

            <p className="text-lg text-muted-foreground max-w-xl mx-auto mb-10 fade-init animate-slide-up delay-2">
              Track MRR, churn, and growth in real-time. No enterprise pricing,
              no complexity. Just the numbers you need.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 fade-init animate-slide-up delay-3">
              <Button size="lg" className="h-12 px-8 glow-primary text-base">
                Start for Free
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="lg"
                className="h-12 px-8 text-base border-border/50 hover:bg-muted"
              >
                <Github className="mr-2 h-4 w-4" />
                Star on GitHub
              </Button>
            </div>
          </div>

          {/* Dashboard Preview */}
          <div className="relative fade-init animate-slide-up delay-4">
            <div className="gradient-border glow-primary p-1">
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
                  <Badge variant="secondary" className="text-xs">
                    Live Demo
                  </Badge>
                </div>

                {/* Dashboard Content */}
                <div className="p-6 space-y-6">
                  {/* Metrics Row */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <MetricCard
                      label="MRR"
                      value="$24,580"
                      change="+18.2%"
                      trend="up"
                      icon={DollarSign}
                    />
                    <MetricCard
                      label="Active Customers"
                      value="1,247"
                      change="+42"
                      trend="up"
                      icon={Users}
                    />
                    <MetricCard
                      label="Churn Rate"
                      value="1.8%"
                      change="-0.4%"
                      trend="down"
                      icon={Activity}
                    />
                    <MetricCard
                      label="ARPU"
                      value="$19.70"
                      change="+$2.30"
                      trend="up"
                      icon={TrendingUp}
                    />
                  </div>

                  {/* Chart */}
                  <div className="bg-muted/30 p-6 border border-border/30">
                    <div className="flex items-center justify-between mb-6">
                      <div>
                        <h3 className="font-semibold text-sm">
                          Revenue Growth
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Last 12 months
                        </p>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="flex items-center gap-1">
                          <span className="w-2 h-2 rounded-full bg-primary" />
                          MRR
                        </span>
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <span className="w-2 h-2 rounded-full bg-chart-2" />
                          Target
                        </span>
                      </div>
                    </div>

                    {/* SVG Chart */}
                    <div className="h-48 w-full">
                      <svg
                        viewBox="0 0 800 200"
                        className="w-full h-full"
                        preserveAspectRatio="none"
                      >
                        <defs>
                          <linearGradient
                            id="chartGradient"
                            x1="0%"
                            y1="0%"
                            x2="0%"
                            y2="100%"
                          >
                            <stop
                              offset="0%"
                              className="[stop-color:oklch(var(--primary))]"
                              stopOpacity="0.3"
                            />
                            <stop
                              offset="100%"
                              className="[stop-color:oklch(var(--primary))]"
                              stopOpacity="0"
                            />
                          </linearGradient>
                        </defs>
                        {/* Grid lines */}
                        <g className="stroke-border" strokeWidth="1">
                          <line
                            x1="0"
                            y1="40"
                            x2="800"
                            y2="40"
                            strokeDasharray="4"
                          />
                          <line
                            x1="0"
                            y1="80"
                            x2="800"
                            y2="80"
                            strokeDasharray="4"
                          />
                          <line
                            x1="0"
                            y1="120"
                            x2="800"
                            y2="120"
                            strokeDasharray="4"
                          />
                          <line
                            x1="0"
                            y1="160"
                            x2="800"
                            y2="160"
                            strokeDasharray="4"
                          />
                        </g>
                        {/* Area fill */}
                        <path
                          d="M0,180 L67,165 L133,155 L200,140 L267,145 L333,125 L400,110 L467,90 L533,85 L600,70 L667,55 L733,40 L800,25 L800,200 L0,200 Z"
                          className="fill-primary/20"
                        />
                        {/* Main line */}
                        <path
                          d="M0,180 L67,165 L133,155 L200,140 L267,145 L333,125 L400,110 L467,90 L533,85 L600,70 L667,55 L733,40 L800,25"
                          fill="none"
                          className="stroke-primary"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {/* Target line */}
                        <path
                          d="M0,170 L800,35"
                          fill="none"
                          className="stroke-chart-2"
                          strokeWidth="2"
                          strokeDasharray="8"
                          opacity="0.5"
                        />
                        {/* Data points */}
                        {[
                          [0, 180],
                          [67, 165],
                          [133, 155],
                          [200, 140],
                          [267, 145],
                          [333, 125],
                          [400, 110],
                          [467, 90],
                          [533, 85],
                          [600, 70],
                          [667, 55],
                          [733, 40],
                          [800, 25],
                        ].map(([x, y], i) => (
                          <circle
                            key={i}
                            cx={x}
                            cy={y}
                            r="4"
                            className="fill-background stroke-primary"
                            strokeWidth="2"
                          />
                        ))}
                      </svg>
                    </div>

                    {/* X-axis labels */}
                    <div className="flex justify-between mt-2 text-[10px] text-muted-foreground">
                      {[
                        "Jan",
                        "Feb",
                        "Mar",
                        "Apr",
                        "May",
                        "Jun",
                        "Jul",
                        "Aug",
                        "Sep",
                        "Oct",
                        "Nov",
                        "Dec",
                        "Now",
                      ].map((m) => (
                        <span key={m}>{m}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Fade overlay */}
            <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-background to-transparent pointer-events-none" />
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-24 relative">
        <div className="mx-auto max-w-6xl px-6">
          <div className="text-center mb-16">
            <h2 className="text-3xl sm:text-4xl font-bold mb-4">
              Everything you need, nothing you don&apos;t
            </h2>
            <p className="text-muted-foreground max-w-xl mx-auto">
              Built for indie hackers who want clarity, not complexity.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: LineChart,
                title: "MRR Tracking",
                desc: "Real-time recurring revenue, calculated automatically from Stripe.",
              },
              {
                icon: Users,
                title: "Customer Insights",
                desc: "Track signups, churn, and cohort retention at a glance.",
              },
              {
                icon: PieChart,
                title: "Plan Breakdown",
                desc: "See revenue distribution across plans and price points.",
              },
              {
                icon: Activity,
                title: "Churn Analysis",
                desc: "Spot at-risk customers before they leave.",
              },
              {
                icon: Zap,
                title: "Instant Sync",
                desc: "Live webhooks from Stripe. Always up to date.",
              },
              {
                icon: Shield,
                title: "Privacy First",
                desc: "Your data stays yours. SOC2, GDPR compliant.",
              },
            ].map((f, i) => (
              <div
                key={i}
                className="group p-6 bg-card/50 border border-border/40 hover:border-primary/30 hover:bg-card transition-all duration-300"
              >
                <div className="w-10 h-10 bg-primary/10 flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
                  <f.icon className="h-5 w-5 text-primary" />
                </div>
                <h3 className="font-semibold mb-2">{f.title}</h3>
                <p className="text-sm text-muted-foreground">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Integrations */}
      <section id="integrations" className="py-24 relative">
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
                  <path d="M15.337 23.979l7.216-1.561s-2.604-17.613-2.625-17.73c-.018-.116-.114-.192-.211-.192s-1.929-.136-1.929-.136-1.275-1.274-1.439-1.411c-.045-.037-.075-.057-.121-.074l-.914 21.104h.023zM11.71 11.305s-.81-.424-1.774-.424c-1.447 0-1.504.906-1.504 1.141 0 1.232 3.24 1.715 3.24 4.629 0 2.295-1.44 3.76-3.406 3.76-2.354 0-3.54-1.465-3.54-1.465l.646-2.086s1.245 1.066 2.28 1.066c.675 0 .975-.545.975-.932 0-1.619-2.654-1.694-2.654-4.359-.034-2.237 1.571-4.416 4.827-4.416 1.257 0 1.875.361 1.875.361l-.945 2.715-.02.01zM11.17.83c.136 0 .271.038.405.135-.984.465-2.064 1.639-2.508 3.992-.656.213-1.293.405-1.889.578C7.697 3.75 8.951.84 11.17.84V.83zm1.235 2.949v.135c-.754.232-1.583.484-2.394.736.466-1.777 1.333-2.645 2.085-2.971.193.501.309 1.176.309 2.1zm.539-2.234c.694.074 1.141.867 1.429 1.755-.349.114-.735.231-1.158.366v-.252c0-.752-.096-1.371-.271-1.871v.002zm2.992 1.289c-.02 0-.06.021-.078.021s-.289.075-.714.21c-.423-1.233-1.176-2.37-2.508-2.37h-.115C12.135.209 11.669 0 11.265 0 8.159 0 6.675 3.877 6.21 5.846c-1.194.365-2.063.636-2.16.674-.675.213-.694.232-.772.87-.075.462-1.83 14.063-1.83 14.063L15.009 24l.927-21.166z" />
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

      {/* Pricing */}
      <section id="pricing" className="py-24 relative">
        <div className="absolute inset-0 -z-10">
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[600px] h-[400px] bg-primary/10 rounded-full blur-[150px]" />
        </div>

        <div className="mx-auto max-w-lg px-6">
          {/* Billing Toggle */}
          <div className="flex items-center justify-center gap-4 mb-12">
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
              className={`relative w-12 h-6 border border-border transition-colors ${
                billingPeriod === "annual" ? "bg-primary" : "bg-muted"
              }`}
            >
              <div
                className={`absolute top-0.5 w-5 h-5 bg-background border border-border transition-transform ${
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
              Annual
            </span>
          </div>

          {/* Pricing Card */}
          <Card className="border-border glow-primary">
            <CardHeader className="text-center pb-2">
              <CardTitle className="text-2xl italic">Pro Plan</CardTitle>
              <CardDescription>
                Accuracy for your entire portfolio
              </CardDescription>
            </CardHeader>
            <CardContent className="text-center">
              <div className="mb-2">
                <span className="text-5xl font-bold">
                  ${billingPeriod === "monthly" ? "29" : "24"}
                </span>
                <span className="text-muted-foreground">/month</span>
              </div>
              <div className="mb-2">
                <span className="text-muted-foreground line-through text-sm">
                  $59
                </span>
              </div>
              <p className="text-sm text-primary mb-8">Early access price</p>

              <Button size="lg" className="w-full h-12 glow-primary mb-4">
                <Rocket className="mr-2 h-4 w-4" />
                Start 14-day trial
              </Button>
              <p className="text-xs text-muted-foreground mb-8">
                No credit card required
              </p>

              <Separator className="mb-6" />

              <div className="text-left">
                <p className="text-xs text-muted-foreground uppercase tracking-wider mb-4">
                  What&apos;s included
                </p>
                <ul className="space-y-3">
                  {[
                    "Portfolio, app, and gateway-level metrics",
                    "Revenue recognition (earned vs deferred)",
                    "Take-home revenue after fees",
                    "Diligence-ready exports",
                    "FX normalization",
                    "Audit trail & reconciliation",
                  ].map((feature, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 text-sm text-muted-foreground"
                    >
                      <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>

              <Separator className="my-6" />

              <p className="text-xs text-muted-foreground">
                Regular price will be{" "}
                <span className="text-foreground">$59/month</span>.
              </p>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24">
        <div className="mx-auto max-w-4xl px-6 text-center">
          <div className="gradient-border glow-primary p-px">
            <div className="bg-card p-12 relative overflow-hidden noise">
              <h2 className="text-3xl sm:text-4xl font-bold mb-4 relative z-10">
                Ready to track your growth?
              </h2>
              <p className="text-muted-foreground mb-8 max-w-md mx-auto relative z-10">
                Join 500+ indie hackers who use Indiecator to understand their
                business.
              </p>
              <Button
                size="lg"
                className="h-12 px-8 glow-primary relative z-10"
              >
                Get Started Free
                <ChevronRight className="ml-2 h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-12 border-t border-border/30">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center bg-primary">
                <BarChart3 className="h-3.5 w-3.5 text-primary-foreground" />
              </div>
              <span className="font-semibold">
                indie<span className="text-primary">cator</span>
              </span>
            </div>

            <div className="flex items-center gap-6 text-sm text-muted-foreground">
              <Link
                href="#"
                className="hover:text-foreground transition-colors"
              >
                Features
              </Link>
              <Link
                href="#"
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
              <Link
                href="#"
                className="hover:text-foreground transition-colors"
              >
                Privacy
              </Link>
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
            © 2024 Indiecator. Built for indie hackers.
          </p>
        </div>
      </footer>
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
      className={`p-6 border transition-all duration-300 ${
        isConnected
          ? "border-primary/50 bg-primary/5 hover:bg-primary/10"
          : "border-border/40 bg-card/50 hover:border-border"
      }`}
    >
      <div className="flex items-start justify-between mb-4">
        <div className={isConnected ? "text-primary" : "text-muted-foreground"}>
          {logo}
        </div>
        {isConnected ? (
          <Badge className="bg-primary/20 text-primary border-0">
            <Check className="h-3 w-3 mr-1" />
            Connected
          </Badge>
        ) : (
          <Badge variant="secondary" className="text-muted-foreground">
            <Clock className="h-3 w-3 mr-1" />
            Soon
          </Badge>
        )}
      </div>
      <h3 className="font-semibold mb-1">{name}</h3>
      <p className="text-xs text-muted-foreground">{description}</p>
    </div>
  );
}
