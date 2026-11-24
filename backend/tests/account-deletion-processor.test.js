const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { assessAccountDeletion, processAccountDeletion } = require('../utils/accountDeletionProcessor');

const deepClone = (value) => value === undefined ? undefined : structuredClone(value);
const getPath = (object, path) => String(path).split('.').reduce((value, part) => {
  if (Array.isArray(value)) return value.flatMap((entry) => entry == null ? [] : [entry[part]]);
  return value == null ? undefined : value[part];
}, object);

const scalarEqual = (left, right) => String(left ?? '') === String(right ?? '');
const matchesValue = (actual, expected) => {
  if (expected && typeof expected === 'object' && !Array.isArray(expected) && !(expected instanceof Date)) {
    return Object.entries(expected).every(([operator, value]) => {
      if (operator === '$in') return (Array.isArray(actual) ? actual : [actual]).some((item) => value.some((candidate) => scalarEqual(item, candidate)));
      if (operator === '$ne') return !scalarEqual(actual, value);
      if (operator === '$exists') return Boolean(actual !== undefined) === Boolean(value);
      if (operator === '$type') return value === 'string' ? typeof actual === 'string' : actual != null;
      if (operator === '$lte') return actual != null && new Date(actual).getTime() <= new Date(value).getTime();
      if (operator === '$lt') return actual != null && new Date(actual).getTime() < new Date(value).getTime();
      if (operator === '$gte') return actual != null && new Date(actual).getTime() >= new Date(value).getTime();
      if (operator === '$gt') return actual != null && new Date(actual).getTime() > new Date(value).getTime();
      return false;
    });
  }
  return Array.isArray(actual) ? actual.some((item) => scalarEqual(item, expected)) : scalarEqual(actual, expected);
};

const matches = (document, filter = {}) => Object.entries(filter).every(([key, expected]) => {
  if (key === '$or') return expected.some((clause) => matches(document, clause));
  if (key === '$and') return expected.every((clause) => matches(document, clause));
  return matchesValue(getPath(document, key), expected);
});

const setPath = (object, path, value, arrayFilters = []) => {
  const parts = String(path).split('.');
  const walk = (current, index) => {
    if (index === parts.length) return;
    const part = parts[index];
    if (part === '$[]') {
      for (const entry of Array.isArray(current) ? current : []) walk(entry, index + 1);
      return;
    }
    const arrayFilterName = part.match(/^\$\[([^\]]+)\]$/)?.[1];
    if (arrayFilterName) {
      const array = Array.isArray(current) ? current : current[parts[index - 1]];
      const filter = arrayFilters.find((item) => Object.keys(item).some((key) => key.startsWith(`${arrayFilterName}.`)));
      const [filterKey, filterValue] = Object.entries(filter || {})[0] || [];
      const memberPath = filterKey?.slice(arrayFilterName.length + 1);
      for (const entry of Array.isArray(array) ? array : []) {
        if (!memberPath || matchesValue(getPath(entry, memberPath), filterValue)) walk(entry, index + 1);
      }
      return;
    }
    if (index === parts.length - 1) current[part] = deepClone(value);
    else {
      current[part] ??= {};
      walk(current[part], index + 1);
    }
  };
  walk(object, 0);
};

const unsetPath = (object, path) => {
  const parts = String(path).split('.');
  const key = parts.pop();
  const parent = parts.reduce((value, part) => value?.[part], object);
  if (parent && key) delete parent[key];
};

const applyUpdate = (document, update, options = {}) => {
  for (const [path, value] of Object.entries(update.$set || {})) setPath(document, path, value, options.arrayFilters);
  for (const path of Object.keys(update.$unset || {})) unsetPath(document, path);
  for (const [path, amount] of Object.entries(update.$inc || {})) setPath(document, path, Number(getPath(document, path) || 0) + amount);
  for (const [path, value] of Object.entries(update.$push || {})) {
    const current = getPath(document, path);
    setPath(document, path, [...(Array.isArray(current) ? current : []), deepClone(value)]);
  }
};

class FakeQuery {
  constructor(resolve) { this.resolve = resolve; }
  select() { return this; }
  lean() { return this; }
  session() { return this; }
  then(resolve, reject) { return Promise.resolve().then(this.resolve).then(resolve, reject); }
}

