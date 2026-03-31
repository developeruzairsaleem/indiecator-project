"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import { ArrowRight, BarChart3, Check, Coins, Layers3, Moon, ReceiptText, Sun, Wallet, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const problemPoints = [
  "Invoiced revenue is not always real MRR",
  "Fees eat more than you think",
  "Annual plans distort your monthly picture",
  "Refunds and failed payments get missed",
  "Revenue is not the same as cash you keep",
];

const solutionPoints = [
  "MRR you can actually trust",
  "What you keep after fees and refunds",
  "Clear churn and retention",
  "One view across your apps",
];

const featureItems = [
  { title: "Portfolio view", icon: Layers3 },
  { title: "Revenue stream slicing", icon: ReceiptText },
  { title: "Plan-level breakdown", icon: BarChart3 },
  { title: "Multi-currency", icon: Coins },
];

const trustPoints = [
  "Built for accuracy, not estimates",
  "MRR you can actually trust",
  "Take-home revenue, not just top-line revenue",
  "Fully auditable drill-downs",
];

const providers = [
  {
    name: "Stripe",
    status: "Live now",
    description:
      "Subscriptions, one-time payments, refunds, and fees from Stripe.",
    tone:
      "border-emerald-500/25 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400",
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" />
      </svg>
    ),
  },
  {
    name: "Shopify Partners",
    status: "Coming soon",
    description:
      "App revenue, payouts, and partner earnings from Shopify Partners.",
    tone:
      "border-amber-500/25 bg-amber-500/5 text-amber-600 dark:text-amber-400",
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="M11.17.83c.136 0 .271.038.405.135-.984.465-2.064 1.639-2.508 3.992-.656.213-1.293.405-1.889.578C7.697 3.75 8.951.84 11.17.84V.83zm1.235 2.949v.135c-.754.232-1.583.484-2.394.736.466-1.777 1.333-2.645 2.085-2.971.193.501.309 1.176.309 2.1zm.539-2.234c.694.074 1.141.867 1.429 1.755-.349.114-.735.231-1.158.366v-.252c0-.752-.096-1.371-.271-1.871v.002zm2.992 1.289c-.02 0-.06.021-.078.021s-.289.075-.714.21c-.423-1.233-1.176-2.37-2.508-2.37h-.115C12.135.209 11.669 0 11.265 0 8.159 0 6.675 3.877 6.21 5.846c-1.194.365-2.063.636-2.16.674-.675.213-.694.232-.772.87-.075.462-1.83 14.063-1.83 14.063L15.009 24l.927-21.166zM11.71 11.305s-.81-.424-1.774-.424c-1.447 0-1.504.906-1.504 1.141 0 1.232 3.24 1.715 3.24 4.629 0 2.295-1.44 3.76-3.406 3.76-2.354 0-3.54-1.465-3.54-1.465l.646-2.086s1.245 1.066 2.28 1.066c.675 0 .975-.545.975-.932 0-1.619-2.654-1.694-2.654-4.359-.034-2.237 1.571-4.416 4.827-4.416 1.257 0 1.875.361 1.875.361l-.945 2.715-.02.01zM15.337 23.979l7.216-1.561s-2.604-17.613-2.625-17.73c-.018-.116-.114-.192-.211-.192s-1.929-.136-1.929-.136-1.275-1.274-1.439-1.411c-.045-.037-.075-.057-.121-.074l-.914 21.104h.023z" />
      </svg>
    ),
  },
  {
    name: "Lemon Squeezy",
    status: "Planned",
    description:
      "Subscriptions, one-time sales, refunds, and fees from Lemon Squeezy.",
    tone: "border-border bg-muted/30 text-muted-foreground",
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="m7.4916 10.835 2.3748-6.5114a3.1497 3.1497 0 0 0-.065-2.3418C9.0315.183 6.9427-.398 5.2928.265 3.643.929 2.71 2.4348 3.512 4.3046l2.8197 6.5615c.219.509.97.489 1.16-.03m1.6798 1.0969 6.5334-2.7758c2.1699-.9219 2.7218-3.6907 1.022-5.2905l-.068-.063c-1.6669-1.5469-4.4217-1.002-5.3706 1.0359L8.3566 11.135c-.234.503.295 1.0199.8159.7979m.373.87 6.6454-2.5119c2.2078-.8349 4.6206.745 4.5886 3.0398l-.002.09c-.048 2.2358-2.3938 3.7376-4.5536 2.9467l-6.6724-2.4418a.595.595 0 0 1-.006-1.1229m-.386 1.9269 6.4375 2.9767a3.2997 3.2997 0 0 1 1.6658 1.6989c.769 1.7998-.283 3.6396-1.9328 4.3016-1.6499.662-3.4097.235-4.2097-1.6359l-2.8027-6.5694c-.217-.509.328-1.009.8419-.772" />
      </svg>
    ),
  },
  {
    name: "Paddle",
    status: "Planned",
    description:
      "Subscriptions, one-time charges, refunds, and fees from Paddle.",
    tone: "border-border bg-muted/30 text-muted-foreground",
    logo: (
      <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
        <path d="M2.363 7.904v.849a3.95 3.95 0 0 1 3.65 2.425c.198.476.3.987.299 1.502h.791c0-1.04.416-2.037 1.157-2.772a3.962 3.962 0 0 1 2.792-1.149V7.91a3.959 3.959 0 0 1-3.65-2.425 3.893 3.893 0 0 1-.299-1.502h-.791c0 1.04-.416 2.037-1.157 2.772a3.96 3.96 0 0 1-2.792 1.149M13.105 2.51H6.312V0h6.793c4.772 0 8.532 3.735 8.532 8.314 0 4.58-3.76 8.314-8.532 8.314H9.156V24H6.312v-9.882h6.793c3.319 0 5.688-2.352 5.688-5.804 0-3.451-2.37-5.804-5.688-5.804" />
      </svg>
    ),
  },
];

