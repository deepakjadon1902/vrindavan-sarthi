const express = require('express');
const Booking = require('../models/Booking');
const Hotel = require('../models/Hotel');
const RoomType = require('../models/RoomType');
const RoomUnit = require('../models/RoomUnit');
const RoomUnitBlock = require('../models/RoomUnitBlock');
const RoomUnitBookingDay = require('../models/RoomUnitBookingDay');
const Cab = require('../models/Cab');
const CabFare = require('../models/CabFare');
const Tour = require('../models/Tour');
const User = require('../models/User');
const { protect, optionalProtect, authorize, authorizeAdmin, authorizeAdminExplicit, hasAdminPermission } = require('../middleware/auth');
const { logAdminAction } = require('../utils/adminAuditLogger');
const { filterAdminFinancialResponse } = require('../utils/adminFinanceResponse');
const { qrVerificationRateLimiter } = require('../middleware/rateLimit');
const { recordBookingAudit } = require('../utils/bookingAudit');
const { canSettleToBank } = require('../utils/partnerBankSecurity');

const { parseDateOnlyToUTC, isValidDate, enumerateDatesUTC } = require('../utils/date');
const { generateBookingInvoicePdf } = require('../utils/customerMessages');
const { getNextBookingId, deriveStableNumericId } = require('../utils/idAllocation');
const {
  assertValidBookingTransition,
  transitionBookingStatus,
  getPaymentHoldExpiresAt,
  releaseBookingInventory,
  markBookingPaymentPaid,
  markBookingPaymentFailed,
  repairPaidAwaitingCustomerPaymentBookings,
  expirePendingBookings,
  tryReserveRoomUnitsForBooking,
} = require('../utils/reservationLifecycle');
const {
  LEGACY_GENERIC_BOOKING_TYPES,
  normalizeBookingType,
  isLodgingBookingType,
  rejectInvalidObjectId,
  pickAllowed,
} = require('../utils/security');
const { sendSms } = require('../utils/sms');
const {
  ensureBookingCancellationNotification,
  ensureBookingConfirmedAlarmNotifications,
  ensureBookingCreatedNotifications,
  ensureBookingRequiresActionAlarmNotifications,
  ensureDharamshalaPropertyReviewAlarmNotifications,
  ensureBookingInvoiceNotification,
} = require('../utils/notificationDelivery');
const {
  getPaymentOption,
  buildMoneyFields,
} = require('../utils/pricing');
const { createBookingQuote } = require('../utils/rateEngine');
const {
  createDharamshalaRequest,
  acceptDharamshalaRequest,
  rejectDharamshalaRequest,
} = require('../utils/dharamshalaLifecycle');
const {
  buildModificationPreview,
  createModification,
  verifyModificationPayment,
  executeBookingRefund,
} = require('../utils/bookingModification');
const {
  resolveBookingCustomer,
  withGuestAccountReminder,
  withGuestAccessToken,
  getGuestAccessTokenFromRequest,
  hashGuestAccessToken,
  isGuestTokenExpired,
  linkCustomerGuestBookings,
} = require('../utils/guestBookingAccess');
const {
  getScheduledCheckInDateTime,
  calculateCancellationRefund,
  evaluateNoShowEligibility,
  calculateNoShowSettlement,
} = require('../utils/cancellationPolicy');
const {
  createBookingPolicySnapshot,
  createDharamshalaFeeSnapshot,
  calculateRefund,
} = require('../services/refundCalculationService');
const router = express.Router();

const BOOKABLE_ROOM_STATUSES = ['active', 'available'];
const PARTNER_NON_ACTIONABLE_BOOKING_STATUSES = ['pending', 'awaiting_customer_payment', 'expired', 'failed', 'cancelled'];
const isPartnerActionableBooking = (booking) => {
  const status = String(booking?.bookingStatus || '');
  return !PARTNER_NON_ACTIONABLE_BOOKING_STATUSES.includes(status)
    || (String(booking?.propertyType || '').toLowerCase() === 'dharamshala' && status === 'pending_property_confirmation');
};
const propertyTermsSectionKeys = [
  'generalTerms',
  'checkInRequirements',
  'checkOutRules',
  'cancellationPolicy',
  'guestPolicies',
  'idVerificationRequirements',
  'ageRestrictions',
  'propertyRules',
  'additionalInstructions',
];

const normalizeTermsSections = (sections = {}) => {
  const normalized = {};
  for (const key of propertyTermsSectionKeys) normalized[key] = String(sections?.[key] || '').trim();
  return normalized;
};

const hasAnyTermsText = (sections = {}) => propertyTermsSectionKeys.some((key) => String(sections?.[key] || '').trim());

const getActivePropertyTermsSnapshot = (hotel, userId) => {
  const terms = hotel?.propertyTerms || {};
  const sections = normalizeTermsSections(terms.sections || {});
  const version = Number(terms.currentVersion || 0);
  if (!terms.isActive || !version || !hasAnyTermsText(sections)) return null;
  return {
    accepted: true,
    propertyId: hotel._id,
    customerId: userId,
    version,
    acceptedAt: new Date(),
    sections,
  };
};

const stripLargeInlineImage = (value) => {
  const v = typeof value === 'string' ? value : '';
  if (!v) return '';
  if (v.startsWith('data:') && v.length > 2048) return '';
  return v;
};

const normalizeGender = (v) => {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'male' || s === 'm') return 'male';
  if (s === 'female' || s === 'f') return 'female';
  if (s === 'other' || s === 'o') return 'other';
  return null;
};

const generateBookingCode = () => {
  const year = new Date().getFullYear();
  return `VVS-${year}-${String(Math.floor(10000 + Math.random() * 90000))}`;
};

const getBillingModelForBookingType = (bookingType) => {
  if (bookingType === 'cab') return 'taxi_direct';
  if (bookingType === 'tour') return 'tour_direct';
  if (bookingType === 'hotel' || bookingType === 'room' || bookingType === 'room_type') return 'hotel_marketplace';
  return 'hotel_marketplace';
};

const findBookingHotel = async (bookingType, body) => {
  const hotelId = String(body?.hotelId || '').trim();
  const roomTypeId = String(body?.roomTypeId || '').trim();
  const itemId = String(body?.itemId || '').trim();

  if (hotelId) return Hotel.findById(hotelId).select('propertyType partnerId partnerName partnerPhone platform_commission_percentage').lean();
  if (bookingType === 'hotel' && itemId) return Hotel.findById(itemId).select('propertyType partnerId partnerName partnerPhone platform_commission_percentage').lean();
  if ((bookingType === 'room_type' || bookingType === 'room') && (roomTypeId || itemId)) {
    const roomType = await RoomType.findById(roomTypeId || itemId).select('hotelId').lean();
    if (roomType?.hotelId) return Hotel.findById(roomType.hotelId).select('propertyType partnerId partnerName partnerPhone platform_commission_percentage').lean();
  }
  return null;
};

