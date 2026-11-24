const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase-4-4-expiration-secret';

const Booking = require('../models/Booking');
const Hotel = require('../models/Hotel');
const RoomType = require('../models/RoomType');
const RoomUnit = require('../models/RoomUnit');
const RoomUnitBookingDay = require('../models/RoomUnitBookingDay');
const User = require('../models/User');
const PaymentReconciliation = require('../models/PaymentReconciliation');
const { expirePendingBookings } = require('../utils/reservationLifecycle');
const { processBookingExpirationJob } = require('../utils/bookingExpirationJobs');
const { TEST_DB_NAME, validateTestMongoTarget } = require('./helpers/testMongoTarget');
const { createTestRunOwnership } = require('./helpers/testRunOwnership');
const { withTestRunBookingScope } = require('./helpers/scopedBookingExpiration');

const TEST_MONGO_URI = process.env.PHASE_2_1_MONGO_URI;
const TEST_CONNECT_TIMEOUT_MS = 10_000;
const TEST_SERVER_SELECTION_TIMEOUT_MS = 15_000;
const TEST_CONNECT_OPTIONS = Object.freeze({
  serverSelectionTimeoutMS: TEST_SERVER_SELECTION_TIMEOUT_MS,
  connectTimeoutMS: TEST_CONNECT_TIMEOUT_MS,
});
const TEST_RUN = `phase44-exp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const trackedIds = new Map();
const ownership = createTestRunOwnership({
  runId: TEST_RUN,
  trackedIds,
  mongoose,
});
const { createOwned, trackRelated, idsFor, ownsId, releaseOwned, clearOwnership } = ownership;
let setupError = null;

const validateTestTarget = ({ requireConnected = false } = {}) => {
  validateTestMongoTarget({
    uri: TEST_MONGO_URI,
    nodeEnv: process.env.NODE_ENV,
    nodeTlsRejectUnauthorized: process.env.NODE_TLS_REJECT_UNAUTHORIZED,
    nodeOptions: process.env.NODE_OPTIONS,
    connectOptions: TEST_CONNECT_OPTIONS,
    requireConnected,
    connectedDbName: mongoose.connection.db?.databaseName,
  });
};

const mustUseSafeTestDatabase = () => validateTestTarget({ requireConnected: true });
const collectExactIds = async (Model, filter, evidence) => {
  if (!filter) return [];
  const projection = ['_id', ...(evidence?.references || []).map(({ field }) => field), ...(evidence?.runKeyFields || [])];
  const documents = await Model.find(filter).select(projection.join(' ')).lean();
  trackRelated(Model, documents, evidence);
  return documents.map((document) => document._id);
};
const deleteExactIds = async (Model, ids) => {
  const requestedIds = [...new Map(ids.map((id) => [String(id), id])).values()];
  const unownedIds = requestedIds.filter((id) => !ownsId(Model, id));
  if (unownedIds.length) throw new Error('Refusing test cleanup for ids not owned by this test run');
  const uniqueIds = requestedIds;
  if (!uniqueIds.length) return;
  mustUseSafeTestDatabase();
  const deletion = await Model.deleteMany({ _id: { $in: uniqueIds } });
  if (deletion?.acknowledged === false) throw new Error('Cleanup delete was not acknowledged; ownership retained for retry');
  releaseOwned(Model, uniqueIds);
};
const cleanup = async () => {
  mustUseSafeTestDatabase();
  const bookingIds = idsFor(Booking);
  const hotelIds = idsFor(Hotel);
  const roomTypeIds = idsFor(RoomType);
  const roomUnitIds = idsFor(RoomUnit);
  if (bookingIds.length) {
    const reconciliationIds = await collectExactIds(PaymentReconciliation, { bookingId: { $in: bookingIds } }, {
      references: [{ field: 'bookingId', Model: Booking }],
    });
    await deleteExactIds(PaymentReconciliation, reconciliationIds);
  }
  const inventoryRefs = [
    ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
    ...(hotelIds.length ? [{ hotelId: { $in: hotelIds } }] : []),
    ...(roomTypeIds.length ? [{ roomTypeId: { $in: roomTypeIds } }] : []),
    ...(roomUnitIds.length ? [{ roomUnitId: { $in: roomUnitIds } }] : []),
  ];
  if (inventoryRefs.length) {
    const inventoryIds = await collectExactIds(RoomUnitBookingDay, { $or: inventoryRefs }, {
      references: [
        { field: 'bookingId', Model: Booking }, { field: 'hotelId', Model: Hotel },
        { field: 'roomTypeId', Model: RoomType }, { field: 'roomUnitId', Model: RoomUnit },
      ],
    });
    await deleteExactIds(RoomUnitBookingDay, inventoryIds);
  }
  for (const Model of [PaymentReconciliation, RoomUnitBookingDay, Booking, RoomUnit, RoomType, Hotel, User]) {
    await deleteExactIds(Model, idsFor(Model));
  }
  clearOwnership();
};

test.before(async () => {
  try {
    validateTestTarget();
    await mongoose.connect(TEST_MONGO_URI, TEST_CONNECT_OPTIONS);
    mustUseSafeTestDatabase();
    await Promise.all([Booking, Hotel, RoomType, RoomUnit, RoomUnitBookingDay, User, PaymentReconciliation].map((Model) => Model.createIndexes()));
    await cleanup();
  } catch (err) {
    setupError = err;
  }
});

test.after(async () => {
  if (!setupError && mongoose.connection.readyState === 1) await cleanup();
  await mongoose.disconnect();
});

test.afterEach(async () => {
  if (!setupError && mongoose.connection.readyState === 1) await cleanup();
});

const dbTest = (name, fn) => test(name, async (t) => {
  if (setupError) {
    t.skip(`BLOCKED - SAFE TEST DATABASE UNAVAILABLE: ${setupError.message}`);
    return;
  }
  return fn(t);
});

test('safe isolated MongoDB test database is available', () => {
  assert.ifError(setupError);
  assert.equal(mongoose.connection.db.databaseName, TEST_DB_NAME);
});

const date = (value) => new Date(`${value}T00:00:00.000Z`);

const provider = ({ payment, items, error } = {}) => ({
  listPaymentsForOrder: async () => {
    if (error) throw error;
    return { items: items || (payment ? [payment] : []) };
  },
  getPayment: async () => {
    if (error) throw error;
    return payment;
  },
});

const expireScoped = (bookingIds, options = {}) => withTestRunBookingScope(
  { Booking, bookingIds, ownership },
  () => expirePendingBookings(options)
);

const fixture = async ({
  bookingStatus = 'pending',
  paymentStatus = 'pending',
  expiresAt = new Date(Date.now() - 60 * 1000),
  paymentProvider = 'manual_upi',
  quantity = 1,
  secondBooking = false,
} = {}) => {
  const customer = await createOwned(User, {
    name: 'P44 Exp Customer',
    email: `customer-${TEST_RUN}-${Date.now()}-${Math.random().toString(16).slice(2)}@phase44-exp.test`,
    phone: '9100000000',
    password: 'password123',
  });
  const partner = await createOwned(User, {
    name: 'P44 Exp Partner',
    email: `partner-${TEST_RUN}-${Date.now()}-${Math.random().toString(16).slice(2)}@phase44-exp.test`,
    phone: '9100000001',
    password: 'password123',
    role: 'partner',
    partnerStatus: 'approved',
  });
  const hotel = await createOwned(Hotel, {
    name: `P44 Exp Hotel ${TEST_RUN}`,
    partnerId: partner._id,
    location: 'Vrindavan',
    googleMapLink: 'https://maps.example.test',
    nearestTemple: 'Banke Bihari',
  });
  const roomType = await createOwned(RoomType, { hotelId: hotel._id, partnerId: partner._id, name: `P44 Exp Room ${TEST_RUN}`, pricePerNight: 1000, status: 'active' });
  const units = [];
  for (let i = 0; i < Math.max(quantity, 2); i += 1) {
    units.push(await createOwned(RoomUnit, { hotelId: hotel._id, roomTypeId: roomType._id, partnerId: partner._id, number: `P44E-${TEST_RUN}-${Date.now()}-${i}`, status: 'available' }));
  }
  const booking = await createOwned(Booking, {
    bookingId: `${TEST_RUN}-booking-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    bookingType: 'room_type',
    itemId: String(roomType._id),
    itemName: hotel.name,
    userId: customer._id,
    userName: customer.name,
    userEmail: customer.email,
    partnerId: partner._id,
    hotelId: hotel._id,
    roomTypeId: roomType._id,
    roomUnitIds: units.slice(0, quantity).map((u) => u._id),
    roomQuantity: quantity,
    checkIn: date('2026-10-10'),
    checkOut: date('2026-10-11'),
    totalAmount: 1000 * quantity,
    advanceAmount: 1000 * quantity,
    paymentOption: 'full_100',
    paymentProvider,
    paymentStatus,
    bookingStatus,
    razorpayOrderId: paymentProvider === 'razorpay' ? `order_p44_exp_${Date.now()}_${Math.random().toString(16).slice(2)}` : undefined,
    paymentHoldExpiresAt: expiresAt,
  });
  for (const unit of units.slice(0, quantity)) {
    await createOwned(RoomUnitBookingDay, { hotelId: hotel._id, roomTypeId: roomType._id, roomUnitId: unit._id, bookingId: booking._id, date: date('2026-10-10') });
  }
  let otherBooking;
  if (secondBooking) {
    otherBooking = await createOwned(Booking, {
      bookingId: `${TEST_RUN}-other-booking-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      bookingType: 'room_type',
      itemId: String(roomType._id),
      itemName: hotel.name,
      userId: customer._id,
      partnerId: partner._id,
      hotelId: hotel._id,
      roomTypeId: roomType._id,
      roomUnitIds: [units[1]._id],
      roomQuantity: 1,
      checkIn: date('2026-10-11'),
      checkOut: date('2026-10-12'),
      totalAmount: 1000,
      advanceAmount: 1000,
      paymentProvider: 'manual_upi',
      paymentStatus: 'pending',
      bookingStatus: 'pending',
      paymentHoldExpiresAt: expiresAt,
    });
    await createOwned(RoomUnitBookingDay, { hotelId: hotel._id, roomTypeId: roomType._id, roomUnitId: units[1]._id, bookingId: otherBooking._id, date: date('2026-10-11') });
  }
  return { booking, otherBooking, units };
};

dbTest('stale pending booking expires', async () => {
  const { booking } = await fixture();
  const result = await expireScoped([booking._id]);
  assert.equal(result.expired, 1);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'expired');
});

dbTest('expiration releases inventory', async () => {
  const { booking } = await fixture();
  await expireScoped([booking._id]);
  assert.equal(await RoomUnitBookingDay.countDocuments({ bookingId: booking._id }), 0);
});

dbTest('expiration releases inventory exactly once', async () => {
  const { booking } = await fixture();
  await expireScoped([booking._id]);
  const second = await expireScoped([booking._id]);
  assert.equal(second.expired, 0);
  assert.equal(await RoomUnitBookingDay.countDocuments({ bookingId: booking._id }), 0);
});

dbTest('repeated expiration is safe', async () => {
  const { booking } = await fixture();
  await expireScoped([booking._id]);
  await expireScoped([booking._id]);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'expired');
});

dbTest('concurrent expiration attempts are safe', async () => {
  const { booking } = await fixture();
  const [a, b] = await withTestRunBookingScope(
    { Booking, bookingIds: [booking._id], ownership },
    () => Promise.all([expirePendingBookings(), expirePendingBookings()])
  );
  assert.equal(a.expired + b.expired, 1);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'expired');
});

dbTest('confirmed booking never expires', async () => {
  const { booking } = await fixture({ bookingStatus: 'confirmed', paymentStatus: 'paid' });
  const result = await expireScoped([booking._id]);
  assert.equal(result.expired, 0);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'confirmed');
});

dbTest('paid booking never expires', async () => {
  const { booking } = await fixture({ paymentStatus: 'paid' });
  const result = await expireScoped([booking._id]);
  assert.equal(result.expired, 0);
  assert.equal((await Booking.findById(booking._id)).paymentStatus, 'paid');
});

dbTest('cancelled booking never expires', async () => {
  const { booking } = await fixture({ bookingStatus: 'cancelled' });
  const result = await expireScoped([booking._id]);
  assert.equal(result.expired, 0);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'cancelled');
});

dbTest('future hold does not expire', async () => {
  const { booking } = await fixture({ expiresAt: new Date(Date.now() + 60 * 60 * 1000) });
  const result = await expireScoped([booking._id]);
  assert.equal(result.expired, 0);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'pending');
});

dbTest('payment_failed booking does not expire', async () => {
  const { booking } = await fixture({ bookingStatus: 'payment_failed', paymentStatus: 'failed' });
  const result = await expireScoped([booking._id]);
  assert.equal(result.expired, 0);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'payment_failed');
});

dbTest('Razorpay captured payment is not blindly expired', async () => {
  const { booking } = await fixture({ paymentProvider: 'razorpay' });
  const result = await withTestRunBookingScope(
    { Booking, bookingIds: [booking._id], ownership },
    () => processBookingExpirationJob({}, {
      provider: provider({ payment: { id: 'pay_p44_exp_captured', order_id: booking.razorpayOrderId, amount: 100000, currency: 'INR', status: 'captured' } }),
    })
  );
  assert.equal(result.expired, 0);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'pending');
  assert.equal(await PaymentReconciliation.countDocuments({ bookingId: booking._id, reconciliationStatus: 'reconciliation_required' }), 1);
});

dbTest('Razorpay failed payment can safely expire', async () => {
  const { booking } = await fixture({ paymentProvider: 'razorpay' });
  const result = await withTestRunBookingScope(
    { Booking, bookingIds: [booking._id], ownership },
    () => processBookingExpirationJob({}, {
      provider: provider({ payment: { id: 'pay_p44_exp_failed', order_id: booking.razorpayOrderId, amount: 100000, currency: 'INR', status: 'failed' } }),
    })
  );
  assert.equal(result.expired, 1);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'expired');
});

dbTest('provider unknown state does not cause destructive expiration', async () => {
  const { booking } = await fixture({ paymentProvider: 'razorpay' });
  const err = new Error('provider timeout');
  err.code = 'ETIMEDOUT';
  const result = await withTestRunBookingScope(
    { Booking, bookingIds: [booking._id], ownership },
    () => processBookingExpirationJob({}, { provider: provider({ error: err }) })
  );
  assert.equal(result.expired, 0);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'pending');
});

dbTest('expiration preserves other booking inventory', async () => {
  const { booking, otherBooking } = await fixture({ secondBooking: true });
  const result = await expireScoped([booking._id], { limit: 1 });
  assert.equal(result.expired, 1);
  assert.equal((await Booking.findById(booking._id)).bookingStatus, 'expired');
  assert.equal((await Booking.findById(otherBooking._id)).bookingStatus, 'pending');
  assert.equal(await RoomUnitBookingDay.countDocuments({ bookingId: booking._id }), 0);
  assert.equal(await RoomUnitBookingDay.countDocuments({ bookingId: otherBooking._id }), 1);
});

dbTest('quantity=2 inventory is released correctly', async () => {
  const { booking } = await fixture({ quantity: 2 });
  await expireScoped([booking._id]);
  assert.equal(await RoomUnitBookingDay.countDocuments({ bookingId: booking._id }), 0);
});