class FakeModel {
  constructor(docs = []) { this.docs = docs; this.calls = []; }
  find(filter) { return new FakeQuery(() => this.docs.filter((doc) => matches(doc, filter)).map((doc) => ({ _id: doc._id }))); }
  findOne(filter) { return new FakeQuery(() => this.docs.find((doc) => matches(doc, filter)) || null); }
  findById(id) { return this.findOne({ _id: id }); }
  countDocuments(filter) { return Promise.resolve(this.docs.filter((doc) => matches(doc, filter)).length); }
  async updateOne(filter, update, options = {}) {
    const doc = this.docs.find((item) => matches(item, filter));
    this.calls.push({ type: 'updateOne', filter: deepClone(filter), update: deepClone(update) });
    if (!doc) return { matchedCount: 0, modifiedCount: 0 };
    applyUpdate(doc, update, options);
    return { matchedCount: 1, modifiedCount: 1 };
  }
  async updateMany(filter, update, options = {}) {
    this.calls.push({ type: 'updateMany', filter: deepClone(filter), update: deepClone(update) });
    const docs = this.docs.filter((item) => matches(item, filter));
    docs.forEach((doc) => applyUpdate(doc, update, options));
    return { matchedCount: docs.length, modifiedCount: docs.length };
  }
  async deleteMany(filter) {
    this.calls.push({ type: 'deleteMany', filter: deepClone(filter) });
    const before = this.docs.length;
    this.docs = this.docs.filter((doc) => !matches(doc, filter));
    return { deletedCount: before - this.docs.length };
  }
  async findOneAndUpdate(filter, update, options = {}) {
    const doc = this.docs.find((item) => matches(item, filter));
    this.calls.push({ type: 'findOneAndUpdate', filter: deepClone(filter), update: deepClone(update) });
    if (!doc) return null;
    applyUpdate(doc, update, options);
    return doc;
  }
}

const MODEL_NAMES = [
  'User', 'AccountDeletionRequest', 'Booking', 'BookingModification', 'RoomUnitBookingDay', 'RoomUnitBlock',
  'Order', 'RefundOperation', 'PaymentReconciliation', 'WebhookEvent', 'FinancialLedgerEntry', 'Hotel',
  'RoomType', 'RoomUnit', 'RatePlan', 'RateCalendar', 'Cab', 'CabFare', 'Tour', 'ChannelConnection',
  'ChannelMapping', 'ChannelSyncOperation', 'ChannelInboundEvent', 'ChannelReconciliation', 'ExternalReservation',
  'NotificationDevice', 'NotificationDelivery', 'PartnerNotification', 'SupportTicket', 'Review', 'AuditLog',
  'EmailOtp', 'OAuthTransaction',
];

const makeDecision = (action, { manual = false } = {}) => ({
  action,
  basis: 'Approved synthetic test policy decision',
  policyReference: 'TEST-ACCOUNT-DELETION-POLICY',
  evidenceReference: 'TEST-EVIDENCE',
  retentionPeriod: action === 'retain' ? 'Owner-approved test-only disposition' : '',
  transferTargetUserId: action === 'transfer' ? 'replacement-partner' : undefined,
  ownerApprovedBy: 'dpo-test-user',
  ownerApprovedAt: new Date('2026-01-01T00:00:00.000Z'),
  handlingCompleted: manual,
  handlingEvidenceReference: manual ? 'TEST-MANUAL-HANDLING' : '',
  handledBy: manual ? 'dpo-test-user' : undefined,
  handledAt: manual ? new Date('2026-01-01T00:00:00.000Z') : undefined,
});

const makeHandling = (overrides = {}) => ({
  identity_auth: makeDecision('delete'),
  bookings_guest: makeDecision('not_applicable'),
  payments_finance: makeDecision('not_applicable'),
  partner_properties: makeDecision('not_applicable'),
  kyc_documents: makeDecision('not_applicable', { manual: true }),
  notifications: makeDecision('not_applicable', { manual: true }),
  support_reviews: makeDecision('not_applicable'),
  audit_security: makeDecision('not_applicable'),
  deletion_request_records: makeDecision('retain', { manual: true }),
  third_party_processors: makeDecision('provider_deletion', { manual: true }),
  ...overrides,
});

