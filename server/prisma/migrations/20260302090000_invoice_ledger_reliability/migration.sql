-- Invoice-ledger reliability foundation

-- 1) Extend MrrMovement with provenance + deterministic idempotency
ALTER TABLE "MrrMovement"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'invoice',
  ADD COLUMN "sourcePlatformId" TEXT,
  ADD COLUMN "dedupeKey" TEXT,
  ADD COLUMN "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "MrrMovement_dedupeKey_key" ON "MrrMovement"("dedupeKey");
CREATE INDEX "MrrMovement_integrationId_date_idx" ON "MrrMovement"("integrationId", "date");
CREATE INDEX "MrrMovement_subscriptionId_date_idx" ON "MrrMovement"("subscriptionId", "date");
CREATE INDEX "MrrMovement_source_sourcePlatformId_idx" ON "MrrMovement"("source", "sourcePlatformId");

-- 2) Persist Stripe invoice created timestamp for reliable cursors
ALTER TABLE "Invoice"
  ADD COLUMN "platformCreatedAt" TIMESTAMP(3);

-- 3) Track line-item periods for movement effective-date selection
ALTER TABLE "InvoiceLineItem"
  ADD COLUMN "periodStart" TIMESTAMP(3),
  ADD COLUMN "periodEnd" TIMESTAMP(3);

-- 4) Sync cursors per integration (cursor + overlap model)
CREATE TABLE "SyncCursor" (
  "id" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "lastInvoiceCreatedAt" TIMESTAMP(3),
  "lastChargeCreatedAt" TIMESTAMP(3),
  "lastRunAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SyncCursor_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SyncCursor_integrationId_key" ON "SyncCursor"("integrationId");

ALTER TABLE "SyncCursor"
  ADD CONSTRAINT "SyncCursor_integrationId_fkey"
  FOREIGN KEY ("integrationId") REFERENCES "Integration"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 5) Durable webhook idempotency receipts
CREATE TABLE "WebhookReceipt" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'stripe',
  "accountId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'processing',
  "error" TEXT,
  "integrationId" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WebhookReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WebhookReceipt_eventId_key" ON "WebhookReceipt"("eventId");
CREATE INDEX "WebhookReceipt_provider_accountId_idx" ON "WebhookReceipt"("provider", "accountId");
CREATE INDEX "WebhookReceipt_status_receivedAt_idx" ON "WebhookReceipt"("status", "receivedAt");

ALTER TABLE "WebhookReceipt"
  ADD CONSTRAINT "WebhookReceipt_integrationId_fkey"
  FOREIGN KEY ("integrationId") REFERENCES "Integration"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 6) Durable pending churn reason storage (replaces in-memory map)
CREATE TABLE "PendingChurnReason" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "integrationId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PendingChurnReason_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PendingChurnReason_subscriptionId_key" ON "PendingChurnReason"("subscriptionId");
CREATE INDEX "PendingChurnReason_integrationId_expiresAt_idx" ON "PendingChurnReason"("integrationId", "expiresAt");

ALTER TABLE "PendingChurnReason"
  ADD CONSTRAINT "PendingChurnReason_subscriptionId_fkey"
  FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PendingChurnReason"
  ADD CONSTRAINT "PendingChurnReason_integrationId_fkey"
  FOREIGN KEY ("integrationId") REFERENCES "Integration"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
