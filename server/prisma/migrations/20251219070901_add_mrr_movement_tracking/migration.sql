-- AlterTable
ALTER TABLE "DailySnapshot" ADD COLUMN     "churnedMrrNet" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "contractionMrrNet" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "expansionMrrNet" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "newMrrNet" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reactivationMrrNet" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MrrMovement" ADD COLUMN     "chargeId" TEXT,
ADD COLUMN     "churnReason" TEXT,
ADD COLUMN     "estimatedFee" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "estimatedFeeRate" DOUBLE PRECISION NOT NULL DEFAULT 0.029,
ADD COLUMN     "netAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "priceId" TEXT;

-- AddForeignKey
ALTER TABLE "MrrMovement" ADD CONSTRAINT "MrrMovement_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MrrMovement" ADD CONSTRAINT "MrrMovement_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "Price"("id") ON DELETE SET NULL ON UPDATE CASCADE;
