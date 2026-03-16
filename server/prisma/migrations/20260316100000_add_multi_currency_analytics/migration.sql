-- DropIndex
DROP INDEX "DailySnapshot_date_integrationId_key";

-- AlterTable
ALTER TABLE "Charge" ADD COLUMN     "settlementCurrency" TEXT,
ADD COLUMN     "settlementExchangeRate" DOUBLE PRECISION,
ADD COLUMN     "settlementFee" INTEGER,
ADD COLUMN     "settlementGrossAmount" INTEGER,
ADD COLUMN     "settlementNetAmount" INTEGER;

-- AlterTable
ALTER TABLE "DailySnapshot" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'usd';

-- AlterTable
ALTER TABLE "InvoiceLineItem" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'usd';

-- AlterTable
ALTER TABLE "MrrMovement" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'usd';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "reportingCurrency" TEXT NOT NULL DEFAULT 'USD';

-- CreateTable
CREATE TABLE "FxRateDaily" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "quoteCurrency" TEXT NOT NULL,
    "rate" DECIMAL(20,10) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'ECB_EXR',
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FxRateDaily_pkey" PRIMARY KEY ("id")
);

-- Backfill user reporting currency from an existing project preference when available.
UPDATE "User" u
SET "reportingCurrency" = COALESCE(
  (
    SELECT UPPER(p."homeCurrency")
    FROM "Project" p
    WHERE p."userId" = u.id
      AND p."homeCurrency" IS NOT NULL
    ORDER BY p."createdAt" ASC
    LIMIT 1
  ),
  'USD'
);

-- Backfill line-item currency from the parent invoice currency.
UPDATE "InvoiceLineItem" li
SET "currency" = LOWER(COALESCE(i.currency, 'usd'))
FROM "Invoice" i
WHERE li."invoiceId" = i.id;

-- Backfill existing movements from invoice/subscription native currency.
UPDATE "MrrMovement" m
SET "currency" = LOWER(
  COALESCE(
    (
      SELECT i.currency
      FROM "Invoice" i
      WHERE i."integrationId" = m."integrationId"
        AND i."platformId" = m."sourcePlatformId"
      LIMIT 1
    ),
    s.currency,
    'usd'
  )
)
FROM "Subscription" s
WHERE m."subscriptionId" = s.id;

-- Existing snapshots are restated after this migration, but seed them with the
-- project currency so the unique key remains stable until the rebuild runs.
UPDATE "DailySnapshot" ds
SET "currency" = LOWER(COALESCE(p."homeCurrency", 'usd'))
FROM "Integration" i
INNER JOIN "Project" p ON p.id = i."projectId"
WHERE ds."integrationId" = i.id;

-- Default settlement amounts to presentment when Stripe did not provide a
-- separate balance-transaction currency.
UPDATE "Charge"
SET
  "settlementCurrency" = COALESCE("settlementCurrency", currency),
  "settlementGrossAmount" = COALESCE("settlementGrossAmount", "grossAmount"),
  "settlementFee" = COALESCE("settlementFee", fee),
  "settlementNetAmount" = COALESCE("settlementNetAmount", "netAmount");

-- CreateIndex
CREATE INDEX "FxRateDaily_quoteCurrency_date_idx" ON "FxRateDaily"("quoteCurrency", "date");

-- CreateIndex
CREATE UNIQUE INDEX "FxRateDaily_date_quoteCurrency_source_key" ON "FxRateDaily"("date", "quoteCurrency", "source");

-- CreateIndex
CREATE INDEX "DailySnapshot_integrationId_currency_date_idx" ON "DailySnapshot"("integrationId", "currency", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailySnapshot_date_integrationId_currency_key" ON "DailySnapshot"("date", "integrationId", "currency");

-- CreateIndex
CREATE INDEX "MrrMovement_integrationId_currency_date_idx" ON "MrrMovement"("integrationId", "currency", "date");
