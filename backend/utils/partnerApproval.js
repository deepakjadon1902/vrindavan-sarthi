const Hotel = require('../models/Hotel');
const Cab = require('../models/Cab');
const User = require('../models/User');

/**
 * Keep the account-level partner status aligned with the partner's submitted
 * property. Operational access requires both values to be approved, so an
 * admin property decision must not leave contradictory states behind.
 */
const syncPartnerAccountStatus = async (partnerId, requestedPropertyStatus) => {
  if (!partnerId) return null;
  const [hasApprovedHotel, hasApprovedCab] = await Promise.all([
    Hotel.exists({
      partnerId,
      approvalStatus: 'approved',
      status: { $in: ['active', 'published'] },
    }),
    Cab.exists({
      partnerId,
      approvalStatus: 'approved',
      status: { $in: ['available', 'active'] },
    }),
  ]);
  const hasApprovedProperty = Boolean(hasApprovedHotel || hasApprovedCab);
  const nextStatus = hasApprovedProperty
    ? 'approved'
    : requestedPropertyStatus === 'correction_required'
      ? 'correction_required'
      : 'pending';
  await User.updateOne(
    { _id: partnerId, role: 'partner' },
    { $set: { partnerStatus: nextStatus } }
  );
  return nextStatus;
};

module.exports = { syncPartnerAccountStatus };
