const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const Booking = require('../models/Booking');
const SupportTicket = require('../models/SupportTicket');
const AccountDeletionRequest = require('../models/AccountDeletionRequest');
const { protect, authorize, authorizeAdmin, authorizeAdminExplicit } = require('../middleware/auth');
const { rejectInvalidObjectId } = require('../utils/security');
const { logAdminAction } = require('../utils/adminAuditLogger');
const { REQUIRED_CLEANUP_CHECKS, validateDeletionTransition } = require('../utils/accountDeletionWorkflow');
const { ACCOUNT_DELETION_RETENTION_MATRIX, requiresManualHandlingEvidence } = require('../utils/accountDeletionPolicy');
const { assessAccountDeletion, processAccountDeletion } = require('../utils/accountDeletionProcessor');
const {
  serializeUserDirectoryEntry,
  serializeCustomerAdminEntry,
  serializePartnerAdminEntry,
  serializeAdminDirectoryEntry,
  serializeSelfUser,
} = require('../utils/userSerialization');

const router = express.Router();

router.param('id', (req, res, next, value) => {
  if (rejectInvalidObjectId(res, value, 'user id')) return;
  next();
});

const isEmail = (value) => typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const parsePageValue = (value, fallback, max) => {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

const DELETION_REASON_CODES = new Set([
  'identity_review_started',
  'user_action_required',
  'retention_policy_unconfirmed',
  'processing_started',
  'data_review_complete',
  'request_rejected',
]);

// Review access is limited to user managers and the data-protection officer role.
router.get('/account-deletion-requests', protect, authorizeAdminExplicit('view_account_deletion_requests'), async (req, res) => {
  try {
    const page = parsePageValue(req.query.page, 1, 1000000);
    const limit = parsePageValue(req.query.limit, 25, 100);
    const status = String(req.query.status || '').trim();
    const filter = status ? { status } : {};
    if (status && !['requested', 'in_review', 'action_required', 'blocked_pending_policy', 'processing', 'ready_for_deletion', 'completed', 'rejected'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid deletion request status.' });
    }
    const [requests, total] = await Promise.all([
      AccountDeletionRequest.find(filter)
        .select('requestId userId roleAtRequest status requestChannel identityVerifiedAt requestedAt updatedAt completedAt cleanupChecklist dataHandling processingState retainedDataDisposition approvedRetentionPeriod history')
        .populate({ path: 'userId', select: 'name email role' })
        .sort({ requestedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AccountDeletionRequest.countDocuments(filter),
    ]);
    await logAdminAction({
      actor: req.user,
      action: 'account_deletion_requests_accessed',
      targetEntityType: 'account_deletion_request',
      reason: 'Deletion request queue viewed',
      metadata: { page, limit, count: requests.length },
      req,
    });
    return res.json({
      success: true,
      data: requests.map((request) => ({
        requestId: request.requestId,
        requester: request.userId ? { name: request.userId.name, email: request.userId.email, role: request.userId.role } : null,
        roleAtRequest: request.roleAtRequest,
        status: request.status,
        requestChannel: request.requestChannel,
        identityVerifiedAt: request.identityVerifiedAt,
        requestedAt: request.requestedAt,
        updatedAt: request.updatedAt,
        completedAt: request.completedAt || null,
        cleanupChecklist: request.cleanupChecklist,
        dataHandling: request.dataHandling,
        processingState: request.processingState ? {
          attempts: request.processingState.attempts || 0,
          lastAttemptAt: request.processingState.lastAttemptAt || null,
          lastOutcome: request.processingState.lastOutcome || 'not_started',
          lastErrorCode: request.processingState.lastErrorCode || '',
          lastAssessment: request.processingState.lastAssessment || {},
        } : {},
        retainedDataDisposition: request.retainedDataDisposition,
        approvedRetentionPeriod: request.approvedRetentionPeriod,
        history: (request.history || []).map(({ status: historyStatus, changedAt, actorType, reasonCode }) => ({ status: historyStatus, changedAt, actorType, reasonCode })),
      })),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch {
    return res.status(500).json({ success: false, message: 'Could not load account deletion requests.' });
  }
});

router.get('/account-deletion-requests/:requestId/assessment', protect, authorizeAdminExplicit('view_account_deletion_requests'), async (req, res) => {
  try {
    const requestId = String(req.params.requestId || '').trim().slice(0, 40);
    const request = await AccountDeletionRequest.findOne({ requestId }).select('requestId userId status dataHandling');
    if (!request) return res.status(404).json({ success: false, message: 'Deletion request not found.' });
    if (!request.userId) return res.status(409).json({ success: false, message: 'The account is no longer linked to this request.' });
    const target = await User.findById(request.userId).select('name email role adminRole deletedAt partnerDocuments avatar profilePicture');
    if (!target) return res.status(409).json({ success: false, message: 'The account is unavailable for assessment.' });
    const assessment = await assessAccountDeletion({ user: target, dataHandling: request.dataHandling });
    await logAdminAction({
      actor: req.user,
      action: 'account_deletion_requests_accessed',
      targetEntityType: 'account_deletion_request',
      targetEntityId: request.requestId,
      reason: 'Deletion assessment viewed',
      metadata: { categories: Object.keys(assessment.categoryCounts), blockerCount: assessment.blockers.length },
      req,
    });
    return res.json({ success: true, data: assessment });
  } catch {
    return res.status(500).json({ success: false, message: 'Could not assess linked account data.' });
  }
});

router.put('/account-deletion-requests/:requestId', protect, authorizeAdminExplicit('manage_users'), async (req, res) => {
  try {
    const requestId = String(req.params.requestId || '').trim().slice(0, 40);
    const request = await AccountDeletionRequest.findOne({ requestId });
    if (!request) return res.status(404).json({ success: false, message: 'Deletion request not found.' });
    if (String(request.userId || '') === String(req.user._id || req.user.id)) {
      return res.status(403).json({ success: false, message: 'A requester cannot process their own deletion request.' });
    }
    const nextStatus = String(req.body?.status || '').trim();
    const reasonCode = String(req.body?.reasonCode || '').trim();
    if (!DELETION_REASON_CODES.has(reasonCode)) return res.status(400).json({ success: false, message: 'Choose a supported review reason.' });

    const checklist = { ...(request.cleanupChecklist?.toObject?.() || request.cleanupChecklist || {}) };
    if (req.body?.cleanupChecklist !== undefined) {
      if (!req.body.cleanupChecklist || typeof req.body.cleanupChecklist !== 'object' || Array.isArray(req.body.cleanupChecklist)) {
        return res.status(400).json({ success: false, message: 'Cleanup checklist must be an object.' });
      }
      const submitted = req.body.cleanupChecklist;
      if (Object.keys(submitted).some((key) => !REQUIRED_CLEANUP_CHECKS.includes(key) || typeof submitted[key] !== 'boolean')) {
        return res.status(400).json({ success: false, message: 'Cleanup checklist contains an unsupported item.' });
      }
      Object.assign(checklist, submitted);
    }
    const retainedDataDisposition = req.body?.retainedDataDisposition === undefined
      ? request.retainedDataDisposition
      : String(req.body.retainedDataDisposition).trim().slice(0, 2000);
    const approvedRetentionPeriod = req.body?.approvedRetentionPeriod === undefined
      ? request.approvedRetentionPeriod
      : String(req.body.approvedRetentionPeriod).trim().slice(0, 500);
    const validation = validateDeletionTransition(request.status, nextStatus, {
      cleanupChecklist: checklist,
      retainedDataDisposition,
      approvedRetentionPeriod,
      dataHandling: request.dataHandling,
    });
    if (!validation.ok) return res.status(409).json({ success: false, code: validation.error, message: 'The deletion request cannot move to that status yet.' });
    if (nextStatus === 'ready_for_deletion') {
      const target = request.userId
        ? await User.findById(request.userId).select('name email role adminRole deletedAt partnerDocuments avatar profilePicture')
        : null;
      if (!target) return res.status(409).json({ success: false, code: 'TARGET_UNAVAILABLE', message: 'The account is unavailable for safe processing.' });
      const assessment = await assessAccountDeletion({ user: target, dataHandling: request.dataHandling });
      if (!assessment.canComplete) {
        return res.status(409).json({
          success: false,
          code: 'DATA_HANDLING_INCOMPLETE',
          message: 'The account has unresolved operational blockers or data-handling evidence.',
          blockers: assessment.blockers,
          categoriesRequiringManualHandling: assessment.categoriesRequiringManualHandling,
          ownerApproval: assessment.ownerApproval,
        });
      }
    }

    const historyEntry = { status: nextStatus, actorType: 'admin', actorId: req.user._id || req.user.id, reasonCode };
    let updated;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        if (request.userId) {
          const accountUpdate = nextStatus === 'rejected'
            ? { $set: { accountDeletionStatus: null }, $unset: { accountDeletionRequestedAt: 1 } }
            : { $set: { accountDeletionStatus: nextStatus } };
          await User.updateOne({ _id: request.userId }, accountUpdate, { session });
        }

        updated = await AccountDeletionRequest.findOneAndUpdate(
          { _id: request._id, status: request.status },
          {
            $set: {
              status: nextStatus,
              cleanupChecklist: checklist,
              retainedDataDisposition,
              approvedRetentionPeriod,
            },
            ...(nextStatus === 'rejected' ? { $unset: { userId: 1 } } : {}),
            $push: { history: historyEntry },
          },
          { new: true, runValidators: true, session }
        );
        if (!updated) {
          const conflict = new Error('The request changed while you were reviewing it. Reload and try again.');
          conflict.statusCode = 409;
          throw conflict;
        }
      });
    } finally {
      await session.endSession();
    }

    await logAdminAction({
      actor: req.user,
      action: 'account_deletion_status_updated',
      targetEntityType: 'account_deletion_request',
      targetEntityId: request.requestId,
      beforeState: { status: request.status },
      afterState: { status: nextStatus, reasonCode },
      reason: reasonCode,
      req,
    });
    return res.json({ success: true, requestId: updated.requestId, status: updated.status });
  } catch (error) {
    if (error?.statusCode === 409) return res.status(409).json({ success: false, message: error.message });
    return res.status(500).json({ success: false, message: 'Could not update the account deletion request.' });
  }
});

router.put('/account-deletion-requests/:requestId/data-handling/:category', protect, authorizeAdminExplicit('approve_account_data_retention'), async (req, res) => {
  try {
    const requestId = String(req.params.requestId || '').trim().slice(0, 40);
    const categoryKey = String(req.params.category || '').trim();
    const category = ACCOUNT_DELETION_RETENTION_MATRIX.find((item) => item.key === categoryKey);
    if (!category) return res.status(400).json({ success: false, message: 'Unknown data-handling category.' });

    const request = await AccountDeletionRequest.findOne({ requestId });
    if (!request) return res.status(404).json({ success: false, message: 'Deletion request not found.' });
    if (['completed', 'rejected', 'ready_for_deletion'].includes(request.status)) {
      return res.status(409).json({ success: false, message: 'Data handling cannot be changed after processing is ready or closed.' });
    }
    const actorId = req.user._id || req.user.id;
    if (String(request.userId || '') === String(actorId)) return res.status(403).json({ success: false, message: 'A requester cannot approve their own data handling.' });
    const target = request.userId
      ? await User.findById(request.userId).select('name email role adminRole deletedAt partnerDocuments avatar profilePicture')
      : null;
    if (!target) return res.status(409).json({ success: false, message: 'The account is unavailable for data assessment.' });

    const assessment = await assessAccountDeletion({ user: target, dataHandling: request.dataHandling });
    const countForCategory = assessment.categoryCounts[categoryKey];
    const action = String(req.body?.action || '').trim();
    const basis = String(req.body?.basis || '').trim().slice(0, 1000);
    const policyReference = String(req.body?.policyReference || '').trim().slice(0, 300);
    const retentionPeriod = String(req.body?.retentionPeriod || '').trim().slice(0, 500);
    const evidenceReference = String(req.body?.evidenceReference || '').trim().slice(0, 500);
    const handlingCompleted = req.body?.handlingCompleted === true;
    const handlingEvidenceReference = String(req.body?.handlingEvidenceReference || '').trim().slice(0, 500);

    if (!category.supportedActions.includes(action)) return res.status(400).json({ success: false, message: 'Choose a supported data-handling action.' });
    if (!basis || !policyReference) return res.status(400).json({ success: false, message: 'Record the approved basis and policy reference.' });
    if (action === 'retain' && !retentionPeriod) return res.status(400).json({ success: false, message: 'A retention period approved by the responsible owner is required.' });
    if (['retain', 'provider_deletion', 'not_applicable'].includes(action) && !evidenceReference) {
      return res.status(400).json({ success: false, message: 'Record a review or provider evidence reference.' });
    }
    if (typeof countForCategory === 'number' && countForCategory === 0 && categoryKey !== 'identity_auth' && action !== 'not_applicable') {
      return res.status(409).json({ success: false, code: 'CATEGORY_EMPTY', message: 'This category has no linked records and must be recorded as not applicable.' });
    }
    if (typeof countForCategory === 'number' && countForCategory > 0 && action === 'not_applicable') {
      return res.status(409).json({ success: false, code: 'CATEGORY_NOT_EMPTY', message: 'This category has linked records and cannot be marked not applicable.' });
    }
    if (categoryKey === 'partner_properties' && assessment.ownedPropertyCount > 0) {
      return res.status(409).json({ success: false, code: 'PARTNER_OWNERSHIP_TRANSFER_REQUIRED', message: 'Transfer property ownership through the existing property workflow, then reassess this category.' });
    }
    if (categoryKey === 'partner_properties' && action === 'transfer') {
      return res.status(409).json({ success: false, code: 'TRANSFER_MUST_PRECEDE_DELETION_REVIEW', message: 'Complete the ownership transfer through the existing property workflow before approving account deletion.' });
    }
    const requiresHandling = requiresManualHandlingEvidence(categoryKey, action)
      || (categoryKey === 'identity_auth' && assessment.identityMediaReferences > 0);
    if (requiresHandling && (countForCategory === null || Number(countForCategory) > 0) && (!handlingCompleted || !handlingEvidenceReference)) {
      return res.status(400).json({ success: false, message: 'Confirm that the approved handling is complete and provide its evidence reference.' });
    }

    const decision = {
      action,
      basis,
      policyReference,
      retentionPeriod,
      evidenceReference,
      ownerApprovedBy: actorId,
      ownerApprovedAt: new Date(),
      handlingCompleted: requiresHandling && handlingCompleted,
      handlingEvidenceReference: requiresHandling ? handlingEvidenceReference : '',
      handledBy: requiresHandling && handlingCompleted ? actorId : undefined,
      handledAt: requiresHandling && handlingCompleted ? new Date() : undefined,
    };
    const updated = await AccountDeletionRequest.findOneAndUpdate(
      { _id: request._id, status: request.status },
      { $set: { [`dataHandling.${categoryKey}`]: decision } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ success: false, message: 'The deletion request changed. Reload it and try again.' });

    await logAdminAction({
      actor: req.user,
      action: 'account_deletion_data_handling_approved',
      targetEntityType: 'account_deletion_request',
      targetEntityId: request.requestId,
      reason: 'Data handling decision and evidence recorded',
      metadata: { category: categoryKey, action },
      req,
    });
    return res.json({ success: true, requestId, category: categoryKey, action });
  } catch {
    return res.status(500).json({ success: false, message: 'Could not record the data-handling decision.' });
  }
});

router.post('/account-deletion-requests/:requestId/complete', protect, authorizeAdminExplicit('manage_users'), async (req, res) => {
  try {
    const requestId = String(req.params.requestId || '').trim().slice(0, 40);
    const request = await AccountDeletionRequest.findOne({ requestId });
    if (!request) return res.status(404).json({ success: false, message: 'Deletion request not found.' });
    if (request.status === 'completed') return res.json({ success: true, requestId: request.requestId, status: 'completed', alreadyCompleted: true });
    if (request.status !== 'ready_for_deletion') return res.status(409).json({ success: false, message: 'Complete the review and data handling checklist before final deletion.' });
    const actorId = String(req.user._id || req.user.id);
    if (String(request.userId || '') === actorId) return res.status(403).json({ success: false, message: 'A requester cannot complete their own deletion request.' });
    const result = await processAccountDeletion({ requestId, actorId });
    if (!result.ok && result.status === 'blocked') {
      return res.status(409).json({
        success: false,
        code: result.code || 'DATA_HANDLING_INCOMPLETE',
        message: 'Deletion remains blocked until every linked data category and operational dependency is resolved.',
        blockers: result.assessment?.blockers || [],
        categoriesRequiringManualHandling: result.assessment?.categoriesRequiringManualHandling || [],
        ownerApproval: result.assessment?.ownerApproval || null,
      });
    }
    if (!result.ok) return res.status(503).json({ success: false, code: result.code || 'ACCOUNT_DELETION_PROCESSING_FAILED', message: 'Deletion processing failed safely. The request is retryable; no completion was recorded.' });
    await logAdminAction({
      actor: req.user,
      action: 'account_deletion_completed',
      targetEntityType: 'account_deletion_request',
      targetEntityId: request.requestId,
      afterState: { status: 'completed', roleAtRequest: request.roleAtRequest },
      reason: 'Account identity removed after approved data handling',
      req,
    });
    return res.json({ success: true, requestId: request.requestId, status: 'completed', alreadyCompleted: false });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Could not complete the account deletion request.' });
  }
});

// Get a paginated, field-limited user directory (admin)
router.get('/', protect, authorizeAdminExplicit('manage_users'), async (req, res) => {
  try {
    const page = parsePageValue(req.query.page, 1, 1000000);
    const limit = parsePageValue(req.query.limit, 50, 100);
    const filter = {};
    const [users, total] = await Promise.all([
      User.find(filter).select('name email phone role createdAt').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(filter),
    ]);
    res.json({
      success: true,
      data: users.map(serializeUserDirectoryEntry),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Update admin login credentials (admin)
router.put('/admin-credentials', protect, authorize('admin'), async (req, res) => {
  try {
    const { currentPassword, newEmail, newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || currentPassword.length < 1) {
      return res.status(400).json({ success: false, message: 'Current password is required' });
    }

    const admin = await User.findById(req.user._id).select('+password');
    if (!admin) return res.status(404).json({ success: false, message: 'Admin not found' });

    const ok = await admin.matchPassword(currentPassword);
    if (!ok) return res.status(401).json({ success: false, message: 'Current password is incorrect' });

    if (newEmail !== undefined) {
      if (!isEmail(newEmail)) return res.status(400).json({ success: false, message: 'Invalid email' });
      const email = newEmail.trim().toLowerCase();
      if (email !== admin.email) {
        const exists = await User.findOne({ email, _id: { $ne: admin._id } });
        if (exists) return res.status(409).json({ success: false, message: 'Email already in use' });
        admin.email = email;
      }
    }

    if (newPassword !== undefined) {
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        return res.status(400).json({ success: false, message: 'New password must be at least 8 characters' });
      }
      admin.password = newPassword;
    }

    await admin.save();
    const safe = await User.findById(admin._id).select('-password');
    res.json({ success: true, data: serializeSelfUser(safe) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Customer Directory
router.get('/customers', protect, authorizeAdminExplicit('view_customers'), async (req, res) => {
  try {
    const { q, status = 'all', page = 1, limit = 20 } = req.query;
    const filter = { role: 'user' };

    if (status === 'active') filter.isSuspended = { $ne: true };
    if (status === 'suspended') filter.isSuspended = true;

    if (q) {
      const re = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: re }, { email: re }, { phone: re }];
    }

    const currentPage = parsePageValue(page, 1, 1000000);
    const pageLimit = parsePageValue(limit, 20, 100);
    const skip = (currentPage - 1) * pageLimit;
    const [customers, total] = await Promise.all([
      User.find(filter)
        .select('name email phone address avatar isSuspended suspensionReason createdAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageLimit)
        .lean(),
      User.countDocuments(filter),
    ]);

    // Aggregate booking totals for returned customers
    const customerIds = customers.map((c) => c._id);
    const bookingStats = await Booking.aggregate([
      { $match: { userId: { $in: customerIds } } },
      {
        $group: {
          _id: '$userId',
          bookingsCount: { $sum: 1 },
          totalSpent: {
            $sum: {
              $cond: [
                { $in: ['$bookingStatus', ['confirmed', 'checked_in', 'checked_out', 'completed', 'settled']] },
                { $ifNull: ['$totalAmount', 0] },
                0,
              ],
            },
          },
        },
      },
    ]);

    const statsMap = new Map(bookingStats.map((s) => [String(s._id), s]));

    const enriched = customers.map((c) => {
      const stats = statsMap.get(String(c._id)) || { bookingsCount: 0, totalSpent: 0 };
      return {
        ...serializeCustomerAdminEntry(c),
        bookingsCount: stats.bookingsCount,
        totalSpent: stats.totalSpent,
      };
    });

    res.json({
      success: true,
      data: enriched,
      pagination: {
        page: currentPage,
        limit: pageLimit,
        total,
        pages: Math.ceil(total / pageLimit),
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to load customers' });
  }
});

// Customer Detail
router.get('/customers/:id', protect, authorizeAdminExplicit('view_customers'), async (req, res) => {
  try {
    const customer = await User.findOne({ _id: req.params.id, role: 'user' })
      .select('name email phone address avatar isSuspended suspensionReason createdAt').lean();
    if (!customer) return res.status(404).json({ success: false, message: 'Customer not found' });

    const [bookings, supportTickets] = await Promise.all([
      Booking.find({ userId: customer._id })
        .sort({ createdAt: -1 })
        .select('bookingId displayBookingId bookingType propertyName totalAmount bookingStatus paymentStatus checkIn checkOut createdAt')
        .lean(),
      SupportTicket.find({ userId: customer._id })
        .sort({ createdAt: -1 })
        .select('ticketId subject category priority status createdAt')
        .lean(),
    ]);

    res.json({
      success: true,
      data: {
        customer: serializeCustomerAdminEntry(customer),
        bookings,
        supportTickets,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to load customer profile' });
  }
});

// Suspend / Reactivate Customer
router.put('/customers/:id/suspension', protect, authorizeAdmin('manage_users'), async (req, res) => {
  try {
    const { isSuspended, reason } = req.body;
    if (typeof isSuspended !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isSuspended boolean is required' });
    }
    if (isSuspended && (!reason || !String(reason).trim())) {
      return res.status(400).json({ success: false, message: 'Suspension reason is mandatory' });
    }

    const customer = await User.findOne({ _id: req.params.id, role: 'user' });
    if (!customer) return res.status(404).json({ success: false, message: 'Customer not found' });

    const before = { isSuspended: customer.isSuspended, suspensionReason: customer.suspensionReason };
    customer.isSuspended = isSuspended;
    customer.suspensionReason = isSuspended ? String(reason).trim() : '';
    customer.suspendedAt = isSuspended ? new Date() : null;
    customer.suspendedBy = isSuspended ? req.user._id : null;
    await customer.save();

    await logAdminAction({
      actor: req.user,
      action: isSuspended ? 'customer_suspended' : 'customer_reactivated',
      targetEntityType: 'customer',
      targetEntityId: customer._id,
      beforeState: before,
      afterState: { isSuspended: customer.isSuspended, suspensionReason: customer.suspensionReason },
      reason: reason || (isSuspended ? 'Customer suspended' : 'Customer reactivated'),
      req,
    });

    res.json({ success: true, data: serializeCustomerAdminEntry(customer) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to update customer status' });
  }
});

// Suspend / Reactivate Partner
router.put('/partners/:id/suspension', protect, authorizeAdmin('manage_partners'), async (req, res) => {
  try {
    const { isSuspended, reason } = req.body;
    if (typeof isSuspended !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isSuspended boolean is required' });
    }
    if (isSuspended && (!reason || !String(reason).trim())) {
      return res.status(400).json({ success: false, message: 'Suspension reason is mandatory' });
    }

    const partner = await User.findOne({ _id: req.params.id, role: 'partner' });
    if (!partner) return res.status(404).json({ success: false, message: 'Partner not found' });

    const before = { isSuspended: partner.isSuspended, suspensionReason: partner.suspensionReason };
    partner.isSuspended = isSuspended;
    partner.suspensionReason = isSuspended ? String(reason).trim() : '';
    partner.suspendedAt = isSuspended ? new Date() : null;
    partner.suspendedBy = isSuspended ? req.user._id : null;
    await partner.save();

    await logAdminAction({
      actor: req.user,
      action: isSuspended ? 'partner_suspended' : 'partner_reactivated',
      targetEntityType: 'partner',
      targetEntityId: partner._id,
      beforeState: before,
      afterState: { isSuspended: partner.isSuspended, suspensionReason: partner.suspensionReason },
      reason: reason || (isSuspended ? 'Partner suspended' : 'Partner reactivated'),
      req,
    });

    res.json({
      success: true,
      data: {
        _id: String(partner._id),
        name: partner.name,
        email: partner.email,
        role: 'partner',
        partnerStatus: partner.partnerStatus,
        isSuspended: Boolean(partner.isSuspended),
        suspensionReason: partner.suspensionReason || '',
        createdAt: partner.createdAt,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to update partner suspension' });
  }
});

// Admin Users List
router.get('/admin-users', protect, authorizeAdmin('manage_admins'), async (req, res) => {
  try {
    const admins = await User.find({ role: 'admin' })
      .select('name email adminRole isSuspended suspensionReason createdAt updatedAt')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ success: true, data: admins.map(serializeAdminDirectoryEntry) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to list admin users' });
  }
});

// Update Admin User Role
router.put('/admin-users/:id/role', protect, authorizeAdmin('manage_admins'), async (req, res) => {
  try {
    const { adminRole } = req.body;
    const allowedRoles = ['super_admin', 'operations_admin', 'finance_admin', 'finance_viewer', 'refund_operator', 'refund_approver', 'reconciliation_admin', 'settlement_admin', 'bank_verifier', 'support_admin', 'data_protection_officer'];
    if (!allowedRoles.includes(adminRole)) {
      return res.status(400).json({ success: false, message: `Invalid adminRole. Must be one of: ${allowedRoles.join(', ')}` });
    }

    const targetAdmin = await User.findOne({ _id: req.params.id, role: 'admin' });
    if (!targetAdmin) return res.status(404).json({ success: false, message: 'Admin user not found' });

    // Safeguard: Ensure at least one super_admin remains
    if (targetAdmin.adminRole === 'super_admin' && adminRole !== 'super_admin') {
      const superAdminCount = await User.countDocuments({ role: 'admin', adminRole: 'super_admin' });
      if (superAdminCount <= 1) {
        return res.status(400).json({ success: false, message: 'Cannot demote the sole remaining Super Admin' });
      }
    }

    const before = { adminRole: targetAdmin.adminRole };
    targetAdmin.adminRole = adminRole;
    await targetAdmin.save();

    await logAdminAction({
      actor: req.user,
      action: 'admin_role_updated',
      targetEntityType: 'admin_user',
      targetEntityId: targetAdmin._id,
      beforeState: before,
      afterState: { adminRole: targetAdmin.adminRole },
      reason: `Role updated to ${adminRole}`,
      req,
    });

    res.json({ success: true, data: serializeAdminDirectoryEntry(targetAdmin) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to update admin role' });
  }
});

// Create Admin User
router.post('/admin-users', protect, authorizeAdmin('manage_admins'), async (req, res) => {
  try {
    const { name, email, password, adminRole = 'operations_admin' } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email, and password are required' });
    }
    if (!isEmail(email)) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters' });
    }
    const allowedRoles = ['super_admin', 'operations_admin', 'finance_admin', 'finance_viewer', 'refund_operator', 'refund_approver', 'reconciliation_admin', 'settlement_admin', 'bank_verifier', 'support_admin', 'data_protection_officer'];
    if (!allowedRoles.includes(adminRole)) {
      return res.status(400).json({ success: false, message: `Invalid adminRole. Must be one of: ${allowedRoles.join(', ')}` });
    }

    const existing = await User.findOne({ email: email.trim().toLowerCase() });
    if (existing) {
      return res.status(409).json({ success: false, message: 'User with this email already exists' });
    }

    const newAdmin = await User.create({
      name: String(name).trim(),
      email: email.trim().toLowerCase(),
      password,
      role: 'admin',
      adminRole,
      phone: req.body?.phone || '0000000000',
    });

    await logAdminAction({
      actor: req.user,
      action: 'admin_user_created',
      targetEntityType: 'admin_user',
      targetEntityId: newAdmin._id,
      afterState: { name: newAdmin.name, email: newAdmin.email, adminRole: newAdmin.adminRole },
      reason: `Admin user created with role ${adminRole}`,
      req,
    });

    res.status(201).json({
      success: true,
      data: {
        _id: newAdmin._id,
        name: newAdmin.name,
        email: newAdmin.email,
        role: newAdmin.role,
        adminRole: newAdmin.adminRole,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message || 'Failed to create admin user' });
  }
});

// Delete user (admin)
router.delete('/:id', protect, authorizeAdmin('manage_admins'), async (req, res) => {
  try {
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ success: false, message: 'User not found' });
    if (target.role === 'admin' && target.adminRole === 'super_admin') {
      const superAdminCount = await User.countDocuments({ role: 'admin', adminRole: 'super_admin' });
      if (superAdminCount <= 1) {
        return res.status(400).json({ success: false, message: 'Cannot delete the sole remaining Super Admin' });
      }
    }
    await User.findByIdAndDelete(req.params.id);
    await logAdminAction({
      actor: req.user,
      action: 'user_deleted',
      targetEntityType: target.role,
      targetEntityId: target._id,
      beforeState: { name: target.name, email: target.email, role: target.role },
      reason: 'Deleted by admin',
      req,
    });
    res.json({ success: true, message: 'User deleted' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Update partner status (admin)
router.put('/:id/partner-status', protect, authorizeAdmin('manage_partners'), authorizeAdminExplicit('view_partner_kyc'), async (req, res) => {
  try {
    const status = String(req.body?.partnerStatus || '').trim().toLowerCase();
    const adminRemarks = typeof req.body?.adminRemarks === 'string' ? req.body.adminRemarks.trim() : undefined;
    if (status !== 'pending' && status !== 'approved' && status !== 'rejected' && status !== 'correction_required') {
      return res.status(400).json({ success: false, message: 'Invalid partnerStatus' });
    }
    const updateDoc = { partnerStatus: status };
    if (typeof adminRemarks !== 'undefined') updateDoc.adminRemarks = adminRemarks;
    const user = await User.findOneAndUpdate({ _id: req.params.id, role: 'partner' }, updateDoc, { new: true })
      .select('name email phone role businessName gstNumber businessType businessAddress businessPhone businessEmail businessDescription partnerStatus adminRemarks isSuspended createdAt partnerDocuments._id partnerDocuments.name partnerDocuments.originalName partnerDocuments.type partnerDocuments.mimeType partnerDocuments.sizeBytes partnerDocuments.storage partnerDocuments.uploadedAt');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    await logAdminAction({
      actor: req.user,
      action: `partner_${status}`,
      targetEntityType: 'partner',
      targetEntityId: user._id,
      afterState: { partnerStatus: user.partnerStatus, adminRemarks: user.adminRemarks },
      reason: adminRemarks || `Partner status changed to ${status}`,
      req,
    });

    res.json({ success: true, data: serializePartnerAdminEntry(user) });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
