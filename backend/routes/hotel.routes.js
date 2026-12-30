const express = require('express');
const Hotel = require('../models/Hotel');
const { getNextPropertyId } = require('../utils/idAllocation');
const User = require('../models/User');
const RoomType = require('../models/RoomType');
const RoomUnit = require('../models/RoomUnit');
const RoomUnitBlock = require('../models/RoomUnitBlock');
const RoomUnitBookingDay = require('../models/RoomUnitBookingDay');
const Review = require('../models/Review');
const { protect, authorize, authorizeAdmin } = require('../middleware/auth');
const { logAdminAction } = require('../utils/adminAuditLogger');
const { parseDateOnlyToUTC, isValidDate } = require('../utils/date');
const { normalizeImageFields } = require('../utils/imageFields');
const { normalizePublicImageSet, normalizePublicImages, stripLargeInlineImage } = require('../utils/publicImages');
const { syncPartnerAccountStatus } = require('../utils/partnerApproval');
const { rejectInvalidObjectId } = require('../utils/security');
const router = express.Router();
const BOOKABLE_ROOM_STATUSES = ['active', 'available'];
const PROPERTY_TYPES = ['hotel', 'dharamshala', 'home_stay', 'guest_house'];
const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const getLocationSearchTerms = (value) => {
  const q = String(value || '').trim();
  if (!q) return [];
  const lower = q.toLowerCase();
  const terms = new Set([q]);
  if (lower.includes('govardhan')) terms.add('goverdhan');
  if (lower.includes('goverdhan')) terms.add('govardhan');
  if (lower.includes('barsana')) terms.add('barshana');
  if (lower.includes('barshana')) terms.add('barsana');
  if (lower.includes('vrindavan')) terms.add('brindavan');
  if (lower.includes('brindavan')) terms.add('vrindavan');
  if (lower.includes('radha kund')) terms.add('radhakund');
  if (lower.includes('radhakund')) terms.add('radha kund');
  return Array.from(terms);
};

router.param('id', (req, res, next, value) => {
  if (rejectInvalidObjectId(res, value, 'hotel id')) return;
  next();
});

const redactCommissionFields = (value) => {
  if (!value || typeof value !== 'object') return value;
  delete value.platform_commission_percentage;
  delete value.platformCommissionPercent;
  delete value.platformCommissionAmount;
  delete value.commission_rate;
  delete value.commission_amount;
  delete value.grossForHotel;
  delete value.gross_for_hotel;
  delete value.paymentGatewayFeeAmount;
  delete value.payment_gateway_fee;
  delete value.partnerNetPayout;
  delete value.hotel_net_payout;
  return value;
};

const normalizePublicHotel = (hotel) => {
  if (!hotel) return hotel;
  const imageSet = normalizePublicImageSet(hotel, { max: 4 });
  const publicHotel = {
    ...redactCommissionFields(hotel),
    ...imageSet,
  };
  if (String(publicHotel.propertyType || '').toLowerCase() === 'dharamshala') {
    delete publicHotel.pricePerNight;
    delete publicHotel.pricePerBed;
    delete publicHotel.priceDoubleAC;
    delete publicHotel.priceDoubleNonAC;
    delete publicHotel.priceSingleAC;
    delete publicHotel.priceSingleNonAC;
  }
  return publicHotel;
};

const normalizePublicRoomType = (roomType, hotel) => {
  if (!roomType) return roomType;
  const publicRoomType = {
    ...roomType,
    images: normalizePublicImages(roomType.images, { max: 4 }),
  };
  if (String((hotel || roomType.hotel)?.propertyType || '').toLowerCase() === 'dharamshala') {
    delete publicRoomType.pricePerNight;
  }
  return publicRoomType;
};