const makeHandlingFor = ({ docs = {}, user = {} } = {}) => {
  const hasAny = (...names) => names.some((name) => (docs[name] || []).length > 0);
  const hasUserRows = (name, fields) => (docs[name] || []).some((row) => fields.some((field) => scalarEqual(getPath(row, field), 'user-1')));
  const kycCount = (user.partnerDocuments || []).length;
  return makeHandling({
    bookings_guest: hasUserRows('Booking', ['userId', 'partnerId']) ? makeDecision('anonymize') : makeDecision('not_applicable'),
    payments_finance: hasAny('Order', 'RefundOperation', 'PaymentReconciliation', 'WebhookEvent', 'FinancialLedgerEntry')
      ? makeDecision('anonymize', { manual: true }) : makeDecision('not_applicable'),
    kyc_documents: kycCount ? makeDecision('delete') : makeDecision('not_applicable', { manual: true }),
    notifications: hasAny('NotificationDevice', 'NotificationDelivery', 'PartnerNotification')
      ? makeDecision('delete') : makeDecision('not_applicable', { manual: true }),
    support_reviews: hasUserRows('SupportTicket', ['userId']) || hasUserRows('Review', ['userId'])
      ? makeDecision('anonymize') : makeDecision('not_applicable'),
    audit_security: hasUserRows('AuditLog', ['actorId', 'partnerId'])
      ? makeDecision('anonymize', { manual: true }) : makeDecision('not_applicable'),
  });
};

const makeWorld = ({ user = {}, request = {}, docs = {} } = {}) => {
  const userRecord = { _id: 'user-1', name: 'Synthetic Customer', email: 'synthetic@example.invalid', role: 'user', adminRole: 'finance_admin', ...user };
  const requestRecord = {
    _id: 'request-doc-1', requestId: 'deletion-test-1', userId: userRecord._id,
    status: 'ready_for_deletion', roleAtRequest: userRecord.role,
    cleanupChecklist: {
      profile: true, bookingsAndGuestDetails: true, paymentsAndRefunds: true, financialRecords: true,
      notificationsAndDevices: true, supportRecords: true, propertiesAndActiveBookings: true,
      partnerDocumentsAndUploads: true, auditRecords: true,
    },
    retainedDataDisposition: 'All categories reviewed under test policy',
    dataHandling: makeHandlingFor({ docs, user: userRecord }), history: [], processingState: { attempts: 0 },
    ...request,
  };
  const models = Object.fromEntries(MODEL_NAMES.map((name) => [name, new FakeModel(docs[name] || [])]));
  models.User = new FakeModel([userRecord]);
  models.AccountDeletionRequest = new FakeModel([requestRecord]);
  const sessionFactory = async () => ({
    async withTransaction(callback) {
      const snapshot = Object.fromEntries(MODEL_NAMES.map((name) => [name, deepClone(models[name].docs)]));
      try {
        await callback();
        if (sessionFactory.failCommit) throw new Error('synthetic commit failure');
      } catch (error) {
        MODEL_NAMES.forEach((name) => { models[name].docs = snapshot[name]; });
        throw error;
      }
    },
    async endSession() {},
  });
  sessionFactory.failCommit = false;
  return { models, userRecord, requestRecord, sessionFactory };
};

