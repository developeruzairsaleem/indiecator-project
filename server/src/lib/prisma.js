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
    message.includes("MaxClientsInSessionMode") ||
    message.includes("max clients reached") ||
    message.includes("Server has closed the connection") ||
    message.includes("Timed out fetching a new connection from the connection pool")
  );
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldTuneSupabasePooler(url) {
  if (!url) return false;

  try {
    const parsed = new URL(url);
    return parsed.hostname.includes(".pooler.supabase.com");
  } catch {
    return false;
  }
}

function buildRuntimeDatabaseUrl() {
  const rawUrl = process.env.DATABASE_URL;
  if (!rawUrl || !shouldTuneSupabasePooler(rawUrl)) {
    return rawUrl;
  }

  const parsed = new URL(rawUrl);

  if (!parsed.searchParams.has("connection_limit")) {
    parsed.searchParams.set(
      "connection_limit",
      process.env.PRISMA_CONNECTION_LIMIT || "3"
    );
  }

  if (!parsed.searchParams.has("connect_timeout")) {
    parsed.searchParams.set(
      "connect_timeout",
      process.env.PRISMA_CONNECT_TIMEOUT || "30"
    );
  }

  return parsed.toString();
}

const runtimeDatabaseUrl = buildRuntimeDatabaseUrl();

const prisma = runtimeDatabaseUrl
  ? new PrismaClient({
      datasources: {
        db: {
          url: runtimeDatabaseUrl,
        },
      },
    })
  : new PrismaClient();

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
