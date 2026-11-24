const crypto = require('crypto');
const { requiresManualHandlingEvidence, validateApprovedDataHandling } = require('./accountDeletionPolicy');
const { REQUIRED_CLEANUP_CHECKS } = require('./accountDeletionWorkflow');
const { deletePartnerDocument } = require('./partnerDocumentStorage');

const ACTIVE_BOOKING_STATUSES = Object.freeze([
  'pending', 'pending_property_confirmation', 'awaiting_customer_payment', 'confirmed', 'checked_in',
]);
const UNRESOLVED_REFUND_STATUSES = Object.freeze(['requested', 'queued', 'processing', 'retry_scheduled', 'reconciliation_required']);
const UNRESOLVED_RECONCILIATION_STATUSES = Object.freeze(['pending', 'processing', 'retry_scheduled', 'reconciliation_required', 'failed']);
const UNRESOLVED_WEBHOOK_STATUSES = Object.freeze(['received', 'queued', 'processing', 'failed']);
const PROCESSING_LEASE_MS = 5 * 60 * 1000;

const loadModels = () => ({
  User: require('../models/User'),
  AccountDeletionRequest: require('../models/AccountDeletionRequest'),
  Booking: require('../models/Booking'),
  BookingModification: require('../models/BookingModification'),
  RoomUnitBookingDay: require('../models/RoomUnitBookingDay'),
  RoomUnitBlock: require('../models/RoomUnitBlock'),
  Order: require('../models/Order'),
  RefundOperation: require('../models/RefundOperation'),
  PaymentReconciliation: require('../models/PaymentReconciliation'),
  WebhookEvent: require('../models/WebhookEvent'),
  FinancialLedgerEntry: require('../models/FinancialLedgerEntry'),
  Hotel: require('../models/Hotel'),
  RoomType: require('../models/RoomType'),
  RoomUnit: require('../models/RoomUnit'),
  RatePlan: require('../models/RatePlan'),
  RateCalendar: require('../models/RateCalendar'),
  Cab: require('../models/Cab'),
  CabFare: require('../models/CabFare'),
  Tour: require('../models/Tour'),
  ChannelConnection: require('../models/ChannelConnection'),
  ChannelMapping: require('../models/ChannelMapping'),
  ChannelSyncOperation: require('../models/ChannelSyncOperation'),
  ChannelInboundEvent: require('../models/ChannelInboundEvent'),
  ChannelReconciliation: require('../models/ChannelReconciliation'),
  ExternalReservation: require('../models/ExternalReservation'),
  NotificationDevice: require('../models/NotificationDevice'),
  NotificationDelivery: require('../models/NotificationDelivery'),
  PartnerNotification: require('../models/PartnerNotification'),
  SupportTicket: require('../models/SupportTicket'),
  Review: require('../models/Review'),
  AuditLog: require('../models/AuditLog'),
  EmailOtp: require('../models/EmailOtp'),
  OAuthTransaction: require('../models/OAuthTransaction'),
});

const asId = (value) => value?._id ?? value?.id ?? value;
const asString = (value) => String(asId(value) || '');
const orFilter = (...filters) => {
  const clauses = filters.filter(Boolean);
  return clauses.length ? { $or: clauses } : { _id: { $exists: false } };
};

const readIds = async (Model, filter) => {
  if (!Model) throw new Error('ACCOUNT_DELETION_MODEL_UNAVAILABLE');
  let query = Model.find(filter).select('_id');
  if (typeof query.lean === 'function') query = query.lean();
  const rows = await query;
  return (Array.isArray(rows) ? rows : []).map((row) => row._id);
};

const count = async (Model, filter) => {
  if (!Model) throw new Error('ACCOUNT_DELETION_MODEL_UNAVAILABLE');
  return Number(await Model.countDocuments(filter)) || 0;
};

const countByIds = (Model, field, ids) => (ids.length ? count(Model, { [field]: { $in: ids } }) : Promise.resolve(0));
const exactIdList = (ids) => [...new Map((ids || []).filter(Boolean).map((id) => [asString(id), id])).values()];

