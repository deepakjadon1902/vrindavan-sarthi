const express = require('express');
const Hotel = require('../models/Hotel');
const RoomType = require('../models/RoomType');
const { getNextCategoryId, getNextRoomId } = require('../utils/idAllocation');
const RoomUnit = require('../models/RoomUnit');
const RoomUnitBlock = require('../models/RoomUnitBlock');
const RoomUnitBookingDay = require('../models/RoomUnitBookingDay');
const { processRoomTypeWaitlist } = require('../utils/waitlist');
const Booking = require('../models/Booking');
const { protect, authorize } = require('../middleware/auth');
const { parseDateOnlyToUTC, isValidDate, enumerateDatesUTC } = require('../utils/date');
const { normalizeImageFields } = require('../utils/imageFields');
const { rejectInvalidObjectId } = require('../utils/security');
const { ensureDefaultRatePlan, syncDefaultRatePlanPrice } = require('../utils/rateEngine');

const router = express.Router();

// Partner-only inventory APIs
router.use(protect, authorize('partner'));

for (const paramName of ['hotelId', 'roomTypeId', 'roomUnitId', 'blockId']) {
  router.param(paramName, (req, res, next, value) => {
    if (rejectInvalidObjectId(res, value, paramName)) return;
    next();
  });
}

const stripLargeInlineImage = (value) => {
  const v = typeof value === 'string' ? value : '';
  if (!v) return '';
  if (v.startsWith('data:') && v.length > 2048) return '';
  return v;
};

const ensurePartnerHotel = async (hotelId, partnerId) => {
  const hotel = await Hotel.findOne({ _id: hotelId, partnerId }).lean();
  return hotel || null;
};

const normalizeString = (v) => String(v || '').trim();
const normalizeStringArray = (v) => (Array.isArray(v) ? v.map((x) => normalizeString(x)).filter(Boolean) : []);
const normalizeRoomUnitStatus = (value) => {
  const status = normalizeString(value).toLowerCase();
  if (['available', 'unavailable', 'maintenance', 'closed'].includes(status)) return status;
  if (status === 'active') return 'available';
  if (status === 'inactive') return 'unavailable';
  return 'available';
};
const normalizeBlockKind = (value) => {
  const kind = normalizeString(value).toLowerCase();
  if (kind === 'closed') return 'closed';
  if (['offline_booking', 'unavailable'].includes(kind)) return 'unavailable';
  if (kind === 'temp_unavailable' || kind === 'maintenance') return 'unavailable';
  return 'unavailable';
};
const normalizeBlockReason = (value) => {
  const reason = normalizeString(value).toLowerCase();
  if (['offline_booking', 'room_full', 'currently_not_available', 'room_not_available', 'unavailable', 'closed'].includes(reason)) return reason;
  return normalizeBlockKind(value) === 'closed' ? 'closed' : 'unavailable';
};

const getOverlappingBlockQuery = (unitIds, startDate, endDate) => ({
  roomUnitId: { $in: unitIds },
  startDate: { $lt: endDate },
  endDate: { $gt: startDate },
});

const getConflictingBookedUnitIds = async (unitIds, startDate, endDate) => {
  const dates = await RoomUnitBookingDay.distinct('roomUnitId', {
    roomUnitId: { $in: unitIds },
    date: { $gte: startDate, $lt: endDate },
  });
  return new Set(dates.map(String));
};

const dateKey = (value) => {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
};

const addDaysUTC = (date, days) => new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
const addMonthsUTC = (date, months) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate()));
const startOfUtcDay = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const startOfUtcMonth = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));

const resolveCalendarRange = (query = {}) => {
  const today = new Date();
  const minFrom = startOfUtcDay(today);
  const maxTo = addMonthsUTC(startOfUtcMonth(today), 3);
  const parsedFrom = parseDateOnlyToUTC(String(query.from || ''));
  const parsedTo = parseDateOnlyToUTC(String(query.to || ''));
  let from = isValidDate(parsedFrom) ? parsedFrom : minFrom;
  if (from < minFrom) from = minFrom;
  if (from >= maxTo) from = minFrom;
  let to = isValidDate(parsedTo) && parsedTo > from ? parsedTo : addDaysUTC(from, 31);
  if (to > maxTo) to = maxTo;
  return { from, to, days: enumerateDatesUTC(from, to) };
};