function SectionHeader({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="max-w-2xl">
      {eyebrow ? (
        <p className="mb-4 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          {eyebrow}
        </p>
      ) : null}
      <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
      {subtitle ? (
        <p className="mt-4 text-base leading-7 text-muted-foreground sm:text-lg">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

function ProviderCard({
  name,
  status,
  description,
  tone,
  logo,
}: (typeof providers)[number]) {
  return (
    <Card className="h-full border-border/70 bg-card/70 backdrop-blur-sm">
      <CardContent className="flex h-full flex-col p-6">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="rounded-xl border border-border/60 bg-background/80 p-3 text-foreground">
            {logo}
          </div>
          <Badge className={`border ${tone}`}>{status}</Badge>
        </div>
        <h3 className="text-lg font-semibold tracking-tight">{name}</h3>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {description}
        </p>
      </CardContent>
    </Card>
  );
}

export default function LandingPage() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="min-h-screen bg-background font-sans text-foreground selection:bg-primary/15 selection:text-primary">
      <div className="fixed inset-x-0 top-0 z-50 border-b border-border/50 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="font-mono text-xl font-bold tracking-tighter flex items-center gap-0.5">
              <span className="text-primary group-hover:animate-pulse">/</span>
              <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
            </div>
          </Link>

          <div className="hidden items-center gap-6 md:flex">
            <Link href="#problem" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              Why
            </Link>
            <Link href="#features" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              Features
            </Link>
            <Link href="#integrations" className="text-sm text-muted-foreground transition-colors hover:text-foreground">
              Integrations
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-full text-muted-foreground"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              aria-label="Toggle theme"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>
            <Link href="/login" className="hidden text-sm font-medium text-muted-foreground transition-colors hover:text-foreground sm:block">
              Sign in
            </Link>
            <Link href="/signup">
              <Button className="rounded-full px-5 font-medium">Start 14-day free trial</Button>
            </Link>
          </div>
        </div>
      </div>

      <main>
        <section className="relative overflow-hidden pt-28">
          <div className="absolute inset-0 -z-10 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:18px_18px]" />
          <div className="absolute left-1/2 top-24 -z-10 h-72 w-72 -translate-x-1/2 rounded-full bg-primary/15 blur-[120px]" />

          <div className="mx-auto grid max-w-6xl gap-14 px-6 py-16 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:py-24">
            <div>
              <Badge className="mb-6 border-primary/20 bg-primary/10 text-primary">
                Built for indie founders
              </Badge>
              <h1 className="max-w-3xl text-5xl font-bold tracking-tight sm:text-6xl lg:text-7xl">
                See real MRR. See what you actually keep.
              </h1>
              <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground sm:text-xl">
                Stripe shows revenue. Indiecator shows real MRR and what goes in your pocket.
              </p>

              <div className="mt-10">
                <Link href="/signup">
                  <Button size="lg" className="h-12 rounded-full px-7 text-base font-medium">
                    Start 14-day free trial
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </Link>
                <p className="mt-3 text-sm font-medium text-muted-foreground">
                  Connect Stripe in 2 minutes
                </p>
              </div>
            </div>

            <div className="mx-auto w-full max-w-xl">
              <Card className="border-border/70 bg-card/80 shadow-2xl shadow-primary/5 backdrop-blur-sm">
                <CardContent className="p-6 sm:p-7">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="rounded-2xl border border-border/70 bg-muted/30 p-5">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                        Stripe
                      </p>
                      <p className="mt-7 text-sm text-muted-foreground">Revenue</p>
                      <p className="mt-2 text-4xl font-bold tracking-tight">$10,000</p>
                    </div>

                    <div className="rounded-2xl border border-primary/20 bg-primary/8 p-5">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                        Indiecator
                      </p>
                      <div className="mt-6 space-y-5">
                        <div>
                          <p className="text-sm text-muted-foreground">Real MRR</p>
                          <p className="mt-1 text-3xl font-bold tracking-tight">$9,150</p>
                        </div>
                        <div>
                          <p className="text-sm text-muted-foreground">Take-home revenue</p>
                          <p className="mt-1 text-3xl font-bold tracking-tight">$8,780</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 rounded-xl border border-border/60 bg-background/70 px-4 py-3 text-sm font-medium text-foreground">
                    The numbers that actually matter
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        <section id="problem" className="border-t border-border/50 py-20 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
            <SectionHeader
              eyebrow="The problem"
              title="Your dashboard may be flattering you"
              subtitle="Top-line revenue can look healthy while your actual monthly business is telling a different story."
            />

            <Card className="border-border/70 bg-card/70">
              <CardContent className="p-6 sm:p-8">
                <div className="space-y-4">
                  {problemPoints.map((point) => (
                    <div
                      key={point}
                      className="flex items-start gap-3 rounded-2xl border border-border/60 bg-background/60 px-4 py-4"
                    >
                      <div className="mt-0.5 rounded-full bg-destructive/10 p-1 text-destructive">
                        <X className="h-3.5 w-3.5" />
                      </div>
                      <p className="text-sm leading-6 text-foreground/90 sm:text-base">
                        {point}
                      </p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </section>

        <section id="solution" className="border-t border-border/50 bg-muted/20 py-20 sm:py-24">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 lg:grid-cols-[0.95fr_1.05fr] lg:items-start">
            <SectionHeader
              eyebrow="The solution"
              title="See what your business is actually doing"
              subtitle="Built for founders who already know their Stripe dashboard and still want the truth."
            />

            <div className="grid gap-4 sm:grid-cols-2">
              {solutionPoints.map((point) => (
                <Card key={point} className="border-border/70 bg-card/80">
                  <CardContent className="flex h-full items-start gap-4 p-6">
                    <div className="rounded-full bg-primary/10 p-2 text-primary">
                      <Check className="h-4 w-4" />
                    </div>
                    <p className="text-sm font-medium leading-6 text-foreground sm:text-base">
                      {point}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section id="features" className="border-t border-border/50 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-6">
            <SectionHeader
              eyebrow="Features"
              title="What you actually need to run the business"
            />

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {featureItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Card key={item.title} className="border-border/70 bg-card/70">
                    <CardContent className="flex min-h-36 flex-col justify-between p-6">
                      <div className="w-fit rounded-xl border border-border/60 bg-background/70 p-3 text-primary">
                        <Icon className="h-5 w-5" />
                      </div>
                      <h3 className="text-lg font-semibold tracking-tight">
                        {item.title}
                      </h3>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </section>

        <section id="integrations" className="border-t border-border/50 bg-muted/20 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-6">
            <SectionHeader
              eyebrow="Integrations"
              title="Connect your payment provider"
              subtitle="Start with Stripe today. More native integrations rolling out."
            />

            <div className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {providers.map((provider) => (
                <ProviderCard key={provider.name} {...provider} />
              ))}
            </div>

            <p className="mt-8 text-sm text-muted-foreground">
              Need another payment provider? We can support it via CSV.
            </p>
          </div>
        </section>

        <section className="border-t border-border/50 py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-6">
            <SectionHeader
              eyebrow="Trust"
              title="Built for founders who want numbers they can defend"
            />

            <div className="mt-10 grid gap-4 sm:grid-cols-2">
              {trustPoints.map((point) => (
                <Card key={point} className="border-border/70 bg-card/70">
                  <CardContent className="flex items-start gap-4 p-6">
                    <div className="rounded-xl border border-primary/20 bg-primary/10 p-2 text-primary">
                      <Wallet className="h-4 w-4" />
                    </div>
                    <p className="text-sm font-medium leading-6 text-foreground sm:text-base">
                      {point}
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-border/50 py-24 sm:py-32">
          <div className="mx-auto max-w-4xl px-6 text-center">
            <div className="rounded-[2rem] border border-border/70 bg-card/70 px-6 py-14 shadow-2xl shadow-primary/5 backdrop-blur-sm sm:px-10 sm:py-16">
              <h2 className="text-4xl font-bold tracking-tight sm:text-6xl">
                See your real numbers
              </h2>
              <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-muted-foreground">
                Stop running the business off flattering revenue. See real MRR and what you actually keep.
              </p>

              <div className="mt-10">
                <Link href="/signup">
                  <Button size="lg" className="h-12 rounded-full px-7 text-base font-medium">
                    Start your 14-day free trial
                  </Button>
                </Link>
                <p className="mt-3 text-sm font-medium text-muted-foreground">
                  Connect Stripe in 2 minutes
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border/40 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 text-sm text-muted-foreground md:flex-row">
          <Link href="/" className="flex items-center gap-2 group">
            <div className="font-mono text-xl font-bold tracking-tighter flex items-center gap-0.5">
              <span className="text-primary group-hover:animate-pulse">/</span>
              <span className="text-foreground group-hover:text-primary transition-colors">Indiecator</span>
            </div>
          </Link>
          <div className="flex items-center gap-5">
            <Link href="/login" className="transition-colors hover:text-foreground">
              Sign in
            </Link>
            <Link href="/signup" className="transition-colors hover:text-foreground">
              Start free trial
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