test('approved customer deletion anonymizes exact linked records and preserves unrelated/financial history', async () => {
  const customerId = 'user-1';
  const bookingId = 'booking-customer-1';
  const world = makeWorld({ docs: {
    Booking: [
      { _id: bookingId, userId: customerId, bookingStatus: 'completed', paymentStatus: 'paid', refundStatus: 'not_required', payout_status: 'settled', userName: 'Synthetic Customer', userEmail: 'synthetic@example.invalid', customerFullName: 'Synthetic Guest', guestDetails: [{ name: 'Guest One' }], guestDigitalSignature: 'synthetic-signature', statusHistory: [{ reason: 'Synthetic user requested change' }] },
      { _id: 'booking-other', userId: 'other-user', bookingStatus: 'completed', paymentStatus: 'paid', refundStatus: 'not_required', payout_status: 'settled', userName: 'Other Person', guestDetails: [{ name: 'Other Guest' }] },
    ],
    BookingModification: [{ _id: 'modification-1', bookingId, actorId: customerId, oldValues: { guestDetails: [{ name: 'Guest One' }] }, newValues: { guestDetails: [{ name: 'Guest Two' }] } }],
    Order: [
      { _id: 'order-customer', userId: customerId, orderStatus: 'delivered', paymentStatus: 'paid', userName: 'Synthetic Customer', userEmail: 'synthetic@example.invalid', shippingAddress: 'Synthetic address', statusHistory: [{ note: 'Synthetic delivery note' }] },
      { _id: 'order-other', userId: 'other-user', orderStatus: 'delivered', paymentStatus: 'paid', userName: 'Other Person', shippingAddress: 'Other address' },
    ],
    SupportTicket: [{ _id: 'ticket-1', userId: customerId, status: 'Resolved', userName: 'Synthetic Customer', userEmail: 'synthetic@example.invalid', userPhone: '0000000000', subject: 'Synthetic subject', description: 'Synthetic personal details', resolutionNotes: 'Synthetic notes', internalNotes: [{ note: 'Synthetic note', authorId: 'admin-1', authorName: 'Staff' }], timeline: [{ action: 'resolved', performedBy: 'Synthetic Customer', note: 'Synthetic message', timestamp: new Date() }] }],
    Review: [{ _id: 'review-1', userId: customerId, bookingId, rating: 5, text: 'Synthetic review' }],
    FinancialLedgerEntry: [{ _id: 'ledger-1', userId: customerId, bookingId, payoutStatus: 'settled', amountPaise: 5000 }],
    NotificationDevice: [{ _id: 'device-1', userId: customerId, token: 'synthetic-token' }],
    NotificationDelivery: [{ _id: 'delivery-1', recipientUserId: customerId, recipient: 'synthetic@example.invalid' }],
    PartnerNotification: [
      { _id: 'partner-notice-owned', recipientUserId: customerId, message: 'Private synthetic notification' },
      { _id: 'partner-notice-shared', recipientUserId: 'other-user', createdByUserId: customerId, title: 'Synthetic title', message: 'Shared synthetic notice', metadata: { email: 'synthetic@example.invalid' } },
    ],
    EmailOtp: [{ _id: 'otp-1', email: 'synthetic@example.invalid' }],
    OAuthTransaction: [{ _id: 'oauth-1', initiatingUserId: customerId }],
  } });

  const result = await processAccountDeletion({ requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models, sessionFactory: world.sessionFactory, documentDeleter: async () => {} });
  assert.equal(result.ok, true);
  assert.equal(world.userRecord.deletedAt instanceof Date, true);
  assert.equal(world.userRecord.name, 'Deleted account');
  assert.equal(world.userRecord.email.endsWith('@account.invalid'), true);
  assert.equal(world.userRecord.password, undefined);
  assert.equal(world.userRecord.adminRole, undefined, 'retired privilege metadata is removed from the tombstone');
  assert.deepEqual(world.models.Booking.docs[0].guestDetails, []);
  assert.equal(world.models.Booking.docs[0].userEmail, '');
  assert.equal(world.models.Booking.docs[0].statusHistory[0].reason, '');
  assert.equal(world.models.Booking.docs[1].userName, 'Other Person');
  assert.deepEqual(world.models.BookingModification.docs[0].oldValues.guestDetails, []);
  assert.equal(world.models.Order.docs.find((row) => row._id === 'order-customer').shippingAddress, '');
  assert.equal(world.models.Order.docs.find((row) => row._id === 'order-other').shippingAddress, 'Other address');
  assert.equal(world.models.SupportTicket.docs[0].description, 'Requester content removed following an approved account deletion.');
  assert.equal(world.models.SupportTicket.docs[0].timeline[0].note, '');
  assert.equal(world.models.Review.docs[0].text, '');
  assert.equal(world.models.FinancialLedgerEntry.docs.length, 1, 'ledger history is preserved');
  assert.equal(world.models.NotificationDevice.docs.length, 0);
  assert.equal(world.models.NotificationDelivery.docs.length, 0);
  assert.equal(world.models.PartnerNotification.docs.length, 1, 'shared notice remains for its other recipient');
  assert.equal(world.models.PartnerNotification.docs[0].createdByUserId, undefined);
  assert.equal(world.models.PartnerNotification.docs[0].title, 'Notification content removed');
  assert.equal(world.models.PartnerNotification.docs[0].message, 'Content removed following an approved account deletion.');
  assert.deepEqual(world.models.PartnerNotification.docs[0].metadata, {});
  assert.equal(world.models.EmailOtp.docs.length, 0);
  assert.equal(world.models.OAuthTransaction.docs.length, 0);
  assert.equal(world.requestRecord.status, 'completed');
  assert.equal(world.requestRecord.userId, undefined, 'completed request keeps the audit record without its direct user link');

  for (const modelName of ['Booking', 'BookingModification', 'Order', 'SupportTicket', 'Review', 'EmailOtp', 'OAuthTransaction', 'NotificationDevice', 'NotificationDelivery', 'PartnerNotification']) {
    for (const call of world.models[modelName].calls.filter((entry) => ['updateMany', 'deleteMany'].includes(entry.type))) {
      assert.deepEqual(Object.keys(call.filter), ['_id']);
      assert.ok(Array.isArray(call.filter._id.$in), `${modelName} cleanup is constrained to selected exact ids`);
    }
  }
});