const normalize = (v) => String(v || '').trim();
const isPartnerOwnedBooking = (booking) => Boolean(booking?.partnerId);
const normalizeLocationKey = (v) => normalize(v).replace(/\s+/g, ' ');
const comparableKey = (v) => normalizeLocationKey(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const vehicleKey = (v) => comparableKey(v).replace(/\b(seater|seat|seats|cab|car|taxi|vehicle)\b/g, '').replace(/\s+/g, ' ').trim();

const calcCabFare = ({ baseFare }) => {
  const base = Number(baseFare || 0);
  return { base, included: 0, extraCharge: 0, pax: 0, extraPersons: 0, extra: 0, total: Math.max(0, base) };
};

const findCabFareRule = async ({ pickupLocation, dropLocation, cabType }) => {
  const exact = await CabFare.findOne({ pickupLocation, dropLocation, cabType, status: 'active' }).lean();
  if (exact) return exact;
  const pickupKey = comparableKey(pickupLocation);
  const dropKey = comparableKey(dropLocation);
  const cabKey = vehicleKey(cabType);
  const fares = await CabFare.find({ status: 'active' }).lean();
  return fares.find((fare) => {
    const fareCabKey = vehicleKey(fare.cabType);
    return comparableKey(fare.pickupLocation) === pickupKey &&
      comparableKey(fare.dropLocation) === dropKey &&
      (fareCabKey === cabKey || fareCabKey.includes(cabKey) || cabKey.includes(fareCabKey));
  }) || null;
};

const cancellationMoney = (totalAmount) => {
  const total = Math.max(0, Math.round(Number(totalAmount || 0)));
  const cancellationDeductionPercent = 12;
  const cancellationDeductionAmount = Math.round((total * cancellationDeductionPercent) / 100);
  return {
    cancellationDeductionPercent,
    cancellationDeductionAmount,
    refundableAmount: Math.max(0, total - cancellationDeductionAmount),
  };
};

const enqueueBookingNotifications = async (booking, { invoice = false, partnerAlert = true, background = false } = {}) => {
  const run = async () => {
    if (invoice) {
      await ensureBookingInvoiceNotification(booking);
    }
    await ensureBookingCreatedNotifications(booking, { partnerAlert });
    await ensureBookingRequiresActionAlarmNotifications(booking);
  };

  if (background) {
    setImmediate(() => {
      run().catch((err) => {
        console.warn('[booking.notification_enqueue_failed]', JSON.stringify({
          bookingId: booking?._id,
          bookingCode: booking?.bookingId,
          error: err?.message || String(err),
          timestamp: new Date().toISOString(),
        }));
      });
    });
    return;
  }

  await run();
};

const bookingDetailFields = [
  'bookingId bookingType itemId itemName itemImage userId userName userEmail userPhone isGuestBooking partnerId partnerName partnerPhone partnerEmail partnerWhatsapp',
  'service_billing_model propertyType paymentMode propertyPaymentChoice dharamshalaAmount vrindavanSarthiServiceFee amountPaidOnline amountPayableAtProperty amountPaidToProperty balanceCollections requestExpiresAt propertyRespondedAt propertyDecisionRole propertyDecisionReason',
  'hotelId roomTypeId ratePlanId ratePlanName ratePlanCode ratePlanMealPlan nightlyBreakdown roomUnitId roomUnitIds roomNumber roomNumbers roomQuantity checkIn checkOut guests',
  'pickupLocation dropLocation pickupDate pickupTime cabType cabFareTotal tollOption',
  'assignedVehicleName assignedVehicleType assignedDriverName assignedDriverPhone assignedDriverEmail',
  'displayBookingId propertyId categoryId roomId customerFullName customerMobile customerEmail customerOrigin arrivalMode vehicleNumber arrivalTime',
  'totalAdults totalChildren hasPet guestDetails',
  'baseAmount taxPercent taxAmount checkoutSubtotal convenienceFeePercent convenienceFeeAmount totalAmount advanceAmount balanceAmount advancePercent paymentOption',
  'base_amount hotel_gst_amount convenience_fee customer_total advance_paid balance_at_property commission_rate commission_amount payment_gateway_fee gross_for_hotel hotel_net_payout payout_status hotel_gstin hotel_invoice_number',
  'platformCommissionPercent platformCommissionAmount grossForHotel paymentGatewayFeeAmount partnerNetPayout',
  'paymentMethod paymentStatus bookingStatus verificationStage partnerPaymentVerified adminPaymentVerified upiTransactionId paymentProvider razorpayOrderId razorpayPaymentId razorpayStatus paidAt additionalInfo',
  'paymentHoldExpiresAt confirmedAt checkedInAt checkedOutAt checkedInByPartnerId checkedInByPartnerName guestDigitalSignature paymentFailedAt expiredAt inventoryReleasedAt statusHistory pricingSnapshot paymentOrderHistory',
  'acceptedPropertyTerms cancellationPolicySnapshot dharamshalaFeeSnapshot cancellationResponsibility cancellationExplanation cancellationFaultOverrideReason refundProviderReference',
  'isWaitlisted waitlistAssignedAt cancellationRequested cancellationReason cancellationRequestedAt cancellationReviewedByAdmin cancelledByRole cancelledByName cancelledAt cancellationDetails cancellationDeductionPercent cancellationDeductionAmount refundableAmount refundId refundAmount refundStatus refundRequestedAt refundProcessedAt refundFailureReason refundReconciliationState createdAt',
].join(' ');

const FINANCIAL_BOOKING_FIELDS = [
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
  'refundReconciliationState', 'payout_status',
];

const omitFinanceFields = (record) => {
  for (const field of FINANCIAL_BOOKING_FIELDS) delete record[field];
  return record;
};

const requirePermissionForAdmin = (permission) => (req, res, next) => {
  if (req.user?.role !== 'admin') return next();
  return authorizeAdminExplicit(permission)(req, res, next);
};

const requireBookingStatusPermission = (req, res, next) => {
  const requestedStatus = normalize(req.body?.bookingStatus || req.body?.status);
  const permission = requestedStatus === 'settled' ? 'manage_settlements' : 'manage_bookings';
  return authorizeAdminExplicit(permission)(req, res, next);
};

router.param('id', (req, res, next, id) => {
  // Routes GET /:id and GET /:id/invoice intentionally resolve both MongoDB _id and alphanumeric bookingId
  const normalizedPath = String(req.path || '').replace(/\/+$/, '');
  const isInvoiceOrRead = req.method === 'GET' && (normalizedPath === `/${id}` || normalizedPath === `/${id}/invoice`);
  if (isInvoiceOrRead) {
    const cleanId = String(id || '').trim();
    if (!cleanId || cleanId.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
      return res.status(400).json({ success: false, message: 'Invalid booking id' });
    }
    return next();
  }

  if (rejectInvalidObjectId(res, id, 'booking id')) return;
  next();
});

const sanitizeCustomerBooking = (booking) => {
  if (!booking) return booking;
  const plain = typeof booking.toObject === 'function' ? booking.toObject() : { ...booking };
  const isDharamshala = String(plain.propertyType || '').toLowerCase() === 'dharamshala';
  const partnerAccepted = ['awaiting_customer_payment', 'confirmed', 'checked_in', 'checked_out', 'completed', 'settled'].includes(String(plain.bookingStatus || ''));
  const canShowPartnerContact = isDharamshala ? partnerAccepted : plain.bookingStatus === 'confirmed';
  if (!canShowPartnerContact) {
    plain.partnerName = '';
    plain.partnerPhone = '';
    plain.partnerEmail = '';
    plain.partnerWhatsapp = '';
  }
  delete plain.guestAccessTokenHash;
  delete plain.roomUnitId;
  delete plain.roomUnitIds;
  delete plain.roomNumber;
  delete plain.roomNumbers;
  delete plain.platformCommissionPercent;
  delete plain.platformCommissionAmount;
  delete plain.commission_rate;
  delete plain.commission_amount;
  delete plain.grossForHotel;
  delete plain.gross_for_hotel;
  delete plain.paymentGatewayFeeAmount;
  delete plain.payment_gateway_fee;
  delete plain.partnerNetPayout;
  delete plain.hotel_net_payout;
  if (isDharamshala && !partnerAccepted) {
    for (const key of [
      'dharamshalaAmount',
      'vrindavanSarthiServiceFee',
      'amountPaidOnline',
      'amountPayableAtProperty',
      'amountPaidToProperty',
      'baseAmount',
      'base_amount',
      'checkoutSubtotal',
      'customer_total',
      'totalAmount',
      'advanceAmount',
      'advance_paid',
      'balanceAmount',
      'balance_at_property',
    ]) {
      delete plain[key];
    }
  }
  return plain;
};

// Create cab booking (authenticated user)
// Body: { fullName, mobileNumber, pickupLocation, dropLocation, pickupDate, pickupTime, passengers, cabType, tollOption, upiTransactionId }
router.post('/cab', protect, async (req, res) => {
  try {
    const fullName = normalize(req.body?.fullName) || normalize(req.body?.customerFullName) || normalize(req.user?.name);
    const mobileNumber = normalize(req.body?.mobileNumber) || normalize(req.body?.customerMobile) || normalize(req.user?.phone);
    let pickupLocation = normalizeLocationKey(req.body?.pickupLocation);
    let dropLocation = normalizeLocationKey(req.body?.dropLocation);
    const pickupDate = normalize(req.body?.pickupDate);
    const pickupTime = normalize(req.body?.pickupTime);
    let cabType = normalize(req.body?.cabType);
    const cabFareRuleId = normalize(req.body?.cabFareRuleId);
    const passengers = Number(req.body?.passengers || req.body?.persons || req.body?.guests || 1);
    const tollOptionInput = normalize(req.body?.tollOption).toLowerCase();
    const tollOption = tollOptionInput === 'included' || tollOptionInput === 'tolls_included'
      ? 'included'
      : tollOptionInput === 'excluded' || tollOptionInput === 'tolls_excluded'
        ? 'excluded'
        : '';
    const upiTransactionId = normalize(req.body?.upiTransactionId);

    if (!fullName || !mobileNumber) return res.status(400).json({ success: false, message: 'Full Name and Mobile Number are required' });
    if (!pickupLocation || !dropLocation || !pickupDate || !pickupTime || !cabType) {
      return res.status(400).json({ success: false, message: 'pickupLocation, dropLocation, pickupDate, pickupTime, and cabType are required' });
    }
    if (!Number.isFinite(passengers) || passengers < 1) return res.status(400).json({ success: false, message: 'Invalid number of passengers' });
    if (!upiTransactionId) return res.status(400).json({ success: false, message: 'UPI transaction ID is required for the 30% advance payment' });
    if (cabFareRuleId && rejectInvalidObjectId(res, cabFareRuleId, 'cabFareRuleId')) return;

    let rule = cabFareRuleId ? await CabFare.findOne({ _id: cabFareRuleId, status: 'active' }).lean() : null;
    if (rule) {
      pickupLocation = rule.pickupLocation;
      dropLocation = rule.dropLocation;
      cabType = rule.cabType;
    } else {
      rule = await findCabFareRule({ pickupLocation, dropLocation, cabType });
    }
    if (!rule) return res.status(404).json({ success: false, message: 'Fare not set for this route/vehicle' });

    const breakdown = calcCabFare(rule);
    const paymentOption = getPaymentOption(req.body?.paymentOption || 'advance_30', ['advance_30']);
    if (!paymentOption) return res.status(400).json({ success: false, message: 'Cab bookings only support 30% advance online payment' });
    const money = buildMoneyFields({ subtotal: breakdown.total, baseAmount: breakdown.total, taxAmount: 0, paymentOption, gatewayFeeAmount: req.body?.paymentGatewayFeeAmount });
    const bookingId = generateBookingCode();
    const displayBookingId = await getNextBookingId();

    const booking = await Booking.create({
      bookingId,
      displayBookingId,
      bookingType: 'cab',
      service_billing_model: 'taxi_direct',
      itemId: 'cab_request',
      itemName: `${pickupLocation} → ${dropLocation} (${cabType})`,
      itemImage: '/placeholder.svg',

      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      userPhone: req.user.phone,

      checkIn: parseDateOnlyToUTC(pickupDate),
      guests: passengers,

      customerFullName: fullName,
      customerMobile: mobileNumber,
      customerEmail: normalize(req.user.email),

      pickupLocation,
      dropLocation,
      pickupDate,
      pickupTime,
      cabType,
      cabFareRuleId: rule._id,
      cabFareBase: breakdown.base,
      cabFareExtra: breakdown.extra,
      cabFareTotal: breakdown.total,
      ...(tollOption ? { tollOption } : {}),

      baseAmount: breakdown.total,
      taxPercent: 0,
      taxAmount: 0,
      ...money,
      paymentMethod: 'online',
      paymentStatus: 'pending',
      bookingStatus: 'pending',
      paymentHoldExpiresAt: getPaymentHoldExpiresAt(),
      verificationStage: 'pending_admin',
      upiTransactionId,
      additionalInfo: `30% advance submitted by UPI. Balance INR ${money.balanceAmount.toLocaleString('en-IN')} payable later.`,
    });

    await enqueueBookingNotifications(booking, { partnerAlert: true });
    res.status(201).json({ success: true, data: booking });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Booking update failed' });
  }
});

// Create booking for a room type (logged-in or guest customer)
// Body: { hotelId, roomTypeId, checkIn, checkOut, customerFullName, customerMobile, customerEmail, totalAdults, totalChildren, paymentMethod, totalAmount, upiTransactionId? }
router.post('/room-type', optionalProtect, async (req, res) => {
  try {
    const hotelId = String(req.body?.hotelId || '').trim();
    const roomTypeId = String(req.body?.roomTypeId || '').trim();
    if (!hotelId || !roomTypeId) return res.status(400).json({ success: false, message: 'hotelId and roomTypeId are required' });
    if (rejectInvalidObjectId(res, hotelId, 'hotelId')) return;
    if (rejectInvalidObjectId(res, roomTypeId, 'roomTypeId')) return;

    const hotel = await Hotel.findById(hotelId).lean();
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });
    if (hotel.approvalStatus !== 'approved' || hotel.status !== 'active') {
      return res.status(403).json({
        success: false,
        message: 'This property is not live for accepting reservations.',
      });
    }
    if (hotel.partnerId) {
      const partner = await User.findOne({
        _id: hotel.partnerId,
        role: 'partner',
        partnerStatus: 'approved',
        isSuspended: { $ne: true },
      }).select('_id').lean();
      if (!partner) {
        return res.status(403).json({
          success: false,
          message: 'This property is temporarily unavailable while partner verification is being updated.',
        });
      }
    }

    const roomType = await RoomType.findOne({ _id: roomTypeId, hotelId: hotel._id, status: 'active' }).lean();
    if (!roomType) return res.status(404).json({ success: false, message: 'Room type not found' });

    const checkIn = parseDateOnlyToUTC(String(req.body?.checkIn || ''));
    const checkOut = parseDateOnlyToUTC(String(req.body?.checkOut || ''));
    if (!isValidDate(checkIn) || !isValidDate(checkOut) || checkIn >= checkOut) {
      return res.status(400).json({ success: false, message: 'Valid checkIn and checkOut are required' });
    }

    const customerFullName = String(req.body?.customerFullName || '').trim();
    const customerMobile = String(req.body?.customerMobile || '').trim();
    const customerEmail = String(req.body?.customerEmail || '').trim();
    if (!customerFullName || !customerMobile || !customerEmail) {
      return res.status(400).json({ success: false, message: 'customerFullName, customerMobile and customerEmail are required' });
    }
    const bookingCustomer = await resolveBookingCustomer({
      req,
      customerFullName,
      customerMobile,
      customerEmail,
      bookingDates: { checkIn, checkOut, createdAt: new Date() },
    });
    const customerUser = bookingCustomer.user;
    const idempotencyKey = String(req.get('Idempotency-Key') || req.body?.idempotencyKey || '').trim().slice(0, 128);
    if (idempotencyKey && !bookingCustomer.isGuestBooking) {
      const existing = await Booking.findOne({ userId: customerUser._id, idempotencyKey });
      if (existing) {
        return res.json({
          success: true,
          data: withGuestAccessToken(sanitizeCustomerBooking(existing), ''),
          idempotent: true,
          message: 'Existing booking attempt restored.',
        });
      }
    }
    const acceptedTermsSnapshot = getActivePropertyTermsSnapshot(hotel, customerUser._id);
    if (acceptedTermsSnapshot) {
      const accepted = Boolean(req.body?.propertyTermsAccepted);
      const acceptedVersion = Number(req.body?.acceptedPropertyTermsVersion || 0);
      if (!accepted || acceptedVersion !== acceptedTermsSnapshot.version) {
        return res.status(400).json({
          success: false,
          message: 'Please read and accept this property terms and policies before booking.',
        });
      }
    }

    const totalAdults = Number(req.body?.totalAdults || 0);
    const totalChildren = Number(req.body?.totalChildren || 0);
    const roomQuantity = Math.min(20, Math.max(1, Math.floor(Number(req.body?.roomQuantity || 1))));
    if (!Number.isFinite(totalAdults) || totalAdults < 1) return res.status(400).json({ success: false, message: 'At least 1 adult is required' });
    if (!Number.isFinite(totalChildren) || totalChildren < 0) return res.status(400).json({ success: false, message: 'Invalid totalChildren' });

    const maxAdultsForBooking = Math.max(1, Number(roomType.maxAdults || 1)) * roomQuantity;
    const maxChildrenForBooking = Math.max(0, Number(roomType.maxChildren || 0)) * roomQuantity;
    if (totalAdults > maxAdultsForBooking) return res.status(400).json({ success: false, message: `Max adults for ${roomQuantity} room(s) is ${maxAdultsForBooking}` });
    if (totalChildren > maxChildrenForBooking) return res.status(400).json({ success: false, message: `Max children for ${roomQuantity} room(s) is ${maxChildrenForBooking}` });

    const hasPet = Boolean(req.body?.hasPet);
    if (hasPet && !hotel.petsAllowed) return res.status(400).json({ success: false, message: 'Pets are not allowed at this hotel' });

    const guestDetailsInput = Array.isArray(req.body?.guestDetails) ? req.body.guestDetails : [];
    const guestDetails = guestDetailsInput
      .map((g) => ({
        type: String(g?.type || '').trim().toLowerCase(),
        name: String(g?.name || '').trim(),
        age: Number(g?.age || 0),
        gender: normalizeGender(g?.gender),
      }))
      .filter((g) => (g.type === 'adult' || g.type === 'child') && g.name && Number.isFinite(g.age) && g.age > 0);

    if (guestDetailsInput.length > 0) {
      const adultCountFromDetails = guestDetails.filter((g) => g.type === 'adult').length;
      const childCountFromDetails = guestDetails.filter((g) => g.type === 'child').length;
      if (adultCountFromDetails !== totalAdults || childCountFromDetails !== totalChildren) {
        return res.status(400).json({ success: false, message: 'guestDetails must include name/age for each adult/child when provided' });
      }
    }

    const daysToReserve = enumerateDatesUTC(checkIn, checkOut);
    if (daysToReserve.length <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid date range' });
    }

    const isDharamshala = String(hotel.propertyType || '').trim().toLowerCase() === 'dharamshala';
    // Confirmed business rules:
    // - Commercial hotels: instant booking is permitted ONLY when explicitly enabled by an administrator for the property.
    // - Homestays: booking mode is configurable by an administrator per property (instant vs request).
    // - Dharamshalas: manual property approval is mandatory (always uses property review request flow).
    const isInstantEligible = !isDharamshala && (hotel.bookingMode ? hotel.bookingMode === 'instant' : Boolean(hotel.instantBookingEnabled));

    if (!isInstantEligible) {
      const result = await createDharamshalaRequest({
        req,
        hotel,
        roomType,
        checkIn,
        checkOut,
        roomQuantity,
        totalAdults,
        totalChildren,
        hasPet,
        guestDetails,
        customerFullName,
        customerMobile,
        customerEmail,
        acceptedTermsSnapshot,
        customerUser,
        isGuestBooking: bookingCustomer.isGuestBooking,
        guestAccessTokenHash: bookingCustomer.guestAccessTokenHash,
        guestAccessTokenExpiresAt: bookingCustomer.guestAccessTokenExpiresAt,
      });
      try {
        await ensureDharamshalaPropertyReviewAlarmNotifications(result.booking);
        await enqueueBookingNotifications(result.booking, { partnerAlert: !result.idempotent, background: true });
      } catch (notifyErr) {
        console.warn('[property.request.notification_failed]', notifyErr?.message || notifyErr);
      }
      return res.status(result.idempotent ? 200 : 201).json({
        success: true,
        data: withGuestAccountReminder(
          withGuestAccessToken(sanitizeCustomerBooking(result.booking), result.idempotent ? '' : bookingCustomer.guestAccessToken),
          result.idempotent ? null : bookingCustomer.guestAccountReminder
        ),
        idempotent: result.idempotent,
        message: isDharamshala
          ? 'Dharamshala request submitted. The property will confirm availability before any online payment.'
          : 'Booking request submitted. The property will confirm availability before payment.',
      });
    }

    // Server-side quote calculation (date rates + existing GST/fee formulas).
    const paymentOption = isDharamshala ? 'full_100' : getPaymentOption(req.body?.paymentOption, ['advance_30', 'full_100']);
    if (!paymentOption) return res.status(400).json({ success: false, message: 'Please select 30% advance or 100% full online payment' });
    if (isDharamshala && req.body?.paymentOption && String(req.body.paymentOption).trim() !== 'full_100') {
      return res.status(400).json({ success: false, message: 'Dharamshala bookings require 100% full online payment' });
    }
    const paymentProvider = String(req.body?.paymentProvider || '').trim().toLowerCase() === 'razorpay' ? 'razorpay' : 'manual_upi';
    const upiTransactionId = String(req.body?.upiTransactionId || '').trim();
    if (paymentProvider !== 'razorpay' && !upiTransactionId) {
      return res.status(400).json({ success: false, message: 'UPI transaction ID is required for online payment' });
    }

    const quoteResult = await createBookingQuote({
      hotelId: hotel._id,
      roomTypeId: roomType._id,
      ratePlanId: req.body?.ratePlanId,
      checkIn,
      checkOut,
      roomQuantity,
      adults: totalAdults,
      children: totalChildren,
      hasPet,
      paymentOption,
      checkInventory: false,
    });
    const money = quoteResult.money;
    const ratePlan = quoteResult.ratePlan;
    const quote = quoteResult.quote;
    const requestedQuoteId = String(req.body?.quoteId || '').trim();
    const requestedPricingRevision = String(req.body?.pricingRevision || '').trim();
    const requestedQuoteExpiresAt = String(req.body?.quoteExpiresAt || '').trim();
    if (requestedQuoteExpiresAt) {
      const requestedExpiry = new Date(requestedQuoteExpiresAt);
      if (!Number.isFinite(requestedExpiry.getTime()) || requestedExpiry.getTime() <= Date.now()) {
        return res.status(409).json({
          success: false,
          code: 'QUOTE_EXPIRED_REPRICE_REQUIRED',
          message: 'Your booking quote has expired. Please review the latest price before continuing.',
        });
      }
    }
    if (requestedQuoteId && requestedQuoteId !== quote.quoteId) {
      return res.status(409).json({
        success: false,
        code: 'QUOTE_CHANGED_REVIEW_REQUIRED',
        message: 'The room price changed. Please review the updated quote before continuing.',
      });
    }
    if (requestedPricingRevision && requestedPricingRevision !== quote.pricingRevision) {
      return res.status(409).json({
        success: false,
        code: 'QUOTE_CHANGED_REVIEW_REQUIRED',
        message: 'The room price changed. Please review the updated quote before continuing.',
      });
    }
    const { baseAmount, taxPercent, taxAmount } = money;
    const pricingSnapshot = {
      quoteId: quote.quoteId,
      pricingRevision: quote.pricingRevision,
      quotedAt: quote.quotedAt,
      quoteExpiresAt: quote.quoteExpiresAt,
      currency: quote.currency || 'INR',
      ratePlanId: ratePlan._id,
      ratePlanName: ratePlan.name,
      ratePlanCode: ratePlan.code,
      nights: quote.nights,
      roomQuantity: quote.roomQuantity,
      baseAmount: money.baseAmount,
      taxPercent: money.taxPercent,
      taxAmount: money.taxAmount,
      checkoutSubtotal: money.checkoutSubtotal,
      convenienceFeePercent: money.convenienceFeePercent,
      convenienceFeeAmount: money.convenienceFeeAmount,
      totalAmount: money.totalAmount,
      payableAmount: money.advanceAmount,
      balanceAmount: money.balanceAmount,
      paymentOption: money.paymentOption,
      nightlyBreakdown: quote.nightlyBreakdown,
    };

    const units = await RoomUnit.find({ roomTypeId: roomType._id, status: { $in: BOOKABLE_ROOM_STATUSES } }).sort({ number: 1 }).lean();
    if (!units.length) return res.status(409).json({ success: false, message: 'No rooms available for selected dates' });
    if (roomQuantity > units.length) {
      return res.status(400).json({
        success: false,
        message: `Only ${units.length} room(s) are listed under this room type.`,
      });
    }

    const blockedByBlocks = await RoomUnitBlock.distinct('roomUnitId', {
      roomTypeId: roomType._id,
      startDate: { $lt: checkOut },
      endDate: { $gt: checkIn },
    });
    const blockedSet = new Set(blockedByBlocks.map(String));

    const bookingId = generateBookingCode();
    const displayBookingId = await getNextBookingId();
    const propertyId = hotel.propertyId || undefined;
    const categoryId = roomType.categoryId || undefined;
    const cancellationPolicySnapshot = await createBookingPolicySnapshot(hotel, paymentOption);
    const dharamshalaFeeSnapshot = createDharamshalaFeeSnapshot(hotel);
    const booking = new Booking({
      bookingId,
      displayBookingId,
      propertyId,
      categoryId,
      bookingType: 'room_type',
      service_billing_model: 'hotel_marketplace',
      itemId: String(roomType._id),
      itemName: `${hotel.name} - ${roomType.name}`,
      itemImage: (roomType.images && roomType.images[0]) || hotel.image,

      userId: customerUser._id,
      userName: customerUser.name,
      userEmail: customerUser.email,
      userPhone: customerUser.phone,
      isGuestBooking: bookingCustomer.isGuestBooking,
      guestAccessTokenHash: bookingCustomer.guestAccessTokenHash || undefined,
      guestAccessTokenExpiresAt: bookingCustomer.guestAccessTokenExpiresAt || undefined,

      partnerId: hotel.partnerId,
      partnerName: hotel.partnerName,
      partnerPhone: hotel.partnerPhone,
      partnerEmail: hotel.partnerEmail || '',
      partnerWhatsapp: hotel.partnerWhatsapp || hotel.partnerPhone || '',

      hotelId: hotel._id,
      roomTypeId: roomType._id,
      ratePlanId: ratePlan._id,
      ratePlanName: ratePlan.name,
      ratePlanCode: ratePlan.code,
      ratePlanMealPlan: ratePlan.mealPlan,
      nightlyBreakdown: quote.nightlyBreakdown,

      checkIn,
      checkOut,
      checkInTime: hotel.checkInTime || '12:00',
      guests: totalAdults + totalChildren,
      roomQuantity,

      customerFullName,
      customerMobile,
      customerEmail,
      customerOrigin: String(req.body?.customerOrigin || req.body?.origin || '').trim() || undefined,
      arrivalMode: req.body?.arrivalMode || null,
      vehicleNumber: String(req.body?.vehicleNumber || '').trim() || undefined,
      arrivalTime: String(req.body?.arrivalTime || '').trim() || undefined,
      totalAdults,
      totalChildren,
      hasPet,
      guestDetails,

      baseAmount,
      taxPercent,
      taxAmount,
      hotel_gstin: hotel.hotelGstin || '',
      ...money,
      paymentMethod: 'online',
      bookingStatus: 'pending',
      paymentStatus: 'pending',
      paymentHoldExpiresAt: getPaymentHoldExpiresAt(),
      pricingSnapshot,
      verificationStage: hotel.partnerId ? 'pending_partner' : 'pending_admin',
      partnerPaymentVerified: false,
      adminPaymentVerified: false,
      upiTransactionId,
      paymentProvider,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      bookingSource: bookingCustomer.isGuestBooking ? 'guest_web' : 'web',
      additionalInfo: String(req.body?.additionalInfo || '').trim() || undefined,
      acceptedPropertyTerms: acceptedTermsSnapshot || undefined,
      cancellationPolicySnapshot,
      dharamshalaFeeSnapshot,
    });

    const selectedUnits = await tryReserveRoomUnitsForBooking({
      booking,
      hotel,
      roomType,
      units,
      daysToReserve,
      blockedSet,
      hasPet,
      roomQuantity,
    });

    if (selectedUnits.length >= roomQuantity) {
      booking.roomUnitIds = selectedUnits.map((unit) => unit._id);
      booking.roomNumbers = selectedUnits.map((unit) => unit.number);
      booking.roomUnitId = selectedUnits[0]._id;
      booking.roomNumber = selectedUnits[0].number;
      if (selectedUnits[0]?.roomId) {
        booking.roomId = selectedUnits[0].roomId;
      } else if (selectedUnits[0]?.number && /^\d+$/.test(selectedUnits[0].number)) {
        booking.roomId = selectedUnits[0].number;
      }
      try {
        await booking.save();
      } catch (err) {
        await RoomUnitBookingDay.deleteMany({ bookingId: booking._id });
        throw err;
      }

      await enqueueBookingNotifications(booking, { partnerAlert: true, background: true });
      return res.status(201).json({
        success: true,
        data: withGuestAccountReminder(
          withGuestAccessToken(sanitizeCustomerBooking(booking), bookingCustomer.guestAccessToken),
          bookingCustomer.guestAccountReminder
        ),
      });
    }

    await RoomUnitBookingDay.deleteMany({ bookingId: booking._id });

    if (selectedUnits.length < roomQuantity) {
      const waitlistedBooking = await Booking.create({
        bookingId,
        displayBookingId,
        propertyId,
        categoryId,
        bookingType: 'room_type',
        service_billing_model: 'hotel_marketplace',
        itemId: String(roomType._id),
        itemName: `${hotel.name} - ${roomType.name}`,
        itemImage: (roomType.images && roomType.images[0]) || hotel.image,

        userId: customerUser._id,
        userName: customerUser.name,
        userEmail: customerUser.email,
        userPhone: customerUser.phone,
        isGuestBooking: bookingCustomer.isGuestBooking,
        guestAccessTokenHash: bookingCustomer.guestAccessTokenHash || undefined,
        guestAccessTokenExpiresAt: bookingCustomer.guestAccessTokenExpiresAt || undefined,

        partnerId: hotel.partnerId,
        partnerName: hotel.partnerName,
        partnerPhone: hotel.partnerPhone,
        partnerEmail: hotel.partnerEmail || '',
        partnerWhatsapp: hotel.partnerWhatsapp || hotel.partnerPhone || '',

        hotelId: hotel._id,
        roomTypeId: roomType._id,
        roomQuantity,

        checkIn,
        checkOut,
        checkInTime: hotel.checkInTime || '12:00',
      guests: totalAdults + totalChildren,

        customerFullName,
        customerMobile,
        customerEmail,
        customerOrigin: String(req.body?.customerOrigin || req.body?.origin || '').trim() || undefined,
        arrivalMode: req.body?.arrivalMode || null,
        vehicleNumber: String(req.body?.vehicleNumber || '').trim() || undefined,
        arrivalTime: String(req.body?.arrivalTime || '').trim() || undefined,
        totalAdults,
        totalChildren,
        hasPet,
        guestDetails,

        baseAmount,
        taxPercent,
        taxAmount,
        hotel_gstin: hotel.hotelGstin || '',
        ...money,
        paymentMethod: 'online',
        bookingStatus: 'pending',
        paymentStatus: 'pending',
        paymentHoldExpiresAt: getPaymentHoldExpiresAt(),
        pricingSnapshot,
        verificationStage: hotel.partnerId ? 'pending_partner' : 'pending_admin',
        partnerPaymentVerified: false,
        adminPaymentVerified: false,
        upiTransactionId,
        paymentProvider,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        bookingSource: bookingCustomer.isGuestBooking ? 'guest_web' : 'web',
        additionalInfo: String(req.body?.additionalInfo || '').trim() || undefined,
        acceptedPropertyTerms: acceptedTermsSnapshot || undefined,
      cancellationPolicySnapshot,
      dharamshalaFeeSnapshot,
        isWaitlisted: true,
      });

      await enqueueBookingNotifications(waitlistedBooking, { partnerAlert: true, background: true });
      return res.status(201).json({
        success: true,
        data: withGuestAccountReminder(
          withGuestAccessToken(sanitizeCustomerBooking(waitlistedBooking), bookingCustomer.guestAccessToken),
          bookingCustomer.guestAccountReminder
        ),
        message: `Only ${selectedUnits.length} room(s) are available for selected dates. Added to waitlist; we will auto-assign rooms if slots open.`,
      });
    }
  } catch (err) {
    const isDharamshalaRequest = String(req.body?.propertyType || '').toLowerCase() === 'dharamshala' ||
      Boolean(req.body?.hotelId && req.body?.roomTypeId);
    console.error('[booking.room_type.create_failed]', err?.message || err);
    res.status(err.statusCode || 500).json({
      success: false,
      message: err.statusCode
        ? err.message
        : isDharamshalaRequest
          ? (err.message || 'Booking request failed')
          : 'Payment verification failed',
    });
  }
});

