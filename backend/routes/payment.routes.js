const express = require('express');
const Booking = require('../models/Booking');
const Hotel = require('../models/Hotel');
const RefundOperation = require('../models/RefundOperation');
const PaymentReconciliation = require('../models/PaymentReconciliation');
const { protect, optionalProtect, authorize, authorizeAdminExplicit } = require('../middleware/auth');
const { logAdminAction } = require('../utils/adminAuditLogger');
const { rejectInvalidObjectId } = require('../utils/security');
const {
  markBookingPaymentPaid,
  markBookingPaymentFailed,
  hasExpectedInventoryLocks,
  isLodgingBooking,
  transitionBookingStatus,
  releaseBookingInventory,
  resetRazorpayPaymentAttempt,
} = require('../utils/reservationLifecycle');
const {
  createOrGetPaymentReconciliation,
  markReconciliationRequired,
  enqueuePaymentReconciliation,
} = require('../utils/paymentReconciliation');
const {
  getRazorpayConfig,
  verifyPaymentSignature,
  verifyWebhookSignature,
  razorpayRequest,
} = require('../utils/razorpay');
const {
  enqueueWebhookEvent,
  markBookingFailedFromRazorpay,
  markBookingPaidFromRazorpay,
  persistRazorpayWebhookEvent,
  processWebhookEventJob,
} = require('../utils/razorpayWebhook');
const { reconcileRefundOperation } = require('../utils/refundOperations');
const { payableAmountForBooking, rupeesToPaise } = require('../utils/bookingPayable');
const { findBookingForCustomerPayment } = require('../utils/guestBookingAccess');
const { validateDharamshalaFeeApproval } = require('../utils/dharamshalaLifecycle');
const { createDharamshalaFeeSnapshot } = require('../services/refundCalculationService');
const router = express.Router();

const sanitizeFinanceRecord = (value) => {
  const record = value?.toObject ? value.toObject() : { ...(value || {}) };
  delete record.providerResponseMetadata;
  delete record.lastError;
  return record;
};

router.param('id', (req, res, next, id) => {
  if (rejectInvalidObjectId(res, id, 'payment id')) return;
  next();
});

const markBookingPaid = markBookingPaidFromRazorpay;
const markBookingFailed = markBookingFailedFromRazorpay;

router.post('/razorpay/fail', optionalProtect, async (req, res) => {
  try {
    const bookingId = String(req.body?.bookingId || '').trim();
    const razorpayPaymentId = String(req.body?.razorpay_payment_id || '').trim();
    const status = String(req.body?.status || 'failed').trim().toLowerCase();
    const allowedStatuses = ['failed', 'cancelled', 'dismissed', 'verification_failed'];

    if (!bookingId) {
      return res.status(400).json({ success: false, message: 'Booking ID is required' });
    }
    if (rejectInvalidObjectId(res, bookingId, 'booking id')) return;

    const booking = await findBookingForCustomerPayment(req, bookingId);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.paymentProvider !== 'razorpay') {
      return res.status(400).json({ success: false, message: 'Only Razorpay bookings can be auto-failed here' });
    }
    if (booking.paymentStatus === 'paid') {
      return res.status(400).json({ success: false, message: 'Paid booking cannot be marked failed' });
    }
    if (booking.bookingStatus === 'payment_failed') {
      return res.status(409).json({ success: false, message: 'Payment attempt is already closed for this booking' });
    }
    if (booking.bookingStatus === 'pending_property_confirmation') {
      return res.status(409).json({ success: false, message: 'Payment is available only after property acceptance' });
    }
    if (String(booking.propertyType || '').toLowerCase() === 'dharamshala' && booking.bookingStatus !== 'awaiting_customer_payment') {
      return res.status(409).json({ success: false, message: 'Dharamshala payment is available only after property acceptance' });
    }

    if (razorpayPaymentId) booking.razorpayPaymentId = razorpayPaymentId;
    const updated = await resetRazorpayPaymentAttempt(
      booking,
      {
        status: allowedStatuses.includes(status) ? status : 'failed',
        reason: 'customer_can_retry_payment_before_hold_expiry',
      }
    );
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Razorpay order creation failed' });
  }
});

