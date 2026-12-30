const payableAmountForBooking = (booking) => {
  const snapshotAmount = Number(booking?.pricingSnapshot?.payableAmount);
  if (Number.isFinite(snapshotAmount) && snapshotAmount >= 0) return Math.round(snapshotAmount);
  if (String(booking?.propertyType || '').toLowerCase() === 'dharamshala') {
    return Math.max(0, Math.round(Number(booking?.amountPaidOnline || 0)));
  }
  return Math.max(0, Math.round(Number(
    booking?.advanceAmount || booking?.advance_paid || booking?.totalAmount || 0
  )));
};

const rupeesToPaise = (amount) => {
  const rupees = Number(amount);
  if (!Number.isFinite(rupees) || rupees < 0) return 0;
  const paise = Math.round(rupees * 100);
  return Number.isSafeInteger(paise) ? paise : 0;
};

const expectedBookingAmountPaise = (booking) => rupeesToPaise(payableAmountForBooking(booking));

module.exports = {
  expectedBookingAmountPaise,
  payableAmountForBooking,
  rupeesToPaise,
};
