const assert = require('node:assert/strict');
const test = require('node:test');

const Booking = require('../models/Booking');
const {
  payableAmountForBooking,
} = require('../utils/bookingPayable');
const {
  resetRazorpayPaymentAttempt,
} = require('../utils/reservationLifecycle');

test('Stage 1B pricing snapshot fields are persisted and authoritative for payment', () => {
  assert.ok(Booking.schema.path('pricingSnapshot'));
  assert.ok(Booking.schema.path('paymentOrderHistory'));
  assert.ok(Booking.schema.path('paymentStatus').enumValues.includes('reconciliation_required'));

  const booking = {
    advanceAmount: 999,
    totalAmount: 4999,
    pricingSnapshot: {
      quoteId: 'quote-authoritative-1',
      payableAmount: 1234,
      currency: 'INR',
    },
  };
  assert.equal(payableAmountForBooking(booking), 1234);
});

test('Stage 1B dismissed Razorpay attempts remain retryable and retain provider history', async () => {
  const booking = {
    paymentStatus: 'pending',
    pricingSnapshot: { payableAmount: 1234 },
    razorpayOrderId: 'order_old_1',
    razorpayPaymentId: 'pay_old_1',
    razorpaySignature: 'signature_old',
    razorpayStatus: 'created',
    paymentOrderHistory: [],
    saveCount: 0,
    async save() { this.saveCount += 1; return this; },
  };

  await resetRazorpayPaymentAttempt(booking, {
    status: 'dismissed',
    reason: 'customer_can_retry_payment_before_hold_expiry',
  });

  assert.equal(booking.paymentStatus, 'pending');
  assert.equal(booking.razorpayOrderId, undefined);
  assert.equal(booking.razorpayPaymentId, undefined);
  assert.equal(booking.razorpaySignature, undefined);
  assert.equal(booking.razorpayStatus, 'dismissed');
  assert.equal(booking.paymentOrderHistory.length, 1);
  assert.deepEqual(booking.paymentOrderHistory[0], {
    orderId: 'order_old_1',
    paymentId: 'pay_old_1',
    status: 'dismissed',
    amountPaise: 123400,
    currency: 'INR',
    recordedAt: booking.paymentOrderHistory[0].recordedAt,
    reason: 'customer_can_retry_payment_before_hold_expiry',
  });
  assert.equal(booking.saveCount, 1);
});

test('Stage 1B server-authoritative quote contract is wired through booking and payment paths', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const bookingRoute = fs.readFileSync(path.join(__dirname, '../routes/booking.routes.js'), 'utf8');
  const paymentRoute = fs.readFileSync(path.join(__dirname, '../routes/payment.routes.js'), 'utf8');
  const customerPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/RoomTypeDetail.tsx'), 'utf8');

  assert.match(bookingRoute, /QUOTE_CHANGED_REVIEW_REQUIRED/);
  assert.match(bookingRoute, /pricingSnapshot/);
  assert.match(paymentRoute, /payableAmountForBooking\(booking\)/);
  assert.match(customerPage, /api\.post\('\/rates\/quote'/);
  assert.match(customerPage, /quoteId: quoteOverride\?\.quoteId/);
});

