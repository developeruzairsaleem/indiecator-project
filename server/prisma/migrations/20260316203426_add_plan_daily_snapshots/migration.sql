-- CreateTable
CREATE TABLE "PlanDailySnapshot" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'usd',
    "mrr" INTEGER NOT NULL DEFAULT 0,
    "arr" INTEGER NOT NULL DEFAULT 0,
    "grossRevenue" INTEGER NOT NULL DEFAULT 0,
    "fees" INTEGER NOT NULL DEFAULT 0,
    "refunds" INTEGER NOT NULL DEFAULT 0,
    "netRevenue" INTEGER NOT NULL DEFAULT 0,
    "newMrr" INTEGER NOT NULL DEFAULT 0,
    "expansionMrr" INTEGER NOT NULL DEFAULT 0,
    "contractionMrr" INTEGER NOT NULL DEFAULT 0,
    "churnedMrr" INTEGER NOT NULL DEFAULT 0,
    "reactivationMrr" INTEGER NOT NULL DEFAULT 0,
    "newMrrNet" INTEGER NOT NULL DEFAULT 0,
    "expansionMrrNet" INTEGER NOT NULL DEFAULT 0,
    "contractionMrrNet" INTEGER NOT NULL DEFAULT 0,
    "churnedMrrNet" INTEGER NOT NULL DEFAULT 0,
    "reactivationMrrNet" INTEGER NOT NULL DEFAULT 0,
    "expansionToMrr" INTEGER NOT NULL DEFAULT 0,
    "expansionFromMrr" INTEGER NOT NULL DEFAULT 0,
    "expansionToSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "expansionFromSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "contractionToMrr" INTEGER NOT NULL DEFAULT 0,
    "contractionFromMrr" INTEGER NOT NULL DEFAULT 0,
    "contractionToSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "contractionFromSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "activeSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "activeCustomers" INTEGER NOT NULL DEFAULT 0,
    "payingSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "trialingSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "atRiskSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "payingCustomers" INTEGER NOT NULL DEFAULT 0,
    "trialingCustomers" INTEGER NOT NULL DEFAULT 0,
    "atRiskCustomers" INTEGER NOT NULL DEFAULT 0,
    "newCustomers" INTEGER NOT NULL DEFAULT 0,
    "newSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "churnedCustomers" INTEGER NOT NULL DEFAULT 0,
    "churnedSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "expansionSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "contractionSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "reactivationSubscriptions" INTEGER NOT NULL DEFAULT 0,
    "churnRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "mrrChurnRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "arpu" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "priceId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,

    CONSTRAINT "PlanDailySnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanDailySnapshot_priceId_currency_date_idx" ON "PlanDailySnapshot"("priceId", "currency", "date");

-- CreateIndex
CREATE INDEX "PlanDailySnapshot_integrationId_date_idx" ON "PlanDailySnapshot"("integrationId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PlanDailySnapshot_date_integrationId_priceId_currency_key" ON "PlanDailySnapshot"("date", "integrationId", "priceId", "currency");

-- AddForeignKey
ALTER TABLE "PlanDailySnapshot" ADD CONSTRAINT "PlanDailySnapshot_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "Price"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanDailySnapshot" ADD CONSTRAINT "PlanDailySnapshot_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;