const deleteExactIds = async (Model, ids, options = {}) => {
  const safeIds = exactIdList(ids);
  if (!safeIds.length) return 0;
  const result = await Model.deleteMany({ _id: { $in: safeIds } }, options);
  return Number(result?.deletedCount) || 0;
};

const updateExactIds = async (Model, ids, update, options = {}) => {
  const safeIds = exactIdList(ids);
  if (!safeIds.length) return 0;
  const result = await Model.updateMany({ _id: { $in: safeIds } }, update, options);
  return Number(result?.modifiedCount ?? result?.nModified) || 0;
};

/**
 * Read-only inventory. It returns counts and blocker codes only; it never returns
 * user values or document metadata and performs no writes.
 */
const assessAccountDeletion = async ({ user, dataHandling = {}, models = loadModels() }) => {
  if (!user?._id) throw new Error('ACCOUNT_DELETION_USER_REQUIRED');
  const userId = user._id;
  const userIdString = asString(userId);
  const bookingFilter = orFilter(
    { userId }, { partnerId: userId }, { propertyDecisionBy: userId }, { checkedOutBy: userId },
    { checkedInByPartnerId: userId }, { 'acceptedPropertyTerms.customerId': userId },
    { 'statusHistory.actorId': userId }, { cancellationFaultOverriddenBy: userId },
    { 'cancellationBreakage.settledBy': userId }, { noShowMarkedBy: userId },
    { noShowDisputeReviewedBy: userId }, { 'balanceCollections.collectedBy': userId }
  );
  const bookingIds = await readIds(models.Booking, bookingFilter);
  const modificationFilter = orFilter({ actorId: userId }, { bookingId: { $in: bookingIds } });
  const modificationIds = await readIds(models.BookingModification, modificationFilter);
  const hotelIds = await readIds(models.Hotel, { partnerId: userId });
  const roomTypeIds = await readIds(models.RoomType, orFilter({ partnerId: userId }, { createdByUserId: userId }, { hotelId: { $in: hotelIds } }));
  const roomUnitIds = await readIds(models.RoomUnit, orFilter({ partnerId: userId }, { createdByUserId: userId }, { hotelId: { $in: hotelIds } }));
  const cabIds = await readIds(models.Cab, { partnerId: userId });

  const propertyIds = hotelIds;
  const propertyChildFilter = (extra = {}) => orFilter(
    { partnerId: userId },
    { createdByUserId: userId },
    { updatedByUserId: userId },
    ...(propertyIds.length ? [{ hotelId: { $in: propertyIds } }] : []),
    ...(roomTypeIds.length ? [{ roomTypeId: { $in: roomTypeIds } }] : []),
    ...(roomUnitIds.length ? [{ roomUnitId: { $in: roomUnitIds } }] : []),
    extra
  );

  const [customerBookings, partnerBookings, activeBookings, pendingBookingPayments, pendingBookingRefunds,
    bookingModifications, bookingDays, roomBlocks, orders, refundOperations, paymentReconciliations,
    webhookEvents, financialEntries, pendingSettlements, hotels, roomTypes, roomUnits, cabs, tours,
    ratePlans, rateCalendars, channelConnections, channelMappings, channelSyncOperations,
    channelInboundEvents, channelReconciliations, externalReservations, notificationDevices,
    notificationDeliveries, partnerNotifications, supportTickets, openSupportTickets, reviews,
    auditLogs, deletionRequestRecords, emailOtps, oauthTransactions, pendingRefundOperations, pendingReconciliations,
    pendingWebhookEvents, pendingOrders, cabFares, hotelActorRefs, ownedRoomTypes, ownedRoomUnits,
    pendingBookingSettlements] = await Promise.all([
    count(models.Booking, { userId }),
    count(models.Booking, { partnerId: userId }),
    count(models.Booking, { $and: [bookingFilter, { bookingStatus: { $in: ACTIVE_BOOKING_STATUSES } }] }),
    count(models.Booking, { $and: [bookingFilter, { paymentStatus: 'pending' }] }),
    count(models.Booking, { $and: [bookingFilter, { refundStatus: 'pending' }] }),
    count(models.BookingModification, modificationFilter),
    countByIds(models.RoomUnitBookingDay, 'bookingId', bookingIds),
    count(models.RoomUnitBlock, propertyChildFilter()),
    count(models.Order, { userId }),
    count(models.RefundOperation, orFilter(
      ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
      ...(modificationIds.length ? [{ modificationId: { $in: modificationIds } }] : [])
    )),
    count(models.PaymentReconciliation, orFilter(
      ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
      ...(modificationIds.length ? [{ modificationId: { $in: modificationIds } }] : [])
    )),
    count(models.WebhookEvent, orFilter(
      ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
      ...(modificationIds.length ? [{ bookingModificationId: { $in: modificationIds } }] : [])
    )),
    count(models.FinancialLedgerEntry, orFilter({ userId }, { partnerId: userId }, { actorId: userId }, ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []))),
    count(models.FinancialLedgerEntry, { partnerId: userId, payoutStatus: 'pending' }),
    hotelIds.length,
    roomTypeIds.length,
    roomUnitIds.length,
    count(models.Cab, { partnerId: userId }),
    count(models.Tour, { partnerId: userId }),
    count(models.RatePlan, propertyChildFilter()),
    count(models.RateCalendar, propertyChildFilter()),
    count(models.ChannelConnection, propertyChildFilter(orFilter({ createdByUserId: userId }, { updatedByUserId: userId }))),
    count(models.ChannelMapping, propertyChildFilter()),
    count(models.ChannelSyncOperation, propertyChildFilter(orFilter({ initiatedByUserId: userId }, { createdByUserId: userId }))),
    count(models.ChannelInboundEvent, propertyChildFilter()),
    count(models.ChannelReconciliation, propertyChildFilter()),
    count(models.ExternalReservation, propertyChildFilter()),
    count(models.NotificationDevice, orFilter({ userId }, { partnerId: userId })),
    count(models.NotificationDelivery, orFilter({ recipientUserId: userId }, { partnerId: userId })),
    count(models.PartnerNotification, orFilter({ recipientUserId: userId }, { partnerId: userId }, { acknowledgedBy: userId }, { createdByUserId: userId })),
    count(models.SupportTicket, orFilter({ userId }, { assignedAdminId: userId }, { 'internalNotes.authorId': userId })),
    count(models.SupportTicket, { $and: [orFilter({ userId }, { assignedAdminId: userId }), { status: { $in: ['Open', 'In Progress', 'Waiting for Response'] } }] }),
    count(models.Review, { userId }),
    count(models.AuditLog, orFilter({ actorId: userId }, { partnerId: userId }, { targetEntityId: userIdString })),
    count(models.AccountDeletionRequest, { userId }),
    user.email ? count(models.EmailOtp, { email: String(user.email).toLowerCase() }) : 0,
    count(models.OAuthTransaction, orFilter({ userId }, { initiatingUserId: userId })),
    count(models.RefundOperation, { $and: [orFilter(
      ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
      ...(modificationIds.length ? [{ modificationId: { $in: modificationIds } }] : [])
    ), { status: { $in: UNRESOLVED_REFUND_STATUSES } }] }),
    count(models.PaymentReconciliation, { $and: [orFilter(
      ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
      ...(modificationIds.length ? [{ modificationId: { $in: modificationIds } }] : [])
    ), { reconciliationStatus: { $in: UNRESOLVED_RECONCILIATION_STATUSES } }] }),
    count(models.WebhookEvent, { $and: [orFilter(
      ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
      ...(modificationIds.length ? [{ bookingModificationId: { $in: modificationIds } }] : [])
    ), { status: { $in: UNRESOLVED_WEBHOOK_STATUSES } }] }),
    count(models.Order, { $and: [{ userId }, { $or: [
      { paymentStatus: 'pending' },
      { orderStatus: { $in: ['pending', 'processing', 'confirmed', 'packed', 'shipped'] } },
    ] }] }),
    count(models.CabFare, cabIds.length ? { cabId: { $in: cabIds } } : { _id: { $exists: false } }),
    count(models.Hotel, orFilter(
      { 'propertyTerms.history.updatedBy': userId },
      { dharamshalaFeeApprovedBy: userId },
      { 'dharamshalaFeeHistory.updatedBy': userId },
      { 'customCancellationPolicy.updatedBy': userId },
      { 'cancellationPolicyHistory.updatedBy': userId }
    )),
    count(models.RoomType, { partnerId: userId }),
    count(models.RoomUnit, { partnerId: userId }),
    count(models.Booking, { $and: [bookingFilter, { payout_status: { $in: ['pending', 'checked_in', 'checked_out', 'pending_breakage_settlement'] } }] }),
  ]);

  const identityMediaReferences = Number(Boolean(user.avatar)) + Number(Boolean(user.profilePicture));
  const ownedPropertyCount = hotels + ownedRoomTypes + ownedRoomUnits + cabs + tours;
  const categoryCounts = {
    identity_auth: 1 + identityMediaReferences,
    bookings_guest: bookingIds.length + bookingModifications + bookingDays + roomBlocks,
    payments_finance: orders + refundOperations + paymentReconciliations + webhookEvents + financialEntries,
    partner_properties: hotels + roomTypes + roomUnits + cabs + tours + ratePlans + rateCalendars + channelConnections + channelMappings + channelSyncOperations + channelInboundEvents + channelReconciliations + externalReservations + cabFares + hotelActorRefs,
    kyc_documents: Array.isArray(user.partnerDocuments) ? user.partnerDocuments.length : 0,
    notifications: notificationDevices + notificationDeliveries + partnerNotifications,
    support_reviews: supportTickets + reviews,
    audit_security: auditLogs,
    deletion_request_records: deletionRequestRecords,
    third_party_processors: null,
  };

  const blockers = [];
  if (user.role === 'admin') blockers.push({ code: 'ADMIN_ACCOUNT_OFFBOARDING_REQUIRED', category: 'identity_auth' });
  if (activeBookings > 0) blockers.push({ code: 'ACTIVE_BOOKINGS_REQUIRE_RESOLUTION', category: 'bookings_guest', count: activeBookings });
  if (pendingBookingPayments > 0 || pendingBookingRefunds > 0 || pendingBookingSettlements > 0 || pendingRefundOperations > 0 || pendingReconciliations > 0 || pendingWebhookEvents > 0 || pendingOrders > 0 || pendingSettlements > 0) {
    blockers.push({ code: 'PENDING_PAYMENT_REFUND_OR_SETTLEMENT', category: 'payments_finance', count: pendingBookingPayments + pendingBookingRefunds + pendingBookingSettlements + pendingRefundOperations + pendingReconciliations + pendingWebhookEvents + pendingOrders + pendingSettlements });
  }
  if (openSupportTickets > 0) blockers.push({ code: 'OPEN_SUPPORT_CASE_REQUIRES_RESOLUTION', category: 'support_reviews', count: openSupportTickets });
  if (ownedPropertyCount > 0) {
    blockers.push({ code: 'PARTNER_OWNERSHIP_TRANSFER_REQUIRED', category: 'partner_properties', count: ownedPropertyCount });
  }

  const recordCounts = {
    customerBookings, partnerBookings, activeBookings, pendingBookingPayments, pendingBookingRefunds,
    bookingModifications, bookingDays, roomBlocks, orders, refundOperations, paymentReconciliations,
    webhookEvents, financialEntries, pendingSettlements, hotels, roomTypes, roomUnits, cabs, tours,
    ratePlans, rateCalendars, channelConnections, channelMappings, channelSyncOperations,
    channelInboundEvents, channelReconciliations, externalReservations, notificationDevices,
    notificationDeliveries, partnerNotifications, supportTickets, openSupportTickets, reviews,
    auditLogs, deletionRequestRecords, emailOtps, oauthTransactions, pendingRefundOperations, pendingReconciliations,
    pendingWebhookEvents, pendingOrders, cabFares, hotelActorRefs, ownedRoomTypes, ownedRoomUnits, pendingBookingSettlements,
  };

  const ownerApproval = validateApprovedDataHandling(dataHandling, { requireAll: true });
  const actionFor = (category) => dataHandling?.[category]?.action || 'unresolved';
  const categoriesRequiringManualHandling = Object.entries(categoryCounts)
    .filter(([key, total]) => {
      const action = actionFor(key);
      if (key === 'third_party_processors') return !['provider_deletion', 'retain'].includes(action);
      if (key === 'partner_properties') {
        if (ownedPropertyCount > 0) return true;
        if (Number(total) === 0) return action !== 'not_applicable';
        return !['anonymize', 'retain'].includes(action)
          || (requiresManualHandlingEvidence(key, action) && dataHandling?.[key]?.handlingCompleted !== true);
      }
      if (Number(total) === 0 && key !== 'identity_auth') return action !== 'not_applicable';
      if (key === 'identity_auth') return action !== 'delete' || (identityMediaReferences > 0 && dataHandling?.identity_auth?.handlingCompleted !== true);
      if (key === 'kyc_documents') return action !== 'delete';
      if (key === 'notifications') return action !== 'delete';
      return !['anonymize', 'retain'].includes(action)
        || (requiresManualHandlingEvidence(key, action) && dataHandling?.[key]?.handlingCompleted !== true);
    })
    .map(([category]) => category);

  return {
    status: blockers.length || categoriesRequiringManualHandling.length ? 'blocked' : (ownerApproval.ok ? 'reviewable' : 'approval_required'),
    canComplete: blockers.length === 0 && ownerApproval.ok && categoriesRequiringManualHandling.length === 0,
    categoryCounts,
    recordCounts,
    identityMediaReferences,
    ownedPropertyCount,
    ownerApproval: { missing: ownerApproval.missing, invalid: ownerApproval.invalid },
    categoriesRequiringManualHandling,
    blockers,
    verifiedAt: new Date(),
  };
};