const normalizeHotelTaxControls = (body) => {
  if (!body || typeof body !== 'object') return body;
  const hasTaxFlag = typeof body.taxEnabled !== 'undefined';
  const hasTaxPercent = typeof body.taxPercent !== 'undefined';
  if (hasTaxFlag) body.taxEnabled = Boolean(body.taxEnabled);
  if (hasTaxPercent) {
    const p = Number(body.taxPercent);
    body.taxPercent = Number.isFinite(p) && p >= 0 ? Math.min(50, p) : 12;
  }
  if (typeof body.gstMode !== 'undefined') {
    body.gstMode = String(body.gstMode || '').trim().toLowerCase() === 'manual' ? 'manual' : 'automatic';
  }
  if (typeof body.platform_commission_percentage !== 'undefined') {
    const p = Number(body.platform_commission_percentage);
    body.platform_commission_percentage = Number.isFinite(p) && p >= 0 ? Math.min(100, p) : 10;
  }
  if (String(body.propertyType || '').trim().toLowerCase() === 'dharamshala') {
    body.taxEnabled = false;
    body.taxPercent = 0;
    body.gstMode = 'manual';
    body.platform_commission_percentage = 10;
    body.dharamshalaPaymentMode = 'pay_at_dharamshala';
    if (typeof body.dharamshalaPlatformFeeEnabled === 'undefined') body.dharamshalaPlatformFeeEnabled = true;
    if (typeof body.dharamshalaServiceFee === 'undefined') body.dharamshalaServiceFee = 79;
  }
  const mode = String(body.dharamshalaPaymentMode || '').trim().toLowerCase();
  if (mode && String(body.propertyType || '').trim().toLowerCase() !== 'dharamshala') {
    body.dharamshalaPaymentMode = ['pay_at_dharamshala', 'full_online', 'request_only'].includes(mode)
      ? mode
      : 'pay_at_dharamshala';
  }
  if (typeof body.dharamshalaPlatformFeeEnabled !== 'undefined') {
    body.dharamshalaPlatformFeeEnabled = Boolean(body.dharamshalaPlatformFeeEnabled);
  }
  if (typeof body.dharamshalaServiceFee !== 'undefined') {
    const fee = Number(body.dharamshalaServiceFee);
    body.dharamshalaServiceFee = Number.isFinite(fee) && fee >= 0 ? Math.min(100000, Math.round(fee)) : 79;
  }
  if (typeof body.dharamshalaResponseTimeoutMinutes !== 'undefined') {
    const minutes = Number(body.dharamshalaResponseTimeoutMinutes);
    body.dharamshalaResponseTimeoutMinutes = Number.isFinite(minutes) && minutes > 0 ? Math.min(7 * 24 * 60, Math.floor(minutes)) : 30;
  }
  for (const key of ['dharamshalaTerminology', 'dharamshalaCancellationPolicy', 'dharamshalaNoShowPolicy', 'dharamshalaIdRequirement']) {
    if (typeof body[key] !== 'undefined') body[key] = String(body[key] || '').trim().slice(0, 2000);
  }
  return body;
};

const publicHotelListProjection = {
  name: 1,
  propertyType: 1,
  location: 1,
  rating: 1,
  amenities: 1,
  pricePerNight: 1,
  pricePerBed: 1,
  priceDoubleAC: 1,
  priceDoubleNonAC: 1,
  priceSingleAC: 1,
  priceSingleNonAC: 1,
  taxEnabled: 1,
  taxPercent: 1,
  gstMode: 1,
  hotelGstin: 1,
  showPrices: 1,
  dharamshalaPaymentMode: 1,
  dharamshalaPlatformFeeEnabled: 1,
  dharamshalaServiceFee: 1,
  dharamshalaServiceFeeVersion: 1,
  cancellationPolicyType: 1,
  customCancellationPolicy: 1,
  dharamshalaTerminology: 1,
  dharamshalaResponseTimeoutMinutes: 1,
  dharamshalaCancellationPolicy: 1,
  dharamshalaNoShowPolicy: 1,
  dharamshalaIdRequirement: 1,
  googleMapLink: 1,
  nearestTemple: 1,
  reviewCount: 1,
  createdAt: 1,
  image: {
    $let: {
      vars: { imageValue: { $ifNull: ['$image', ''] } },
      in: {
        $cond: [
          {
            $and: [
              { $regexMatch: { input: '$$imageValue', regex: /^data:/ } },
              { $gt: [{ $strLenBytes: '$$imageValue' }, 2048] },
            ],
          },
          '',
          '$$imageValue',
        ],
      },
    },
  },
  images: { $slice: [{ $ifNull: ['$images', []] }, 4] },
};

