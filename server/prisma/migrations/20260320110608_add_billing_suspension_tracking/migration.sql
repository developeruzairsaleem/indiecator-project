-- AlterTable
ALTER TABLE "DailySnapshot" ADD COLUMN     "billingResumedMrr" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billingResumedMrrNet" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billingSuspendedMrr" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billingSuspendedMrrNet" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PlanDailySnapshot" ADD COLUMN     "billingResumedMrr" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billingResumedMrrNet" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billingSuspendedMrr" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "billingSuspendedMrrNet" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "collectionMethod" TEXT,
ADD COLUMN     "pauseCollectionBehavior" TEXT,
ADD COLUMN     "pauseCollectionResumesAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "SubscriptionStatusHistory" ADD COLUMN     "pauseCollectionBehavior" TEXT,
ADD COLUMN     "pauseCollectionResumesAt" TIMESTAMP(3);
