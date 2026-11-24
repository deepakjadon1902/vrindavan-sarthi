const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ALLOWED_TRANSITIONS,
  REQUIRED_CLEANUP_CHECKS,
  createStatusToken,
  getStatusTokenExpiry,
  hashStatusToken,
  validateDeletionTransition,
} = require('../utils/accountDeletionWorkflow');
const AccountDeletionRequest = require('../models/AccountDeletionRequest');
const User = require('../models/User');
const authRoutes = require('../routes/auth.routes');
const { createOrGetDeletionRequest } = authRoutes._testHelpers;

const decision = (action, { manual = false, retentionPeriod = '' } = {}) => ({
  action,
  basis: 'Approved owner decision for automated test',
  policyReference: 'TEST-POLICY',
  retentionPeriod,
  evidenceReference: 'TEST-EVIDENCE',
  ownerApprovedBy: 'dpo-test-user',
  ownerApprovedAt: new Date('2026-01-01T00:00:00.000Z'),
  handlingCompleted: manual,
  handlingEvidenceReference: manual ? 'TEST-HANDLING' : '',
  handledBy: manual ? 'dpo-test-user' : undefined,
  handledAt: manual ? new Date('2026-01-01T00:00:00.000Z') : undefined,
});

const approvedHandling = (overrides = {}) => ({
  identity_auth: decision('delete'),
  bookings_guest: decision('not_applicable'),
  payments_finance: decision('not_applicable'),
  partner_properties: decision('not_applicable'),
  kyc_documents: decision('not_applicable', { manual: true }),
  notifications: decision('not_applicable', { manual: true }),
  support_reviews: decision('not_applicable'),
  audit_security: decision('not_applicable'),
  deletion_request_records: decision('retain', { manual: true, retentionPeriod: 'Owner-approved request-audit schedule' }),
  third_party_processors: decision('provider_deletion', { manual: true }),
  ...overrides,
});

test('account deletion transitions reject unsupported status changes', () => {
  assert.deepEqual(validateDeletionTransition('requested', 'completed'), {
    ok: false,
    error: 'INVALID_STATUS_TRANSITION',
  });
  assert.equal(ALLOWED_TRANSITIONS.processing.includes('ready_for_deletion'), true);
});

test('account deletion cannot become ready until category handling and owner evidence is recorded', () => {
  const empty = validateDeletionTransition('processing', 'ready_for_deletion', {});
  assert.deepEqual(empty, { ok: false, error: 'CLEANUP_CHECKLIST_INCOMPLETE' });

  const completeChecklist = Object.fromEntries(REQUIRED_CLEANUP_CHECKS.map((key) => [key, true]));
  const evidence = {
    cleanupChecklist: completeChecklist,
    retainedDataDisposition: 'Records reviewed under the approved data-handling decisions.',
    dataHandling: {},
  };
  assert.deepEqual(validateDeletionTransition('processing', 'ready_for_deletion', evidence), {
    ok: false,
    error: 'DATA_HANDLING_APPROVALS_INCOMPLETE',
  });

  evidence.dataHandling = approvedHandling({
    payments_finance: decision('retain', { manual: true }),
  });
  assert.deepEqual(validateDeletionTransition('processing', 'ready_for_deletion', evidence), {
    ok: false,
    error: 'DATA_HANDLING_APPROVALS_INVALID',
  });

  evidence.dataHandling = approvedHandling({
    payments_finance: decision('retain', { manual: true, retentionPeriod: 'Owner-approved policy schedule reference' }),
  });
  assert.deepEqual(validateDeletionTransition('processing', 'ready_for_deletion', evidence), { ok: true });
});

test('deletion status access tokens are random, hashed, and expire after the configured interval', () => {
  const first = createStatusToken();
  const second = createStatusToken();
  assert.notEqual(first, second);
  assert.notEqual(hashStatusToken(first), first);
  assert.equal(hashStatusToken(first), hashStatusToken(first));
  assert.equal(getStatusTokenExpiry(1000).getTime() > 1000, true);
});

test('duplicate verified submissions reuse the same active deletion request', async () => {
  const originalFindOne = AccountDeletionRequest.findOne;
  const originalCreate = AccountDeletionRequest.create;
  const originalUserUpdateOne = User.updateOne;
  const user = { _id: new (require('mongoose').Types.ObjectId)(), email: 'synthetic@example.invalid', role: 'user' };
  let storedRequest;
  let createCount = 0;
  try {
    AccountDeletionRequest.findOne = async (filter) => String(filter.userId) === String(user._id) ? storedRequest || null : null;
    AccountDeletionRequest.create = async (values) => {
      createCount += 1;
      storedRequest = {
        ...values,
        async save() { return this; },
      };
      return storedRequest;
    };
    User.updateOne = async () => ({ matchedCount: 1 });

    const first = await createOrGetDeletionRequest(user, 'web');
    const second = await createOrGetDeletionRequest(user, 'app');

    assert.equal(first.request.requestId, second.request.requestId);
    assert.equal(createCount, 1);
    assert.equal(second.request.requestChannel, 'web', 'duplicate submission does not replace original request channel');
    assert.notEqual(first.statusToken, second.statusToken, 'each status response receives a fresh single-use secret');
    assert.equal(second.request.statusTokenHash, hashStatusToken(second.statusToken));
  } finally {
    AccountDeletionRequest.findOne = originalFindOne;
    AccountDeletionRequest.create = originalCreate;
    User.updateOne = originalUserUpdateOne;
  }
});

test('public deletion status loads and enforces its expiration timestamp', async () => {
  const statusLayer = authRoutes.stack.find((layer) => layer.route?.path === '/account-deletion/status/:requestId');
  assert.ok(statusLayer, 'status route is registered');
  const handler = statusLayer.route.stack.at(-1).handle;
  const originalFindOne = AccountDeletionRequest.findOne;
  const validToken = createStatusToken();
  let selectedFields = '';
  const storedRecord = {
    statusTokenHash: hashStatusToken(validToken),
    statusTokenExpiresAt: new Date(Date.now() + 60_000),
    requestId: 'AD-SYNTHETIC-1', status: 'in_review', requestedAt: new Date(), updatedAt: new Date(), completedAt: null, history: [],
  };
  const invoke = async (token) => {
    const response = {
      statusCode: 200, headers: {}, body: null,
      set(name, value) { this.headers[name] = value; return this; },
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    await handler({ headers: { authorization: `DeletionStatus ${token}` }, params: { requestId: storedRecord.requestId } }, response);
    return response;
  };
  try {
    AccountDeletionRequest.findOne = () => ({
      select(selection) {
        selectedFields = selection;
        const projected = {};
        for (const field of selection.split(/\s+/).filter(Boolean)) {
          if (field.startsWith('+')) projected[field.slice(1)] = storedRecord[field.slice(1)];
          else projected[field] = storedRecord[field];
        }
        return Promise.resolve(projected);
      },
    });

    const valid = await invoke(validToken);
    assert.equal(valid.statusCode, 200);
    assert.match(selectedFields, /(?:^|\s)statusTokenExpiresAt(?:\s|$)/);
    const expiredRecord = { ...storedRecord, statusTokenExpiresAt: new Date(Date.now() - 1) };
    Object.assign(storedRecord, expiredRecord);
    const expired = await invoke(validToken);
    assert.equal(expired.statusCode, 403);
    assert.match(expired.body.message, /expired/i);
  } finally {
    AccountDeletionRequest.findOne = originalFindOne;
  }
});