const processAccountDeletion = async ({ requestId, actorId, models = loadModels(), sessionFactory, documentDeleter = deletePartnerDocument }) => {
  if (!requestId || !actorId) throw new Error('ACCOUNT_DELETION_CONTEXT_REQUIRED');
  const request = await models.AccountDeletionRequest.findOne({ requestId });
  if (!request) return { ok: false, status: 'not_found' };
  if (request.status === 'completed') return { ok: true, status: 'completed', requestId };
  if (request.status !== 'ready_for_deletion' || !request.userId) return { ok: false, status: 'blocked', code: 'REQUEST_NOT_READY' };
  if (!REQUIRED_CLEANUP_CHECKS.every((key) => request.cleanupChecklist?.[key] === true) || !String(request.retainedDataDisposition || '').trim()) {
    return { ok: false, status: 'blocked', code: 'REVIEW_CHECKLIST_INCOMPLETE' };
  }

  const target = await models.User.findById(request.userId).select('name email role adminRole deletedAt partnerDocuments avatar profilePicture');
  if (!target || target.deletedAt) return { ok: false, status: 'blocked', code: 'TARGET_UNAVAILABLE' };
  const assessment = await assessAccountDeletion({ user: target, dataHandling: request.dataHandling, models });
  if (!assessment.canComplete) return { ok: false, status: 'blocked', code: 'DATA_HANDLING_INCOMPLETE', assessment };

  const decisions = request.dataHandling?.toObject?.() || request.dataHandling || {};
  const actor = asString(actorId);
  const sameDecisionActor = Object.values(decisions).some((decision) =>
    asString(decision?.ownerApprovedBy) === actor || asString(decision?.handledBy) === actor);
  if (sameDecisionActor) return { ok: false, status: 'blocked', code: 'INDEPENDENT_COMPLETION_REQUIRED', assessment };

  const processingLockId = crypto.randomUUID();
  const claimTime = new Date();
  const attemptUpdate = await models.AccountDeletionRequest.updateOne({
    _id: request._id,
    status: 'ready_for_deletion',
    $or: [
      { 'processingState.lockExpiresAt': { $exists: false } },
      { 'processingState.lockExpiresAt': null },
      { 'processingState.lockExpiresAt': { $lte: claimTime } },
    ],
  }, {
    $inc: { 'processingState.attempts': 1 },
    $set: {
      'processingState.lastAttemptAt': claimTime,
      'processingState.lastOutcome': 'processing',
      'processingState.lastErrorCode': '',
      'processingState.lastAssessment': assessment,
      'processingState.lockId': processingLockId,
      'processingState.lockExpiresAt': new Date(claimTime.getTime() + PROCESSING_LEASE_MS),
    },
  });
  if (!attemptUpdate?.matchedCount) return { ok: false, status: 'blocked', code: 'PROCESSING_ALREADY_IN_PROGRESS' };

  const renewProcessingLease = async () => {
    const now = new Date();
    const renewed = await models.AccountDeletionRequest.updateOne({
      _id: request._id,
      status: 'ready_for_deletion',
      'processingState.lockId': processingLockId,
      'processingState.lockExpiresAt': { $gt: now },
    }, {
      $set: { 'processingState.lockExpiresAt': new Date(now.getTime() + PROCESSING_LEASE_MS) },
    });
    if (!renewed?.matchedCount) throw Object.assign(new Error('ACCOUNT_DELETION_PROCESSING_LEASE_LOST'), { code: 'ACCOUNT_DELETION_PROCESSING_LEASE_LOST' });
  };

  try {
    if (decisions.kyc_documents?.action === 'delete') {
      for (const document of target.partnerDocuments || []) {
        await renewProcessingLease();
        // External deletion is idempotent; retry treats an already absent asset as success.
        await documentDeleter(document);
      }
    }

    const session = sessionFactory ? await sessionFactory() : await require('mongoose').startSession();
    let completed = false;
    try {
      await session.withTransaction(async () => {
        const current = await models.AccountDeletionRequest.findOne({
          _id: request._id,
          status: 'ready_for_deletion',
          userId: target._id,
          'processingState.lockId': processingLockId,
          'processingState.lockExpiresAt': { $gt: new Date() },
        }).session(session);
        if (!current) throw Object.assign(new Error('REQUEST_CHANGED'), { code: 'REQUEST_CHANGED' });

        const email = String(target.email || '').toLowerCase();
        const [otpIds, oauthIds, deviceIds, deliveryIds, partnerNotificationIds,
          sharedPartnerNotificationIds, authoredPartnerNotificationIds, customerBookingIds, partnerBookingIds,
          customerOrderIds, customerSupportIds, authoredSupportIds, reviewIds, auditIds] = await Promise.all([
          email ? readIds(models.EmailOtp, { email }) : [],
          readIds(models.OAuthTransaction, orFilter({ userId: target._id }, { initiatingUserId: target._id })),
          readIds(models.NotificationDevice, orFilter({ userId: target._id }, { partnerId: target._id })),
          readIds(models.NotificationDelivery, orFilter({ recipientUserId: target._id }, { partnerId: target._id })),
          readIds(models.PartnerNotification, orFilter({ recipientUserId: target._id }, { partnerId: target._id })),
          readIds(models.PartnerNotification, orFilter({ acknowledgedBy: target._id }, { createdByUserId: target._id })),
          readIds(models.PartnerNotification, { createdByUserId: target._id }),
          readIds(models.Booking, { userId: target._id }),
          readIds(models.Booking, { partnerId: target._id }),
          readIds(models.Order, { userId: target._id }),
          readIds(models.SupportTicket, { userId: target._id }),
          readIds(models.SupportTicket, { 'internalNotes.authorId': target._id }),
          readIds(models.Review, { userId: target._id }),
          readIds(models.AuditLog, orFilter({ actorId: target._id }, { partnerId: target._id }, { targetEntityId: asString(target._id) })),
        ]);

        await Promise.all([
          deleteExactIds(models.EmailOtp, otpIds, { session }),
          deleteExactIds(models.OAuthTransaction, oauthIds, { session }),
          deleteExactIds(models.NotificationDevice, deviceIds, { session }),
        ]);
        if (current.dataHandling?.notifications?.action === 'delete') {
          // Redact content authored by this user in a shared notification, and
          // remove this user's attribution from shared items for other users.
          await updateExactIds(models.PartnerNotification, authoredPartnerNotificationIds, {
            $set: {
              title: 'Notification content removed',
              message: 'Content removed following an approved account deletion.',
              metadata: {},
            },
          }, { session });
          await updateExactIds(models.PartnerNotification, sharedPartnerNotificationIds, {
            $unset: { acknowledgedBy: 1, createdByUserId: 1 },
          }, { session });
          await Promise.all([
            deleteExactIds(models.NotificationDelivery, deliveryIds, { session }),
            deleteExactIds(models.PartnerNotification, partnerNotificationIds, { session }),
          ]);
        }

        if (current.dataHandling?.bookings_guest?.action === 'anonymize') {
          // Keep booking, inventory, and payment facts linked through the
          // pseudonymous tombstone, while removing customer-provided identifiers.
          await updateExactIds(models.Booking, customerBookingIds, {
            $set: {
              userName: 'Deleted account', userEmail: '', userPhone: '',
              customerFullName: '', customerMobile: '', customerEmail: '', customerOrigin: '',
              guestDetails: [], guestDigitalSignature: '', vehicleNumber: '',
              pickupLocation: '', dropLocation: '', arrivalTime: '', additionalInfo: '', checkoutNotes: '',
              cancellationReason: '', cancellationDetails: '', cancellationExplanation: '',
              cancellationFaultOverrideReason: '', noShowMarkedByName: '', noShowReason: '',
              noShowDisputeReason: '', noShowDisputeNotes: '',
              'statusHistory.$[].reason': '', 'balanceCollections.$[].notes': '',
              'collectionDiscrepancy.notes': '', 'cancellationBreakage.settlementNote': '',
            },
          }, { session });

          // A partner's historic provider contact is distinct from the guest's
          // details. Scrub only the exact bookings linked to this partner.
          if (target.role === 'partner') {
            await updateExactIds(models.Booking, partnerBookingIds, {
              $set: { partnerName: 'Deleted account', partnerPhone: '', partnerEmail: '', partnerWhatsapp: '' },
            }, { session });
          }

          const customerModificationIds = customerBookingIds.length
            ? await readIds(models.BookingModification, { bookingId: { $in: customerBookingIds } })
            : [];
          await updateExactIds(models.BookingModification, customerModificationIds, {
            $set: { 'oldValues.guestDetails': [], 'newValues.guestDetails': [] },
          }, { session });

        }

        if (current.dataHandling?.support_reviews?.action === 'anonymize') {
          await updateExactIds(models.SupportTicket, customerSupportIds, {
            $set: {
              userName: 'Deleted account', userEmail: '', userPhone: '',
              subject: 'Request content removed',
              description: 'Requester content removed following an approved account deletion.',
              resolutionNotes: '', 'internalNotes.$[].note': '',
              'timeline.$[].performedBy': 'Account deletion process', 'timeline.$[].note': '',
            },
          }, { session });
          if (authoredSupportIds.length) {
            await models.SupportTicket.updateMany(
              { _id: { $in: exactIdList(authoredSupportIds) } },
              { $set: { 'internalNotes.$[authored].note': '', 'internalNotes.$[authored].authorName': 'Deleted account' } },
              { session, arrayFilters: [{ 'authored.authorId': target._id }] }
            );
          }
          await updateExactIds(models.Review, reviewIds, { $set: { text: '' } }, { session });
        }

        if (current.dataHandling?.payments_finance?.action === 'anonymize') {
          // Preserve order/payment facts and provider references. Remove only
          // account-holder delivery/contact fields from exact owned orders.
          await updateExactIds(models.Order, customerOrderIds, {
            $set: {
              userName: 'Deleted account', userEmail: '', userPhone: '',
              shippingAddress: '', orderNotes: '', trackingNotes: '',
              cancellationReason: '', cancellationDetails: '', 'statusHistory.$[].note': '',
            },
          }, { session });
        }

        if (current.dataHandling?.audit_security?.action === 'anonymize') {
          await updateExactIds(models.AuditLog, auditIds, {
            $set: {
              actorRole: 'deleted_account',
              actorName: 'Deleted account',
              targetEntityId: '',
              reason: 'Audit details anonymized following approved account deletion.',
              ip: '',
              userAgent: '',
              beforeState: {},
              afterState: {},
              metadata: {},
            },
            $unset: { actorId: 1, partnerId: 1 },
          }, { session });
        }

        // Remove direct references to the deleted account from the retained
        // request history and any reviewer/handler fields that point back to it.
        const requestDataHandling = current.dataHandling?.toObject?.() || current.dataHandling || {};
        const requestIdentityUnsets = {};
        for (const [category, decision] of Object.entries(requestDataHandling)) {
          for (const field of ['ownerApprovedBy', 'handledBy', 'transferTargetUserId']) {
            if (asString(decision?.[field]) === asString(target._id)) {
              requestIdentityUnsets[`dataHandling.${category}.${field}`] = 1;
            }
          }
        }
        await models.AccountDeletionRequest.updateOne({
          _id: current._id,
          status: 'ready_for_deletion',
          userId: target._id,
          'processingState.lockId': processingLockId,
        }, {
          ...(Object.keys(requestIdentityUnsets).length ? { $unset: requestIdentityUnsets } : {}),
          $set: {
            'history.$[targetActor].actorType': 'system',
            'history.$[targetActor].reasonCode': 'account_deleted',
            'history.$[targetActor].actorId': null,
          },
        }, { session, arrayFilters: [{ 'targetActor.actorId': target._id }] });

        const deletedEmail = `deleted-${asString(target._id)}@account.invalid`;
        const userUpdate = await models.User.updateOne(
          { _id: target._id, deletedAt: null },
          {
            $set: { name: 'Deleted account', email: deletedEmail, role: 'user', authProvider: 'email_otp', isGuest: false, deletedAt: new Date() },
            $unset: {
              phone: 1, password: 1, address: 1, avatar: 1, googleId: 1,
              businessName: 1, gstNumber: 1, businessType: 1, businessAddress: 1, businessPhone: 1,
              businessEmail: 1, businessDescription: 1, profileDisplayName: 1, profileBio: 1,
              profilePicture: 1, bankDetails: 1, payoutSettlement: 1, defaultPropertyTerms: 1,
              adminRole: 1,
              partnerDocuments: 1, partnerStatus: 1, adminRemarks: 1, partnerLocation: 1,
              isSuspended: 1, suspensionReason: 1, suspendedAt: 1, suspendedBy: 1,
              accountDeletionStatus: 1, accountDeletionRequestedAt: 1,
              passwordResetOtpHash: 1, passwordResetOtpExpiresAt: 1, passwordResetOtpAttempts: 1,
              passwordResetOtpVerifiedAt: 1, partnerPolicyConsent: 1,
            },
          },
          { session, runValidators: true }
        );
        if (!userUpdate?.matchedCount) throw Object.assign(new Error('TARGET_CHANGED'), { code: 'TARGET_CHANGED' });

        const completedRequest = await models.AccountDeletionRequest.findOneAndUpdate(
          { _id: current._id, status: 'ready_for_deletion', userId: target._id, 'processingState.lockId': processingLockId },
          {
            $set: { status: 'completed', completedAt: new Date(), 'processingState.lastOutcome': 'completed', 'processingState.lastErrorCode': '' },
            $unset: { userId: 1, 'processingState.lockId': 1, 'processingState.lockExpiresAt': 1 },
            $push: { history: { status: 'completed', actorType: 'admin', actorId, reasonCode: 'approved_data_handling_complete' } },
          },
          { new: true, runValidators: true, session }
        );
        if (!completedRequest) throw Object.assign(new Error('REQUEST_CHANGED'), { code: 'REQUEST_CHANGED' });
        completed = true;
      });
    } finally {
      await session.endSession();
    }
    return { ok: completed, status: completed ? 'completed' : 'retryable_failure', requestId, assessment };
  } catch {
    await models.AccountDeletionRequest.updateOne({ _id: request._id, status: 'ready_for_deletion', 'processingState.lockId': processingLockId }, {
      $set: { 'processingState.lastOutcome': 'retryable_failure', 'processingState.lastErrorCode': 'ACCOUNT_DELETION_PROCESSING_FAILED' },
      $unset: { 'processingState.lockId': 1, 'processingState.lockExpiresAt': 1 },
    });
    return { ok: false, status: 'retryable_failure', code: 'ACCOUNT_DELETION_PROCESSING_FAILED' };
  }
};

module.exports = {
  ACTIVE_BOOKING_STATUSES,
  PROCESSING_LEASE_MS,
  UNRESOLVED_REFUND_STATUSES,
  assessAccountDeletion,
  processAccountDeletion,
  updateExactIds,
};