test('approved audit anonymization and request pseudonymization remove target identifiers', async () => {
  const world = makeWorld({
    request: {
      history: [{ status: 'requested', actorType: 'user', actorId: 'user-1', reasonCode: 'identity_verified' }],
    },
    docs: {
      AuditLog: [
        { _id: 'audit-target', actorId: 'user-1', partnerId: 'user-1', targetEntityId: 'user-1', actorName: 'Synthetic Customer', actorRole: 'user', reason: 'Synthetic personal reason', ip: '192.0.2.1', userAgent: 'Synthetic browser', beforeState: { email: 'synthetic@example.invalid' }, afterState: { phone: '0000000000' }, metadata: { address: 'Synthetic address' } },
        { _id: 'audit-other', actorId: 'other-user', actorName: 'Other account', reason: 'Keep unrelated audit record' },
      ],
    },
  });
  world.requestRecord.dataHandling.identity_auth.ownerApprovedBy = 'user-1';

  const result = await processAccountDeletion({
    requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models,
    sessionFactory: world.sessionFactory, documentDeleter: async () => {},
  });

  assert.equal(result.status, 'completed');
  const audit = world.models.AuditLog.docs.find(({ _id }) => _id === 'audit-target');
  assert.equal(audit.actorId, undefined);
  assert.equal(audit.partnerId, undefined);
  assert.equal(audit.actorName, 'Deleted account');
  assert.equal(audit.actorRole, 'deleted_account');
  assert.equal(audit.targetEntityId, '');
  assert.equal(audit.ip, '');
  assert.equal(audit.userAgent, '');
  assert.deepEqual(audit.beforeState, {});
  assert.deepEqual(audit.afterState, {});
  assert.deepEqual(audit.metadata, {});
  assert.equal(world.models.AuditLog.docs.find(({ _id }) => _id === 'audit-other').reason, 'Keep unrelated audit record');
  assert.equal(world.requestRecord.userId, undefined);
  assert.equal(world.requestRecord.history[0].actorId, null);
  assert.equal(world.requestRecord.history[0].actorType, 'system');
  assert.equal(world.requestRecord.dataHandling.identity_auth.ownerApprovedBy, undefined);
  assert.equal(world.requestRecord.processingState.lockId, undefined);
  assert.equal(world.requestRecord.processingState.lockExpiresAt, undefined);
});

test('active booking, pending payment/refund, admin account, and property ownership block completion', async () => {
  const activeWorld = makeWorld({ docs: { Booking: [{ _id: 'active', userId: 'user-1', bookingStatus: 'confirmed', paymentStatus: 'pending', refundStatus: 'pending', payout_status: 'pending' }] } });
  const activeAssessment = await assessAccountDeletion({ user: activeWorld.userRecord, dataHandling: activeWorld.requestRecord.dataHandling, models: activeWorld.models });
  assert.equal(activeAssessment.canComplete, false);
  assert.ok(activeAssessment.blockers.some(({ code }) => code === 'ACTIVE_BOOKINGS_REQUIRE_RESOLUTION'));
  assert.ok(activeAssessment.blockers.some(({ code }) => code === 'PENDING_PAYMENT_REFUND_OR_SETTLEMENT'));

  const partnerWorld = makeWorld({ user: { role: 'partner' }, request: { roleAtRequest: 'partner' }, docs: { Hotel: [{ _id: 'property-1', partnerId: 'user-1' }] } });
  const partnerAssessment = await assessAccountDeletion({ user: partnerWorld.userRecord, dataHandling: partnerWorld.requestRecord.dataHandling, models: partnerWorld.models });
  assert.ok(partnerAssessment.blockers.some(({ code }) => code === 'PARTNER_OWNERSHIP_TRANSFER_REQUIRED'));

  const adminWorld = makeWorld({ user: { role: 'admin' }, request: { roleAtRequest: 'admin' } });
  const adminAssessment = await assessAccountDeletion({ user: adminWorld.userRecord, dataHandling: adminWorld.requestRecord.dataHandling, models: adminWorld.models });
  assert.ok(adminAssessment.blockers.some(({ code }) => code === 'ADMIN_ACCOUNT_OFFBOARDING_REQUIRED'));
});

