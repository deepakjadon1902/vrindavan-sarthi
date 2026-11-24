const mongoose = require('mongoose');
const { ACCOUNT_DELETION_RETENTION_MATRIX } = require('../utils/accountDeletionPolicy');

const deletionHistorySchema = new mongoose.Schema({
  status: {
    type: String,
    enum: ['requested', 'in_review', 'action_required', 'blocked_pending_policy', 'processing', 'ready_for_deletion', 'completed', 'rejected'],
    required: true,
  },
  changedAt: { type: Date, default: Date.now, required: true },
  actorType: { type: String, enum: ['user', 'admin', 'system'], required: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: undefined },
  reasonCode: { type: String, default: '' },
}, { _id: false });

const dataHandlingDecisionSchema = new mongoose.Schema({
  action: { type: String, enum: ['unresolved', 'delete', 'anonymize', 'retain', 'transfer', 'provider_deletion', 'not_applicable'], default: 'unresolved' },
  basis: { type: String, default: '' },
  policyReference: { type: String, default: '' },
  retentionPeriod: { type: String, default: '' },
  evidenceReference: { type: String, default: '' },
  transferTargetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  ownerApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  ownerApprovedAt: Date,
  handlingCompleted: { type: Boolean, default: false },
  handlingEvidenceReference: { type: String, default: '' },
  handledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  handledAt: Date,
}, { _id: false });

const dataHandlingSchema = new mongoose.Schema(
  Object.fromEntries(ACCOUNT_DELETION_RETENTION_MATRIX.map(({ key }) => [key, { type: dataHandlingDecisionSchema, default: () => ({}) }])),
  { _id: false }
);

const accountDeletionRequestSchema = new mongoose.Schema({
  requestId: { type: String, required: true, unique: true, index: true },
  // Unset after completion to remove the direct account reference from the request record.
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', unique: true, sparse: true, default: undefined },
  roleAtRequest: { type: String, enum: ['user', 'partner', 'admin'], required: true },
  status: {
    type: String,
    enum: ['requested', 'in_review', 'action_required', 'blocked_pending_policy', 'processing', 'ready_for_deletion', 'completed', 'rejected'],
    default: 'requested',
    index: true,
  },
  requestChannel: { type: String, enum: ['web', 'app'], default: 'web' },
  identityVerifiedAt: { type: Date, required: true },
  requestedAt: { type: Date, default: Date.now, required: true },
  completedAt: Date,
  statusTokenHash: { type: String, required: true, select: false },
  statusTokenExpiresAt: { type: Date },
  cleanupChecklist: {
    profile: { type: Boolean, default: false },
    bookingsAndGuestDetails: { type: Boolean, default: false },
    paymentsAndRefunds: { type: Boolean, default: false },
    financialRecords: { type: Boolean, default: false },
    notificationsAndDevices: { type: Boolean, default: false },
    supportRecords: { type: Boolean, default: false },
    propertiesAndActiveBookings: { type: Boolean, default: false },
    partnerDocumentsAndUploads: { type: Boolean, default: false },
    auditRecords: { type: Boolean, default: false },
  },
  dataHandling: { type: dataHandlingSchema, default: () => ({}) },
  processingState: {
    attempts: { type: Number, default: 0 },
    lastAttemptAt: Date,
    lastOutcome: { type: String, enum: ['not_started', 'processing', 'blocked', 'retryable_failure', 'completed'], default: 'not_started' },
    lastErrorCode: { type: String, default: '' },
    lastAssessment: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    lockId: { type: String, default: undefined },
    lockExpiresAt: { type: Date, default: undefined },
  },
  retainedDataDisposition: { type: String, default: '' },
  approvedRetentionPeriod: { type: String, default: '' },
  history: { type: [deletionHistorySchema], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('AccountDeletionRequest', accountDeletionRequestSchema);
