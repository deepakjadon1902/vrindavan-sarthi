const BANK_ACCOUNT_FIELDS = ['account_holder_name', 'bank_name', 'account_number', 'ifsc_code'];

const normalizeBankDetails = (body, current = null, now = new Date()) => {
  const account_holder_name = String(body?.account_holder_name || '').trim();
  const bank_name = String(body?.bank_name || '').trim();
  const account_number = String(body?.account_number || '').trim();
  const confirm_account_number = String(body?.confirm_account_number || '').trim();
  const ifsc_code = String(body?.ifsc_code || '').trim().toUpperCase();
  if (!account_holder_name || !bank_name || !account_number || !confirm_account_number || !ifsc_code) {
    return { error: 'All bank details fields are required' };
  }
  if (account_number !== confirm_account_number) return { error: 'Account number and confirm account number must match' };
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc_code)) return { error: 'Invalid IFSC code' };

  const submitted = { account_holder_name, bank_name, account_number, ifsc_code };
  const unchanged = Boolean(current) && BANK_ACCOUNT_FIELDS.every((key) => String(current[key] || '') === submitted[key]);
  if (unchanged) return { data: current, changed: false };

  return {
    changed: true,
    data: {
      ...submitted,
      verified: false,
      verificationStatus: 'pending',
      verifiedAt: null,
      verifiedBy: null,
      updatedAt: now,
    },
  };
};

const bankVerificationStatus = (bankDetails) => {
  if (bankDetails?.verificationStatus) return bankDetails.verificationStatus;
  // Older records relied on Mongoose's `verified: true` default and may not persist that field.
  return bankDetails?.verified === false ? 'unverified' : 'verified';
};

const canSettleToBank = (bankDetails) => bankVerificationStatus(bankDetails) === 'verified' && bankDetails?.verified !== false &&
  Boolean(String(bankDetails?.account_number || '').trim()) &&
  Boolean(String(bankDetails?.ifsc_code || '').trim());

const isPartnerOwner = (actor, partnerId) => actor?.role === 'partner' &&
  String(actor?._id || actor?.id || '') === String(partnerId || '');

const serializeBankDetails = (bankDetails, { maskAccountNumber = false } = {}) => {
  if (!bankDetails) return null;
  const accountNumber = String(bankDetails.account_number || '');
  return {
    account_holder_name: bankDetails.account_holder_name || '',
    bank_name: bankDetails.bank_name || '',
    account_number: maskAccountNumber && accountNumber ? `••••${accountNumber.slice(-4)}` : accountNumber,
    ifsc_code: bankDetails.ifsc_code || '',
    verified: bankVerificationStatus(bankDetails) === 'verified',
    verificationStatus: bankVerificationStatus(bankDetails),
    verifiedAt: bankDetails.verifiedAt || null,
    updatedAt: bankDetails.updatedAt || null,
  };
};

const serializePayoutSettlement = (payoutSettlement) => payoutSettlement ? ({
  isPaid: Boolean(payoutSettlement.isPaid),
  paidAt: payoutSettlement.paidAt || null,
  note: payoutSettlement.note || '',
}) : null;

module.exports = {
  BANK_ACCOUNT_FIELDS,
  normalizeBankDetails,
  bankVerificationStatus,
  canSettleToBank,
  isPartnerOwner,
  serializeBankDetails,
  serializePayoutSettlement,
};