// Create booking (authenticated user)
router.post('/', protect, async (req, res) => {
  try {
    const bookingType = normalizeBookingType(req.body?.bookingType);
    if (!bookingType) return res.status(400).json({ success: false, message: 'bookingType is required' });

    if (isLodgingBookingType(bookingType)) {
      return res.status(409).json({
        success: false,
        message: 'Lodging bookings must use the room-type reservation flow so physical-room inventory is locked.',
      });
    }

    if (bookingType === 'cab') {
      return res.status(409).json({
        success: false,
        message: 'Cab bookings must use the cab booking flow.',
      });
    }

    if (!LEGACY_GENERIC_BOOKING_TYPES.has(bookingType)) {
      return res.status(400).json({ success: false, message: 'Unsupported booking type' });
    }

    const itemId = normalize(req.body?.itemId);
    if (!itemId) return res.status(400).json({ success: false, message: 'itemId is required' });
    if (rejectInvalidObjectId(res, itemId, 'itemId')) return;

    const tour = await Tour.findOne({ _id: itemId, status: 'active', approvalStatus: 'approved' }).lean();
    if (!tour) return res.status(404).json({ success: false, message: 'Tour not found' });

    let paymentOption = getPaymentOption(req.body?.paymentOption || 'full_100', ['advance_30', 'full_100']);
    if (!paymentOption) return res.status(400).json({ success: false, message: 'Invalid payment option' });

    const guests = Math.max(1, Math.min(50, Math.floor(Number(req.body?.guests || req.body?.persons || 1))));
    const baseAmount = Math.max(0, Math.round(Number(tour.pricePerPerson || 0) * guests));
    if (!baseAmount) return res.status(400).json({ success: false, message: 'Tour price is not available' });
    const money = buildMoneyFields({ subtotal: baseAmount, baseAmount, taxAmount: 0, paymentOption, commissionPercent: 0, gatewayFeeAmount: 0 });

    const payload = {
      ...pickAllowed(req.body, [
        'customerFullName',
        'customerMobile',
        'customerEmail',
        'customerOrigin',
        'additionalInfo',
        'upiTransactionId',
        'paymentProvider',
      ]),
      bookingType,
      itemId: String(tour._id),
      itemName: tour.name,
      itemImage: tour.image || tour.images?.[0] || '/placeholder.svg',
      ...money,
      baseAmount,
      taxAmount: 0,
      service_billing_model: getBillingModelForBookingType(bookingType),
      userId: req.user._id,
      userName: req.user.name,
      userEmail: req.user.email,
      userPhone: req.user.phone,
      paymentMethod: 'online',
      bookingStatus: 'pending',
      paymentStatus: 'pending',
      paymentHoldExpiresAt: getPaymentHoldExpiresAt(),
      verificationStage: 'pending_admin',
      partnerId: tour.partnerId || undefined,
      partnerName: tour.partnerName || undefined,
      partnerPhone: tour.partnerPhone || undefined,
      partnerPaymentVerified: false,
      adminPaymentVerified: false,
      checkIn: parseDateOnlyToUTC(String(req.body?.checkIn || req.body?.travelDate || '')) || undefined,
      guests,
    };

    payload.displayBookingId = await getNextBookingId();
    const booking = await Booking.create(payload);
    await enqueueBookingNotifications(booking, { partnerAlert: true });
    res.status(201).json({ success: true, data: sanitizeCustomerBooking(booking) });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Get user bookings
router.get('/my', protect, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    await linkCustomerGuestBookings({ userId: req.user._id, email: req.user.email, userName: req.user.name });
    await repairPaidAwaitingCustomerPaymentBookings();
    const limitRaw = Number(req.query?.limit || 0);
    const skipRaw = Number(req.query?.skip || 0);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(500, Math.floor(limitRaw)) : 200;
    const skip = Number.isFinite(skipRaw) && skipRaw > 0 ? Math.floor(skipRaw) : 0;
    const withImages = String(req.query?.withImages || '').toLowerCase() === 'true';

    const bookings = await Booking.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select(
        withImages ? bookingDetailFields : bookingDetailFields.replace('itemImage ', '')
      )
      .lean();

    if (!withImages) {
      for (const b of bookings) b.itemImage = '/placeholder.svg';
    } else {
      for (const b of bookings) b.itemImage = stripLargeInlineImage(b.itemImage) || '/placeholder.svg';
    }
    // Redact customer-hidden operational details. Admin/partner APIs keep full data.
    for (let i = 0; i < bookings.length; i += 1) {
      bookings[i] = sanitizeCustomerBooking(bookings[i]);
      const b = bookings[i];
      if (b.bookingType === 'cab' && b.bookingStatus !== 'confirmed') {
        b.assignedDriverPhone = '';
        b.assignedDriverEmail = '';
      }
    }

    res.json({ success: true, data: bookings });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Get partner bookings
router.get('/partner', protect, authorize('partner'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    await repairPaidAwaitingCustomerPaymentBookings();
    const limitRaw = Number(req.query?.limit || 0);
    const skipRaw = Number(req.query?.skip || 0);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(500, Math.floor(limitRaw)) : 200;
    const skip = Number.isFinite(skipRaw) && skipRaw > 0 ? Math.floor(skipRaw) : 0;
    const withImages = String(req.query?.withImages || '').toLowerCase() === 'true';

    const bookings = await Booking.find({ partnerId: req.user._id })
      .sort({ createdAt: -1 })
      .select(
        withImages ? bookingDetailFields : bookingDetailFields.replace('itemImage ', '')
      )
      .lean();
    bookings.splice(0, bookings.length, ...bookings.filter(isPartnerActionableBooking).slice(skip, skip + limit));

    if (!withImages) {
      for (const b of bookings) b.itemImage = '/placeholder.svg';
    } else {
      for (const b of bookings) b.itemImage = stripLargeInlineImage(b.itemImage) || '/placeholder.svg';
    }
    // Partners need Dharamshala request guest details to accept/reject availability.
    // Non-Dharamshala bookings keep customer info hidden until confirmation.
    for (const b of bookings) {
      const isDharamshala = String(b.propertyType || '').toLowerCase() === 'dharamshala';
      if (!isDharamshala && b.bookingStatus !== 'confirmed') {
        b.userName = '';
        b.userPhone = '';
        b.userEmail = '';
        b.customerFullName = '';
        b.customerMobile = '';
        b.customerEmail = '';
      } else {
        if (!isDharamshala) {
          // Even after confirmation, keep customer email hidden for ordinary hotel/cab/tour partner views.
          b.userEmail = '';
          b.customerEmail = '';
        }
      }
    }

    res.json({ success: true, data: bookings });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Get all bookings (admin)
router.get('/all', protect, authorize('admin'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    await repairPaidAwaitingCustomerPaymentBookings();
    const limitRaw = Number(req.query?.limit || 0);
    const skipRaw = Number(req.query?.skip || 0);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(1000, Math.floor(limitRaw)) : 300;
    const skip = Number.isFinite(skipRaw) && skipRaw > 0 ? Math.floor(skipRaw) : 0;
    const withImages = String(req.query?.withImages || '').toLowerCase() === 'true';

    const bookings = await Booking.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select(
        withImages ? bookingDetailFields : bookingDetailFields.replace('itemImage ', '')
      )
      .lean();

    if (!withImages) {
      for (const b of bookings) b.itemImage = '/placeholder.svg';
    } else {
      for (const b of bookings) b.itemImage = stripLargeInlineImage(b.itemImage) || '/placeholder.svg';
    }
    const data = hasAdminPermission(req.user, 'view_finance') ? bookings : bookings.map(omitFinanceFields);
    if (hasAdminPermission(req.user, 'view_finance')) {
      const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_records_accessed', targetEntityType: 'booking_payment_directory', reason: 'Authorized booking payment fields retrieval', metadata: { recordCount: bookings.length }, req });
      if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment data access audit is temporarily unavailable' });
    }
    res.json({ success: true, data });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

const findDharamshalaBookingForDecision = async (req) => {
  const booking = await Booking.findOne({ _id: req.params.id, bookingType: 'room_type' });
  if (!booking) return null;
  if (req.user.role === 'partner') {
    return String(booking.partnerId || '') === String(req.user._id) ? booking : null;
  }
  if (req.user.role === 'admin') {
    return booking.partnerId ? null : booking;
  }
  return null;
};

router.put('/:id/dharamshala/accept', protect, authorize('admin', 'partner'), authorizeAdminExplicit('manage_bookings'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const booking = await findDharamshalaBookingForDecision(req);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking request not found' });
    const isDharamshalaRequest = String(booking.propertyType || '').toLowerCase() === 'dharamshala';
    const requestedMode = String(req.body?.paymentMode || req.body?.propertyPaymentChoice || '').trim();
    const paymentMode = isDharamshalaRequest && requestedMode !== 'full_online' ? 'pay_at_dharamshala' : 'full_online';
    const actor = typeof req.user.toObject === 'function' ? req.user.toObject() : req.user;
    const result = await acceptDharamshalaRequest({ booking, actor: { ...actor, paymentMode } });
    if (!result.idempotent && String(result.booking.bookingStatus || '') === 'confirmed') {
      try {
        await ensureBookingConfirmedAlarmNotifications(result.booking);
      } catch (notifyErr) {
        console.warn('[dharamshala.confirmed.notification_failed]', notifyErr?.message || notifyErr);
      }
    }
    res.json({
      success: true,
      data: req.user.role === 'user' ? sanitizeCustomerBooking(result.booking) : result.booking,
      idempotent: result.idempotent,
      message: result.booking.bookingStatus === 'awaiting_customer_payment'
        ? 'Request accepted. Customer can now complete the online payment.'
        : 'Request accepted and confirmed.',
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Dharamshala request acceptance failed' });
  }
});

router.put('/:id/dharamshala/reject', protect, authorize('admin', 'partner'), authorizeAdminExplicit('manage_bookings'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const booking = await findDharamshalaBookingForDecision(req);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking request not found' });
    const reason = normalize(req.body?.reason || req.body?.propertyDecisionReason || 'Rejected by property');
    const result = await rejectDharamshalaRequest({ booking, actor: req.user, reason });
    res.json({ success: true, data: result.booking, idempotent: result.idempotent });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Dharamshala request rejection failed' });
  }
});

// Admin/system-safe maintenance hook: expire stale pending payment holds in bounded batches.
router.post('/maintenance/expire-pending', protect, authorizeAdminExplicit('manage_bookings'), async (req, res) => {
  try {
    const limitRaw = Number(req.body?.limit || req.query?.limit || 100);
    const result = await expirePendingBookings({ limit: limitRaw });
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Booking expiration failed' });
  }
});

router.post('/:id/modify/preview', protect, async (req, res) => {
  try {
    const result = await buildModificationPreview({
      bookingId: req.params.id,
      actor: req.user,
      changes: req.body || {},
    });
    res.json({ success: true, modification: result.response });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      success: false,
      message: err.statusCode ? err.message : 'Modification preview failed',
    });
  }
});

router.post('/:id/modify', protect, async (req, res) => {
  try {
    const idempotencyKey = req.get('Idempotency-Key') || req.body?.idempotencyKey;
    const result = await createModification({
      bookingId: req.params.id,
      actor: req.user,
      changes: req.body || {},
      idempotencyKey,
    });
    res.status(result.idempotent ? 200 : 201).json({
      success: true,
      data: result.booking ? (req.user.role === 'user' ? sanitizeCustomerBooking(result.booking) : result.booking) : undefined,
      modification: result.modification,
      preview: result.preview,
      payment: result.payment,
      idempotent: result.idempotent,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      success: false,
      message: err.statusCode ? err.message : 'Booking modification failed',
    });
  }
});

router.post('/:id/modify/payment', protect, async (req, res) => {
  try {
    const result = await verifyModificationPayment({
      bookingId: req.params.id,
      actor: req.user,
      body: req.body || {},
    });
    res.json({
      success: true,
      data: req.user.role === 'user' ? sanitizeCustomerBooking(result.booking) : result.booking,
      modification: result.modification,
      message: result.idempotent ? 'PAYMENT_ALREADY_PROCESSED' : 'MODIFICATION_APPLIED',
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      success: false,
      message: err.statusCode ? err.message : 'Modification payment verification failed',
    });
  }
});

router.post('/:id/refund', protect, authorizeAdminExplicit('initiate_refunds'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (String(booking.paymentStatus || '') !== 'paid') {
      return res.status(409).json({ success: false, message: 'Booking is not paid' });
    }
    const refundableAmount = Math.max(0, Math.round(Number(booking.refundableAmount || 0)));
    if (!refundableAmount) return res.status(409).json({ success: false, message: 'No refundable amount is available' });
    const auditEntry = await logAdminAction({ actor: req.user, action: 'refund_initiated', targetEntityType: 'booking', targetEntityId: booking._id, beforeState: { refundStatus: booking.refundStatus }, afterState: { action: 'initiate', amount: refundableAmount }, reason: 'Admin initiated booking refund', req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Refund audit is temporarily unavailable' });
    await executeBookingRefund({
      booking,
      amount: refundableAmount,
      idempotencyKey: req.get('Idempotency-Key') || `admin-refund:${booking._id}`,
      reason: 'admin_refund_reconciliation',
    });
    await booking.save();
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      success: false,
      message: err.statusCode ? err.message : 'Refund failed',
    });
  }
});


// Authenticated role-based QR booking lookup for partners and admins
router.get('/qr-lookup/:ref', protect, authorize('admin', 'partner'), requirePermissionForAdmin('view_finance'), async (req, res) => {
  try {
    const rawRef = String(req.params.ref || '').trim();
    if (!rawRef) {
      return res.status(400).json({ success: false, message: 'Booking reference is required' });
    }

    // Support full scanned URL (e.g. https://domain/verify-booking?ref=VS-12345)
    let parsedRef = rawRef;
    if (rawRef.includes('?')) {
      try {
        const queryPart = rawRef.split('?')[1];
        const params = new URLSearchParams(queryPart);
        parsedRef = params.get('ref') || params.get('id') || params.get('bookingId') || rawRef;
      } catch {
        parsedRef = rawRef;
      }
    } else if (rawRef.includes('/verify-booking/')) {
      parsedRef = rawRef.split('/verify-booking/')[1] || rawRef;
    }
    parsedRef = String(parsedRef).trim();

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(parsedRef);
    const query = isObjectId
      ? { $or: [{ _id: parsedRef }, { bookingId: parsedRef }, { displayBookingId: parsedRef }] }
      : { $or: [{ bookingId: parsedRef }, { displayBookingId: parsedRef }] };

    const booking = await Booking.findOne(query).lean();
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found for reference: ' + parsedRef });
    }

    // Partner Authorization Guard: Must belong to authenticated partner
    if (req.user.role === 'partner') {
      if (!booking.partnerId || String(booking.partnerId) !== String(req.user._id)) {
        return res.status(403).json({
          success: false,
          message: 'You are not authorized to access this booking. It belongs to another property partner.',
        });
      }
    }

    let hotel = null;
    if (booking.hotelId) {
      hotel = await Hotel.findById(booking.hotelId)
        .select('name fullAddress address location contactPhone partnerPhone nearestTemple')
        .lean();
    }

    const propertyName = booking.propertyName || hotel?.name || String(booking.itemName || '').split(' - ')[0] || 'Property';
    const roomType = String(booking.itemName || '').includes(' - ') ? String(booking.itemName).split(' - ')[1] : String(booking.itemName || 'Standard Room');
    const roomNumber = booking.roomNumber || (Array.isArray(booking.roomNumbers) && booking.roomNumbers.length ? booking.roomNumbers.join(', ') : null);

    // Authoritative Financial Reconciliation
    const totalAmount = Math.round(Number(booking.totalAmount || 0));
    const amountPaidOnline = Math.max(0, Math.round(Number(booking.amountPaidOnline || booking.advanceAmount || (booking.paymentStatus === 'paid' ? booking.totalAmount : 0))));
    const amountPaidToProperty = Math.max(0, Math.round(Number(booking.amountPaidToProperty || 0)));

    let expectedPropertyPayable = 0;
    if (booking.paymentOption === 'advance_30') {
      expectedPropertyPayable = Math.max(0, Math.round(totalAmount - amountPaidOnline));
    } else if (Number(booking.amountPayableAtProperty || 0) > 0) {
      expectedPropertyPayable = Math.max(0, Math.round(Number(booking.amountPayableAtProperty) + amountPaidToProperty));
    }

    const remainingPropertyBalance = Math.max(0, Math.round(expectedPropertyPayable - amountPaidToProperty));
    const bookingStatus = String(booking.bookingStatus || '');
    const isEligibleForCheckIn = ['confirmed'].includes(bookingStatus);
    const isEligibleForPaymentCollection = remainingPropertyBalance > 0 && ['confirmed', 'checked_in'].includes(bookingStatus);

    const auditEntry = await recordBookingAudit({
      action: 'qr_scan_lookup',
      booking,
      req,
      metadata: { rawRef, parsedRef },
    });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Booking access audit is temporarily unavailable' });

    return res.json({
      success: true,
      data: {
        id: String(booking._id),
        bookingId: booking.bookingId || String(booking._id),
        displayBookingId: booking.displayBookingId || null,
        bookingStatus,
        paymentStatus: booking.paymentStatus,
        bookingType: booking.bookingType,
        service_billing_model: booking.service_billing_model,
        propertyName,
        roomType,
        roomNumber,
        propertyLocation: booking.propertyLocation || hotel?.location || hotel?.fullAddress || '',
        guestName: booking.customerFullName || booking.userName || 'Guest Devotee',
        guestPhone: booking.customerMobile || booking.userPhone || '',
        guestEmail: booking.customerEmail || booking.userEmail || '',
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        checkInTime: booking.checkInTime || '12:00 PM',
        guests: booking.guests || ((booking.totalAdults || 1) + (booking.totalChildren || 0)),
        totalAdults: booking.totalAdults || 1,
        totalChildren: booking.totalChildren || 0,
        totalAmount,
        amountPaidOnline,
        amountPaidToProperty,
        remainingPropertyBalance,
        isEligibleForCheckIn,
        isEligibleForPaymentCollection,
        checkedInAt: booking.checkedInAt || null,
        checkedInByPartnerName: booking.checkedInByPartnerName || null,
        balanceCollections: (booking.balanceCollections || []).map((c) => ({
          amount: c.amount,
          collectedAt: c.collectedAt,
          collectedByName: c.collectedByName,
          paymentMethod: c.paymentMethod,
          receiptNumber: c.receiptNumber,
          notes: c.notes,
        })),
      },
    });
  } catch (err) {
    console.error('[booking.qr_lookup.error]', err?.stack || err?.message || err);
    return res.status(500).json({ success: false, message: 'Failed to look up booking via QR' });
  }
});

function maskGuestName(name) {
  if (!name) return 'Guest Devotee';
  const str = String(name).trim();
  const parts = str.split(/\s+/);
  return parts
    .map((p) => {
      if (p.length <= 2) return p[0] + '*';
      return p[0] + '*'.repeat(Math.max(1, p.length - 2)) + p[p.length - 1];
    })
    .join(' ');
}

// Public, non-sensitive booking verification endpoint for QR code voucher scans
router.get('/verify/:bookingId', qrVerificationRateLimiter, async (req, res) => {
  try {
    const rawId = String(req.params.bookingId || '').trim();
    if (!rawId) {
      return res.status(400).json({ success: false, message: 'Booking ID is required' });
    }

    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);
    const query = isObjectId ? { $or: [{ _id: rawId }, { bookingId: rawId }, { displayBookingId: rawId }] } : { $or: [{ bookingId: rawId }, { displayBookingId: rawId }] };

    const booking = await Booking.findOne(query)
      .select('bookingId displayBookingId propertyId categoryId roomId bookingType service_billing_model itemName propertyName propertyAddress propertyLocation checkIn checkOut checkInTime guests totalAdults totalChildren totalAmount amountPaidOnline amountPayableAtProperty bookingStatus paymentStatus paymentMethod customerFullName userName paidAt createdAt hotelId roomNumber')
      .lean();

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found' });
    }

    if (booking.hotelId) {
      const hotel = await Hotel.findById(booking.hotelId).select('name fullAddress address location contactPhone partnerPhone googleMapLink nearestTemple propertyId').lean();
      if (hotel) {
        booking.propertyName = booking.propertyName || hotel.name || '';
        booking.propertyAddress = hotel.fullAddress || hotel.address || hotel.location || '';
        booking.propertyLocation = hotel.location || hotel.fullAddress || hotel.address || '';
        booking.googleMapLink = hotel.googleMapLink || '';
        booking.nearestTemple = hotel.nearestTemple || '';
        booking.partnerPhone = booking.partnerPhone || hotel.contactPhone || hotel.partnerPhone || '';
        if (hotel.propertyId) booking.propertyId = hotel.propertyId;
      }
    }

    // Return strictly non-sensitive voucher summary (no passwords, hashes, tokens, emails, phone numbers)
    return res.json({
      success: true,
      data: {
        verified: true,
        bookingId: booking.bookingId || String(booking._id),
        displayBookingId: booking.displayBookingId || null,
        propertyId: booking.propertyId || null,
        categoryId: booking.categoryId || null,
        roomId: booking.roomId || null,
        bookingStatus: booking.bookingStatus,
        paymentStatus: booking.paymentStatus,
        propertyName: booking.propertyName || String(booking.itemName || '').split(' - ')[0] || 'Property',
        roomType: String(booking.itemName || '').includes(' - ') ? String(booking.itemName).split(' - ')[1] : String(booking.itemName || 'Standard Room'),
        roomNumber: booking.roomNumber || null,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        checkInTime: booking.checkInTime || '12:00 PM',
        guests: booking.guests || ((booking.totalAdults || 1) + (booking.totalChildren || 0)),
        guestName: maskGuestName(booking.customerFullName || booking.userName),
        totalAmount: booking.totalAmount,
        amountPaidOnline: booking.amountPaidOnline,
        amountPayableAtProperty: booking.amountPayableAtProperty,
        paymentMethod: booking.paymentMethod,
        paidAt: booking.paidAt,
        bookedOn: booking.createdAt,
        propertyLocation: booking.propertyLocation || '',
        nearestTemple: booking.nearestTemple || '',
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Verification failed' });
  }
});

// Get single booking (owner/admin/partner/authorized guest)
router.get('/:id', optionalProtect, filterAdminFinancialResponse, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    await repairPaidAwaitingCustomerPaymentBookings();
    const rawId = String(req.params.id || '').trim();
    if (!rawId) return res.status(400).json({ success: false, message: 'Booking ID is required' });
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);
    const query = isObjectId ? { $or: [{ _id: rawId }, { bookingId: rawId }, { displayBookingId: rawId }] } : { $or: [{ bookingId: rawId }, { displayBookingId: rawId }] };
    const booking = await Booking.findOne(query).lean();
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    let isOwner = false;
    let isPartner = false;
    let isAdmin = false;

    if (req.user?._id) {
      isOwner = String(booking.userId) === String(req.user._id);
      isPartner = booking.partnerId && String(booking.partnerId) === String(req.user._id);
      isAdmin = req.user.role === 'admin';
    }

    const guestToken = getGuestAccessTokenFromRequest(req);
    const guestTokenMatches = Boolean(
      guestToken &&
      booking.isGuestBooking &&
      booking.guestAccessTokenHash &&
      booking.guestAccessTokenHash === hashGuestAccessToken(guestToken)
    );
    const isGuestExpired = guestTokenMatches && isGuestTokenExpired(booking);
    const isAuthorizedGuest = guestTokenMatches && !isGuestExpired;

    if (guestTokenMatches && isGuestExpired && !isOwner && !isPartner && !isAdmin) {
      return res.status(401).json({ success: false, message: 'Guest access token has expired', code: 'GUEST_TOKEN_EXPIRED' });
    }

    if (!isOwner && !isPartner && !isAdmin && !isAuthorizedGuest) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    if (booking.hotelId) {
      const hotel = await Hotel.findById(booking.hotelId)
        .select('name address fullAddress location nearestTemple googleMapLink contactPhone contactWhatsapp partnerPhone partnerWhatsapp')
        .lean();
      if (hotel) {
        booking.propertyName = booking.propertyName || hotel.name || '';
        booking.propertyLocation = hotel.location || hotel.fullAddress || hotel.address || '';
        booking.propertyAddress = hotel.fullAddress || hotel.address || hotel.location || '';
        booking.googleMapLink = hotel.googleMapLink || '';
        booking.nearestTemple = hotel.nearestTemple || '';
      }
    }

    if (isAdmin && hasAdminPermission(req.user, 'view_finance')) {
      const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_records_accessed', targetEntityType: 'booking', targetEntityId: booking._id, reason: 'Authorized booking payment detail retrieval', req });
      if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment data access audit is temporarily unavailable' });
    }

    res.json({
      success: true,
      data: (isOwner || isAuthorizedGuest) && !isAdmin && !isPartner
        ? sanitizeCustomerBooking(booking)
        : booking,
    });
  } catch (err) {
    console.error(`[booking.get.error] id=${String(req.params?.id || '').slice(0, 50)}:`, err?.stack || err?.message || err);
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Failed to retrieve booking' });
  }
});

// Download booking invoice PDF (authenticated customer, partner, admin, or verified guest)
router.get('/:id/invoice', optionalProtect, async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const rawId = String(req.params.id || '').trim();
    if (!rawId) return res.status(400).json({ success: false, message: 'Booking ID is required' });
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(rawId);
    const query = isObjectId ? { $or: [{ _id: rawId }, { bookingId: rawId }, { displayBookingId: rawId }] } : { $or: [{ bookingId: rawId }, { displayBookingId: rawId }] };
    const booking = await Booking.findOne(query).lean();
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    let isOwner = false;
    let isPartner = false;
    let isAdmin = false;

    if (req.user?._id) {
      isOwner = String(booking.userId) === String(req.user._id);
      isPartner = booking.partnerId && String(booking.partnerId) === String(req.user._id);
      isAdmin = req.user.role === 'admin';
    }

    const guestToken = getGuestAccessTokenFromRequest(req);
    const guestTokenMatches = Boolean(
      guestToken &&
      booking.isGuestBooking &&
      booking.guestAccessTokenHash &&
      booking.guestAccessTokenHash === hashGuestAccessToken(guestToken)
    );
    const isGuestExpired = guestTokenMatches && isGuestTokenExpired(booking);
    const isAuthorizedGuest = guestTokenMatches && !isGuestExpired;

    if (guestTokenMatches && isGuestExpired && !isOwner && !isPartner && !isAdmin) {
      return res.status(401).json({ success: false, message: 'Guest access token has expired', code: 'GUEST_TOKEN_EXPIRED' });
    }

    if (!isOwner && !isPartner && !isAdmin && !isAuthorizedGuest) {
      return res.status(401).json({ success: false, message: 'Not authorized' });
    }

    let hotel = null;
    let roomType = null;
    let roomUnit = null;

    if (booking.hotelId) {
      hotel = await Hotel.findById(booking.hotelId)
        .select('name address fullAddress location nearestTemple googleMapLink contactPhone contactWhatsapp partnerPhone partnerWhatsapp propertyType propertyId')
        .lean();
      if (hotel) {
        booking.propertyName = booking.propertyName || hotel.name || '';
        booking.propertyLocation = hotel.location || hotel.fullAddress || hotel.address || '';
        booking.propertyAddress = hotel.fullAddress || hotel.address || hotel.location || '';
        booking.googleMapLink = hotel.googleMapLink || '';
        booking.nearestTemple = hotel.nearestTemple || '';
        booking.partnerPhone = booking.partnerPhone || hotel.contactPhone || hotel.partnerPhone || hotel.contactWhatsapp || '';
        if (hotel.propertyId) booking.propertyId = hotel.propertyId;
      }
    }

    if (booking.roomTypeId) {
      roomType = await RoomType.findById(booking.roomTypeId).select('name categoryId pricePerNight').lean();
      if (roomType?.categoryId) booking.categoryId = roomType.categoryId;
    }

    if (booking.roomUnitId) {
      roomUnit = await RoomUnit.findById(booking.roomUnitId).select('number floor roomId').lean();
      if (roomUnit?.roomId) booking.roomId = roomUnit.roomId;
    }

    // Secure invoice eligibility: prevent premature receipt download for unverified/pending/failed bookings
    const bookingStatus = String(booking.bookingStatus || '').toLowerCase();
    const paymentStatus = String(booking.paymentStatus || '').toLowerCase();
    const unverifiedStatuses = [
      'pending',
      'pending_property_confirmation',
      'awaiting_customer_payment',
      'rejected_by_property',
      'expired_property_no_response',
      'expired',
      'payment_failed',
    ];
    if (unverifiedStatuses.includes(bookingStatus) && paymentStatus !== 'paid') {
      return res.status(409).json({
        success: false,
        message: 'Booking receipt is only available after booking confirmation and verified payment.',
        code: 'INVOICE_NOT_READY',
      });
    }
    if (paymentStatus === 'failed') {
      return res.status(409).json({
        success: false,
        message: 'Cannot generate receipt for a failed payment.',
        code: 'PAYMENT_FAILED',
      });
    }

    if (isAdmin) {
      const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_records_accessed', targetEntityType: 'booking_invoice', targetEntityId: booking._id, reason: 'Authorized booking invoice retrieval', req });
      if (!auditEntry) return res.status(503).json({ success: false, message: 'Invoice access audit is temporarily unavailable' });
    }

    const { buffer, filename } = generateBookingInvoicePdf(booking, { hotel, roomType, roomUnit });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    console.error(`[booking.invoice.error] id=${String(req.params?.id || '').slice(0, 50)}:`, err?.stack || err?.message || err);
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Failed to generate invoice' });
  }
});