// Availability calendar for all partner room types and room numbers.
router.get('/availability-calendar', async (req, res) => {
  try {
    const { from, to, days } = resolveCalendarRange(req.query);
    const hotelId = normalizeString(req.query?.hotelId);

    let hotelFilter = { partnerId: req.user._id };
    if (hotelId) {
      const hotel = await ensurePartnerHotel(hotelId, req.user._id);
      if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });
      hotelFilter = { _id: hotel._id, partnerId: req.user._id };
    }

    const hotels = await Hotel.find(hotelFilter)
      .sort({ createdAt: -1 })
      .select('_id name propertyType approvalStatus status')
      .lean();
    const hotelIds = hotels.map((hotel) => hotel._id);

    const [roomTypes, rooms] = await Promise.all([
      hotelIds.length
        ? RoomType.find({ hotelId: { $in: hotelIds } })
          .sort({ name: 1 })
          .select('_id hotelId name status pricePerNight')
          .lean()
        : [],
      hotelIds.length
        ? RoomUnit.find({ hotelId: { $in: hotelIds } })
          .sort({ roomTypeId: 1, number: 1 })
          .select('_id hotelId roomTypeId number floor status')
          .lean()
        : [],
    ]);

    const roomIds = rooms.map((room) => room._id);
    const [bookingDays, blocks] = await Promise.all([
      roomIds.length
        ? RoomUnitBookingDay.find({
          roomUnitId: { $in: roomIds },
          date: { $gte: from, $lt: to },
        }).select('roomUnitId bookingId date').lean()
        : [],
      roomIds.length
        ? RoomUnitBlock.find({
          roomUnitId: { $in: roomIds },
          startDate: { $lt: to },
          endDate: { $gt: from },
        }).select('_id roomUnitId kind reason startDate endDate').lean()
        : [],
    ]);

    const bookingIds = [...new Set(bookingDays.map((day) => String(day.bookingId)))];
    const bookings = bookingIds.length
      ? await Booking.find({ _id: { $in: bookingIds } })
        .select('bookingId bookingStatus paymentStatus verificationStage checkIn checkOut roomNumbers customerFullName userName customerMobile userPhone totalAdults totalChildren balanceAmount')
        .lean()
      : [];
    const bookingById = new Map(bookings.map((booking) => [String(booking._id), booking]));

    const daysByRoom = new Map();
    for (const item of bookingDays) {
      const key = String(item.roomUnitId);
      const map = daysByRoom.get(key) || new Map();
      const booking = bookingById.get(String(item.bookingId));
      map.set(dateKey(item.date), {
        status: 'booked',
        booking: booking ? {
          _id: booking._id,
          bookingId: booking.bookingId,
          bookingStatus: booking.bookingStatus,
          paymentStatus: booking.paymentStatus,
          verificationStage: booking.verificationStage,
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
          roomNumbers: booking.roomNumbers || [],
          customerFullName: booking.customerFullName,
          userName: booking.userName,
          customerMobile: booking.customerMobile,
          userPhone: booking.userPhone,
          totalAdults: booking.totalAdults,
          totalChildren: booking.totalChildren,
          balanceAmount: booking.balanceAmount,
        } : null,
      });
      daysByRoom.set(key, map);
    }

    for (const block of blocks) {
      const key = String(block.roomUnitId);
      const map = daysByRoom.get(key) || new Map();
      for (const day of days) {
        if (day < block.startDate || day >= block.endDate) continue;
        const dayId = dateKey(day);
        if (!map.has(dayId)) {
          map.set(dayId, {
            status: 'blocked',
            block: {
              _id: block._id,
              kind: block.kind,
              reason: block.reason,
              startDate: block.startDate,
              endDate: block.endDate,
            },
          });
        }
      }
      daysByRoom.set(key, map);
    }

    const roomTypesByHotel = new Map();
    for (const roomType of roomTypes) {
      const list = roomTypesByHotel.get(String(roomType.hotelId)) || [];
      list.push({ ...roomType, rooms: [] });
      roomTypesByHotel.set(String(roomType.hotelId), list);
    }
    const roomTypeById = new Map(
      Array.from(roomTypesByHotel.values())
        .flat()
        .map((roomType) => [String(roomType._id), roomType])
    );

    for (const room of rooms) {
      const dayMap = daysByRoom.get(String(room._id)) || new Map();
      const calendar = days.map((day) => {
        const key = dateKey(day);
        return {
          date: key,
          ...(dayMap.get(key) || { status: 'available' }),
        };
      });
      const parent = roomTypeById.get(String(room.roomTypeId));
      if (parent) parent.rooms.push({ ...room, calendar });
    }

    const data = hotels.map((hotel) => ({
      ...hotel,
      roomTypes: roomTypesByHotel.get(String(hotel._id)) || [],
    }));

    res.json({
      success: true,
      data: {
        from: dateKey(from),
        to: dateKey(to),
        days: days.map(dateKey),
        hotels: data,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Room Types (CRUD) under a partner hotel
router.get('/hotels/:hotelId/room-types', async (req, res) => {
  try {
    const hotel = await ensurePartnerHotel(req.params.hotelId, req.user._id);
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });

    const roomTypes = await RoomType.find({ hotelId: hotel._id, partnerId: req.user._id })
      .sort({ createdAt: -1 })
      .select('_id hotelId name description images amenities pricePerNight maxAdults maxChildren petsAllowed status createdAt updatedAt')
      .lean();

    res.json({ success: true, data: roomTypes });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/hotels/:hotelId/room-types', async (req, res) => {
  try {
    const hotel = await ensurePartnerHotel(req.params.hotelId, req.user._id);
    if (!hotel) return res.status(404).json({ success: false, message: 'Hotel not found' });

    const name = normalizeString(req.body?.name);
    const pricePerNight = Number(req.body?.pricePerNight || 0);
    if (!name) return res.status(400).json({ success: false, message: 'Room type name is required' });
    if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) {
      return res.status(400).json({ success: false, message: 'Price per night is required' });
    }

    const body = { ...req.body };
    await normalizeImageFields(body, { folder: 'vrindavan-sarthi/room-types', multi: ['images'], tags: ['roomType', 'partner'] });

    const categoryId = req.body?.categoryId || await getNextCategoryId(hotel._id);
    const roomType = await RoomType.create({
      hotelId: hotel._id,
      categoryId,
      partnerId: req.user._id,
      createdByUserId: req.user._id,
      createdByRole: 'partner',
      name,
      description: normalizeString(req.body?.description),
      images: normalizeStringArray(body?.images),
      amenities: normalizeStringArray(req.body?.amenities),
      pricePerNight,
      maxAdults: Math.max(1, Number(req.body?.maxAdults || 1)),
      maxChildren: Math.max(0, Number(req.body?.maxChildren || 0)),
      petsAllowed: Boolean(req.body?.petsAllowed),
      status: normalizeString(req.body?.status) === 'inactive' ? 'inactive' : 'active',
    });
    await ensureDefaultRatePlan({ hotel, roomType, actor: req.user });

    res.status(201).json({ success: true, data: roomType });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/room-types/:roomTypeId', async (req, res) => {
  try {
    const roomType = await RoomType.findOne({ _id: req.params.roomTypeId, partnerId: req.user._id });
    if (!roomType) return res.status(404).json({ success: false, message: 'Room type not found' });

    const body = { ...req.body };
    await normalizeImageFields(body, { folder: 'vrindavan-sarthi/room-types', multi: ['images'], tags: ['roomType', 'partner'] });

    if (typeof req.body?.name !== 'undefined') roomType.name = normalizeString(req.body?.name) || roomType.name;
    if (typeof req.body?.description !== 'undefined') roomType.description = normalizeString(req.body?.description);
    if (typeof req.body?.images !== 'undefined') roomType.images = normalizeStringArray(body?.images);
    if (typeof req.body?.amenities !== 'undefined') roomType.amenities = normalizeStringArray(req.body?.amenities);
    const priceWasChanged = typeof req.body?.pricePerNight !== 'undefined';
    if (priceWasChanged) {
      const pricePerNight = Number(req.body?.pricePerNight || 0);
      if (!Number.isFinite(pricePerNight) || pricePerNight <= 0) {
        return res.status(400).json({ success: false, message: 'Price per night is required' });
      }
      roomType.pricePerNight = pricePerNight;
    }
    if (typeof req.body?.maxAdults !== 'undefined') roomType.maxAdults = Math.max(1, Number(req.body?.maxAdults || 1));
    if (typeof req.body?.maxChildren !== 'undefined') roomType.maxChildren = Math.max(0, Number(req.body?.maxChildren || 0));
    if (typeof req.body?.petsAllowed !== 'undefined') roomType.petsAllowed = Boolean(req.body?.petsAllowed);
    if (typeof req.body?.status !== 'undefined') roomType.status = normalizeString(req.body?.status) === 'inactive' ? 'inactive' : 'active';

    roomType.createdByUserId = req.user._id;
    roomType.createdByRole = 'partner';
    await roomType.save();
    if (priceWasChanged) await syncDefaultRatePlanPrice({ hotel: await Hotel.findById(roomType.hotelId).lean(), roomType, actor: req.user });

    res.json({ success: true, data: roomType });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/room-types/:roomTypeId', async (req, res) => {
  try {
    const roomType = await RoomType.findOne({ _id: req.params.roomTypeId, partnerId: req.user._id });
    if (!roomType) return res.status(404).json({ success: false, message: 'Room type not found' });

    await RoomUnit.deleteMany({ roomTypeId: roomType._id, partnerId: req.user._id });
    await RoomUnitBlock.deleteMany({ roomTypeId: roomType._id });
    await roomType.deleteOne();

    res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Room Units (CRUD) under a partner room type
router.get('/room-types/:roomTypeId/rooms', async (req, res) => {
  try {
    const roomType = await RoomType.findOne({ _id: req.params.roomTypeId, partnerId: req.user._id }).lean();
    if (!roomType) return res.status(404).json({ success: false, message: 'Room type not found' });

    const rooms = await RoomUnit.find({ roomTypeId: roomType._id, partnerId: req.user._id }).sort({ number: 1 }).lean();
    res.json({ success: true, data: rooms });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/room-types/:roomTypeId/rooms', async (req, res) => {
  try {
    const roomType = await RoomType.findOne({ _id: req.params.roomTypeId, partnerId: req.user._id }).lean();
    if (!roomType) return res.status(404).json({ success: false, message: 'Room type not found' });

    const number = normalizeString(req.body?.number);
    if (!number) return res.status(400).json({ success: false, message: 'Room number is required' });

    const roomId = req.body?.roomId || (/^\d+$/.test(number) ? number : await getNextRoomId(roomType.hotelId, number));
    const room = await RoomUnit.create({
      hotelId: roomType.hotelId,
      roomId,
      roomTypeId: roomType._id,
      partnerId: req.user._id,
      createdByUserId: req.user._id,
      createdByRole: 'partner',
      number,
      floor: normalizeString(req.body?.floor),
      petsAllowedOverride: typeof req.body?.petsAllowedOverride === 'boolean' ? Boolean(req.body?.petsAllowedOverride) : null,
      status: normalizeRoomUnitStatus(req.body?.status),
    });

    try {
      await processRoomTypeWaitlist({ roomTypeId: roomType._id, max: 50 });
    } catch {
      // ignore waitlist processing errors
    }

    res.status(201).json({ success: true, data: room });
  } catch (err) {
    if (String(err?.code) === '11000') {
      return res.status(409).json({ success: false, message: 'Room number already exists for this room type' });
    }
    res.status(500).json({ success: false, message: err.message });
  }
});

router.put('/rooms/:roomUnitId', async (req, res) => {
  try {
    const room = await RoomUnit.findOne({ _id: req.params.roomUnitId, partnerId: req.user._id });
    if (!room) return res.status(404).json({ success: false, message: 'Room not found' });

    if (typeof req.body?.number !== 'undefined') room.number = normalizeString(req.body?.number) || room.number;
    if (typeof req.body?.floor !== 'undefined') room.floor = normalizeString(req.body?.floor);
    if (typeof req.body?.petsAllowedOverride !== 'undefined') {
      room.petsAllowedOverride = typeof req.body?.petsAllowedOverride === 'boolean' ? Boolean(req.body?.petsAllowedOverride) : null;
    }
    if (typeof req.body?.status !== 'undefined') room.status = normalizeRoomUnitStatus(req.body?.status);

    room.createdByUserId = req.user._id;
    room.createdByRole = 'partner';
    await room.save();

    if (['active', 'available'].includes(String(room.status))) {
      try {
        await processRoomTypeWaitlist({ roomTypeId: room.roomTypeId, max: 50 });
      } catch {
        // ignore waitlist processing errors
      }
    }

    res.json({ success: true, data: room });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/rooms/:roomUnitId', async (req, res) => {
  try {
    const room = await RoomUnit.findOne({ _id: req.params.roomUnitId, partnerId: req.user._id });
    if (!room) return res.status(404).json({ success: false, message: 'Room not found' });

    await RoomUnitBlock.deleteMany({ roomUnitId: room._id });
    await room.deleteOne();

    res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Calendar (blocks + bookings) for a room unit
router.get('/rooms/:roomUnitId/calendar', async (req, res) => {
  try {
    const room = await RoomUnit.findOne({ _id: req.params.roomUnitId, partnerId: req.user._id }).lean();
    if (!room) return res.status(404).json({ success: false, message: 'Room not found' });

    const from = parseDateOnlyToUTC(String(req.query?.from || ''));
    const to = parseDateOnlyToUTC(String(req.query?.to || ''));

    const match = { roomUnitId: room._id };
    if (isValidDate(from) && isValidDate(to) && from < to) {
      match.$and = [{ startDate: { $lt: to } }, { endDate: { $gt: from } }];
    }

    const blocks = await RoomUnitBlock.find(match).sort({ startDate: 1 }).lean();
    const bookings = await Booking.find({
      roomUnitId: room._id,
      bookingStatus: { $nin: ['cancelled', 'expired', 'payment_failed'] },
      checkIn: { $lt: isValidDate(to) ? to : new Date('2100-01-01T00:00:00.000Z') },
      checkOut: { $gt: isValidDate(from) ? from : new Date('1970-01-01T00:00:00.000Z') },
    })
      .sort({ checkIn: 1 })
      .select('bookingId bookingStatus paymentStatus verificationStage checkIn checkOut customerFullName userName customerMobile userPhone totalAdults totalChildren hasPet totalAmount advanceAmount balanceAmount paymentOption partnerPaymentVerified adminPaymentVerified upiTransactionId')
      .lean();

    res.json({ success: true, data: { blocks, bookings } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/rooms/:roomUnitId/blocks', async (req, res) => {
  try {
    const room = await RoomUnit.findOne({ _id: req.params.roomUnitId, partnerId: req.user._id }).lean();
    if (!room) return res.status(404).json({ success: false, message: 'Room not found' });

    if (normalizeString(req.body?.kind).toLowerCase() === 'available') {
      const startDate = parseDateOnlyToUTC(String(req.body?.startDate || ''));
      const endDate = parseDateOnlyToUTC(String(req.body?.endDate || ''));
      if (!isValidDate(startDate) || !isValidDate(endDate) || startDate >= endDate) {
        return res.status(400).json({ success: false, message: 'Valid startDate and endDate are required' });
      }

      const result = await RoomUnitBlock.deleteMany(getOverlappingBlockQuery([room._id], startDate, endDate));
      await RoomUnit.updateOne({ _id: room._id, partnerId: req.user._id }, { $set: { status: 'available' } });
      try {
        await processRoomTypeWaitlist({ roomTypeId: room.roomTypeId, max: 50 });
      } catch {
        // ignore waitlist processing errors
      }
      return res.json({ success: true, message: `Room marked available. Removed ${result.deletedCount || 0} manual block(s).` });
    }

    const kind = normalizeBlockKind(req.body?.kind);
    const reason = normalizeBlockReason(req.body?.reason || req.body?.kind);
    const startDate = parseDateOnlyToUTC(String(req.body?.startDate || ''));
    const endDate = parseDateOnlyToUTC(String(req.body?.endDate || ''));
    if (!isValidDate(startDate) || !isValidDate(endDate) || startDate >= endDate) {
      return res.status(400).json({ success: false, message: 'Valid startDate and endDate are required' });
    }

    const conflictingBookedUnitIds = await getConflictingBookedUnitIds([room._id], startDate, endDate);
    if (conflictingBookedUnitIds.has(String(room._id))) {
      return res.status(409).json({ success: false, message: 'Room has a booking in this date range' });
    }

    const conflictingBlock = await RoomUnitBlock.findOne(getOverlappingBlockQuery([room._id], startDate, endDate)).lean();
    if (conflictingBlock) {
      return res.status(409).json({ success: false, message: 'Room already has a manual block in this date range' });
    }

    const block = await RoomUnitBlock.create({
      hotelId: room.hotelId,
      roomTypeId: room.roomTypeId,
      roomUnitId: room._id,
      kind,
      reason,
      startDate,
      endDate,
      note: normalizeString(req.body?.note),
      createdByUserId: req.user._id,
    });

    res.status(201).json({ success: true, data: block });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.post('/room-types/:roomTypeId/blocks', async (req, res) => {
  try {
    const roomType = await RoomType.findOne({ _id: req.params.roomTypeId, partnerId: req.user._id }).lean();
    if (!roomType) return res.status(404).json({ success: false, message: 'Room type not found' });

    if (normalizeString(req.body?.kind).toLowerCase() === 'available') {
      const startDate = parseDateOnlyToUTC(String(req.body?.startDate || ''));
      const endDate = parseDateOnlyToUTC(String(req.body?.endDate || ''));
      if (!isValidDate(startDate) || !isValidDate(endDate) || startDate >= endDate) {
        return res.status(400).json({ success: false, message: 'Valid startDate and endDate are required' });
      }

      const rooms = await RoomUnit.find({ roomTypeId: roomType._id, partnerId: req.user._id }).select('_id').lean();
      if (!rooms.length) return res.status(409).json({ success: false, message: 'No room numbers exist under this room type' });
      const unitIds = rooms.map((room) => room._id);
      const result = await RoomUnitBlock.deleteMany(getOverlappingBlockQuery(unitIds, startDate, endDate));
      await RoomUnit.updateMany({ roomTypeId: roomType._id, partnerId: req.user._id }, { $set: { status: 'available' } });
      try {
        await processRoomTypeWaitlist({ roomTypeId: roomType._id, max: 50 });
      } catch {
        // ignore waitlist processing errors
      }
      return res.json({ success: true, message: `Room type marked available. Removed ${result.deletedCount || 0} manual block(s).` });
    }

    const kind = normalizeBlockKind(req.body?.kind);
    const reason = normalizeBlockReason(req.body?.reason || req.body?.kind);
    const startDate = parseDateOnlyToUTC(String(req.body?.startDate || ''));
    const endDate = parseDateOnlyToUTC(String(req.body?.endDate || ''));
    if (!isValidDate(startDate) || !isValidDate(endDate) || startDate >= endDate) {
      return res.status(400).json({ success: false, message: 'Valid startDate and endDate are required' });
    }

    const rooms = await RoomUnit.find({ roomTypeId: roomType._id, partnerId: req.user._id }).select('_id hotelId roomTypeId number').lean();
    if (!rooms.length) return res.status(409).json({ success: false, message: 'No room numbers exist under this room type' });

    const unitIds = rooms.map((room) => room._id);
    const bookedSet = await getConflictingBookedUnitIds(unitIds, startDate, endDate);
    const existingBlocks = await RoomUnitBlock.distinct('roomUnitId', getOverlappingBlockQuery(unitIds, startDate, endDate));
    const blockedSet = new Set(existingBlocks.map(String));

    const roomsToBlock = rooms.filter((room) => !bookedSet.has(String(room._id)) && !blockedSet.has(String(room._id)));
    if (!roomsToBlock.length) {
      return res.status(409).json({ success: false, message: 'Every room in this room type is already booked or blocked for this date range' });
    }

    const blocks = await RoomUnitBlock.insertMany(
      roomsToBlock.map((room) => ({
        hotelId: room.hotelId,
        roomTypeId: room.roomTypeId,
        roomUnitId: room._id,
        kind,
        reason,
        startDate,
        endDate,
        note: normalizeString(req.body?.note),
        createdByUserId: req.user._id,
      }))
    );

    res.status(201).json({
      success: true,
      data: blocks,
      message: `Blocked ${blocks.length} room(s). ${bookedSet.size} booked and ${blockedSet.size} already-blocked room(s) were skipped.`,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

router.delete('/blocks/:blockId', async (req, res) => {
  try {
    const block = await RoomUnitBlock.findById(req.params.blockId);
    if (!block) return res.status(404).json({ success: false, message: 'Block not found' });

    const room = await RoomUnit.findOne({ _id: block.roomUnitId, partnerId: req.user._id }).lean();
    if (!room) return res.status(403).json({ success: false, message: 'Not authorized' });

    const roomTypeId = block.roomTypeId;
    await block.deleteOne();
    try {
      await processRoomTypeWaitlist({ roomTypeId, max: 50 });
    } catch {
      // ignore waitlist processing errors
    }
    res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