router.post('/razorpay/orders', optionalProtect, async (req, res) => {
  try {
    const { keyId } = getRazorpayConfig();
    const bookingMongoId = String(req.body?.bookingId || req.body?.id || '').trim();
    if (rejectInvalidObjectId(res, bookingMongoId, 'booking id')) return;
    const booking = await findBookingForCustomerPayment(req, bookingMongoId);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.paymentStatus === 'paid') return res.status(409).json({ success: false, message: 'PAYMENT_ALREADY_PROCESSED' });
    if (booking.paymentStatus === 'reconciliation_required') {
      return res.status(409).json({ success: false, code: 'PAYMENT_RECONCILIATION_REQUIRED', message: 'Payment is under reconciliation and cannot be retried automatically.' });
    }
    if (['cancelled', 'expired', 'payment_failed', 'rejected_by_property', 'expired_property_no_response'].includes(String(booking.bookingStatus || ''))) {
      return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    }
    if (booking.bookingStatus === 'pending_property_confirmation') {
      return res.status(409).json({ success: false, message: 'Payment is available only after property acceptance' });
    }
    if (String(booking.propertyType || '').toLowerCase() === 'dharamshala') {
      if (booking.bookingStatus !== 'awaiting_customer_payment') {
        return res.status(409).json({ success: false, message: 'Dharamshala payment is available only after property acceptance' });
      }
      const dharamshalaHotel = booking.hotelId ? await Hotel.findById(booking.hotelId).lean() : null;
      if (!dharamshalaHotel) {
        return res.status(400).json({ success: false, message: 'Dharamshala property record not found for payment validation' });
      }
      validateDharamshalaFeeApproval({ ...dharamshalaHotel, propertyType: dharamshalaHotel.propertyType || 'dharamshala' });
      if (booking.dharamshalaFeeSnapshot?.applied) {
        const currentSnapshot = createDharamshalaFeeSnapshot({ ...dharamshalaHotel, propertyType: dharamshalaHotel.propertyType || 'dharamshala' });
        if (
          Number(booking.dharamshalaFeeSnapshot.fee) !== Number(currentSnapshot.fee) ||
          String(booking.dharamshalaFeeSnapshot.approvalStatus || '').trim() !== String(currentSnapshot.approvalStatus || '').trim() ||
          Number(booking.dharamshalaFeeSnapshot.version || 1) !== Number(currentSnapshot.version || 1)
        ) {
          return res.status(409).json({
            success: false,
            message: 'Dharamshala service fee configuration has changed. Payment order cannot proceed.',
          });
        }
      }
    }
    if (booking.paymentHoldExpiresAt && new Date(booking.paymentHoldExpiresAt).getTime() <= Date.now()) {
      await transitionBookingStatus(booking, 'expired', { actorRole: 'system', reason: 'payment_hold_expired' });
      booking.paymentStatus = 'expired';
      booking.verificationStage = 'rejected';
      booking.payout_status = 'cancelled';
      booking.expiredAt = new Date();
      await booking.save();
      await releaseBookingInventory(booking);
      return res.status(409).json({ success: false, message: 'PAYMENT_HOLD_EXPIRED' });
    }

    if (!booking.razorpayOrderId && booking.pricingSnapshot?.quoteExpiresAt && new Date(booking.pricingSnapshot.quoteExpiresAt).getTime() <= Date.now()) {
      return res.status(409).json({
        success: false,
        code: 'QUOTE_EXPIRED_REPRICE_REQUIRED',
        message: 'This booking quote has expired. Please review the current price before paying again.',
      });
    }

    const amountRupees = payableAmountForBooking(booking);
    if (!amountRupees) return res.status(400).json({ success: false, message: 'Invalid payable amount' });
    const amountPaise = rupeesToPaise(amountRupees);
    if (!amountPaise) return res.status(400).json({ success: false, message: 'Invalid payable amount' });

    if (booking.razorpayOrderId) {
      // Never reuse a locally stored Razorpay order until the provider confirms
      // that its amount still matches the server-authoritative booking quote.
      let existingOrder;
      try {
        existingOrder = await razorpayRequest({ path: `/v1/orders/${encodeURIComponent(booking.razorpayOrderId)}` });
      } catch {
        return res.status(503).json({ success: false, code: 'PAYMENT_ORDER_VALIDATION_UNAVAILABLE', message: 'We could not validate the existing payment order. Please try again.' });
      }
      if (
        Number(existingOrder?.amount || 0) !== amountPaise ||
        String(existingOrder?.currency || '').toUpperCase() !== 'INR' ||
        ['paid', 'attempted'].includes(String(existingOrder?.status || '').toLowerCase())
      ) {
        return res.status(409).json({
          success: false,
          code: 'PAYMENT_ORDER_STALE',
          message: 'The booking price or payment session changed. Please review the updated amount before paying again.',
        });
      }
      return res.json({ success: true, data: { keyId, booking, order: existingOrder } });
    }

    const order = await razorpayRequest({
      method: 'POST',
      path: '/v1/orders',
      body: {
        amount: amountPaise,
        currency: 'INR',
        receipt: booking.bookingId,
        notes: {
          bookingMongoId: String(booking._id),
          bookingId: booking.bookingId,
          service: booking.bookingType,
        },
      },
    });

    booking.paymentProvider = 'razorpay';
    booking.razorpayOrderId = order.id;
    booking.razorpayStatus = order.status || 'created';
    await booking.save();

    res.status(201).json({ success: true, data: { keyId, booking, order } });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Razorpay verification failed' });
  }
});