test('deletion request audit record requires an explicit owner-approved retention period', async () => {
  const world = makeWorld();
  world.requestRecord.dataHandling.deletion_request_records = makeDecision('unresolved');
  const assessment = await assessAccountDeletion({ user: world.userRecord, dataHandling: world.requestRecord.dataHandling, models: world.models });
  assert.equal(assessment.categoryCounts.deletion_request_records, 1);
  assert.equal(assessment.canComplete, false);
  assert.ok(assessment.ownerApproval.missing.includes('deletion_request_records'));
});

test('open refund and reconciliation operations block deletion even after the booking is complete', async () => {
  const world = makeWorld({ docs: {
    Booking: [{ _id: 'booking-settled', userId: 'user-1', bookingStatus: 'completed', paymentStatus: 'paid', refundStatus: 'processed', payout_status: 'settled' }],
    RefundOperation: [{ _id: 'refund-open', bookingId: 'booking-settled', status: 'processing' }],
    PaymentReconciliation: [{ _id: 'reconciliation-open', bookingId: 'booking-settled', reconciliationStatus: 'retry_scheduled' }],
  } });
  const assessment = await assessAccountDeletion({ user: world.userRecord, dataHandling: world.requestRecord.dataHandling, models: world.models });
  assert.equal(assessment.recordCounts.pendingRefundOperations, 1);
  assert.equal(assessment.recordCounts.pendingReconciliations, 1);
  assert.ok(assessment.blockers.some(({ code }) => code === 'PENDING_PAYMENT_REFUND_OR_SETTLEMENT'));
});

test('partner KYC deletion failure remains retryable and a retry can complete idempotently', async () => {
  const document = { _id: 'synthetic-kyc-doc', storage: 'cloudinary_private', publicId: 'synthetic-private-id', resourceType: 'raw', format: 'pdf' };
  const handling = makeHandling({ kyc_documents: makeDecision('delete') });
  const world = makeWorld({ user: { role: 'partner', partnerDocuments: [document] }, request: { roleAtRequest: 'partner', dataHandling: handling } });
  let fail = true;
  const deleterCalls = [];
  const documentDeleter = async (value) => {
    deleterCalls.push(value._id);
    if (fail) throw new Error('synthetic private-storage failure');
  };
  const first = await processAccountDeletion({ requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models, sessionFactory: world.sessionFactory, documentDeleter });
  assert.equal(first.status, 'retryable_failure');
  assert.equal(world.requestRecord.status, 'ready_for_deletion');
  assert.equal(world.userRecord.deletedAt, undefined);
  assert.equal(world.requestRecord.processingState.lastOutcome, 'retryable_failure');
  assert.equal(world.requestRecord.processingState.lockId, undefined);
  assert.equal(world.requestRecord.processingState.lockExpiresAt, undefined);

  fail = false;
  const second = await processAccountDeletion({ requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models, sessionFactory: world.sessionFactory, documentDeleter });
  assert.equal(second.status, 'completed');
  assert.deepEqual(deleterCalls, ['synthetic-kyc-doc', 'synthetic-kyc-doc']);
  const duplicate = await processAccountDeletion({ requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models, sessionFactory: world.sessionFactory, documentDeleter });
  assert.equal(duplicate.status, 'completed');
  assert.equal(duplicate.ok, true);
});

test('only one concurrent processor can hold the request lease', async () => {
  const document = { _id: 'synthetic-kyc-doc', storage: 'local', url: '/uploads/partner-documents/synthetic.pdf' };
  const world = makeWorld({
    user: { role: 'partner', partnerDocuments: [document] },
    request: { roleAtRequest: 'partner', dataHandling: makeHandling({ kyc_documents: makeDecision('delete') }) },
  });
  let signalStarted;
  const started = new Promise((resolve) => { signalStarted = resolve; });
  let allowContinue;
  const gate = new Promise((resolve) => { allowContinue = resolve; });
  const firstRun = processAccountDeletion({
    requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models,
    sessionFactory: world.sessionFactory,
    documentDeleter: async () => { signalStarted(); await gate; },
  });

  await started;
  const secondRun = await processAccountDeletion({
    requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models,
    sessionFactory: world.sessionFactory, documentDeleter: async () => {},
  });
  assert.equal(secondRun.status, 'blocked');
  assert.equal(secondRun.code, 'PROCESSING_ALREADY_IN_PROGRESS');
  allowContinue();
  const firstResult = await firstRun;
  assert.equal(firstResult.status, 'completed');
  assert.equal(world.requestRecord.processingState.lastOutcome, 'completed');
});