const termsSectionKeys = [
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
  for (const key of termsSectionKeys) normalized[key] = String(sections?.[key] || '').trim();
  return normalized;
};

const hasAnyTermsText = (sections = {}) => termsSectionKeys.some((key) => String(sections?.[key] || '').trim());

const buildNormalizedPropertyTerms = (propertyTerms, user) => {
  const holder = { propertyTerms };
  normalizePropertyTermsInput(holder, user);
  return holder.propertyTerms;
};

const getReusablePropertyTerms = async (user) => {
  const owner = await User.findById(user?._id).select('defaultPropertyTerms').lean();
  const saved = owner?.defaultPropertyTerms;
  const sections = normalizeTermsSections(saved?.sections || {});
  if (!hasAnyTermsText(sections)) return null;
  return {
    currentVersion: Number(saved?.currentVersion || 1),
    isActive: typeof saved?.isActive === 'undefined' ? true : Boolean(saved.isActive),
    sections,
    publishedAt: saved?.publishedAt || new Date(),
    history: Array.isArray(saved?.history) ? saved.history : [],
  };
};

const saveReusablePropertyTerms = async (user, propertyTerms) => {
  const sections = normalizeTermsSections(propertyTerms?.sections || propertyTerms || {});
  if (!hasAnyTermsText(sections)) return;
  const normalized = buildNormalizedPropertyTerms({ ...propertyTerms, sections }, user);
  await User.updateOne({ _id: user._id }, { $set: { defaultPropertyTerms: normalized } });
};

const resolvePropertyTermsForHotel = async (incoming, user) => {
  const normalized = typeof incoming === 'undefined' ? null : buildNormalizedPropertyTerms(incoming, user);
  if (hasAnyTermsText(normalized?.sections)) {
    await saveReusablePropertyTerms(user, normalized);
    return normalized;
  }
  const reusable = await getReusablePropertyTerms(user);
  return reusable ? buildNormalizedPropertyTerms(reusable, user) : normalized;
};

const termsEqual = (a = {}, b = {}) => termsSectionKeys.every((key) => String(a?.[key] || '') === String(b?.[key] || ''));

const normalizePropertyTermsInput = (body, user) => {
  if (!body || typeof body !== 'object' || typeof body.propertyTerms === 'undefined') return;
  const current = body.propertyTerms || {};
  const sections = normalizeTermsSections(current.sections || current);
  body.propertyTerms = {
    currentVersion: Number(current.currentVersion || 1),
    isActive: typeof current.isActive === 'undefined' ? true : Boolean(current.isActive),
    sections,
    publishedAt: current.publishedAt ? new Date(current.publishedAt) : new Date(),
    history: Array.isArray(current.history) ? current.history : [],
  };
  body.propertyTerms.history = [{
    version: body.propertyTerms.currentVersion,
    isActive: body.propertyTerms.isActive,
    sections,
    publishedAt: body.propertyTerms.publishedAt,
    updatedBy: user?._id,
    updatedByRole: user?.role,
  }];
};

const applyPropertyTermsUpdate = (hotel, propertyTerms, user) => {
  if (typeof propertyTerms === 'undefined') return;
  const incoming = propertyTerms || {};
  const sections = normalizeTermsSections(incoming.sections || incoming);
  const isActive = typeof incoming.isActive === 'undefined' ? true : Boolean(incoming.isActive);
  const previous = hotel.propertyTerms || {};
  const previousSections = normalizeTermsSections(previous.sections || {});
  const currentVersion = Number(previous.currentVersion || 0) || 0;
  const shouldVersion = !termsEqual(sections, previousSections) || Boolean(previous.isActive) !== isActive;
  const nextVersion = shouldVersion ? currentVersion + 1 : currentVersion || 1;
  hotel.propertyTerms = {
    currentVersion: nextVersion,
    isActive,
    sections,
    publishedAt: shouldVersion ? new Date() : previous.publishedAt || new Date(),
    history: Array.isArray(previous.history) ? previous.history : [],
  };
  if (shouldVersion || hotel.propertyTerms.history.length === 0) {
    hotel.propertyTerms.history.push({
      version: nextVersion,
      isActive,
      sections,
      publishedAt: hotel.propertyTerms.publishedAt,
      updatedBy: user?._id,
      updatedByRole: user?.role,
    });
  }
};

