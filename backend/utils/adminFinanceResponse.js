const { hasAdminPermission } = require('../middleware/auth');

const ADMIN_BANK_RESPONSE_FIELDS = new Set([
  'bankDetails', 'account_number', 'account_holder_name', 'ifsc_code', 'verifiedBy',
]);

const ADMIN_FINANCIAL_RESPONSE_FIELDS = new Set([
  'dharamshalaAmount', 'vrindavanSarthiServiceFee', 'amountPaidOnline', 'amountPayableAtProperty', 'amountPaidToProperty',
  'balanceCollections', 'cabFareTotal', 'baseAmount', 'taxPercent', 'taxAmount', 'checkoutSubtotal', 'convenienceFeePercent',
  'convenienceFeeAmount', 'totalAmount', 'advanceAmount', 'balanceAmount', 'advancePercent', 'base_amount',
  'hotel_gst_amount', 'convenience_fee', 'customer_total', 'advance_paid', 'balance_at_property', 'commission_rate',
  'commission_amount', 'payment_gateway_fee', 'gross_for_hotel', 'hotel_net_payout', 'platformCommissionPercent',
  'platformCommissionAmount', 'grossForHotel', 'paymentGatewayFeeAmount', 'partnerNetPayout', 'upiTransactionId',
  'razorpayOrderId', 'razorpayPaymentId', 'refundProviderReference', 'cancellationDeductionPercent',
  'cancellationDeductionAmount', 'refundableAmount', 'refundId', 'refundAmount', 'refundProcessedAt',
  'paymentMethod', 'paymentStatus', 'paymentProvider', 'razorpayStatus', 'paidAt', 'verificationStage',
  'partnerPaymentVerified', 'adminPaymentVerified', 'refundStatus', 'refundRequestedAt', 'refundFailureReason',
  'refundReconciliationState', 'payout_status', 'amount', 'remainingPropertyBalance', 'expectedPropertyPayable',
  'cancellationBreakage', 'cancellationResponsibility', 'cancellationExplanation', 'cancellationPolicySnapshot',
  'cancellationFaultOverrideReason', 'dharamshalaFeeSnapshot', 'productPrice', 'subtotalAmount', 'shippingFee',
]);

const stripAdminFinancialFields = (value) => {
  if (Array.isArray(value)) return value.map(stripAdminFinancialFields);
  if (!value || typeof value !== 'object' || value instanceof Date || Buffer.isBuffer(value)) return value;
  const source = typeof value.toObject === 'function' ? value.toObject() : value;
  const result = {};
  for (const [key, entry] of Object.entries(source)) {
    if (!ADMIN_FINANCIAL_RESPONSE_FIELDS.has(key)) result[key] = stripAdminFinancialFields(entry);
  }
  return result;
};

const filterAdminFinancialResponse = (req, res, next) => {
  const originalJson = res.json;
  res.json = function filteredAdminResponse(body) {
    if (req.user?.role === 'admin') {
      // Partner bank details use dedicated routes even for finance admins.
      body = stripAdminBankFields(body);
      if (!hasAdminPermission(req.user, 'view_finance')) body = stripAdminFinancialFields(body);
    }
    return originalJson.call(this, body);
  };
  next();
};

const stripAdminBankFields = (value) => {
  if (Array.isArray(value)) return value.map(stripAdminBankFields);
  if (!value || typeof value !== 'object' || value instanceof Date || Buffer.isBuffer(value)) return value;
  const source = typeof value.toObject === 'function' ? value.toObject() : value;
  return Object.fromEntries(Object.entries(source)
    .filter(([key]) => !ADMIN_BANK_RESPONSE_FIELDS.has(key))
    .map(([key, entry]) => [key, stripAdminBankFields(entry)]));
};

module.exports = { ADMIN_FINANCIAL_RESPONSE_FIELDS, stripAdminFinancialFields, stripAdminBankFields, filterAdminFinancialResponse };