const cancelBookingNow = async (booking, reason, reviewedByAdmin = false, meta = {}) => {
  await transitionBookingStatus(booking, 'cancelled', {
    actorId: meta.actorId,
    actorRole: meta.cancelledByRole || (reviewedByAdmin ? 'admin' : 'user'),
    reason,
  });
  booking.cancellationRequested = true;
  booking.cancellationReason = reason;
  booking.cancellationRequestedAt = booking.cancellationRequestedAt || new Date();
  booking.cancellationReviewedByAdmin = reviewedByAdmin;
  booking.cancellationReviewedAt = reviewedByAdmin ? new Date() : booking.cancellationReviewedAt;
  booking.cancelledByRole = meta.cancelledByRole || booking.cancelledByRole || (reviewedByAdmin ? 'admin' : 'user');
  booking.cancelledByName = meta.cancelledByName || booking.cancelledByName || '';
  booking.cancelledAt = booking.cancelledAt || new Date();
  booking.payout_status = 'cancelled';
  booking.cancellationDetails = meta.cancellationDetails || booking.cancellationDetails || '';
  // Confirmed business rules:
  // - If hotel or platform cannot provide the room, customer is entitled to full refund of amount paid online.
  // - For customer cancellations, 30% advance is non-refundable.
  // - Refund can never exceed amount actually paid online.
  const paidOnline = Math.max(0, Number(booking.amountPaidOnline || booking.advanceAmount || (booking.paymentStatus === 'paid' ? booking.totalAmount : 0)));
  const isPropertyOrPlatformFailure = Boolean(reviewedByAdmin && (
    String(reason || '').toLowerCase().includes('property') ||
    String(reason || '').toLowerCase().includes('unavailable') ||
    String(reason || '').toLowerCase().includes('platform') ||
    String(meta?.cancelledByRole || '').toLowerCase() === 'admin'
  ));

  let refundableAmount = 0;
  let cancellationDeductionAmount = 0;
  let cancellationDeductionPercent = 0;

  if (isPropertyOrPlatformFailure) {
    refundableAmount = paidOnline;
  } else if (booking.paymentOption === 'advance_30') {
    refundableAmount = 0;
    cancellationDeductionAmount = paidOnline;
    cancellationDeductionPercent = 100;
  } else {
    const money = booking.checkIn
      ? calculateCancellationRefund({ booking, cancellationTime: meta.cancellationTime || new Date(), isPropertyOrPlatformFailure: false })
      : cancellationMoney(paidOnline);
    refundableAmount = money.refundableAmount;
    cancellationDeductionAmount = money.cancellationDeductionAmount;
    cancellationDeductionPercent = money.cancellationDeductionPercent;
  }

  booking.cancellationDeductionPercent = cancellationDeductionPercent;
  booking.cancellationDeductionAmount = cancellationDeductionAmount;
  booking.refundableAmount = refundableAmount;
  const refundResult = calculateRefund({
    booking,
    cancellationTime: meta.cancellationTime || new Date(),
    responsibility: meta.responsibility || (isPropertyOrPlatformFailure ? 'platform_fault' : 'customer_voluntary'),
    hotel: meta.hotel || null,
    requestedByRole: meta.cancelledByRole || (reviewedByAdmin ? 'admin' : 'user'),
  });
  booking.cancellationResponsibility = refundResult.cancellationResponsibility;
  booking.cancellationExplanation = refundResult.explanation;
  booking.cancellationDeductionPercent = refundResult.cancellationDeductionPercent;
  booking.cancellationDeductionAmount = refundResult.cancellationDeductionAmount;
  booking.refundableAmount = refundResult.refundableAmount;

  // Option B Breakage Allocation for advance_30 customer voluntary cancellations
  if (booking.paymentOption === 'advance_30' && refundResult.cancellationResponsibility === 'customer_voluntary') {
    const { allocateCancellationBreakageOptionB } = require('../services/financialLedgerService');
    await allocateCancellationBreakageOptionB({
      booking,
      cancellationReason: reason,
      actor: { _id: meta.actorId, role: meta.cancelledByRole },
    });
  }
  await executeBookingRefund({
    booking,
    amount: booking.refundableAmount,
    idempotencyKey: meta.idempotencyKey || `cancel:${booking._id}`,
    reason: 'booking_cancellation',
  });
  await booking.save();
  await releaseBookingInventory(booking);
  await ensureBookingCancellationNotification(booking, reason);
};