router.post('/razorpay/verify', optionalProtect, async (req, res) => {
  try {
    const { keySecret } = getRazorpayConfig();
    const bookingId = String(req.body?.bookingId || '').trim();
    const razorpayOrderId = String(req.body?.razorpay_order_id || '').trim();
    const razorpayPaymentId = String(req.body?.razorpay_payment_id || '').trim();
    const razorpaySignature = String(req.body?.razorpay_signature || '').trim();

    if (!bookingId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({ success: false, message: 'Razorpay payment response is incomplete' });
    }
    if (rejectInvalidObjectId(res, bookingId, 'booking id')) return;

    const booking = await findBookingForCustomerPayment(req, bookingId);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.razorpayOrderId !== razorpayOrderId) {
      return res.status(400).json({ success: false, message: 'Razorpay order does not match this booking' });
    }
    if (booking.paymentStatus === 'paid') {
      if (booking.razorpayPaymentId && booking.razorpayPaymentId !== razorpayPaymentId) {
        return res.status(409).json({ success: false, message: 'PAYMENT_ALREADY_PROCESSED' });
      }
      return res.json({ success: true, data: booking, message: 'PAYMENT_ALREADY_PROCESSED' });
    }
    if (['cancelled', 'expired', 'payment_failed', 'rejected_by_property', 'expired_property_no_response'].includes(String(booking.bookingStatus || ''))) {
      return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    }
    if (booking.bookingStatus === 'pending_property_confirmation') {
      return res.status(409).json({ success: false, message: 'Payment is available only after property acceptance' });
    }
    if (String(booking.propertyType || '').toLowerCase() === 'dharamshala' && booking.bookingStatus !== 'awaiting_customer_payment') {
      return res.status(409).json({ success: false, message: 'Dharamshala payment is available only after property acceptance' });
    }

    const signatureOk = verifyPaymentSignature({
      orderId: booking.razorpayOrderId,
      paymentId: razorpayPaymentId,
      signature: razorpaySignature,
      secret: keySecret,
    });
    if (!signatureOk) return res.status(400).json({ success: false, message: 'Razorpay payment signature mismatch' });

    const expectedPaise = rupeesToPaise(payableAmountForBooking(booking));
    let payment = await razorpayRequest({ path: `/v1/payments/${encodeURIComponent(razorpayPaymentId)}` });
    if (
      String(payment.order_id || '') !== String(booking.razorpayOrderId || '') ||
      Number(payment.amount || 0) !== expectedPaise ||
      String(payment.currency || '').toUpperCase() !== 'INR'
    ) {
      return res.status(400).json({ success: false, message: 'Razorpay amount verification failed' });
    }
    if (String(payment.status || '') === 'authorized') {
      payment = await razorpayRequest({
        method: 'POST',
        path: `/v1/payments/${encodeURIComponent(razorpayPaymentId)}/capture`,
        body: { amount: expectedPaise, currency: 'INR' },
      });
    }
    if (String(payment.status || '') !== 'captured') {
      return res.status(400).json({ success: false, message: `Razorpay payment is ${payment.status || 'not complete'}` });
    }

    const inventoryLocksValid = !isLodgingBooking(booking) || await hasExpectedInventoryLocks(booking);
    const holdExpired = Boolean(booking.paymentHoldExpiresAt && new Date(booking.paymentHoldExpiresAt).getTime() < Date.now());
    if (!inventoryLocksValid || holdExpired) {
      const reconciliation = await createOrGetPaymentReconciliation({
        targetType: 'booking',
        booking,
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        expectedAmount: expectedPaise,
        reason: 'provider_captured_inventory_incomplete',
        status: 'reconciliation_required',
      });
      await markReconciliationRequired(reconciliation, 'provider_captured_inventory_incomplete', {
        providerAmount: Number(payment.amount || 0),
        providerStatus: payment.status,
        currency: payment.currency,
        providerResponseMetadata: payment,
      });
      await enqueuePaymentReconciliation({
        targetType: 'booking',
        targetId: booking._id,
        paymentId: razorpayPaymentId,
      });
      booking.paymentStatus = 'reconciliation_required';
      booking.razorpayPaymentId = razorpayPaymentId;
      await booking.save();
      return res.status(409).json({
        success: false,
        message: 'Payment hold expired. Your payment was captured and flagged for urgent administrative confirmation.',
        code: 'PAYMENT_HOLD_EXPIRED_RECONCILIATION_REQUIRED',
      });
    }

    const updated = await markBookingPaid(booking, {
      paymentId: razorpayPaymentId,
      orderId: razorpayOrderId,
      signature: razorpaySignature,
      status: payment.status,
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
});

router.post('/razorpay/webhook', async (req, res) => {
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) return res.status(503).json({ success: false, message: 'Razorpay webhook is not configured' });

  const rawBody = Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
  const signature = String(req.headers['x-razorpay-signature'] || '');
  if (!verifyWebhookSignature({ rawBody, signature, secret: webhookSecret })) {
    return res.status(400).json({ success: false, message: 'Invalid Razorpay webhook signature' });
  }

  let event;
  try { event = JSON.parse(rawBody); } catch {
    return res.status(400).json({ success: false, message: 'Invalid webhook JSON' });
  }

  try {
    const { webhookEvent, duplicate, payloadHashChanged } = await persistRazorpayWebhookEvent({ event, rawBody });
    if (payloadHashChanged) {
      return res.status(409).json({ success: false, message: 'Duplicate Razorpay event id has a different payload' });
    }

    if (webhookEvent.status === 'processed') {
      return res.json({ success: true, duplicate: true });
    }

    const enqueueResult = await enqueueWebhookEvent(webhookEvent);
    if (!enqueueResult.queued) {
      // Compatibility path for development/tests where Redis is intentionally absent.
      // The durable MongoDB inbox record has already been persisted before processing.
      const processed = await processWebhookEventJob({
        webhookEventId: String(webhookEvent._id),
        provider: webhookEvent.provider,
        eventId: webhookEvent.eventId,
      });
      return res.json({ success: true, duplicate, queued: false, processed });
    }

    if (process.env.NODE_ENV === 'test') {
      const processed = await processWebhookEventJob({
        webhookEventId: String(webhookEvent._id),
        provider: webhookEvent.provider,
        eventId: webhookEvent.eventId,
      });
      return res.json({ success: true, duplicate, queued: true, processed });
    }

    return res.json({ success: true, duplicate, queued: true });
  } catch (err) {
    console.error('[razorpay.webhook]', err?.message || err);
    return res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Razorpay webhook processing failed' });
  }
});

router.get('/all', protect, authorizeAdminExplicit('view_finance'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const limitRaw = Number(req.query?.limit || 0);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(5000, Math.floor(limitRaw)) : 1000;

    const bookings = await Booking.find()
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('bookingId bookingType itemName userName userPhone userEmail totalAmount advanceAmount paymentMethod paymentProvider paymentStatus bookingStatus razorpayOrderId razorpayPaymentId partnerId partnerName createdAt')
      .lean();
    const auditEntry = await logAdminAction({
      actor: req.user,
      action: 'payment_records_accessed',
      targetEntityType: 'payment_directory',
      reason: 'Authorized payment records retrieval',
      metadata: { recordCount: bookings.length },
      req,
    });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment data access audit is temporarily unavailable' });
    res.json({ success: true, data: bookings });
  } catch (err) { res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Payment verification failed' }); }
});

router.get('/partner', protect, authorize('partner'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const limitRaw = Number(req.query?.limit || 0);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(2000, Math.floor(limitRaw)) : 500;

    const bookings = await Booking.find({ partnerId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .select('bookingId bookingType itemName userName userPhone userEmail totalAmount advanceAmount paymentMethod paymentProvider paymentStatus bookingStatus razorpayOrderId razorpayPaymentId partnerName createdAt')
      .lean();
    res.json({ success: true, data: bookings });
  } catch (err) { res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Payment rejection failed' }); }
});

router.get('/reconciliation', protect, authorizeAdminExplicit('view_reconciliation'), async (req, res) => {
  try {
    const query = {};
    for (const [param, field] of [
      ['status', 'reconciliationStatus'],
      ['targetType', 'targetType'],
      ['provider', 'provider'],
      ['orderId', 'orderId'],
      ['paymentId', 'paymentId'],
    ]) {
      if (req.query?.[param]) query[field] = String(req.query[param]).trim();
    }
    if (req.query?.bookingId) {
      if (rejectInvalidObjectId(res, String(req.query.bookingId), 'booking id')) return;
      query.bookingId = req.query.bookingId;
    }
    if (req.query?.modificationId) {
      if (rejectInvalidObjectId(res, String(req.query.modificationId), 'modification id')) return;
      query.modificationId = req.query.modificationId;
    }
    const limitRaw = Number(req.query?.limit || 100);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(200, Math.floor(limitRaw)) : 100;
    const skipRaw = Number(req.query?.skip || 0);
    const skip = Number.isFinite(skipRaw) && skipRaw > 0 ? Math.floor(skipRaw) : 0;
    const records = await PaymentReconciliation.find(query)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .select('-providerResponseMetadata')
      .lean();
    const auditEntry = await logAdminAction({
      actor: req.user,
      action: 'payment_reconciliation_accessed',
      targetEntityType: 'payment_reconciliation_directory',
      reason: 'Authorized payment reconciliation list retrieval',
      metadata: { recordCount: records.length },
      req,
    });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment reconciliation audit is temporarily unavailable' });
    res.json({ success: true, data: records });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Payment reconciliation lookup failed' });
  }
});

router.get('/reconciliation/:reconciliationId', protect, authorizeAdminExplicit('view_reconciliation'), async (req, res) => {
  try {
    const id = String(req.params.reconciliationId || '');
    if (rejectInvalidObjectId(res, id, 'payment reconciliation id')) return;
    const record = await PaymentReconciliation.findById(id).select('-providerResponseMetadata').lean();
    if (!record) return res.status(404).json({ success: false, message: 'Payment reconciliation not found' });
    const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_reconciliation_accessed', targetEntityType: 'payment_reconciliation', targetEntityId: record._id, reason: 'Authorized payment reconciliation detail retrieval', req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment reconciliation audit is temporarily unavailable' });
    res.json({ success: true, data: record });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Payment reconciliation lookup failed' });
  }
});

router.post('/reconciliation/:reconciliationId/retry', protect, authorizeAdminExplicit('manage_reconciliation'), async (req, res) => {
  try {
    const id = String(req.params.reconciliationId || '');
    if (rejectInvalidObjectId(res, id, 'payment reconciliation id')) return;
    const record = await PaymentReconciliation.findById(id);
    if (!record) return res.status(404).json({ success: false, message: 'Payment reconciliation not found' });
    if (['resolved', 'processing'].includes(String(record.reconciliationStatus || ''))) {
      return res.status(409).json({ success: false, message: 'Payment reconciliation cannot be retried in its current state' });
    }
    const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_reconciliation_updated', targetEntityType: 'payment_reconciliation', targetEntityId: record._id, beforeState: { status: record.reconciliationStatus }, afterState: { status: 'pending', action: 'retry' }, req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment reconciliation audit is temporarily unavailable' });
    record.reconciliationStatus = 'pending';
    record.nextCheckAt = new Date();
    record.failureReason = undefined;
    await record.save();
    const targetId = record.targetType === 'booking' ? record.bookingId : record.modificationId;
    const queued = await enqueuePaymentReconciliation({
      targetType: record.targetType,
      targetId,
      paymentId: record.paymentId,
    });
    res.json({ success: true, data: sanitizeFinanceRecord(record), queued });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Payment reconciliation retry failed' });
  }
});

