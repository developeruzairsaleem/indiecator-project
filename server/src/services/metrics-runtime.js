"use strict";

const prisma = require("../lib/prisma");
const { subDays } = require("date-fns");

const RETRYABLE_PRISMA_ERROR_CODES = new Set(["P1001", "P1017", "P2024"]);

function isRetryablePrismaError(error) {
  if (!error) return false;
  if (RETRYABLE_PRISMA_ERROR_CODES.has(error.code)) return true;

  const message = String(error.message || "");
  return (
    message.includes("MaxClientsInSessionMode") ||
    message.includes("max clients reached") ||
    message.includes("Server has closed the connection") ||
    message.includes("Timed out fetching a new connection from the connection pool")
  );
}

async function runWithTransientRetry(taskName, task, options = {}) {
  const maxAttempts = options.maxAttempts || 5;
  const baseDelayMs = options.baseDelayMs || 500;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      const shouldRetry = isRetryablePrismaError(error) && attempt < maxAttempts;

      if (!shouldRetry) {
        throw error;
      }

      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      console.warn(
        `[Metrics] ${taskName} transient DB error (attempt ${attempt}/${maxAttempts}): ${error.code || error.message}. Retrying in ${delayMs}ms...`
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function getUtcStartOfDay(date) {
  const day = new Date(date);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

function getUtcEndOfDay(date) {
  const day = new Date(date);
  day.setUTCHours(23, 59, 59, 999);
  return day;
}

async function resolveHistoryStartDate(integrationId, options = {}) {
  const { startDate = null, daysBack = null } = options;

  if (startDate) {
    return getUtcStartOfDay(startDate);
  }

  if (typeof daysBack === "number") {
    return getUtcStartOfDay(subDays(new Date(), daysBack));
  }

  const [movement, invoice, charge, statusHistory, subscription] = await Promise.all([
    prisma.mrrMovement.aggregate({
      where: { integrationId },
      _min: { date: true },
    }),
    prisma.invoice.aggregate({
      where: { integrationId },
      _min: {
        periodStart: true,
        paidAt: true,
        platformCreatedAt: true,
        invoiceDate: true,
        createdAt: true,
      },
    }),
    prisma.charge.aggregate({
      where: { integrationId },
      _min: { chargeDate: true },
    }),
    prisma.subscriptionStatusHistory.aggregate({
      where: { integrationId },
      _min: { effectiveAt: true },
    }),
    prisma.subscription.aggregate({
      where: { integrationId },
      _min: {
        trialStart: true,
        startedAt: true,
        currentPeriodStart: true,
        createdAt: true,
      },
    }),
  ]);

  const candidates = [
    movement?._min?.date || null,
    invoice?._min?.periodStart || null,
    invoice?._min?.paidAt || null,
    invoice?._min?.platformCreatedAt || null,
    invoice?._min?.invoiceDate || null,
    invoice?._min?.createdAt || null,
    charge?._min?.chargeDate || null,
    statusHistory?._min?.effectiveAt || null,
    subscription?._min?.trialStart || null,
    subscription?._min?.startedAt || null,
    subscription?._min?.currentPeriodStart || null,
    subscription?._min?.createdAt || null,
  ].filter(Boolean);

  if (candidates.length === 0) {
    return getUtcStartOfDay(new Date());
  }

  let earliest = candidates[0];
  for (const candidate of candidates) {
    if (candidate < earliest) earliest = candidate;
  }

  return getUtcStartOfDay(earliest);
}

module.exports = {
  runWithTransientRetry,
  getUtcStartOfDay,
  getUtcEndOfDay,
  resolveHistoryStartDate,
};