// Cancel booking
router.put('/:id/cancel', protect, requirePermissionForAdmin('approve_refunds'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const query = req.user.role === 'admin'
      ? { _id: req.params.id }
      : req.user.role === 'partner'
        ? { _id: req.params.id, partnerId: req.user._id }
        : { _id: req.params.id, userId: req.user._id };
    const booking = await Booking.findOne(query);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (req.user.role === 'admin' && isPartnerOwnedBooking(booking)) {
      return res.status(403).json({ success: false, message: 'Partner listing bookings can be managed by the partner only' });
    }

    const isConfirmed = booking.bookingStatus === 'confirmed';
    const reason = normalize(req.body?.reason || req.body?.cancellationReason) || (!isConfirmed ? 'Cancelled by customer before confirmation' : '');
    const cancellationDetails = normalize(req.body?.details || req.body?.cancellationDetails) || (!isConfirmed ? 'Customer cancelled the booking request prior to property confirmation' : '');
    if (!reason) return res.status(400).json({ success: false, message: 'Cancellation reason is required' });
    if (!cancellationDetails) return res.status(400).json({ success: false, message: 'Cancellation details are required' });
    if (['cancelled', 'expired', 'payment_failed', 'checked_out', 'checked_in', 'settled'].includes(String(booking.bookingStatus || ''))) {
      return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    }

    if (req.user.role === 'admin' || req.user.role === 'partner') {
      await cancelBookingNow(booking, reason, true, {
        cancelledByRole: req.user.role,
        cancelledByName: req.user.name,
        actorId: req.user._id,
        cancellationDetails,
        idempotencyKey: req.get('Idempotency-Key') || req.body?.idempotencyKey,
      });
      return res.json({ success: true, data: booking, message: 'Booking cancelled and customer notified.' });
    }

    await cancelBookingNow(booking, reason, true, {
      cancelledByRole: 'user',
      cancelledByName: req.user.name,
      actorId: req.user._id,
      cancellationDetails,
      idempotencyKey: req.get('Idempotency-Key') || req.body?.idempotencyKey,
    });
    res.json({ success: true, data: req.user.role === 'user' ? sanitizeCustomerBooking(booking) : booking });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Admin: approve/deny cancellation request
router.put('/:id/cancel-review', protect, authorizeAdminExplicit('approve_refunds'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    const approve = Boolean(req.body?.approve);
    const auditEntry = await logAdminAction({
      actor: req.user,
      action: 'cancellation_reviewed',
      targetEntityType: 'booking',
      targetEntityId: booking._id,
      beforeState: { bookingStatus: booking.bookingStatus, refundStatus: booking.refundStatus },
      afterState: { approved: approve },
      reason: 'Authorized admin reviewed booking cancellation',
      req,
    });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Cancellation review audit is temporarily unavailable' });
    booking.cancellationReviewedByAdmin = true;
    booking.cancellationReviewedAt = new Date();

    if (approve) {
      await cancelBookingNow(booking, booking.cancellationReason || 'Cancellation approved by admin', true);
      return res.json({ success: true, data: booking });
    }

    // Deny: keep booking status as-is, just mark reviewed.
    await booking.save();
    res.json({ success: true, data: sanitizeCustomerBooking(booking) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Status update failed' });
  }
});

// Admin: assign cab/driver to a cab booking + confirm
router.put('/:id/assign-cab', protect, authorizeAdminExplicit('manage_bookings'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.bookingType !== 'cab') return res.status(400).json({ success: false, message: 'Not a cab booking' });

    const cabId = normalize(req.body?.cabId);
    if (!cabId) return res.status(400).json({ success: false, message: 'cabId is required' });
    if (rejectInvalidObjectId(res, cabId, 'cabId')) return;

    const cab = await Cab.findById(cabId).lean();
    if (!cab) return res.status(404).json({ success: false, message: 'Cab not found' });
    if (cab.status !== 'available' || cab.approvalStatus !== 'approved') {
      return res.status(400).json({ success: false, message: 'Cab is not available/approved' });
    }

    booking.assignedCabId = cab._id;
    booking.assignedVehicleName = cab.vehicleName;
    booking.assignedVehicleType = cab.vehicleType;
    booking.assignedDriverName = cab.driverName;
    booking.assignedDriverPhone = cab.driverPhone;
    booking.assignedDriverEmail = normalize(cab.driverEmail);
    booking.itemId = String(cab._id);
    booking.itemName = cab.vehicleName;
    booking.itemImage = cab.image || booking.itemImage;
    if (booking.paymentStatus !== 'paid') {
      return res.status(409).json({ success: false, message: 'Payment must be verified before cab assignment' });
    }
    await transitionBookingStatus(booking, 'confirmed', {
      actorId: req.user._id,
      actorRole: 'admin',
      reason: 'cab_assigned',
    });
    await booking.save();
    try {
      await ensureBookingConfirmedAlarmNotifications(booking);
      await ensureBookingInvoiceNotification(booking);
    } catch (notifyErr) {
      console.warn('[cab.confirmed.notification_failed]', notifyErr?.message || notifyErr);
    }

    // SMS driver (best-effort). Drivers must be notified by mobile number, not email.
    if (booking.assignedDriverPhone) {
      const subject = '';
      const text =
        `Booking ID: ${booking.bookingId}\n` +
        `Customer: ${booking.customerFullName || booking.userName}\n` +
        `Mobile: ${booking.customerMobile || booking.userPhone}\n` +
        `Pickup: ${booking.pickupLocation}\n` +
        `Drop: ${booking.dropLocation}\n` +
        `Date: ${booking.pickupDate}\n` +
        `Time: ${booking.pickupTime}\n` +
        `Passengers: ${booking.guests || 1}\n` +
        `Cab Type: ${booking.cabType}\n` +
        `Total Fare: ₹${Number(booking.cabFareTotal || booking.totalAmount || 0).toLocaleString('en-IN')}\n\n` +
        `Payment: 30% advance online, 70% balance later\n`;
      try { await sendSms({ to: booking.assignedDriverPhone, message: text }); } catch { /* ignore */ }
    }

    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Check-in failed' });
  }
});

// Submit payment transaction id (user)
router.put('/:id/payment', protect, async (req, res) => {
  try {
    const { upiTransactionId } = req.body || {};
    if (!upiTransactionId || typeof upiTransactionId !== 'string') {
      return res.status(400).json({ success: false, message: 'UPI transaction ID is required' });
    }

    const booking = await Booking.findOne({ _id: req.params.id, userId: req.user._id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (['cancelled', 'expired', 'payment_failed', 'checked_in', 'checked_out', 'settled'].includes(String(booking.bookingStatus || ''))) {
      return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    }

    booking.upiTransactionId = upiTransactionId.trim();
    booking.paymentStatus = 'pending';
    booking.paymentHoldExpiresAt = getPaymentHoldExpiresAt();
    await booking.save();

    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Payment rejection failed' });
  }
});

// Verify payment (admin)
router.put('/:id/verify', protect, authorizeAdminExplicit('approve_payments'), async (req, res) => {
  try {
    const bookingExisting = await Booking.findById(req.params.id);
    if (!bookingExisting) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (isPartnerOwnedBooking(bookingExisting)) {
      return res.status(403).json({ success: false, message: 'Partner listing payments can be managed by the partner only' });
    }
    if (bookingExisting.paymentProvider === 'razorpay') {
      return res.status(400).json({ success: false, message: 'Razorpay payments are verified automatically by server/webhook.' });
    }

    if (bookingExisting.paymentMethod === 'online' && bookingExisting.partnerId && !bookingExisting.partnerPaymentVerified) {
      return res.status(400).json({ success: false, message: 'Partner verification required before admin verification' });
    }

    const auditEntry = await logAdminAction({ actor: req.user, action: 'payment_manually_verified', targetEntityType: 'booking', targetEntityId: bookingExisting._id, beforeState: { paymentStatus: bookingExisting.paymentStatus }, afterState: { paymentStatus: 'paid' }, reason: 'Manual UPI payment verified by admin', req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Payment verification audit is temporarily unavailable' });

    const booking = await markBookingPaymentPaid(bookingExisting, {
      paymentProvider: 'manual_upi',
      actorId: req.user._id,
      actorRole: 'admin',
      reason: 'manual_upi_admin_verified',
    });
    await enqueueBookingNotifications(booking, {
      invoice: !['cab'].includes(String(booking.bookingType || '')),
      partnerAlert: false,
    });
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Reject payment (admin)
router.put('/:id/reject', protect, authorizeAdminExplicit('approve_payments'), async (req, res) => {
  try {
    const existing = await Booking.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (isPartnerOwnedBooking(existing)) {
      return res.status(403).json({ success: false, message: 'Partner listing payments can be managed by the partner only' });
    }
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
      reason: 'manual_upi_admin_rejected',
    });
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Admin: update operational stay status for hotel settlement flow
router.put('/:id/status', protect, requireBookingStatusPermission, filterAdminFinancialResponse, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (isPartnerOwnedBooking(booking)) {
      return res.status(403).json({ success: false, message: 'Partner listing bookings can be managed by the partner only' });
    }
    const nextStatus = normalize(req.body?.bookingStatus || req.body?.status);
    const allowed = ['checked_in', 'checked_out', 'completed', 'settled'];
    if (!allowed.includes(nextStatus)) return res.status(400).json({ success: false, message: 'Invalid booking status' });
    if (nextStatus === 'settled' && booking.partnerId) {
      const partner = await User.findOne({ _id: booking.partnerId, role: 'partner' }).select('bankDetails').lean();
      if (!partner || !canSettleToBank(partner.bankDetails)) {
        return res.status(409).json({ success: false, message: 'Partner bank details must be independently verified before settlement.' });
      }
    }
    if (nextStatus === 'settled' && !['checked_out', 'completed'].includes(booking.bookingStatus)) {
      return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    }
    if (nextStatus !== 'settled' && booking.paymentStatus !== 'paid' && booking.paymentStatus !== 'not_required') {
      return res.status(409).json({ success: false, message: 'Payment must be verified before stay status changes' });
    }

    if (nextStatus === 'settled') {
      const auditEntry = await logAdminAction({
        actor: req.user,
        action: 'partner_settlement_updated',
        targetEntityType: 'booking',
        targetEntityId: booking._id,
        beforeState: { bookingStatus: booking.bookingStatus, payout_status: booking.payout_status },
        afterState: { bookingStatus: 'settled', payout_status: 'settled' },
        reason: 'Authorized single-booking settlement status update',
        req,
      });
      if (!auditEntry) return res.status(503).json({ success: false, message: 'Settlement audit is temporarily unavailable' });
    }

    if (nextStatus !== 'settled') {
      await transitionBookingStatus(booking, nextStatus, {
        actorId: req.user._id,
        actorRole: 'admin',
        reason: 'admin_status_update',
      });
    } else {
      await transitionBookingStatus(booking, 'settled', {
        actorId: req.user._id,
        actorRole: 'admin',
        reason: 'admin_status_update',
      });
    }
    if (nextStatus === 'checked_in') booking.payout_status = 'checked_in';
    if (nextStatus === 'checked_out') booking.payout_status = 'checked_out';
    if (nextStatus === 'completed') booking.payout_status = 'checked_out';
    if (nextStatus === 'no_show') booking.payout_status = 'cancelled';
    if (nextStatus === 'settled') booking.payout_status = 'settled';
    await booking.save();
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Mark booking as no-show (partner or admin)
// Enforces check-in grace period and handles 100% online prepaid entitlement vs property failure
router.put('/:id/no-show', protect, authorize('admin', 'partner'), requirePermissionForAdmin('approve_refunds'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const query = req.user.role === 'admin'
      ? { _id: req.params.id }
      : { _id: req.params.id, partnerId: req.user._id };
    const booking = await Booking.findOne(query);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (req.user.role === 'admin' && isPartnerOwnedBooking(booking)) {
      return res.status(403).json({ success: false, message: 'Partner listing bookings can be managed by the partner only' });
    }

    if (booking.bookingStatus === 'no_show') {
      return res.json({ success: true, data: booking, idempotent: true });
    }
    if (booking.bookingStatus !== 'confirmed') {
      return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    }

    if (req.user.role === 'admin') {
      const auditEntry = await logAdminAction({
        actor: req.user,
        action: 'booking_no_show_updated',
        targetEntityType: 'booking',
        targetEntityId: booking._id,
        beforeState: { bookingStatus: booking.bookingStatus, payout_status: booking.payout_status },
        afterState: { bookingStatus: 'no_show' },
        reason: 'Authorized admin marked booking as no-show or property failure',
        req,
      });
      if (!auditEntry) return res.status(503).json({ success: false, message: 'No-show audit is temporarily unavailable' });
    }

    // Property or platform failure check: Never mark customer no-show if property was unavailable/failed
    const isPropertyFailure = Boolean(
      req.body?.propertyFailure ||
      String(req.body?.reason || '').toLowerCase().includes('property') ||
      String(req.body?.reason || '').toLowerCase().includes('overbook') ||
      String(req.body?.reason || '').toLowerCase().includes('unavailable')
    );
    if (isPropertyFailure) {
      await cancelBookingNow(booking, req.body?.reason || 'Property failure: unable to provide accommodation', true, {
        cancelledByRole: req.user.role,
        cancelledByName: req.user.name,
        actorId: req.user._id,
      });
      return res.json({ success: true, data: booking, message: 'Property failure recorded. Full refund issued to guest.' });
    }

    // Check-in deadline + grace period check
    const gracePeriodHours = Number(req.body?.gracePeriodHours || 6);
    if (booking.checkIn) {
      const eligibility = evaluateNoShowEligibility({
        booking,
        currentTime: req.body?.currentTime ? new Date(req.body.currentTime) : new Date(),
        gracePeriodHours,
      });
      if (eligibility.isGracePeriodActive) {
        return res.status(400).json({
          success: false,
          code: 'CHECK_IN_GRACE_PERIOD_ACTIVE',
          message: `Check-in grace period of ${gracePeriodHours} hours is active until ${eligibility.noShowDeadline.toISOString()}`,
          deadline: eligibility.noShowDeadline,
        });
      }
    }

    await transitionBookingStatus(booking, 'no_show', {
      actorId: req.user._id,
      actorRole: req.user.role,
      reason: normalize(req.body?.reason || 'guest_no_show'),
    });

    // Record audit fields
    booking.noShowMarkedAt = new Date();
    booking.noShowMarkedBy = req.user._id;
    booking.noShowMarkedByName = req.user.name;
    booking.noShowMarkedByRole = req.user.role;
    booking.noShowReason = normalize(req.body?.reason || 'Guest did not arrive within scheduled window');
    booking.noShowGracePeriodHours = gracePeriodHours;

    // Calculate entitlement: hotel held room and is entitled to net room tariff; gateway fee absorbed by platform
    const settlement = calculateNoShowSettlement({ booking });
    booking.cancellationDeductionPercent = settlement.cancellationDeductionPercent;
    booking.cancellationDeductionAmount = settlement.cancellationDeductionAmount;
    booking.refundableAmount = settlement.refundableAmount;
    booking.refundStatus = 'not_required';
    booking.partnerNetPayout = settlement.hotelNetPayout;
    booking.hotel_net_payout = settlement.hotelNetPayout;
    booking.payout_status = settlement.payout_status;

    await booking.save();
    await releaseBookingInventory(booking);
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'No-show update failed' });
  }
});

// Customer dispute endpoint for no-show
router.post('/:id/no-show-dispute', protect, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    const isOwner = Boolean(booking.userId && booking.userId.equals(req.user._id));
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Not authorized to dispute this booking' });
    }
    if (booking.bookingStatus !== 'no_show') {
      return res.status(409).json({ success: false, message: 'Dispute can only be raised for bookings marked no-show' });
    }
    const reason = normalize(req.body?.reason || req.body?.disputeReason);
    if (!reason) {
      return res.status(400).json({ success: false, message: 'Dispute reason is required' });
    }

    booking.noShowDisputed = true;
    booking.noShowDisputeReason = reason;
    booking.noShowDisputedAt = new Date();
    booking.noShowDisputeReviewedByAdmin = false;

    booking.statusHistory = booking.statusHistory || [];
    booking.statusHistory.push({
      from: 'no_show',
      to: 'no_show',
      at: new Date(),
      actorId: req.user._id,
      actorRole: req.user.role,
      reason: `customer_no_show_dispute: ${reason}`,
    });

    await booking.save();
    res.json({
      success: true,
      data: req.user.role === 'admin' ? booking : sanitizeCustomerBooking(booking),
      message: 'Dispute submitted for admin review.',
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Dispute submission failed' });
  }
});

// Admin review of no-show dispute
router.put('/:id/no-show-review', protect, authorizeAdminExplicit('approve_refunds'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.bookingStatus !== 'no_show') {
      return res.status(409).json({ success: false, message: 'Only no-show bookings can be reviewed' });
    }
    const resolution = normalize(req.body?.resolution);
    if (!['upheld', 'overturned_customer_refund'].includes(resolution)) {
      return res.status(400).json({ success: false, message: "Resolution must be 'upheld' or 'overturned_customer_refund'" });
    }

    const auditEntry = await logAdminAction({
      actor: req.user,
      action: 'no_show_dispute_reviewed',
      targetEntityType: 'booking',
      targetEntityId: booking._id,
      beforeState: { bookingStatus: booking.bookingStatus, refundStatus: booking.refundStatus },
      afterState: { resolution },
      reason: 'Authorized admin reviewed no-show dispute',
      req,
    });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'No-show review audit is temporarily unavailable' });

    booking.noShowDisputeReviewedByAdmin = true;
    booking.noShowDisputeReviewedAt = new Date();
    booking.noShowDisputeReviewedBy = req.user._id;
    booking.noShowDisputeResolution = resolution;
    booking.noShowDisputeNotes = normalize(req.body?.notes);

    if (resolution === 'overturned_customer_refund') {
      await transitionBookingStatus(booking, 'cancelled', {
        actorId: req.user._id,
        actorRole: 'admin',
        reason: `no_show_overturned: ${req.body?.notes || 'Customer dispute approved'}`,
      });
      booking.payout_status = 'cancelled';
      const paidOnline = Math.max(0, Math.round(Number(booking.amountPaidOnline || booking.advanceAmount || (booking.paymentStatus === 'paid' ? booking.totalAmount : 0))));
      booking.refundableAmount = paidOnline;
      booking.cancellationDeductionAmount = 0;
      booking.cancellationDeductionPercent = 0;
      await executeBookingRefund({
        booking,
        amount: booking.refundableAmount,
        idempotencyKey: `no-show-overturn:${booking._id}`,
        reason: 'no_show_overturned_by_admin',
      });
    }

    await booking.save();
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Dispute review failed' });
  }
});


// Unified check-in action for authorized admin and partner
router.put('/:id/check-in', protect, authorize('admin', 'partner'), requirePermissionForAdmin('manage_bookings'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const query = req.user.role === 'admin'
      ? { _id: req.params.id }
      : { _id: req.params.id, partnerId: req.user._id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found or not authorized' });
    }

    if (booking.bookingStatus === 'checked_in') {
      return res.status(409).json({
        success: false,
        message: 'Guest is already checked in.',
        code: 'ALREADY_CHECKED_IN',
        checkedInAt: booking.checkedInAt,
      });
    }

    const ineligibleStatuses = ['cancelled', 'expired', 'payment_failed', 'rejected_by_property', 'checked_out', 'completed', 'settled'];
    if (ineligibleStatuses.includes(booking.bookingStatus)) {
      return res.status(409).json({
        success: false,
        message: `Check-in is not permitted for booking in '${booking.bookingStatus}' status.`,
        code: 'INVALID_BOOKING_STATE',
      });
    }

    if (booking.bookingStatus !== 'confirmed') {
      return res.status(409).json({
        success: false,
        message: `Only confirmed bookings may be checked in. Current status: ${booking.bookingStatus}`,
        code: 'INVALID_BOOKING_STATE',
      });
    }

    if (!['hotel', 'room', 'room_type'].includes(String(booking.bookingType || ''))) {
      return res.status(400).json({ success: false, message: 'Check-in is only available for lodging bookings' });
    }

    const beforeState = { bookingStatus: booking.bookingStatus, payout_status: booking.payout_status };
    const checkedInAt = new Date();

    await transitionBookingStatus(booking, 'checked_in', {
      actorId: req.user._id,
      actorRole: req.user.role,
      reason: 'qr_scanner_guest_check_in',
    });

    booking.payout_status = 'checked_in';
    booking.checkedInAt = checkedInAt;
    booking.checkedInByPartnerId = req.user._id;
    booking.checkedInByPartnerName = req.user.name;
    await booking.save();

    const afterState = { bookingStatus: booking.bookingStatus, payout_status: booking.payout_status, checkedInAt };

    await recordBookingAudit({
      action: 'guest_check_in',
      booking,
      req,
      beforeState,
      afterState,
      metadata: { method: 'qr_scanner' },
    });

    return res.json({
      success: true,
      message: 'Guest successfully checked in.',
      data: {
        id: String(booking._id),
        bookingId: booking.bookingId,
        bookingStatus: booking.bookingStatus,
        checkedInAt: booking.checkedInAt,
        checkedInByPartnerName: booking.checkedInByPartnerName,
      },
    });
  } catch (err) {
    console.error('[booking.checkin.error]', err?.stack || err?.message || err);
    return res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Check-in failed' });
  }
});

// Balance collection endpoint with duplicate prevention and excess-collection safeguard
// Guest check-out endpoint for partner and admin: releases inventory locks and marks checked_out
const handleBookingCheckout = async (req, res) => {
  try {
    const query = req.user.role === 'admin'
      ? { _id: req.params.id }
      : { _id: req.params.id, partnerId: req.user._id };

    const booking = await Booking.findOne(query);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found or not authorized' });
    }

    if (booking.bookingStatus === 'checked_out') {
      return res.status(409).json({
        success: false,
        message: 'Guest is already checked out.',
        code: 'ALREADY_CHECKED_OUT',
        checkedOutAt: booking.checkedOutAt,
      });
    }

    if (booking.bookingStatus !== 'checked_in') {
      return res.status(409).json({
        success: false,
        message: `Only checked-in bookings may be checked out. Current status: ${booking.bookingStatus}`,
        code: 'INVALID_BOOKING_STATE',
      });
    }

    const beforeState = { bookingStatus: booking.bookingStatus, payout_status: booking.payout_status };
    const checkedOutAt = new Date();

    await transitionBookingStatus(booking, 'checked_out', {
      actorId: req.user._id,
      actorRole: req.user.role,
      reason: normalize(req.body?.notes || req.body?.reason || 'guest_check_out'),
    });

    booking.payout_status = 'checked_out';
    booking.checkedOutAt = checkedOutAt;
    booking.checkedOutBy = req.user._id;
    booking.checkedOutByName = req.user.name;
    if (req.body?.notes) {
      booking.checkoutNotes = normalize(req.body.notes);
    }

    await booking.save();

    try {
      await releaseBookingInventory(booking);
    } catch (invErr) {
      console.warn('[checkout.inventory_release.warn]', invErr?.message || invErr);
    }

    const afterState = { bookingStatus: booking.bookingStatus, payout_status: booking.payout_status, checkedOutAt };

    await recordBookingAudit({
      action: 'guest_check_out',
      booking,
      req,
      beforeState,
      afterState,
      metadata: { method: 'desk_checkout', notes: req.body?.notes },
    });

    return res.json({
      success: true,
      message: 'Guest successfully checked out.',
      data: {
        id: String(booking._id),
        bookingId: booking.bookingId,
        bookingStatus: booking.bookingStatus,
        checkedOutAt: booking.checkedOutAt,
        checkedOutByName: booking.checkedOutByName,
      },
    });
  } catch (err) {
    console.error('[booking.checkout.error]', err?.stack || err?.message || err);
    return res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Check-out failed' });
  }
};

