const { PrismaClient } = require("@prisma/client");

const RETRYABLE_PRISMA_ERROR_CODES = new Set(["P1001", "P1017", "P2024"]);
const RETRYABLE_ACTIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "aggregate",
  "groupBy",
  "queryRaw",
  "executeRaw",
  "upsert",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
]);

function isRetryablePrismaError(error) {
  if (!error) return false;
  if (RETRYABLE_PRISMA_ERROR_CODES.has(error.code)) return true;

  const message = String(error.message || "");
  return (
    message.includes("Server has closed the connection") ||
    message.includes("Timed out fetching a new connection from the connection pool")
  );
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const prisma = new PrismaClient();

prisma.$use(async (params, next) => {
  const maxAttempts = Number(process.env.PRISMA_RETRY_MAX_ATTEMPTS || 6);
  const baseDelayMs = Number(process.env.PRISMA_RETRY_BASE_DELAY_MS || 500);
  const canRetry = RETRYABLE_ACTIONS.has(params.action);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await next(params);
    } catch (error) {
      const shouldRetry =
        canRetry && isRetryablePrismaError(error) && attempt < maxAttempts;

      if (!shouldRetry) {
        throw error;
      }

      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      console.warn(
        `[Prisma] Transient error on ${params.model || "raw"}.${params.action} (${error.code || "unknown"}), retry ${attempt}/${maxAttempts} in ${delayMs}ms`
      );
      await wait(delayMs);
    }
  }
});

module.exports = prisma;
