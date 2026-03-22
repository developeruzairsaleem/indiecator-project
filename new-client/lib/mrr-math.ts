import type { DailySnapshot } from '@/lib/api'

export function getStartingMrrForSnapshot(snapshot?: DailySnapshot | null): number {
  if (!snapshot) {
    return 0
  }

  return Math.max(
    0,
    (snapshot.mrr || 0) -
      (snapshot.newMrr || 0) -
      (snapshot.expansionMrr || 0) -
      (snapshot.reactivationMrr || 0) +
      (snapshot.billingSuspendedMrr || 0) -
      (snapshot.billingResumedMrr || 0) +
      (snapshot.contractionMrr || 0) +
      (snapshot.churnedMrr || 0) -
      (snapshot.fxAdjustmentMrr || 0)
  )
}

interface NetGrowth {
  delta: number
  percent: number | null
  isNewFromZero: boolean
}

export function getNetGrowth(startingValue: number, endingValue: number): NetGrowth {
  const delta = endingValue - startingValue

  if (startingValue <= 0) {
    return {
      delta,
      percent: endingValue === 0 ? 0 : null,
      isNewFromZero: endingValue > 0,
    }
  }

  return {
    delta,
    percent: (delta / startingValue) * 100,
    isNewFromZero: false,
  }
}
