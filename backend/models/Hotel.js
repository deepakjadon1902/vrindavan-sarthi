const mongoose = require('mongoose');

const propertyTermsSectionsSchema = new mongoose.Schema(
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

const propertyTermsVersionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    isActive: { type: Boolean, default: true },
    sections: { type: propertyTermsSectionsSchema, default: () => ({}) },
    publishedAt: { type: Date, default: Date.now },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByRole: String,
  },
  { _id: false }
);

const hotelSchema = new mongoose.Schema({
  propertyId: { type: String, unique: true, sparse: true, index: true },
  name: { type: String, required: true },
  propertyType: { type: String, enum: ['hotel', 'dharamshala', 'home_stay', 'guest_house'], default: 'hotel' },
  location: { type: String, required: true },
  // Deprecated: pricing is handled at RoomType level. Kept for backward compatibility.
  pricePerNight: { type: Number, default: 0 },
  pricePerBed: { type: Number, default: 0 },
  priceDoubleAC: { type: Number, default: 0 },
  priceDoubleNonAC: { type: Number, default: 0 },
  priceSingleAC: { type: Number, default: 0 },
  priceSingleNonAC: { type: Number, default: 0 },
  rating: { type: Number, default: 0 },
  image: String,
  images: [String],
  description: String,
  amenities: [String],
  totalRooms: Number,
  checkInTime: { type: String, default: '12:00' },
  checkOutTime: { type: String, default: '11:00' },
  contactPhone: String,
  contactEmail: String,
  hotelGstin: String,
  fullAddress: String,
  googleMapLink: { type: String, required: true },
  nearestTemple: { type: String, required: true },
  nearbyPlaces: String,
  policies: String,
  propertyTerms: {
    currentVersion: { type: Number, default: 1 },
    isActive: { type: Boolean, default: true },
    sections: { type: propertyTermsSectionsSchema, default: () => ({}) },
    publishedAt: { type: Date, default: Date.now },
    history: { type: [propertyTermsVersionSchema], default: [] },
  },
  taxEnabled: { type: Boolean, default: false },
  taxPercent: { type: Number, default: 12 },
  gstMode: { type: String, enum: ['manual', 'automatic'], default: 'automatic' },
  platform_commission_percentage: { type: Number, default: 10 },
  showPrices: { type: Boolean, default: true },
  dharamshalaPaymentMode: {
    type: String,
    enum: ['pay_at_dharamshala', 'full_online', 'request_only'],
    default: 'pay_at_dharamshala',
  },
  dharamshalaPlatformFeeEnabled: { type: Boolean, default: true },
  dharamshalaServiceFee: { type: Number, default: 79, min: 0 },
  dharamshalaServiceFeeVersion: { type: Number, default: 1 },
  dharamshalaFeeApprovalStatus: {
    type: String,
    enum: ['pending_review', 'approved', 'explicitly_free', 'unconfigured'],
    default: 'pending_review',
  },
  dharamshalaFeeConfigured: { type: Boolean, default: false },
  dharamshalaFeeApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  dharamshalaFeeApprovedByName: { type: String, default: '' },
  dharamshalaFeeApprovedAt: { type: Date },
  dharamshalaFeeHistory: [{
    version: { type: Number, required: true },
    fee: { type: Number, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: { type: String, default: '' },
    reason: { type: String, default: '' },
    updatedAt: { type: Date, default: Date.now },
  }],
  // Cancellation policy configuration & override (Phase 5.7.2)
  cancellationPolicyType: {
    type: String,
    enum: ['platform_default', 'custom'],
    default: 'platform_default',
  },
  customCancellationPolicy: {
    tiers: [{
      hoursBeforeCheckIn: { type: Number, required: true },
      refundPercent: { type: Number, required: true, min: 0, max: 100 },
      description: { type: String, default: '' },
    }],
    version: { type: Number, default: 1 },
    updatedAt: { type: Date },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: { type: String, default: '' },
    reason: { type: String, default: '' },
  },
  cancellationPolicyHistory: [{
    version: { type: Number, required: true },
    policyType: { type: String, required: true },
    tiers: [{
      hoursBeforeCheckIn: { type: Number, required: true },
      refundPercent: { type: Number, required: true, min: 0, max: 100 },
      description: { type: String, default: '' },
    }],
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedByName: { type: String, default: '' },
    reason: { type: String, default: '' },
    updatedAt: { type: Date, default: Date.now },
  }],
  dharamshalaTerminology: { type: String, default: 'Dharamshala Contribution / Stay Amount' },
  dharamshalaResponseTimeoutMinutes: { type: Number, default: 30 },
  dharamshalaCancellationPolicy: { type: String, default: '' },
  dharamshalaNoShowPolicy: { type: String, default: '' },
  dharamshalaIdRequirement: { type: String, default: '' },
  // Booking flow control: instant booking is permitted only when explicitly enabled by an administrator.
  instantBookingEnabled: { type: Boolean, default: false },
  bookingMode: {
    type: String,
    enum: ['instant', 'request'],
    default: 'request',
  },
  // Pets allowed at hotel level (room type / room unit can still restrict further)
  petsAllowed: { type: Boolean, default: false },
  status: { type: String, enum: ['active', 'inactive'], default: 'inactive' },
  // Partner
  partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  partnerName: String,
  partnerEmail: String,
  partnerPhone: String,
  businessName: String,
  partnerSubmitted: { type: Boolean, default: false },
  approvalStatus: { type: String, enum: ['draft', 'pending', 'approved', 'rejected', 'correction_required'], default: 'pending' },
  adminRemarks: String,
}, { timestamps: true });

hotelSchema.pre('save', async function (next) {
  if (!this.propertyId) {
    try {
      const { getNextPropertyId } = require('../utils/idAllocation');
      this.propertyId = await getNextPropertyId();
    } catch {
      // Continue safely if Counter is unavailable in detached test mocks
    }
  }
  next();
});

// Support global lists (admin) that sort by createdAt without additional filters.
hotelSchema.index({ createdAt: -1 });
hotelSchema.index({ status: 1, approvalStatus: 1, createdAt: -1 });
hotelSchema.index({ location: 1, createdAt: -1 });
hotelSchema.index({ propertyType: 1, location: 1, createdAt: -1 });
hotelSchema.index({ partnerId: 1, createdAt: -1 });
hotelSchema.index({ partnerSubmitted: 1, createdAt: -1 });

module.exports = mongoose.model('Hotel', hotelSchema);
