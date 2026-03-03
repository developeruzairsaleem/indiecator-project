-- Customer analytics accuracy rewrite foundation

-- 1) Daily snapshot customer-state fields
ALTER TABLE "DailySnapshot"
  ADD COLUMN "payingSubscriptions" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "trialingSubscriptions" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "atRiskSubscriptions" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "payingCustomers" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "trialingCustomers" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "atRiskCustomers" INTEGER NOT NULL DEFAULT 0;

-- 2) Subscription status history timeline
CREATE TABLE "SubscriptionStatusHistory" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "effectiveAt" TIMESTAMP(3) NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'backfill',
  "sourceId" TEXT,
  "dedupeKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubscriptionStatusHistory_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SubscriptionStatusHistory_dedupeKey_key"
  ON "SubscriptionStatusHistory"("dedupeKey");

CREATE INDEX "SubscriptionStatusHistory_integrationId_effectiveAt_idx"
  ON "SubscriptionStatusHistory"("integrationId", "effectiveAt");

CREATE INDEX "SubscriptionStatusHistory_subscriptionId_effectiveAt_idx"
  ON "SubscriptionStatusHistory"("subscriptionId", "effectiveAt");

ALTER TABLE "SubscriptionStatusHistory"
  ADD CONSTRAINT "SubscriptionStatusHistory_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SubscriptionStatusHistory"
  ADD CONSTRAINT "SubscriptionStatusHistory_integrationId_fkey"
  FOREIGN KEY ("integrationId") REFERENCES "Integration"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 3) Keep snapshot lookup fast for timeline recomputes
CREATE INDEX IF NOT EXISTS "DailySnapshot_integrationId_date_idx"
  ON "DailySnapshot"("integrationId", "date");