router.post('/reconciliation/:reconciliationId/resolve', protect, authorizeAdminExplicit('manage_reconciliation'), async (req, res) => {
  try {
    const id = String(req.params.reconciliationId || '');
    if (rejectInvalidObjectId(res, id, 'payment reconciliation id')) return;
    const action = String(req.body?.action || '').trim();
    if (!['ignore'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Unsupported reconciliation resolution action' });
    }
    const record = await PaymentReconciliation.findById(id);
    if (!record) return res.status(404).json({ success: false, message: 'Payment reconciliation not found' });
    if (record.reconciliationStatus === 'resolved') {
      return res.status(409).json({ success: false, message: 'Resolved reconciliation cannot be manually changed' });
    }
    const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_reconciliation_updated', targetEntityType: 'payment_reconciliation', targetEntityId: record._id, beforeState: { status: record.reconciliationStatus }, afterState: { status: 'ignored', action }, reason: 'Authorized admin resolved reconciliation as ignored', req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment reconciliation audit is temporarily unavailable' });
    record.reconciliationStatus = 'ignored';
    record.reason = String(req.body?.reason || 'admin_ignored_reconciliation').slice(0, 300);
    record.resolvedAt = new Date();
    record.nextCheckAt = undefined;
    await record.save();
    res.json({ success: true, data: sanitizeFinanceRecord(record) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Payment reconciliation resolution failed' });
  }
});

router.get('/refunds/reconciliation', protect, authorizeAdminExplicit('view_refunds'), async (req, res) => {
  try {
    const operations = await RefundOperation.find({
      status: 'reconciliation_required',
    }).sort({ updatedAt: -1 }).limit(100).select('-providerResponseMetadata -lastError').lean();
    const auditEntry = await logAdminAction({ actor: req.user, action: 'refund_records_accessed', targetEntityType: 'refund_reconciliation_directory', reason: 'Authorized refund reconciliation list retrieval', metadata: { recordCount: operations.length }, req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Refund data access audit is temporarily unavailable' });
    res.json({ success: true, data: operations });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Refund reconciliation lookup failed' });
  }
});

router.post('/refunds/:refundOperationId/reconcile', protect, authorizeAdminExplicit('manage_reconciliation'), async (req, res) => {
  try {
    const id = String(req.params.refundOperationId || '');
    if (rejectInvalidObjectId(res, id, 'refund operation id')) return;
    const operation = await RefundOperation.findById(id);
    if (!operation) return res.status(404).json({ success: false, message: 'Refund operation not found' });
    const auditEntry = await logAdminAction({ actor: req.user, action: 'refund_operation_updated', targetEntityType: 'refund_operation', targetEntityId: operation._id, beforeState: { status: operation.status }, afterState: { action: 'reconcile' }, req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Refund operation audit is temporarily unavailable' });
    const reconciled = await reconcileRefundOperation(operation);
    res.json({ success: true, data: sanitizeFinanceRecord(reconciled) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Refund reconciliation failed' });
  }
});

router.put('/:id/verify', protect, authorizeAdminExplicit('approve_payments'), async (req, res) => {
  try {
    const existing = await Booking.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Not found' });
    if (existing.paymentProvider === 'razorpay') {
      return res.status(400).json({ success: false, message: 'Razorpay payments are verified automatically by server/webhook.' });
    }
    const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_manually_verified', targetEntityType: 'booking', targetEntityId: existing._id, beforeState: { paymentStatus: existing.paymentStatus }, afterState: { paymentStatus: 'paid' }, reason: 'Manual UPI payment verified by admin', req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment verification audit is temporarily unavailable' });
    const booking = await markBookingPaymentPaid(existing, {
      paymentProvider: 'manual_upi',
      actorId: req.user._id,
      actorRole: 'admin',
      reason: 'payment_admin_verified',
    });
    const { ensureBookingInvoiceNotification } = require('../utils/notificationDelivery');
    await ensureBookingInvoiceNotification(booking);
    res.json({ success: true, data: booking });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

router.put('/:id/reject', protect, authorizeAdminExplicit('approve_payments'), async (req, res) => {
  try {
    const existing = await Booking.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Not found' });
    if (existing.paymentProvider === 'razorpay') {
      return res.status(400).json({ success: false, message: 'Razorpay payments are updated automatically by server/webhook.' });
    }
    const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_manually_rejected', targetEntityType: 'booking', targetEntityId: existing._id, beforeState: { paymentStatus: existing.paymentStatus }, afterState: { paymentStatus: 'rejected' }, reason: 'Manual UPI payment rejected by admin', req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment rejection audit is temporarily unavailable' });
    const booking = await markBookingPaymentFailed(existing, {
      paymentProvider: 'manual_upi',
      status: 'rejected',
      actorId: req.user._id,
      actorRole: 'admin',
      reason: 'payment_admin_rejected',
    });
    res.json({ success: true, data: booking });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

module.exports = router;