test('an expired processing lease can be reclaimed for recovery', async () => {
  const world = makeWorld({ request: { processingState: {
    attempts: 2,
    lastOutcome: 'processing',
    lockId: 'abandoned-worker',
    lockExpiresAt: new Date(Date.now() - 1000),
  } } });
  const result = await processAccountDeletion({
    requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models,
    sessionFactory: world.sessionFactory, documentDeleter: async () => {},
  });
  assert.equal(result.status, 'completed');
  assert.equal(world.requestRecord.processingState.attempts, 3);
  assert.equal(world.requestRecord.processingState.lockId, undefined);
});

test('database transaction failure rolls back records and a later retry remains possible', async () => {
  const world = makeWorld({ docs: { Review: [{ _id: 'review-1', userId: 'user-1', bookingId: 'booking-1', rating: 4, text: 'Synthetic review' }] } });
  world.sessionFactory.failCommit = true;
  const failed = await processAccountDeletion({ requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models, sessionFactory: world.sessionFactory, documentDeleter: async () => {} });
  assert.equal(failed.status, 'retryable_failure');
  assert.equal(world.models.Review.docs[0].text, 'Synthetic review');
  assert.equal(world.models.User.docs[0].deletedAt, undefined);
  assert.equal(world.models.AccountDeletionRequest.docs[0].status, 'ready_for_deletion');
  assert.equal(world.models.AccountDeletionRequest.docs[0].processingState.lastOutcome, 'retryable_failure');

  world.sessionFactory.failCommit = false;
  const retried = await processAccountDeletion({ requestId: 'deletion-test-1', actorId: 'admin-completer', models: world.models, sessionFactory: world.sessionFactory, documentDeleter: async () => {} });
  assert.equal(retried.status, 'completed');
  assert.equal(world.models.Review.docs[0].text, '');
});

test('authentication middleware rejects old bearer sessions after account deletion completes', async () => {
  const User = require('../models/User');
  const { protect } = require('../middleware/auth');
  const originalFindById = User.findById;
  const originalSecret = process.env.JWT_SECRET;
  const secret = 'unit-test-only-account-deletion-secret';
  try {
    process.env.JWT_SECRET = secret;
    User.findById = () => ({ select: async () => ({ _id: 'user-1', deletedAt: new Date() }) });
    const token = jwt.sign({ id: 'user-1' }, secret);
    const req = { headers: { authorization: `Bearer ${token}` } };
    const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    let nextCalled = false;
    await protect(req, response, () => { nextCalled = true; });
    assert.equal(response.statusCode, 401);
    assert.equal(response.body.code, 'ACCOUNT_DELETED');
    assert.equal(nextCalled, false);
  } finally {
    User.findById = originalFindById;
    if (typeof originalSecret === 'undefined') delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});

test('authentication middleware blocks existing bearer sessions while deletion is processing or ready', async () => {
  const User = require('../models/User');
  const { protect } = require('../middleware/auth');
  const originalFindById = User.findById;
  const originalSecret = process.env.JWT_SECRET;
  const secret = 'unit-test-only-account-deletion-secret';
  try {
    process.env.JWT_SECRET = secret;
    const token = jwt.sign({ id: 'user-1' }, secret);
    for (const accountDeletionStatus of ['processing', 'ready_for_deletion']) {
      User.findById = () => ({ select: async () => ({ _id: 'user-1', accountDeletionStatus }) });
      const req = { headers: { authorization: `Bearer ${token}` } };
      const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
      let nextCalled = false;
      await protect(req, response, () => { nextCalled = true; });
      assert.equal(response.statusCode, 403, `${accountDeletionStatus} blocks the session`);
      assert.equal(response.body.code, 'ACCOUNT_DELETION_IN_PROGRESS');
      assert.equal(nextCalled, false);
    }
  } finally {
    User.findById = originalFindById;
    if (typeof originalSecret === 'undefined') delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  }
});
