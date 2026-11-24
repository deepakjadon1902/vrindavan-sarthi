const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const defaultPropertyTermsSectionsSchema = new mongoose.Schema(
  {
    generalTerms: { type: String, default: '' },
    checkInRequirements: { type: String, default: '' },
    checkOutRules: { type: String, default: '' },
    cancellationPolicy: { type: String, default: '' },
    guestPolicies: { type: String, default: '' },
    idVerificationRequirements: { type: String, default: '' },
    ageRestrictions: { type: String, default: '' },
    propertyRules: { type: String, default: '' },
    additionalInstructions: { type: String, default: '' },
  },
  { _id: false }
);

const defaultPropertyTermsVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, default: 1 },
    isActive: { type: Boolean, default: true },
    sections: { type: defaultPropertyTermsSectionsSchema, default: () => ({}) },
    publishedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, required: function () { return !this.googleId && this.authProvider !== 'email_otp' && !this.isGuest; } },
  password: { type: String, required: function () { return !this.googleId && this.authProvider !== 'email_otp' && !this.isGuest; }, select: false },
  address: {
    street: String,
    city: String,
    state: String,
    pin: String,
  },
  avatar: String,
  googleId: String,
  authProvider: { type: String, enum: ['local', 'google', 'email_otp'], default: 'local' },
  role: { type: String, enum: ['user', 'admin', 'partner'], default: 'user' },
  adminRole: {
    type: String,
    enum: ['super_admin', 'operations_admin', 'finance_admin', 'finance_viewer', 'refund_operator', 'refund_approver', 'reconciliation_admin', 'settlement_admin', 'bank_verifier', 'support_admin', 'data_protection_officer'],
    default: 'super_admin',
  },
  isSuspended: { type: Boolean, default: false, index: true },
  accountDeletionStatus: {
    type: String,
    enum: ['requested', 'in_review', 'action_required', 'blocked_pending_policy', 'processing', 'ready_for_deletion', null],
    default: null,
  },
  accountDeletionRequestedAt: Date,
  deletedAt: { type: Date, default: null, index: true },
  suspensionReason: { type: String, default: '' },
  suspendedAt: Date,
  suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  isGuest: { type: Boolean, default: false, index: true },
  // Partner fields
  businessName: String,
  gstNumber: String,
  businessType: String,
  businessAddress: String,
  businessPhone: String,
  businessEmail: String,
  businessDescription: String,
  profileDisplayName: String,
  profileBio: String,
  profilePicture: String,
  partnerStatus: { type: String, enum: ['pending', 'approved', 'rejected', 'correction_required'], default: 'pending' },
  adminRemarks: String,
  partnerLocation: {
    lat: Number,
    lng: Number,
    address: String,
  },
  bankDetails: {
    account_holder_name: String,
    bank_name: String,
    account_number: String,
    ifsc_code: String,
    verified: { type: Boolean, default: true },
    // Missing status preserves legacy verified accounts; new submissions set pending explicitly.
    verificationStatus: { type: String, enum: ['pending', 'verified', 'unverified'] },
    verifiedAt: Date,
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedAt: Date,
  },
  payoutSettlement: {
    isPaid: { type: Boolean, default: false },
    paidAt: Date,
    paidByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: String,
  },
  defaultPropertyTerms: {
    currentVersion: { type: Number, default: 1 },
    isActive: { type: Boolean, default: true },
    sections: { type: defaultPropertyTermsSectionsSchema, default: () => ({}) },
    publishedAt: { type: Date, default: Date.now },
    history: { type: [defaultPropertyTermsVersionSchema], default: [] },
  },
  partnerDocuments: [
    {
      name: String,
      originalName: String,
      type: {
        type: String,
        enum: ['aadhar_card', 'gstin_registration', 'property_registry_document', 'business_license', 'pan_card', 'other'],
        default: 'other',
      },
      url: String,
      publicId: String,
      resourceType: { type: String, enum: ['image', 'raw', 'video'] },
      format: String,
      mimeType: String,
      sizeBytes: { type: Number, default: 0 },
      storage: { type: String, enum: ['cloudinary_private', 'cloudinary', 'local', 'external'], default: 'external' },
      uploadedAt: Date,
    },
  ],
  partnerPolicyConsent: {
    accepted: { type: Boolean, default: false },
    acceptedAt: Date,
    termsVersion: { type: String, default: '' },
    privacyVersion: { type: String, default: '' },
    source: { type: String, default: '' },
  },

  // Password reset via email OTP
  passwordResetOtpHash: { type: String, select: false },
  passwordResetOtpExpiresAt: { type: Date, select: false },
  passwordResetOtpAttempts: { type: Number, default: 0, select: false },
  passwordResetOtpVerifiedAt: { type: Date, select: false },
}, { timestamps: true });

userSchema.pre('save', async function (next) {
  if (!this.password) return next();
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

userSchema.methods.matchPassword = async function (entered) {
  if (!this.password) return false;
  return await bcrypt.compare(entered, this.password);
};

// Prevent concurrent OAuth sign-ins from creating duplicate Google subjects.
// Before deploying this index, inspect existing data for duplicate non-empty
// googleId values and resolve any duplicates through an approved data plan.
userSchema.index({ googleId: 1 }, { unique: true, sparse: true, name: 'google_subject_unique' });

module.exports = mongoose.model('User', userSchema);
