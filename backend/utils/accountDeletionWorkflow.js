const crypto = require('crypto');
const { validateApprovedDataHandling } = require('./accountDeletionPolicy');

const REQUIRED_CLEANUP_CHECKS = Object.freeze([
  'profile',
  'bookingsAndGuestDetails',
  'paymentsAndRefunds',
  'financialRecords',
  'notificationsAndDevices',
  'supportRecords',
  'propertiesAndActiveBookings',
  'partnerDocumentsAndUploads',
  'auditRecords',
]);

const ALLOWED_TRANSITIONS = Object.freeze({
  requested: ['in_review', 'action_required', 'blocked_pending_policy', 'rejected'],
  in_review: ['action_required', 'blocked_pending_policy', 'processing', 'rejected'],
  action_required: ['in_review', 'blocked_pending_policy'],
  blocked_pending_policy: ['in_review', 'action_required'],
  processing: ['action_required', 'blocked_pending_policy', 'ready_for_deletion'],
  ready_for_deletion: ['processing'],
  completed: [],
  rejected: [],
});

const createStatusToken = () => crypto.randomBytes(32).toString('base64url');
const hashStatusToken = (token) => crypto.createHash('sha256').update(String(token || '')).digest('hex');
const STATUS_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const getStatusTokenExpiry = (now = Date.now()) => new Date(now + STATUS_TOKEN_TTL_MS);

const validateDeletionTransition = (currentStatus, nextStatus, evidence = {}) => {
  if (!ALLOWED_TRANSITIONS[currentStatus]?.includes(nextStatus)) {
    return { ok: false, error: 'INVALID_STATUS_TRANSITION' };
  }
  if (nextStatus === 'ready_for_deletion') {
    const checks = evidence.cleanupChecklist || {};
    if (!REQUIRED_CLEANUP_CHECKS.every((key) => checks[key] === true)) {
      return { ok: false, error: 'CLEANUP_CHECKLIST_INCOMPLETE' };
    }
    if (!String(evidence.retainedDataDisposition || '').trim()) {
      return { ok: false, error: 'RETENTION_DISPOSITION_REQUIRED' };
    }
    const plan = validateApprovedDataHandling(evidence.dataHandling, { requireAll: true });
    if (!plan.ok) return { ok: false, error: plan.missing.length ? 'DATA_HANDLING_APPROVALS_INCOMPLETE' : 'DATA_HANDLING_APPROVALS_INVALID' };
    const retainedCategories = Object.values(evidence.dataHandling || {}).filter((entry) => entry?.action === 'retain');
    if (retainedCategories.some((entry) => !String(entry.retentionPeriod || '').trim())) {
      return { ok: false, error: 'RETENTION_PERIOD_REQUIRES_APPROVAL' };
    }
  }
  return { ok: true };
};

module.exports = {
  ALLOWED_TRANSITIONS,
  REQUIRED_CLEANUP_CHECKS,
  createStatusToken,
  getStatusTokenExpiry,
  hashStatusToken,
  validateDeletionTransition,
};
