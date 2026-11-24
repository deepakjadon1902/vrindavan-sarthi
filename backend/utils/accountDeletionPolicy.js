const ACCOUNT_DELETION_RETENTION_MATRIX = Object.freeze([
  {
    key: 'identity_auth',
    title: 'Account identity and authentication',
    records: ['User profile and credentials', 'EmailOtp', 'OAuthTransaction', 'JWT authentication state'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['delete'],
    note: 'Identity and credential fields are removed from the User document and replaced with a pseudonymous tombstone so historical references remain valid. Protected requests reload the user and reject deletedAt accounts, invalidating existing bearer tokens.',
  },
  {
    key: 'bookings_guest',
    title: 'Bookings, guest details, and inventory history',
    records: ['Booking', 'BookingModification', 'RoomUnitBookingDay', 'RoomUnitBlock'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['anonymize', 'retain', 'not_applicable'],
    note: 'Active stays, pending requests, inventory locks, and unresolved disputes must be resolved first. Approved anonymization preserves booking and inventory facts while removing guest contact details, guest names, signatures, and free-text identifiers.',
  },
  {
    key: 'payments_finance',
    title: 'Payments, refunds, reconciliation, and financial ledger',
    records: ['Booking payment fields', 'Order', 'RefundOperation', 'PaymentReconciliation', 'WebhookEvent', 'FinancialLedgerEntry'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['anonymize', 'retain', 'not_applicable'],
    note: 'Pending payment/refund/reconciliation work blocks deletion. Payment and ledger records are not deleted automatically. If anonymization is approved, account-holder fields on exact owned orders are scrubbed; other financial records require documented manual handling.',
  },
  {
    key: 'partner_properties',
    title: 'Partner ownership, properties, rooms, and channel integrations',
    records: ['Hotel', 'RoomType', 'RoomUnit', 'RatePlan', 'RateCalendar', 'Cab', 'CabFare', 'Tour', 'channel-manager records'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['transfer', 'anonymize', 'retain', 'not_applicable'],
    note: 'Ownership must be transferred and verified through the partner/property workflow before account deletion. This processor never deletes property records.',
  },
  {
    key: 'kyc_documents',
    title: 'KYC documents and uploaded files',
    records: ['User.partnerDocuments', 'private/public Cloudinary assets', 'legacy local KYC files'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['delete', 'not_applicable'],
    note: 'Requires an approved deletion decision and confirmed storage deletion. External/unknown storage references block processing.',
  },
  {
    key: 'notifications',
    title: 'Notification devices and delivery history',
    records: ['NotificationDevice', 'NotificationDelivery', 'PartnerNotification'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['delete', 'retain', 'not_applicable'],
    note: 'Device tokens/subscriptions are revocable. Direct notifications and delivery records are removed when approved; content authored by the account is redacted from shared notifications, while other recipients and their content remain.',
  },
  {
    key: 'support_reviews',
    title: 'Support messages, reviews, and user-authored content',
    records: ['SupportTicket', 'Review'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['anonymize', 'retain', 'not_applicable'],
    note: 'Open support cases block completion. Approved anonymization removes requester contact and free-text content while preserving case status, timestamps, and review ratings.',
  },
  {
    key: 'audit_security',
    title: 'Audit and security events',
    records: ['AuditLog', 'security-event metadata'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['anonymize', 'retain', 'not_applicable'],
    note: 'Audit history is preserved. Direct identity fields and request metadata require an approved redaction/retention decision.',
  },
  {
    key: 'deletion_request_records',
    title: 'Account deletion request and review record',
    records: ['AccountDeletionRequest status, decision evidence, status-token hash, and history'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['retain'],
    note: 'The completed request record remains as a minimized operational/audit record with its direct userId unset. Its owner-approved retention basis and period must be recorded before completion; no duration is assumed by this code.',
  },
  {
    key: 'third_party_processors',
    title: 'Third-party processors and backups',
    records: ['Razorpay', 'Cloudinary', 'email/push providers', 'Google sign-in', 'database/provider backups'],
    defaultDecision: 'owner_approval_required',
    supportedActions: ['provider_deletion', 'retain'],
    note: 'No provider deletion API is configured in this workflow. Record the provider request/result or an approved retention basis; do not infer deletion from local cleanup.',
  },
]);

const CATEGORY_BY_KEY = new Map(ACCOUNT_DELETION_RETENTION_MATRIX.map((category) => [category.key, category]));

const validateApprovedDataHandling = (dataHandling, { requireAll = true } = {}) => {
  const missing = [];
  const invalid = [];
  for (const category of ACCOUNT_DELETION_RETENTION_MATRIX) {
    const decision = dataHandling?.[category.key];
    if (!decision || decision.action === 'unresolved') {
      if (requireAll) missing.push(category.key);
      continue;
    }
    if (!category.supportedActions.includes(decision.action)) {
      invalid.push(category.key);
      continue;
    }
    if (!decision.ownerApprovedBy || !decision.ownerApprovedAt || !String(decision.policyReference || '').trim() || !String(decision.basis || '').trim()) {
      invalid.push(category.key);
      continue;
    }
    if (decision.action === 'retain' && !String(decision.retentionPeriod || '').trim()) invalid.push(category.key);
    if (decision.action === 'provider_deletion' && !String(decision.evidenceReference || '').trim()) invalid.push(category.key);
    if (decision.action === 'transfer' && !decision.transferTargetUserId) invalid.push(category.key);
    if (decision.action === 'not_applicable' && !String(decision.evidenceReference || '').trim()) invalid.push(category.key);
    if (requiresManualHandlingEvidence(category.key, decision.action)
      && (decision.handlingCompleted !== true || !decision.handledBy || !decision.handledAt || !String(decision.handlingEvidenceReference || '').trim())) {
      invalid.push(category.key);
    }
  }
  return { ok: missing.length === 0 && invalid.length === 0, missing, invalid };
};

const requiresManualHandlingEvidence = (categoryKey, action) => {
  if (categoryKey === 'identity_auth') return action !== 'delete';
  if (categoryKey === 'kyc_documents') return action !== 'delete';
  if (categoryKey === 'notifications') return action !== 'delete';
  if (categoryKey === 'bookings_guest' || categoryKey === 'support_reviews') return action === 'retain';
  if (categoryKey === 'partner_properties') return ['transfer', 'anonymize', 'retain'].includes(action);
  if (categoryKey === 'third_party_processors') return true;
  return !['not_applicable'].includes(action);
};

module.exports = {
  ACCOUNT_DELETION_RETENTION_MATRIX,
  CATEGORY_BY_KEY,
  requiresManualHandlingEvidence,
  validateApprovedDataHandling,
};