const normalizeRequiredLocationFields = (body) => {
  const googleMapLink = String(body?.googleMapLink || body?.location || '').trim();
  const nearestTemple = String(body?.nearestTemple || '').trim();
  if (!googleMapLink) return 'Location is required for the map';
  if (!nearestTemple) return 'Nearest Temple / Landmark is required';
  body.googleMapLink = googleMapLink;
  body.nearestTemple = nearestTemple;
  return '';
};

const validateHotelPayload = (body, { partial = false } = {}) => {
  const errors = {};
  const required = ['name', 'location', 'nearestTemple'];
  for (const field of required) {
    if (!partial || typeof body?.[field] !== 'undefined') {
      if (!String(body?.[field] || '').trim()) errors[field] = `${field} is required`;
      else body[field] = String(body[field]).trim();
    }
  }
  if (!String(body?.googleMapLink || '').trim() && String(body?.location || '').trim()) {
    body.googleMapLink = String(body.location).trim();
  }

  if (typeof body.rating !== 'undefined') {
    const rating = Number(body.rating || 0);
    if (!Number.isFinite(rating) || rating < 0 || rating > 5) errors.rating = 'rating must be between 0 and 5';
    else body.rating = rating;
  }

  if (typeof body.propertyType !== 'undefined') {
    const propertyType = String(body.propertyType || '').trim().toLowerCase();
    body.propertyType = PROPERTY_TYPES.includes(propertyType) ? propertyType : 'hotel';
  }

  if (typeof body.bookingMode !== 'undefined') {
    const bookingMode = String(body.bookingMode || '').trim().toLowerCase();
    body.bookingMode = ['instant', 'request'].includes(bookingMode) ? bookingMode : 'request';
    if (typeof body.instantBookingEnabled === 'undefined') {
      body.instantBookingEnabled = body.bookingMode === 'instant';
    }
  }

  if (typeof body.instantBookingEnabled !== 'undefined') {
    body.instantBookingEnabled = Boolean(body.instantBookingEnabled);
    if (typeof body.bookingMode === 'undefined') {
      body.bookingMode = body.instantBookingEnabled ? 'instant' : 'request';
    }
  }

  if (typeof body.amenities !== 'undefined') {
    body.amenities = Array.isArray(body.amenities)
      ? body.amenities.map((a) => String(a || '').trim()).filter(Boolean)
      : String(body.amenities || '').split(',').map((a) => a.trim()).filter(Boolean);
  }

  if (Object.keys(errors).length) {
    const err = new Error('Hotel validation failed');
    err.statusCode = 400;
    err.details = errors;
    throw err;
  }
};

const sendRouteError = (res, err, context) => {
  const status = Number(err?.statusCode || err?.status || 0) || (err?.name === 'ValidationError' ? 400 : 500);
  const details = err?.details || (err?.errors
    ? Object.fromEntries(Object.entries(err.errors).map(([key, value]) => [key, value?.message || String(value)]))
    : undefined);
  console.error(`[${context}]`, {
    message: err?.message,
    status,
    details,
    code: err?.code,
  });
  if (String(err?.code) === '11000') {
    return res.status(409).json({ success: false, message: 'A hotel with the same unique value already exists', details: err.keyValue || {} });
  }
  return res.status(status).json({
    success: false,
    message: status === 500 ? 'Hotel save failed. Check server logs for details.' : err.message,
    ...(details ? { details } : {}),
  });
};

const attachHotelReviewStats = async (hotels) => {
  const ids = hotels.map((h) => h._id).filter(Boolean);
  if (!ids.length) return;
  const stats = await Review.aggregate([
    { $match: { hotelId: { $in: ids } } },
    { $group: { _id: '$hotelId', reviewCount: { $sum: 1 }, rating: { $avg: '$rating' } } },
  ]);
  const byHotel = new Map(stats.map((s) => [String(s._id), s]));
  for (const h of hotels) {
    const s = byHotel.get(String(h._id));
    h.reviewCount = Number(s?.reviewCount || 0);
    if (s?.rating) h.rating = Math.round(Number(s.rating) * 10) / 10;
  }
};

