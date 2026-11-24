const test = require('node:test');
const assert = require('node:assert/strict');

const { authorizeAdminExplicit, ADMIN_ROLE_PERMISSIONS } = require('../middleware/auth');
const { stripAdminFinancialFields, stripAdminBankFields, filterAdminFinancialResponse } = require('../utils/adminFinanceResponse');
const {
  normalizeBankDetails,
  bankVerificationStatus,
  canSettleToBank,
  isPartnerOwner,
  serializeBankDetails,
} = require('../utils/partnerBankSecurity');

const authorize = (adminRole, permission, role = 'admin') => {
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let nextCalled = false;
  authorizeAdminExplicit(permission)({ user: { role, adminRole } }, response, () => { nextCalled = true; });
  return { response, nextCalled };
};

const bankInput = (account_number = '1234567890') => ({
  account_holder_name: 'Partner Name',
  bank_name: 'Test Bank',
  account_number,
  confirm_account_number: account_number,
  ifsc_code: 'abcd0123456',
  verified: true,
  verificationStatus: 'verified',
});

test('admin without finance permission cannot view payment records', () => {
  const { response, nextCalled } = authorize('operations_admin', 'view_finance');
  assert.equal(response.statusCode, 403);
  assert.equal(nextCalled, false);
});

test('finance response filtering removes payment and settlement fields recursively for non-finance admins', () => {
  const input = {
    success: true,
    data: [{ bookingId: 'VS-1', customerName: 'Customer', paymentStatus: 'paid', totalAmount: 1200, bankDetails: { account_number: 'private' }, nested: { refundAmount: 500 } }],
  };
  const output = stripAdminBankFields(stripAdminFinancialFields(input));
  assert.deepEqual(output, { success: true, data: [{ bookingId: 'VS-1', customerName: 'Customer', nested: {} }] });

  let nextCalled = false;
  let responseBody;
  const res = { json(body) { responseBody = body; return this; } };
  filterAdminFinancialResponse({ user: { role: 'admin', adminRole: 'operations_admin' } }, res, () => { nextCalled = true; });
  res.json(input);
  assert.equal(nextCalled, true);
  assert.deepEqual(responseBody, output);
});

test('finance permission preserves financial fields but still excludes partner bank details from generic responses', () => {
  const input = { data: { totalAmount: 1200, paymentStatus: 'paid', bankDetails: { account_number: 'private' } } };
  let responseBody;
  const res = { json(body) { responseBody = body; return this; } };
  filterAdminFinancialResponse({ user: { role: 'admin', adminRole: 'finance_viewer' } }, res, () => {});
  res.json(input);
  assert.deepEqual(responseBody, { data: { totalAmount: 1200, paymentStatus: 'paid' } });
});

test('read-only finance can view but cannot mutate finance operations', () => {
  assert.equal(authorize('finance_viewer', 'view_finance').nextCalled, true);
  assert.equal(authorize('finance_viewer', 'view_reconciliation').nextCalled, true);
  assert.equal(authorize('finance_viewer', 'view_refunds').nextCalled, true);
  assert.equal(authorize('finance_viewer', 'manage_reconciliation').response.statusCode, 403);
  assert.equal(authorize('finance_viewer', 'initiate_refunds').response.statusCode, 403);
  assert.equal(authorize('finance_viewer', 'approve_refunds').response.statusCode, 403);
  assert.equal(authorize('finance_viewer', 'manage_settlements').response.statusCode, 403);
});

test('refund initiation and approval are separate permissions', () => {
  assert.equal(authorize('refund_operator', 'initiate_refunds').nextCalled, true);
  assert.equal(authorize('refund_operator', 'approve_refunds').response.statusCode, 403);
  assert.equal(authorize('refund_approver', 'approve_refunds').nextCalled, true);
  assert.equal(authorize('refund_approver', 'initiate_refunds').response.statusCode, 403);
});

test('reconciliation permission separates read-only from retry and resolution', () => {
  assert.equal(authorize('finance_viewer', 'view_reconciliation').nextCalled, true);
  assert.equal(authorize('finance_viewer', 'manage_reconciliation').response.statusCode, 403);
  assert.equal(authorize('reconciliation_admin', 'manage_reconciliation').nextCalled, true);
});

