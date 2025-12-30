"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, CheckCircle, XCircle, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";

function ConnectContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<
    "loading" | "success" | "error" | "idle"
  >("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const success = searchParams.get("success");
    const error = searchParams.get("error");
    const integrationId = searchParams.get("integration");

    if (success) {
      setStatus("success");
      if (success === "reconnected") {
        setMessage("Stripe account reconnected successfully!");
      } else {
        setMessage("Stripe connected successfully! Syncing your data...");
      }
      // Redirect to dashboard after a short delay
      setTimeout(() => {
        router.push("/dashboard");
      }, 2000);
    } else if (error) {
      setStatus("error");
      switch (error) {
        case "access_denied":
          setMessage("Connection was cancelled.");
          break;
        case "missing_params":
          setMessage("Missing required parameters.");
          break;
        case "connection_failed":
          setMessage("Failed to connect to Stripe. Please try again.");
          break;
        default:
          setMessage(`Connection error: ${error}`);
      }
    } else {
      // No callback params - show connect button
      setStatus("idle");
    }
  }, [searchParams, router]);

  const handleConnect = async () => {
    setStatus("loading");
    setMessage("Connecting to Stripe...");

    try {
      // Hardcoded projectId for testing (same as old client)
      const projectId = "test-project-id";

      const res = await fetch(
        `${process.env.NEXT_PUBLIC_API_URL}/api/integrations/stripe/connect`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ projectId }),
        }
      );

      const data = await res.json();

      if (data.url) {
        // Redirect to Stripe OAuth
        window.location.href = data.url;
      } else if (data.error) {
        setStatus("error");
        setMessage(data.error);
      }
    } catch (error) {
      console.error("Error connecting:", error);
      setStatus("error");
      setMessage("Failed to initiate connection. Is the server running?");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="max-w-md w-full p-8">
        <div className="text-center">
          {/* Logo */}
          <Link href="/" className="inline-flex items-center gap-2 mb-8">
            <div className="flex h-10 w-10 items-center justify-center bg-primary rounded-lg">
              <span className="text-primary-foreground font-black text-lg">
                &lt;/&gt;
              </span>
            </div>
            <span className="text-xl font-semibold">
              indie<span className="text-primary">cator</span>
            </span>
          </Link>

          {/* Status Display */}
          {status === "loading" && (
            <div className="space-y-4">
              <Loader2 className="w-12 h-12 mx-auto text-primary animate-spin" />
              <p className="text-muted-foreground">
                {message || "Connecting..."}
              </p>
            </div>
          )}

          {status === "success" && (
            <div className="space-y-4">
              <CheckCircle className="w-12 h-12 mx-auto text-emerald-500" />
              <p className="text-foreground font-medium">{message}</p>
              <p className="text-sm text-muted-foreground">
                Redirecting to dashboard...
              </p>
            </div>
          )}

          {status === "error" && (
            <div className="space-y-4">
              <XCircle className="w-12 h-12 mx-auto text-destructive" />
              <p className="text-foreground font-medium">{message}</p>
              <Button onClick={handleConnect} className="mt-4">
                Try Again
              </Button>
              <div className="mt-2">
                <Link
                  href="/"
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  ← Back to home
                </Link>
              </div>
            </div>
          )}

          {status === "idle" && (
            <div className="space-y-6">
              <h1 className="text-2xl font-bold">Connect Your Revenue</h1>
              <p className="text-muted-foreground">
                Link your Stripe account to start tracking your MRR, churn, and
                more.
              </p>

              <Button
                onClick={handleConnect}
                size="lg"
                className="w-full h-12 font-semibold"
              >
                Connect with Stripe
                <ArrowRight className="ml-2 h-4 w-4" />
              </Button>

              <p className="text-xs text-muted-foreground">
                We use read-only access. Your payment data stays secure.
              </p>

              <div className="pt-4 border-t border-border">
                <Link
                  href="/"
                  className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                  ← Back to home
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ConnectPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
        </div>
      }
    >
      <ConnectContent />
    </Suspense>
  );
}