router.put('/:id/checkout', protect, authorize('admin', 'partner'), requirePermissionForAdmin('manage_bookings'), filterAdminFinancialResponse, handleBookingCheckout);
router.put('/:id/check-out', protect, authorize('admin', 'partner'), requirePermissionForAdmin('manage_bookings'), filterAdminFinancialResponse, handleBookingCheckout);

// Balance collection endpoint with duplicate prevention and excess-collection safeguard
router.put('/:id/collect-balance', protect, authorize('admin', 'partner'), requirePermissionForAdmin('approve_payments'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const query = req.user.role === 'admin'
      ? { _id: req.params.id }
      : { _id: req.params.id, partnerId: req.user._id };
    const booking = await Booking.findOne(query);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (req.user.role === 'admin' && isPartnerOwnedBooking(booking)) {
      return res.status(403).json({ success: false, message: 'Partner listing bookings can be managed by the partner only' });
    }
    if (!['confirmed', 'checked_in'].includes(String(booking.bookingStatus || ''))) {
      return res.status(409).json({ success: false, message: 'Balance collection is only permitted for confirmed or checked-in bookings' });
    }

    const idempotencyKey = String(req.get('Idempotency-Key') || req.body?.idempotencyKey || '').trim();
    if (idempotencyKey && Array.isArray(booking.balanceCollections)) {
      const existing = booking.balanceCollections.find((c) => c.idempotencyKey === idempotencyKey);
      if (existing) {
        return res.json({ success: true, data: booking, idempotent: true });
      }
    }

    const rawAmount = Number(req.body?.amountCollected || req.body?.amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      return res.status(400).json({ success: false, message: 'A valid positive amountCollected is required' });
    }
    const amountCollected = Math.round(rawAmount);

    // Server-side balance calculation: For 100% online, balance is strictly 0
    let expectedBalance = 0;
    if (booking.paymentOption === 'advance_30') {
      expectedBalance = Math.max(0, Math.round(Number(booking.totalAmount || 0) - Number(booking.amountPaidOnline || booking.advanceAmount || 0)));
    } else if (Number(booking.amountPayableAtProperty || 0) > 0) {
      expectedBalance = Math.max(0, Math.round(Number(booking.amountPayableAtProperty) + Number(booking.amountPaidToProperty || 0)));
    }

    const priorCollected = Number(booking.amountPaidToProperty || 0);
    const remainingBalance = Math.max(0, expectedBalance - priorCollected);

    if (amountCollected > remainingBalance) {
      return res.status(400).json({
        success: false,
        message: `Amount collected (₹${amountCollected}) exceeds remaining balance at property (₹${remainingBalance}).`,
        remainingBalance,
      });
    }

    const newTotalCollected = priorCollected + amountCollected;

    booking.amountPaidToProperty = newTotalCollected;
    booking.balanceAmount = Math.max(0, expectedBalance - newTotalCollected);
    booking.balance_at_property = booking.balanceAmount;
    booking.amountPayableAtProperty = booking.balanceAmount;

    // Excess-collection safeguard: preserve auditable discrepancy, do not silently discard
    if (newTotalCollected > expectedBalance) {
      const excessAmount = newTotalCollected - expectedBalance;
      booking.collectionDiscrepancy = {
        detected: true,
        expectedAmount: expectedBalance,
        collectedAmount: newTotalCollected,
        excessAmount,
        detectedAt: new Date(),
        reportedToAdmin: true,
        notes: normalize(req.body?.notes) || 'Desk collection exceeds expected booking balance',
      };
      console.warn('[balance_collection_excess_discrepancy]', {
        bookingId: booking.bookingId,
        expectedBalance,
        newTotalCollected,
        excessAmount,
      });
    }

    booking.balanceCollections = booking.balanceCollections || [];
    booking.balanceCollections.push({
      collectedAt: new Date(),
      amount: amountCollected,
      collectedBy: req.user._id,
      collectedByName: req.user.name,
      paymentMethod: req.body?.paymentMethod || 'cash',
      receiptNumber: normalize(req.body?.receiptNumber),
      notes: normalize(req.body?.notes),
      idempotencyKey: idempotencyKey || undefined,
    });

    booking.statusHistory = booking.statusHistory || [];
    booking.statusHistory.push({
      from: booking.bookingStatus,
      to: booking.bookingStatus,
      at: new Date(),
      actorId: req.user._id,
      actorRole: req.user.role,
      reason: `desk_balance_collected: ₹${amountCollected} (total collected: ₹${newTotalCollected}, remaining balance: ₹${booking.balanceAmount})`,
    });

    await booking.save();

    await recordBookingAudit({
      action: 'property_payment_collected',
      booking,
      req,
      idempotencyKey,
      beforeState: { amountPaidToProperty: priorCollected, balanceAmount: remainingBalance },
      afterState: { amountPaidToProperty: newTotalCollected, balanceAmount: booking.balanceAmount },
      metadata: { amountCollected, paymentMethod: req.body?.paymentMethod || 'cash', receiptNumber: req.body?.receiptNumber },
    });

    res.json({
      success: true,
      data: booking,
      excessDiscrepancy: Boolean(booking.collectionDiscrepancy?.detected),
      remainingBalance: booking.balanceAmount,
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Balance collection failed' });
  }
});

router.put('/:id/dharamshala/complete', protect, authorize('admin', 'partner'), requirePermissionForAdmin('manage_bookings'), filterAdminFinancialResponse, async (req, res) => {
  try {
    const query = req.user.role === 'admin'
      ? { _id: req.params.id, propertyType: 'dharamshala' }
      : { _id: req.params.id, propertyType: 'dharamshala', partnerId: req.user._id };
    const booking = await Booking.findOne(query);
    if (!booking) return res.status(404).json({ success: false, message: 'Dharamshala booking not found' });
    if (req.user.role === 'admin' && isPartnerOwnedBooking(booking)) {
      return res.status(403).json({ success: false, message: 'Partner listing bookings can be managed by the partner only' });
    }
    if (!['checked_in', 'checked_out'].includes(String(booking.bookingStatus || ''))) {
      return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    }
    await transitionBookingStatus(booking, 'completed', {
      actorId: req.user._id,
      actorRole: req.user.role,
      reason: normalize(req.body?.reason || 'dharamshala_completed'),
    });
    booking.payout_status = 'checked_out';
    await booking.save();
    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : 'Completion update failed' });
  }
});