const attachHotelStartingPrices = async (hotels) => {
  const ids = hotels.map((h) => h._id).filter(Boolean);
  if (!ids.length) return;
  const rows = await RoomType.aggregate([
    { $match: { hotelId: { $in: ids }, status: 'active', pricePerNight: { $gt: 0 } } },
    { $group: { _id: '$hotelId', pricePerNight: { $min: '$pricePerNight' } } },
  ]);
  const byHotel = new Map(rows.map((row) => [String(row._id), Number(row.pricePerNight || 0)]));
  for (const h of hotels) {
    if (String(h.propertyType || '').toLowerCase() === 'dharamshala') {
      delete h.pricePerNight;
      continue;
    }
    const price = byHotel.get(String(h._id));
    if (Number.isFinite(price) && price > 0) h.pricePerNight = price;
  }
};

// Get all active hotels (public)
router.get('/', async (req, res) => {
  try {
    // The response includes starting prices derived from mutable room types.
    // Never let a browser/CDN serve an old price during a booking flow.
    res.set('Cache-Control', 'no-store');

    const checkIn = parseDateOnlyToUTC(String(req.query?.checkIn || ''));
    const checkOut = parseDateOnlyToUTC(String(req.query?.checkOut || ''));
    const withAvailability = isValidDate(checkIn) && isValidDate(checkOut) && checkIn < checkOut;
    const q = String(req.query?.q || '').trim();
    const match = { status: 'active', approvalStatus: 'approved' };
    if (q) {
      const searches = getLocationSearchTerms(q).map((term) => new RegExp(escapeRegex(term), 'i'));
      match.$or = searches.flatMap((search) => [{ name: search }, { location: search }, { nearestTemple: search }]);
    }

    const hotels = await Hotel.aggregate([
      { $match: match },
      { $sort: { createdAt: -1 } },
      { $project: publicHotelListProjection },
    ]).option({ maxTimeMS: 7000 });

    for (const h of hotels) {
      const normalized = normalizePublicHotel(h);
      Object.assign(h, normalized);
    }
    await attachHotelReviewStats(hotels);
    await attachHotelStartingPrices(hotels);

    if (!withAvailability || hotels.length === 0) {
      return res.json({ success: true, data: hotels });
    }

    // Availability summary (room types -> room units) per hotel for the requested date range.
    const hotelIds = hotels.map((h) => h._id);
    const roomTypes = await RoomType.find({ hotelId: { $in: hotelIds }, status: 'active' })
      .select('_id hotelId name maxAdults maxChildren pricePerNight')
      .lean();

    const roomTypeIds = roomTypes.map((rt) => rt._id);
    if (roomTypeIds.length === 0) {
      return res.json({ success: true, data: hotels.map((h) => ({ ...h, availableRooms: 0 })) });
    }

    const totalsAgg = await RoomUnit.aggregate([
      { $match: { roomTypeId: { $in: roomTypeIds }, status: { $in: BOOKABLE_ROOM_STATUSES } } },
      { $group: { _id: '$roomTypeId', total: { $sum: 1 } } },
    ]);
    const totalByRoomType = new Map(totalsAgg.map((r) => [String(r._id), Number(r.total || 0)]));

    const blocksAgg = await RoomUnitBlock.aggregate([
      {
        $match: {
          roomTypeId: { $in: roomTypeIds },
          startDate: { $lt: checkOut },
          endDate: { $gt: checkIn },
        },
      },
      { $group: { _id: '$roomTypeId', roomUnitIds: { $addToSet: '$roomUnitId' } } },
    ]);
    const blockedByBlocks = new Map(blocksAgg.map((r) => [String(r._id), (r.roomUnitIds || []).map(String)]));

    const bookingsAgg = await RoomUnitBookingDay.aggregate([
      {
        $match: {
          roomTypeId: { $in: roomTypeIds },
          date: { $gte: checkIn, $lt: checkOut },
        },
      },
      { $group: { _id: '$roomTypeId', roomUnitIds: { $addToSet: '$roomUnitId' } } },
    ]);
    const blockedByBookings = new Map(bookingsAgg.map((r) => [String(r._id), (r.roomUnitIds || []).map(String)]));

    const availableByRoomType = new Map();
    for (const rt of roomTypes) {
      const rtId = String(rt._id);
      const total = totalByRoomType.get(rtId) || 0;
      if (total <= 0) {
        availableByRoomType.set(rtId, 0);
        continue;
      }
      const set = new Set([
        ...(blockedByBlocks.get(rtId) || []),
        ...(blockedByBookings.get(rtId) || []),
      ]);
      availableByRoomType.set(rtId, Math.max(0, total - set.size));
    }

    const roomTypesByHotel = new Map();
    for (const rt of roomTypes) {
      const hid = String(rt.hotelId);
      const list = roomTypesByHotel.get(hid) || [];
      list.push(rt);
      roomTypesByHotel.set(hid, list);
    }

    const enrichedHotels = hotels.map((h) => {
      const types = roomTypesByHotel.get(String(h._id)) || [];
      const availableRooms = types.reduce((sum, rt) => sum + (availableByRoomType.get(String(rt._id)) || 0), 0);
      return { ...h, availableRooms };
    });

    res.json({ success: true, data: enrichedHotels });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Get all hotels (admin)
router.get('/all', protect, authorize('admin'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');

    const limitRaw = Number(req.query?.limit || 0);
    const skipRaw = Number(req.query?.skip || 0);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(5000, Math.floor(limitRaw)) : 1000;
    const skip = Number.isFinite(skipRaw) && skipRaw > 0 ? Math.floor(skipRaw) : 0;

    // Avoid unindexed in-memory sorts in large collections.
    // Keep payload small: large base64 images in DB can make this endpoint extremely slow.
    const hotels = await Hotel.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      // Do not fetch image by default; it may be huge base64.
      .select('name propertyType location rating image status approvalStatus partnerName taxEnabled taxPercent gstMode platform_commission_percentage showPrices dharamshalaPaymentMode dharamshalaPlatformFeeEnabled dharamshalaServiceFee dharamshalaServiceFeeVersion cancellationPolicyType customCancellationPolicy dharamshalaTerminology dharamshalaResponseTimeoutMinutes dharamshalaCancellationPolicy dharamshalaNoShowPolicy dharamshalaIdRequirement hotelGstin description amenities googleMapLink nearestTemple checkInTime checkOutTime propertyTerms createdAt updatedAt')
      .lean();

    for (const h of hotels) h.image = stripLargeInlineImage(h.image) || '/placeholder.svg';

    res.json({ success: true, data: hotels });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Get room types for a hotel (public) with optional availability
// Query: ?checkIn=YYYY-MM-DD&checkOut=YYYY-MM-DD
router.get('/:id/room-types', async (req, res) => {
  try {
    const hotel = await Hotel.findOne({ _id: req.params.id, status: 'active', approvalStatus: 'approved' }).lean();
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });

    const roomTypes = await RoomType.find({ hotelId: hotel._id, status: 'active' })
      .sort({ createdAt: -1 })
      .select('_id hotelId partnerId createdByUserId createdByRole name description images amenities pricePerNight maxAdults maxChildren petsAllowed status createdAt updatedAt')
      .lean();

    const roomTypeIds = roomTypes.map((rt) => rt._id);
    const totalsAgg = roomTypeIds.length
      ? await RoomUnit.aggregate([
        { $match: { roomTypeId: { $in: roomTypeIds }, status: { $in: BOOKABLE_ROOM_STATUSES } } },
        { $group: { _id: '$roomTypeId', total: { $sum: 1 } } },
      ])
      : [];
    const totalByRoomType = new Map(totalsAgg.map((r) => [String(r._id), Number(r.total || 0)]));

    const checkIn = parseDateOnlyToUTC(String(req.query?.checkIn || ''));
    const checkOut = parseDateOnlyToUTC(String(req.query?.checkOut || ''));
    const withAvailability = isValidDate(checkIn) && isValidDate(checkOut) && checkIn < checkOut;

    if (!withAvailability) {
      return res.json({
        success: true,
        data: roomTypes.map((rt) => normalizePublicRoomType({
          ...rt,
          totalCount: totalByRoomType.get(String(rt._id)) || 0,
        }, hotel)),
      });
    }

    const enriched = await Promise.all(
      roomTypes.map(async (rt) => {
        const totalCount = totalByRoomType.get(String(rt._id)) || 0;
        if (totalCount <= 0) return { ...rt, totalCount: 0, availableCount: 0 };

        const blockedByBlocks = await RoomUnitBlock.distinct('roomUnitId', {
          roomTypeId: rt._id,
          startDate: { $lt: checkOut },
          endDate: { $gt: checkIn },
        });

        const blockedByBookings = await RoomUnitBookingDay.distinct('roomUnitId', {
          roomTypeId: rt._id,
          date: { $gte: checkIn, $lt: checkOut },
        });

        const blockedSet = new Set([...blockedByBlocks.map(String), ...blockedByBookings.map(String)]);
        const availableCount = Math.max(0, totalCount - blockedSet.size);
        return normalizePublicRoomType({ ...rt, totalCount, availableCount }, hotel);
      })
    );

    res.json({ success: true, data: enriched });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Get single hotel (public)
router.get('/:id', async (req, res) => {
  try {
    const [hotel] = await Hotel.aggregate([
      { $match: { _id: new Hotel.base.Types.ObjectId(req.params.id), status: 'active', approvalStatus: 'approved' } },
      {
        $project: {
          ...publicHotelListProjection,
          description: 1,
          petsAllowed: 1,
          taxEnabled: 1,
          taxPercent: 1,
          gstMode: 1,
          hotelGstin: 1,
          showPrices: 1,
          googleMapLink: 1,
          nearestTemple: 1,
          checkInTime: 1,
          checkOutTime: 1,
          propertyTerms: 1,
          updatedAt: 1,
        },
      },
    ]).option({ maxTimeMS: 7000 });
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });
    await attachHotelReviewStats([hotel]);
    await attachHotelStartingPrices([hotel]);
    res.json({ success: true, data: normalizePublicHotel(hotel) });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Create (admin)
router.post('/', protect, authorize('admin'), async (req, res) => {
  try {
    const body = { ...req.body };
    normalizeHotelTaxControls(body);
    validateHotelPayload(body);
    const locationError = normalizeRequiredLocationFields(body);
    if (locationError) return res.status(400).json({ success: false, message: locationError });
    body.approvalStatus = 'approved';
    body.status = body.status === 'inactive' ? 'inactive' : 'active';
    body.propertyTerms = await resolvePropertyTermsForHotel(body.propertyTerms, req.user);
    if (!hasAnyTermsText(body.propertyTerms?.sections)) {
      return res.status(400).json({ success: false, message: 'Property terms and booking policies are required for every hotel/dharamshala.' });
    }
    await normalizeImageFields(body, { folder: 'vrindavan-sarthi/hotels', single: ['image'], multi: ['images'], tags: ['hotel'] });
    if (!body.propertyId) {
      body.propertyId = await getNextPropertyId();
    }
    const hotel = await Hotel.create(body);
    res.status(201).json({ success: true, data: hotel });
  } catch (err) { sendRouteError(res, err, 'admin.hotel.create'); }
});

// Update (admin)
router.put('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const body = { ...req.body };
    normalizeHotelTaxControls(body);
    validateHotelPayload(body);
    const locationError = normalizeRequiredLocationFields(body);
    if (locationError) return res.status(400).json({ success: false, message: locationError });
    let propertyTerms = body.propertyTerms;
    delete body.propertyTerms;
    if (typeof propertyTerms !== 'undefined') {
      propertyTerms = await resolvePropertyTermsForHotel(propertyTerms, req.user);
      if (!hasAnyTermsText(propertyTerms?.sections || propertyTerms)) {
        return res.status(400).json({ success: false, message: 'Property terms and booking policies are required for every hotel/dharamshala.' });
      }
    }
    await normalizeImageFields(body, { folder: 'vrindavan-sarthi/hotels', single: ['image'], multi: ['images'], tags: ['hotel'] });
    const hotel = await Hotel.findById(req.params.id);
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });

    // Dharamshalas are strictly request-first by policy; instant booking cannot be enabled.
    const effectivePropertyType = String(body.propertyType || hotel.propertyType || '').toLowerCase();
    if (effectivePropertyType === 'dharamshala') {
      body.instantBookingEnabled = false;
      body.bookingMode = 'request';
    }

    Object.assign(hotel, body);
    applyPropertyTermsUpdate(hotel, propertyTerms, req.user);
    if (typeof propertyTerms !== 'undefined') await saveReusablePropertyTerms(req.user, propertyTerms);
    await hotel.save();
    res.json({ success: true, data: hotel });
  } catch (err) { sendRouteError(res, err, 'admin.hotel.update'); }
});

// Delete (admin)
router.delete('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    await Hotel.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Hotel deleted' });
  } catch (err) { res.status(500).json({ success: false, message: err.message }); }
});

