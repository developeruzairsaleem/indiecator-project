-- Ensure only one NEW movement per subscription
-- This prevents race conditions where two simultaneous requests could create duplicate NEW movements
CREATE UNIQUE INDEX "MrrMovement_subscriptionId_type_NEW_unique"
ON "MrrMovement"("subscriptionId", "type")
WHERE type = 'NEW';
