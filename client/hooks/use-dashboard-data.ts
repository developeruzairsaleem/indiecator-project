"use client";

import { useState, useEffect } from "react";
import { subDays, subMonths, startOfDay, endOfDay } from "date-fns";

export type DateRange = "30d" | "3m" | "6m" | "12m" | "all";

export interface DashboardData {
  summary: {
    mrr: number;
    arr: number;
    activeCustomers: number;
    churnRate: number;
    mrrGrowth: number;
    netRevenue: number;
  } | null;
  history: any[];
  recentTransactions: any[];
  loading: boolean;
  error: string | null;
}

export function useDashboardData(projectId: string) {
  const [dateRange, setDateRange] = useState<DateRange>("30d");
  const [data, setData] = useState<DashboardData>({
    summary: null,
    history: [],
    recentTransactions: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    async function fetchData() {
      try {
        setData((prev) => ({ ...prev, loading: true, error: null }));

        // Calculate dates
        const end = new Date();
        let start = new Date();

        switch (dateRange) {
          case "30d":
            start = subDays(end, 30);
            break;
          case "3m":
            start = subMonths(end, 3);
            break;
          case "6m":
            start = subMonths(end, 6);
            break;
          case "12m":
            start = subMonths(end, 12);
            break;
          case "all":
            start = new Date(0); // Beginning of time at the time of big bang
            break;
        }

        const apiUrl =
          process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";

        const [summaryRes, historyRes, transactionsRes] = await Promise.all([
          fetch(`${apiUrl}/api/metrics/${projectId}/summary`),
          fetch(
            `${apiUrl}/api/metrics/${projectId}?startDate=${start.toISOString()}&endDate=${end.toISOString()}`
          ),
          fetch(`${apiUrl}/api/transactions/recent/${projectId}`),
        ]);

        const summaryData = await summaryRes.json();
        const historyData = await historyRes.json();
        const transactionsData = await transactionsRes.json();
        console.log("summaryData", summaryData);
        console.log("historyData", historyData);
        console.log("transactionsData", transactionsData);
        const formattedHistory = historyData.map((item: any) => ({
          date: new Date(item.date).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          }),
          fullDate: item.date,
          mrr: item.mrr || 0,
          netRevenue: item.netRevenue || 0,
          activeCustomers: item.activeCustomers || 0,
          churnRate: item.churnRate || 0,
          newCustomers: item.newCustomers || 0,
          churnedCustomers: item.churnedCustomers || 0,
        }));

        // Calculate aggregates for the selected period
        // for user date start and user date end, calculate the total net revenue
        const totalNetRevenue = formattedHistory.reduce(
          (sum: number, item: any) => sum + item.netRevenue,
          0
        );

        // for user date start and user date end, calculate the average churn rate
        const avgChurnRate =
          formattedHistory.reduce(
            (sum: number, item: any) => sum + item.churnRate,
            0
          ) / formattedHistory.length;

        // Get latest values for snapshots
        // --------------------------------
        // We simply take the latest available history entry.
        // Previously we filtered for mrr > 0, but that prevents showing genuine 0 values.
        const latestWithData =
          formattedHistory.length > 0
            ? formattedHistory[formattedHistory.length - 1]
            : null;

        // We prefer the summary endpoint if it has data.
        // IMPORTANT: We must accept 0 as a valid value (e.g. 0 active customers).
        // The previous check (summaryData.activeCustomers > 0) caused it to fall back to historical data
        // (latestWithData) when the actual current value was 0, leading to incorrect "stale" data being shown.
        const currentMrr = summaryData
          ? summaryData.mrr
          : latestWithData
          ? latestWithData.mrr
          : 0;
        const currentActiveCustomers = summaryData
          ? summaryData.activeCustomers
          : latestWithData
          ? latestWithData.activeCustomers
          : 0;

        setData({
          summary: {
            ...summaryData,
            mrr: currentMrr,
            netRevenue: totalNetRevenue,
            activeCustomers: currentActiveCustomers,
            churnRate: avgChurnRate,
          },
          history: formattedHistory,
          recentTransactions: transactionsData,
          loading: false,
          error: null,
        });
      } catch (err) {
        console.error("Error fetching dashboard data:", err);
        setData((prev) => ({
          ...prev,
          loading: false,
          error: "Failed to load dashboard data",
        }));
      }
    }

    if (projectId) {
      fetchData();
    }
  }, [projectId, dateRange]);

  return {
    data,
    dateRange,
    setDateRange,
  };
}
