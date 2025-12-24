/*
  Warnings:

  - You are about to drop the column `priceId` on the `MrrMovement` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE "MrrMovement" DROP CONSTRAINT "MrrMovement_priceId_fkey";

-- AlterTable
ALTER TABLE "MrrMovement" DROP COLUMN "priceId",
ADD COLUMN     "newPriceId" TEXT,
ADD COLUMN     "previousPriceId" TEXT;

-- AddForeignKey
ALTER TABLE "MrrMovement" ADD CONSTRAINT "MrrMovement_previousPriceId_fkey" FOREIGN KEY ("previousPriceId") REFERENCES "Price"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MrrMovement" ADD CONSTRAINT "MrrMovement_newPriceId_fkey" FOREIGN KEY ("newPriceId") REFERENCES "Price"("id") ON DELETE SET NULL ON UPDATE CASCADE;