test('settlement and bank verification permissions are independently assigned', () => {
  assert.equal(authorize('settlement_admin', 'manage_settlements').nextCalled, true);
  assert.equal(authorize('settlement_admin', 'verify_partner_bank_details').response.statusCode, 403);
  assert.equal(authorize('bank_verifier', 'view_partner_bank_details').nextCalled, true);
  assert.equal(authorize('bank_verifier', 'verify_partner_bank_details').nextCalled, true);
  assert.equal(authorize('bank_verifier', 'manage_settlements').response.statusCode, 403);
  assert.equal(ADMIN_ROLE_PERMISSIONS.finance_admin.includes('approve_payments'), true);
});

test('partner can access only their own bank-details resource identity', () => {
  const owner = { _id: 'partner-a', role: 'partner' };
  assert.equal(isPartnerOwner(owner, 'partner-a'), true);
  assert.equal(isPartnerOwner(owner, 'partner-b'), false);
  assert.equal(isPartnerOwner({ _id: 'admin-a', role: 'admin' }, 'admin-a'), false);
});

test('partner submission never verifies an account and changed details return to pending', () => {
  const existing = {
    ...bankInput(),
    verified: true,
    verificationStatus: 'verified',
    verifiedAt: new Date('2025-01-01T00:00:00Z'),
    verifiedBy: 'admin-a',
  };
  const changed = normalizeBankDetails(bankInput('9876543210'), existing, new Date('2026-01-01T00:00:00Z'));
  assert.equal(changed.error, undefined);
  assert.equal(changed.changed, true);
  assert.equal(changed.data.verified, false);
  assert.equal(changed.data.verificationStatus, 'pending');
  assert.equal(changed.data.verifiedAt, null);
  assert.equal(changed.data.verifiedBy, null);
  assert.equal(bankVerificationStatus(changed.data), 'pending');
});

test('unchanged legacy verified account stays verified and is not invalidated', () => {
  const legacy = { ...bankInput(), ifsc_code: 'ABCD0123456', verified: true };
  delete legacy.verificationStatus;
  const result = normalizeBankDetails(bankInput(), legacy);
  assert.equal(result.changed, false);
  assert.equal(result.data, legacy);
  assert.equal(bankVerificationStatus(legacy), 'verified');
  assert.equal(canSettleToBank(legacy), true);
  const withoutPersistedDefault = { ...legacy };
  delete withoutPersistedDefault.verified;
  assert.equal(bankVerificationStatus(withoutPersistedDefault), 'verified');
  assert.equal(canSettleToBank(withoutPersistedDefault), true);
});

test('settlement is blocked for pending, unverified or incomplete accounts', () => {
  assert.equal(canSettleToBank({ ...bankInput(), verified: false, verificationStatus: 'pending' }), false);
  assert.equal(canSettleToBank({ ...bankInput(), verified: false, verificationStatus: 'unverified' }), false);
  assert.equal(canSettleToBank({ verified: true, verificationStatus: 'verified', account_number: '1234' }), false);
  assert.equal(canSettleToBank({ ...bankInput(), verified: true, verificationStatus: 'verified' }), true);
  assert.equal(canSettleToBank({ ...bankInput(), verified: false, verificationStatus: 'verified' }), false);
});

test('bank response serializers exclude internal verification actor IDs and mask statement accounts', () => {
  const serialized = serializeBankDetails({
    ...bankInput(),
    verified: true,
    verificationStatus: 'verified',
    verifiedBy: 'internal-admin-id',
    verifiedAt: new Date('2026-01-01T00:00:00Z'),
  }, { maskAccountNumber: true });
  assert.equal(serialized.account_number, '••••7890');
  assert.equal(serialized.verificationStatus, 'verified');
  assert.equal(Object.hasOwn(serialized, 'verifiedBy'), false);
});

test('an admin without bank-verification permission cannot verify; authorized reviewer can', () => {
  assert.equal(authorize('operations_admin', 'verify_partner_bank_details').response.statusCode, 403);
  assert.equal(authorize('support_admin', 'verify_partner_bank_details').response.statusCode, 403);
  assert.equal(authorize(undefined, 'verify_partner_bank_details', 'partner').response.statusCode, 403);
  assert.equal(authorize('bank_verifier', 'verify_partner_bank_details').nextCalled, true);
});
