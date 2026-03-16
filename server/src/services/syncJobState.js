const JOB_STATUS_MAP = {
  pending: 'pending',
  running: 'running',
  completed: 'completed',
  failed: 'failed',
  success: 'completed',
  in_progress: 'running',
};

const BACKFILL_STEPS = [
  { key: 'products', label: 'Products', summaryKey: 'products', unit: 'synced' },
  { key: 'prices', label: 'Prices', summaryKey: 'prices', unit: 'synced' },
  { key: 'customers', label: 'Customers', summaryKey: 'customers', unit: 'synced' },
  { key: 'subscriptions', label: 'Subscriptions', summaryKey: 'subscriptions', unit: 'synced' },
  { key: 'invoices', label: 'Invoices', summaryKey: 'invoices', unit: 'synced' },
  { key: 'invoice_movements', label: 'Invoice Movements', summaryKey: 'invoiceMovements', unit: 'created' },
  { key: 'churn_completion', label: 'Churn Completion', summaryKey: 'churnMovements', unit: 'created' },
  { key: 'charges', label: 'Charges', summaryKey: 'charges', unit: 'synced' },
  { key: 'snapshots', label: 'Snapshot Days', summaryKey: 'snapshots', unit: 'rebuilt' },
];

function getStepDefinitions(jobType = 'backfill') {
  if (jobType === 'daily') {
    return [
      BACKFILL_STEPS[4],
      BACKFILL_STEPS[5],
      BACKFILL_STEPS[7],
      BACKFILL_STEPS[3],
      BACKFILL_STEPS[6],
      BACKFILL_STEPS[8],
    ].map((step, index) => ({ ...step, order: index + 1 }));
  }

  return BACKFILL_STEPS.map((step, index) => ({ ...step, order: index + 1 }));
}

function createSummary(stepDefinitions) {
  return stepDefinitions.reduce((acc, step) => {
    acc[step.summaryKey] = 0;
    return acc;
  }, {});
}

function createInitialProgress(jobType = 'backfill') {
  const steps = getStepDefinitions(jobType).map((step) => ({
    key: step.key,
    label: step.label,
    order: step.order,
    unit: step.unit,
    status: 'pending',
    count: 0,
    startedAt: null,
    endedAt: null,
    error: null,
  }));

  return {
    totalSteps: steps.length,
    steps,
    summary: createSummary(getStepDefinitions(jobType)),
  };
}

function mapJobStatus(status) {
  return JOB_STATUS_MAP[status] || 'pending';
}

function coerceProgress(jobType, progressJson) {
  if (!progressJson || typeof progressJson !== 'object') {
    return createInitialProgress(jobType);
  }

  const initial = createInitialProgress(jobType);
  return {
    totalSteps: progressJson.totalSteps || initial.totalSteps,
    steps: Array.isArray(progressJson.steps) ? progressJson.steps : initial.steps,
    summary:
      progressJson.summary && typeof progressJson.summary === 'object'
        ? progressJson.summary
        : initial.summary,
  };
}

function buildSyncStatusPayload(integration, syncJob) {
  const jobType = syncJob?.type || 'backfill';
  const progress = coerceProgress(jobType, syncJob?.progressJson);
  const resultSummary =
    syncJob?.resultJson && typeof syncJob.resultJson === 'object'
      ? syncJob.resultJson.summary || null
      : null;

  const currentStep =
    progress.steps.find((step) => step.key === syncJob?.currentStepKey) ||
    progress.steps.find((step) => step.status === 'running') ||
    null;

  const fallbackStatus = integration?.lastSyncStatus || 'pending';
  const status = syncJob
    ? mapJobStatus(syncJob.status)
    : mapJobStatus(fallbackStatus);

  return {
    status,
    jobType,
    currentStep: currentStep
      ? {
          key: currentStep.key,
          label: currentStep.label,
          order: currentStep.order,
          count: currentStep.count || 0,
          unit: currentStep.unit || null,
        }
      : null,
    steps: progress.steps,
    summary: resultSummary || progress.summary,
    startedAt: syncJob?.startedAt || null,
    updatedAt: syncJob?.updatedAt || syncJob?.createdAt || null,
    lastHeartbeatAt: syncJob?.lastHeartbeatAt || null,
    lastSyncAt: integration?.lastSyncAt || null,
    error: syncJob?.error || null,
  };
}

module.exports = {
  BACKFILL_STEPS,
  createInitialProgress,
  getStepDefinitions,
  buildSyncStatusPayload,
};