// Partner: digital guest check-in with signature audit trail
router.put('/:id/partner-check-in', protect, authorize('partner'), async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, partnerId: req.user._id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (!['hotel', 'room', 'room_type'].includes(String(booking.bookingType || ''))) {
      return res.status(400).json({ success: false, message: 'Check-in is only available for lodging bookings' });
    }
    if (booking.bookingStatus !== 'confirmed') return res.status(409).json({ success: false, message: 'INVALID_BOOKING_STATE' });
    if (booking.paymentStatus !== 'paid' && booking.paymentStatus !== 'not_required') {
      return res.status(400).json({ success: false, message: 'Payment must be verified before check-in' });
    }

    const guestDigitalSignature = normalize(req.body?.guestDigitalSignature || req.body?.guestFullName);
    if (!guestDigitalSignature) {
      return res.status(400).json({ success: false, message: 'Guest full name / digital signature is required' });
    }

    const checkedInAt = new Date();
    await transitionBookingStatus(booking, 'checked_in', {
      actorId: req.user._id,
      actorRole: 'partner',
      reason: 'partner_guest_check_in',
    });
    booking.payout_status = 'checked_in';
    booking.checkedInAt = checkedInAt;
    booking.checkedInByPartnerId = req.user._id;
    booking.checkedInByPartnerName = req.user.name;
    booking.guestDigitalSignature = guestDigitalSignature;
    await booking.save();

    res.json({ success: true, data: booking, message: `Checked In: ${checkedInAt.toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}` });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Verify payment (partner - first step)
router.put('/:id/partner-verify', protect, authorize('partner'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.paymentProvider === 'razorpay') {
      return res.status(400).json({ success: false, message: 'Razorpay payments are updated automatically by server/webhook.' });
    }

    if (!booking.partnerId || String(booking.partnerId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    if (booking.paymentMethod !== 'online') {
      return res.status(400).json({ success: false, message: 'Partner verification is only for online payments' });
    }

    const updated = await markBookingPaymentPaid(booking, {
      paymentProvider: 'manual_upi',
      actorId: req.user._id,
      actorRole: 'partner',
      reason: 'manual_upi_partner_verified',
    });
    await enqueueBookingNotifications(updated, {
      invoice: !['cab'].includes(String(updated.bookingType || '')),
      partnerAlert: false,
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Reject payment (partner)
router.put('/:id/partner-reject', protect, authorize('partner'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.paymentProvider === 'razorpay') {
      return res.status(400).json({ success: false, message: 'Razorpay payments are updated automatically by server/webhook.' });
    }

    if (!booking.partnerId || String(booking.partnerId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Not authorized' });
    }

    if (booking.paymentMethod !== 'online') {
      return res.status(400).json({ success: false, message: 'Partner rejection is only for online payments' });
    }

    await markBookingPaymentFailed(booking, {
      paymentProvider: 'manual_upi',
      status: 'rejected',
      actorId: req.user._id,
      actorRole: 'partner',
      reason: 'manual_upi_partner_rejected',
    });

    res.json({ success: true, data: booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Admin: Cancellations & Refunds Directory
router.get('/admin/cancellations', protect, authorizeAdminExplicit('view_refunds'), async (req, res) => {
  try {
    const { status, q, page = 1, limit = 20 } = req.query;
    const filter = { bookingStatus: 'cancelled' };

    if (status && status !== 'all') {
      filter.refundStatus = status;
    }

    if (q) {
      const re = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { bookingId: re },
        { customerFullName: re },
        { userName: re },
        { customerMobile: re },
        { propertyName: re },
      ];
    }

    const skip = (Math.max(1, parseInt(page, 10)) - 1) * parseInt(limit, 10);
    const [bookings, total] = await Promise.all([
      Booking.find(filter)
        .sort({ cancelledAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit, 10))
        .select('bookingId displayBookingId bookingType propertyName customerFullName customerMobile customerEmail totalAmount amountPaidOnline amountPayableAtProperty paymentOption paymentStatus bookingStatus cancellationReason cancellationDetails cancelledAt cancelledByRole cancelledByName refundableAmount cancellationDeductionAmount cancellationDeductionPercent cancellationResponsibility cancellationExplanation cancellationFaultOverrideReason cancellationPolicySnapshot dharamshalaFeeSnapshot refundStatus refundProviderReference refundProcessedAt')
        .lean(),
      Booking.countDocuments(filter),
    ]);

    const auditEntry = await logAdminAction({ actor: req.user, action: 'refund_records_accessed', targetEntityType: 'cancellation_refund_directory', reason: 'Authorized cancellation and refund records retrieval', metadata: { recordCount: bookings.length }, req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Refund data access audit is temporarily unavailable' });

    res.json({
      success: true,
      data: bookings,
      pagination: {
        page: parseInt(page, 10),
        limit: parseInt(limit, 10),
        total,
        pages: Math.max(1, Math.ceil(total / parseInt(limit, 10))),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Admin: Simulate Refund in Staging
router.post('/admin/cancellations/:id/simulate-refund', protect, authorizeAdminExplicit('approve_refunds'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.bookingStatus !== 'cancelled') {
      return res.status(400).json({ success: false, message: 'Only cancelled bookings can be refunded' });
    }

    const refundAmount = Number(req.body?.amount ?? booking.refundableAmount ?? 0);
    const refundRef = `sim_rfnd_${Date.now()}`;
    const beforeState = {
      refundStatus: booking.refundStatus,
      refundableAmount: booking.refundableAmount,
      refundProviderReference: booking.refundProviderReference,
    };

    const auditEntry = await logAdminAction({ actor: req.user, action: 'refund_simulated_in_staging', targetEntityType: 'refund', targetEntityId: booking._id, bookingId: booking.bookingId, beforeState, afterState: { refundStatus: 'processed', refundableAmount: refundAmount }, reason: 'Staging refund simulation approved by authorized admin', req });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Refund audit is temporarily unavailable' });

    booking.refundStatus = 'processed';
    booking.refundId = refundRef;
    booking.refundProviderReference = refundRef;
    booking.refundAmount = refundAmount;
    booking.refundProcessedAt = new Date();
    booking.refundableAmount = refundAmount;
    await booking.save();

    res.json({ success: true, message: 'Refund simulated successfully in staging.', data: booking });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Preview Cancellation Refund (Customer or Admin)
router.post('/:id/cancellation-preview', protect, requirePermissionForAdmin('view_refunds'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });

    if (req.user.role === 'user' && String(booking.userId) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Not authorized to inspect this reservation' });
    }

    const hotel = booking.hotelId ? await Hotel.findById(booking.hotelId).lean() : null;
    const requestedResponsibility = req.user.role === 'admin' ? req.body?.responsibility : 'customer_voluntary';

    const calculation = calculateRefund({
      booking,
      cancellationTime: req.body?.cancellationTime ? new Date(req.body.cancellationTime) : new Date(),
      responsibility: requestedResponsibility,
      hotel,
      requestedByRole: req.user.role,
    });

    res.json({ success: true, data: calculation });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Admin: Override Cancellation Fault Responsibility (Reclassify with mandatory reason)
router.put('/admin/cancellations/:id/override-fault', protect, authorizeAdminExplicit('approve_refunds'), async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found' });
    if (booking.bookingStatus !== 'cancelled') {
      return res.status(400).json({ success: false, message: 'Only cancelled reservations can have fault reclassified.' });
    }

    const { responsibility, reason } = req.body;
    const trimmedReason = String(reason || '').trim();
    if (!trimmedReason) {
      return res.status(400).json({
        success: false,
        message: 'A mandatory justification reason is required to override cancellation fault responsibility.',
      });
    }

    const validResponsibilities = ['customer_voluntary', 'hotel_fault', 'platform_fault', 'system_technical', 'administrative'];
    if (!validResponsibilities.includes(responsibility)) {
      return res.status(400).json({
        success: false,
        message: `Invalid responsibility. Must be one of: ${validResponsibilities.join(', ')}`,
      });
    }

    const beforeState = {
      cancellationResponsibility: booking.cancellationResponsibility,
      refundableAmount: booking.refundableAmount,
      cancellationDeductionAmount: booking.cancellationDeductionAmount,
      cancellationDeductionPercent: booking.cancellationDeductionPercent,
    };

    const hotel = booking.hotelId ? await Hotel.findById(booking.hotelId).lean() : null;
    const recalculated = calculateRefund({
      booking,
      cancellationTime: booking.cancelledAt || new Date(),
      responsibility,
      hotel,
      requestedByRole: 'admin',
    });

    const auditEntry = await logAdminAction({
      actor: req.user,
      action: 'cancellation_fault_overridden',
      targetEntityType: 'booking',
      targetEntityId: booking._id,
      bookingId: booking.bookingId,
      beforeState,
      afterState: {
        cancellationResponsibility: responsibility,
        refundableAmount: recalculated.refundableAmount,
        cancellationDeductionAmount: recalculated.cancellationDeductionAmount,
        cancellationDeductionPercent: recalculated.cancellationDeductionPercent,
      },
      reason: trimmedReason,
      req,
    });
    if (!auditEntry) return res.status(503).json({ success: false, message: 'Cancellation change audit is temporarily unavailable' });

    booking.cancellationResponsibility = responsibility;
    booking.cancellationExplanation = recalculated.explanation;
    booking.refundableAmount = recalculated.refundableAmount;
    booking.cancellationDeductionAmount = recalculated.cancellationDeductionAmount;
    booking.cancellationDeductionPercent = recalculated.cancellationDeductionPercent;
    booking.cancellationFaultOverrideReason = trimmedReason;
    booking.cancellationFaultOverriddenBy = req.user._id;
    booking.cancellationFaultOverriddenAt = new Date();

    // Option B Breakage Ledger Reversal or Re-allocation upon fault change
    const { allocateCancellationBreakageOptionB, reverseCancellationBreakage } = require('../services/financialLedgerService');
    if (['hotel_fault', 'platform_fault', 'system_technical'].includes(responsibility)) {
      await reverseCancellationBreakage({
        booking,
        reason: trimmedReason,
        actor: req.user,
      });
    } else if (responsibility === 'customer_voluntary' && booking.paymentOption === 'advance_30') {
      await allocateCancellationBreakageOptionB({
        booking,
        cancellationReason: trimmedReason,
        actor: req.user,
      });
    }

    await booking.save();

    res.json({
      success: true,
      message: 'Cancellation responsibility updated and refund recalculation applied.',
      data: booking,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;

