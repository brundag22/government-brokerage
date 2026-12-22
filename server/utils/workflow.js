// Shared state machine for GovBridge 7-stage request lifecycle.
export const STAGE_TRANSITIONS = Object.freeze({
  submitted: ['assigned'],
  assigned: ['doc_review', 'action_required'],
  doc_review: ['action_required', 'govt_processing'],
  action_required: ['doc_review'],
  govt_processing: ['govt_processing', 'issued'],
  issued: ['completed'],
  completed: [],
});

export function canTransitionStage(fromStage, toStage) {
  const allowed = STAGE_TRANSITIONS[fromStage];
  if (!allowed) return false;
  return allowed.includes(toStage);
}

export function isRequestLocked(stage) {
  return stage === 'completed';
}

export function isUploadLocked(stage) {
  return stage === 'issued' || stage === 'completed';
}

export function isReviewAllowed(stage) {
  return ['assigned', 'doc_review', 'action_required'].includes(stage);
}

export function isFinalizedEscrow(status) {
  return status === 'released' || status === 'refunded' || status === 'partially_refunded';
}
