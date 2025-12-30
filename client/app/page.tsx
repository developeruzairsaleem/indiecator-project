"use client";

import { useState } from "react";

export default function Page() {
  const [loading, setLoading] = useState(false);

  const handleConnect = async () => {
    setLoading(true);
    try {
      // Hardcoded projectId for testing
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
        window.location.href = data.url;
      } else {
        // For testing without real Stripe connect flow
        window.location.href = "/dashboard";
      }
    } catch (error) {
      console.error("Error connecting:", error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <h1 className="text-4xl font-bold mb-8">Indiecator</h1>
        <button
          onClick={handleConnect}
          disabled={loading}
          className="bg-indigo-600 text-white px-6 py-3 rounded-lg font-medium hover:bg-indigo-700 transition disabled:opacity-50"
        >
          {loading ? "Connecting..." : "Connect with Stripe"}
        </button>
      </div>
    </div>
  );
}