// Admin: Property approval / rejection
router.put('/:id/approval', protect, authorizeAdmin('manage_properties'), async (req, res) => {
  try {
    const { approvalStatus, reason } = req.body;
    if (!approvalStatus || !['approved', 'rejected'].includes(approvalStatus)) {
      return res.status(400).json({ success: false, message: 'Valid approvalStatus (approved or rejected) is required' });
    }
    if (approvalStatus === 'rejected' && (!reason || !String(reason).trim())) {
      return res.status(400).json({ success: false, message: 'Rejection reason is mandatory' });
    }
    const hotel = await Hotel.findById(req.params.id);
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });
    const before = { approvalStatus: hotel.approvalStatus, status: hotel.status };
    hotel.approvalStatus = approvalStatus;
    hotel.status = approvalStatus === 'approved' ? 'active' : 'inactive';
    if (reason) hotel.adminRemarks = String(reason).trim();
    await hotel.save();
    if (hotel.partnerId) await syncPartnerAccountStatus(hotel.partnerId, approvalStatus);
    await logAdminAction({
      actor: req.user,
      action: `property_${approvalStatus}`,
      targetEntityType: 'property',
      targetEntityId: hotel._id,
      beforeState: before,
      afterState: { approvalStatus: hotel.approvalStatus, status: hotel.status },
      reason: reason || `Property ${approvalStatus} by admin`,
      req,
    });
    res.json({ success: true, data: hotel });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Admin: Property correction request
router.put('/:id/correction-request', protect, authorizeAdmin('manage_properties'), async (req, res) => {
  try {
    const { reason } = req.body;
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ success: false, message: 'Correction remarks are mandatory' });
    }
    const hotel = await Hotel.findById(req.params.id);
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });
    const before = { approvalStatus: hotel.approvalStatus, status: hotel.status };
    hotel.approvalStatus = 'correction_required';
    hotel.adminRemarks = String(reason).trim();
    await hotel.save();
    if (hotel.partnerId) await syncPartnerAccountStatus(hotel.partnerId, 'correction_required');
    await logAdminAction({
      actor: req.user,
      action: 'property_correction_requested',
      targetEntityType: 'property',
      targetEntityId: hotel._id,
      beforeState: before,
      afterState: { approvalStatus: hotel.approvalStatus, status: hotel.status, adminRemarks: hotel.adminRemarks },
      reason: String(reason).trim(),
      req,
    });
    res.json({ success: true, data: hotel });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Admin: Property status toggle (activate / deactivate)
router.put('/:id/status-toggle', protect, authorizeAdmin('manage_properties'), async (req, res) => {
  try {
    const { status, reason } = req.body;
    if (!['active', 'inactive'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Status must be active or inactive' });
    }
    const hotel = await Hotel.findById(req.params.id);
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });
    const before = { status: hotel.status };
    hotel.status = status;
    await hotel.save();
    await logAdminAction({
      actor: req.user,
      action: `property_status_${status}`,
      targetEntityType: 'property',
      targetEntityId: hotel._id,
      beforeState: before,
      afterState: { status: hotel.status },
      reason: reason || `Status changed to ${status}`,
      req,
    });
    res.json({ success: true, data: hotel });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
