const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const NotificationDelivery = require('../models/NotificationDelivery');
const PartnerNotification = require('../models/PartnerNotification');
const NotificationDevice = require('../models/NotificationDevice');
const User = require('../models/User');
const Hotel = require('../models/Hotel');
const Booking = require('../models/Booking');
const {
  buildNotificationKey,
  createOrGetNotificationDelivery,
  ensureBookingConfirmedAlarmNotifications,
  ensureBookingRequiresActionAlarmNotifications,
  ensureDharamshalaPropertyReviewAlarmNotifications,
} = require('../utils/notificationDelivery');
const { TEST_DB_NAME, validateTestMongoTarget } = require('./helpers/testMongoTarget');
const { createTestRunOwnership } = require('./helpers/testRunOwnership');

const TEST_MONGO_URI = process.env.PHASE_2_1_MONGO_URI;
const TEST_CONNECT_TIMEOUT_MS = 10_000;
const TEST_SERVER_SELECTION_TIMEOUT_MS = 15_000;
const TEST_CONNECT_OPTIONS = Object.freeze({
  serverSelectionTimeoutMS: TEST_SERVER_SELECTION_TIMEOUT_MS,
  connectTimeoutMS: TEST_CONNECT_TIMEOUT_MS,
});
const TEST_RUN = `P45-${Date.now()}-${Math.random().toString(16).slice(2)}`;
const TEST_DEVICE_ID = `${TEST_RUN}-device`;
const ALARM_PUSH_ATTEMPTS_PER_RECIPIENT = 6;
const trackedIds = new Map();
const trackedNotificationKeys = new Set();
const ownership = createTestRunOwnership({
  runId: TEST_RUN,
  trackedIds,
  mongoose,
});
const { createOwned, createOwnedMany, trackRelated, registerRunKey, idsFor, ownsId, releaseOwned, clearOwnership } = ownership;
registerRunKey(TEST_DEVICE_ID);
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
  const userIds = idsFor(User);
  const deliveryRefs = [
    ...(bookingIds.length ? [{ bookingId: { $in: bookingIds } }] : []),
    ...(trackedNotificationKeys.size ? [{ notificationKey: { $in: [...trackedNotificationKeys] } }] : []),
  ];
  if (deliveryRefs.length) {
    const deliveryIds = await collectExactIds(NotificationDelivery, { $or: deliveryRefs }, {
      references: [{ field: 'bookingId', Model: Booking }],
      runKeyFields: ['notificationKey'],
    });
    await deleteExactIds(NotificationDelivery, deliveryIds);
  }
  if (bookingIds.length) {
    const partnerNotificationIds = await collectExactIds(PartnerNotification, { bookingId: { $in: bookingIds } }, {
      references: [{ field: 'bookingId', Model: Booking }],
    });
    await deleteExactIds(PartnerNotification, partnerNotificationIds);
  }
  if (userIds.length) {
    const deviceIds = await collectExactIds(NotificationDevice, { userId: { $in: userIds }, deviceId: TEST_DEVICE_ID }, {
      references: [{ field: 'userId', Model: User }],
      runKeyFields: ['deviceId'],
    });
    await deleteExactIds(NotificationDevice, deviceIds);
  }
  for (const Model of [NotificationDelivery, PartnerNotification, NotificationDevice, Booking, Hotel, User]) {
    await deleteExactIds(Model, idsFor(Model));
  }
  clearOwnership();
  trackedNotificationKeys.clear();
};

test.before(async () => {
  try {
    validateTestTarget();
    await mongoose.connect(TEST_MONGO_URI, TEST_CONNECT_OPTIONS);
    mustUseSafeTestDatabase();
    await NotificationDelivery.createIndexes();
    await PartnerNotification.createIndexes();
    await NotificationDevice.createIndexes();
  } catch (err) {
    setupError = err;
  }
});

test.after(async () => {
  if (!setupError && mongoose.connection.readyState === 1) {
    await cleanup();
  }
  await mongoose.disconnect();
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

dbTest('concurrent create-or-get produces exactly one NotificationDelivery', async () => {
  const bookingId = new mongoose.Types.ObjectId();
  const key = buildNotificationKey('test', TEST_RUN, 'booking', bookingId, 'invoice');
  trackedNotificationKeys.add(key);
  registerRunKey(key);

  const results = await Promise.allSettled(Array.from({ length: 12 }, () =>
    createOrGetNotificationDelivery({
      notificationKey: key,
      eventType: 'booking.invoice',
      channel: 'email',
      template: 'booking_invoice',
      recipient: 'customer@example.test',
      bookingId,
      provider: 'fake',
    })
  ));

  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 12);
  assert.equal(await NotificationDelivery.countDocuments({ notificationKey: key }), 1);
  const ids = new Set(results.map((result) => String(result.value._id)));
  assert.equal(ids.size, 1);
});

dbTest('confirmed booking alarm routes to admin and exact property partner idempotently', async () => {
  const [admin, partnerA, partnerB, customer] = await createOwnedMany(User, [
    { name: 'Admin', email: `admin@${TEST_RUN}.test`, password: 'x', role: 'admin', phone: '1' },
    { name: 'Partner A', email: `partner-a@${TEST_RUN}.test`, password: 'x', role: 'partner', partnerStatus: 'approved', phone: '2' },
    { name: 'Partner B', email: `partner-b@${TEST_RUN}.test`, password: 'x', role: 'partner', partnerStatus: 'approved', phone: '3' },
    { name: 'Customer', email: `customer@${TEST_RUN}.test`, password: 'x', role: 'user', phone: '4' },
  ]);
  const [hotelA, hotelB] = await createOwnedMany(Hotel, [{
    name: `${TEST_RUN} Hotel A`,
    location: 'Vrindavan',
    googleMapLink: 'Vrindavan',
    nearestTemple: 'Banke Bihari',
    partnerId: partnerA._id,
    partnerName: partnerA.name,
    status: 'active',
    approvalStatus: 'approved',
  }, {
    name: `${TEST_RUN} Hotel B`,
    location: 'Mathura',
    googleMapLink: 'Mathura',
    nearestTemple: 'Krishna Janmabhoomi',
    partnerId: partnerB._id,
    partnerName: partnerB.name,
    status: 'active',
    approvalStatus: 'approved',
  }]);
  const [bookingA, bookingB] = await createOwnedMany(Booking, [{
    bookingId: `${TEST_RUN}-BOOKING-A`,
    bookingType: 'room_type',
    itemId: String(hotelA._id),
    itemName: 'Hotel A - Deluxe',
    userId: customer._id,
    userName: customer.name,
    userEmail: customer.email,
    partnerId: partnerA._id,
    hotelId: hotelA._id,
    bookingStatus: 'confirmed',
    paymentStatus: 'paid',
    totalAmount: 1200,
  }, {
    bookingId: `${TEST_RUN}-BOOKING-B`,
    bookingType: 'room_type',
    itemId: String(hotelB._id),
    itemName: 'Hotel B - Deluxe',
    userId: customer._id,
    userName: customer.name,
    userEmail: customer.email,
    partnerId: partnerB._id,
    hotelId: hotelB._id,
    bookingStatus: 'confirmed',
    paymentStatus: 'paid',
    totalAmount: 1400,
  }]);

  for (let i = 0; i < 10; i += 1) {
    await ensureBookingConfirmedAlarmNotifications(bookingA, { queueFactory: () => null });
  }
  await ensureBookingConfirmedAlarmNotifications(bookingB, { queueFactory: () => null });

  const adminIds = new Set((await User.find({ role: 'admin' }).select('_id').lean()).map((user) => String(user._id)));
  const bookingANotifications = await PartnerNotification.find({ bookingId: bookingA._id, eventType: 'BOOKING_CONFIRMED' }).lean();
  assert.equal(bookingANotifications.length, adminIds.size + 1);
  assert.equal(bookingANotifications.filter((n) => String(n.recipientUserId) === String(admin._id)).length, 1);
  assert.equal(bookingANotifications.filter((n) => String(n.recipientUserId) === String(partnerA._id)).length, 1);
  assert.equal(bookingANotifications.filter((n) => String(n.recipientUserId) === String(partnerB._id)).length, 0);
  assert.equal(bookingANotifications.filter((n) => n.recipientRole === 'admin' && adminIds.has(String(n.recipientUserId))).length, adminIds.size);
  assert.ok(bookingANotifications.every((n) => n.priority === 'critical'));
  assert.ok(bookingANotifications.every((n) => n.alarmStartedAt && n.alarmExpiresAt && n.alarmStatus === 'alarming'));

  const bookingBNotifications = await PartnerNotification.find({ bookingId: bookingB._id, eventType: 'BOOKING_CONFIRMED' }).lean();
  assert.equal(bookingBNotifications.length, adminIds.size + 1);
  assert.equal(bookingBNotifications.filter((n) => String(n.recipientUserId) === String(admin._id)).length, 1);
  assert.equal(bookingBNotifications.filter((n) => String(n.recipientUserId) === String(partnerA._id)).length, 0);
  assert.equal(bookingBNotifications.filter((n) => String(n.recipientUserId) === String(partnerB._id)).length, 1);
  assert.equal(bookingBNotifications.filter((n) => n.recipientRole === 'admin' && adminIds.has(String(n.recipientUserId))).length, adminIds.size);

  const bookingADeliveries = await NotificationDelivery.find({ bookingId: bookingA._id, eventType: 'booking.confirmed' }).lean();
  assert.equal(bookingADeliveries.length, (adminIds.size + 1) * (1 + ALARM_PUSH_ATTEMPTS_PER_RECIPIENT));
  assert.equal(bookingADeliveries.filter((delivery) => delivery.channel === 'in_app').length, adminIds.size + 1);
  assert.equal(bookingADeliveries.filter((delivery) => delivery.channel === 'web_push').length, (adminIds.size + 1) * ALARM_PUSH_ATTEMPTS_PER_RECIPIENT);
  assert.equal(await NotificationDelivery.countDocuments({ bookingId: bookingA._id, recipientUserId: partnerA._id, channel: 'in_app' }), 1);
  assert.equal(await NotificationDelivery.countDocuments({ bookingId: bookingA._id, recipientUserId: partnerA._id, channel: 'web_push' }), ALARM_PUSH_ATTEMPTS_PER_RECIPIENT);
});

dbTest('dharamshala property review request raises critical alarm for admin and exact partner', async () => {
  const [admin, partnerA, partnerB, customer] = await createOwnedMany(User, [
    { name: 'DR Admin', email: `dr-admin@${TEST_RUN}.test`, password: 'x', role: 'admin', phone: '11' },
    { name: 'DR Partner A', email: `dr-partner-a@${TEST_RUN}.test`, password: 'x', role: 'partner', partnerStatus: 'approved', phone: '12' },
    { name: 'DR Partner B', email: `dr-partner-b@${TEST_RUN}.test`, password: 'x', role: 'partner', partnerStatus: 'approved', phone: '13' },
    { name: 'DR Customer', email: `dr-customer@${TEST_RUN}.test`, password: 'x', role: 'user', phone: '14' },
  ]);
  const hotelA = await createOwned(Hotel, {
    name: `${TEST_RUN} Dharamshala A`,
    propertyType: 'dharamshala',
    location: 'Vrindavan',
    googleMapLink: 'Vrindavan',
    nearestTemple: 'Banke Bihari',
    partnerId: partnerA._id,
    partnerName: partnerA.name,
    status: 'active',
    approvalStatus: 'approved',
  });
  const booking = await createOwned(Booking, {
    bookingId: `${TEST_RUN}-DR-1`,
    bookingType: 'room_type',
    service_billing_model: 'dharamshala_booking',
    propertyType: 'dharamshala',
    paymentMode: 'pay_at_dharamshala',
    itemId: String(hotelA._id),
    itemName: `${hotelA.name} - Double Bed`,
    userId: customer._id,
    userName: customer.name,
    userEmail: customer.email,
    userPhone: customer.phone,
    partnerId: partnerA._id,
    hotelId: hotelA._id,
    checkIn: new Date('2026-09-29T00:00:00.000Z'),
    checkOut: new Date('2026-09-30T00:00:00.000Z'),
    customerFullName: 'Dharamshala Guest',
    customerMobile: '9000000000',
    customerEmail: 'guest@example.test',
    roomQuantity: 1,
    guests: 1,
    totalAdults: 1,
    bookingStatus: 'pending_property_confirmation',
    paymentStatus: 'pending',
    totalAmount: 1299,
    requestExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
  });

  for (let i = 0; i < 5; i += 1) {
    await ensureDharamshalaPropertyReviewAlarmNotifications(booking, { queueFactory: () => null });
  }

  const adminIds = new Set((await User.find({ role: 'admin' }).select('_id').lean()).map((user) => String(user._id)));
  const notifications = await PartnerNotification.find({ bookingId: booking._id, eventType: 'DHARAMSHALA_PROPERTY_REVIEW' }).lean();
  assert.equal(notifications.length, adminIds.size + 1);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(admin._id)).length, 1);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(partnerA._id)).length, 1);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(partnerB._id)).length, 0);
  assert.ok(notifications.every((n) => n.priority === 'critical' && n.alarmStatus === 'alarming'));
  assert.equal(notifications.find((n) => String(n.recipientUserId) === String(admin._id))?.metadata?.canRespond, false);
  assert.equal(notifications.find((n) => String(n.recipientUserId) === String(partnerA._id))?.metadata?.canRespond, true);

  const deliveries = await NotificationDelivery.find({ bookingId: booking._id, eventType: 'dharamshala.property_review' }).lean();
  assert.equal(deliveries.length, (adminIds.size + 1) * (1 + ALARM_PUSH_ATTEMPTS_PER_RECIPIENT));
  assert.equal(deliveries.filter((delivery) => delivery.channel === 'in_app').length, adminIds.size + 1);
  assert.equal(deliveries.filter((delivery) => delivery.channel === 'web_push').length, (adminIds.size + 1) * ALARM_PUSH_ATTEMPTS_PER_RECIPIENT);
});

dbTest('admin-owned dharamshala request raises actionable alarm only for admins', async () => {
  const [admin, partner, customer] = await createOwnedMany(User, [
    { name: 'Owner Admin', email: `owner-admin@${TEST_RUN}.test`, password: 'x', role: 'admin', phone: '31' },
    { name: 'Owner Partner', email: `owner-partner@${TEST_RUN}.test`, password: 'x', role: 'partner', partnerStatus: 'approved', phone: '32' },
    { name: 'Owner Customer', email: `owner-customer@${TEST_RUN}.test`, password: 'x', role: 'user', phone: '33' },
  ]);
  const hotel = await createOwned(Hotel, {
    name: `${TEST_RUN} Admin Dharamshala`,
    propertyType: 'dharamshala',
    location: 'Vrindavan',
    googleMapLink: 'Vrindavan',
    nearestTemple: 'Banke Bihari',
    status: 'active',
    approvalStatus: 'approved',
  });
  const booking = await createOwned(Booking, {
    bookingId: `${TEST_RUN}-ADMIN-DR-1`,
    bookingType: 'room_type',
    service_billing_model: 'dharamshala_booking',
    propertyType: 'dharamshala',
    paymentMode: 'pay_at_dharamshala',
    itemId: String(hotel._id),
    itemName: `${hotel.name} - Seva Room`,
    userId: customer._id,
    userName: customer.name,
    userEmail: customer.email,
    userPhone: customer.phone,
    hotelId: hotel._id,
    checkIn: new Date('2026-10-01T00:00:00.000Z'),
    checkOut: new Date('2026-10-02T00:00:00.000Z'),
    bookingStatus: 'pending_property_confirmation',
    paymentStatus: 'pending',
    totalAmount: 799,
    requestExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
  });

  await ensureDharamshalaPropertyReviewAlarmNotifications(booking, { queueFactory: () => null });

  const adminIds = new Set((await User.find({ role: 'admin' }).select('_id').lean()).map((user) => String(user._id)));
  const notifications = await PartnerNotification.find({ bookingId: booking._id, eventType: 'DHARAMSHALA_PROPERTY_REVIEW' }).lean();
  assert.equal(notifications.length, adminIds.size);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(admin._id)).length, 1);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(partner._id)).length, 0);
  assert.ok(notifications.every((n) => n.priority === 'critical' && n.alarmStatus === 'alarming' && n.metadata?.canRespond === true));

  const deliveries = await NotificationDelivery.find({ bookingId: booking._id, eventType: 'dharamshala.property_review' }).lean();
  assert.equal(deliveries.length, adminIds.size * (1 + ALARM_PUSH_ATTEMPTS_PER_RECIPIENT));
});

dbTest('pending booking that needs action raises critical alarm for admin and exact partner', async () => {
  const [admin, partnerA, partnerB, customer] = await createOwnedMany(User, [
    { name: 'Action Admin', email: `action-admin@${TEST_RUN}.test`, password: 'x', role: 'admin', phone: '21' },
    { name: 'Action Partner A', email: `action-partner-a@${TEST_RUN}.test`, password: 'x', role: 'partner', partnerStatus: 'approved', phone: '22' },
    { name: 'Action Partner B', email: `action-partner-b@${TEST_RUN}.test`, password: 'x', role: 'partner', partnerStatus: 'approved', phone: '23' },
    { name: 'Action Customer', email: `action-customer@${TEST_RUN}.test`, password: 'x', role: 'user', phone: '24' },
  ]);
  const hotelA = await createOwned(Hotel, {
    name: `${TEST_RUN} Action Hotel A`,
    location: 'Vrindavan',
    googleMapLink: 'Vrindavan',
    nearestTemple: 'Banke Bihari',
    partnerId: partnerA._id,
    partnerName: partnerA.name,
    status: 'active',
    approvalStatus: 'approved',
  });
  const booking = await createOwned(Booking, {
    bookingId: `${TEST_RUN}-ACTION-1`,
    bookingType: 'room_type',
    propertyType: 'hotel',
    itemId: String(hotelA._id),
    itemName: `${hotelA.name} - Deluxe Room`,
    userId: customer._id,
    userName: customer.name,
    userEmail: customer.email,
    userPhone: customer.phone,
    partnerId: partnerA._id,
    hotelId: hotelA._id,
    customerFullName: 'Pending Guest',
    customerMobile: '9000000001',
    customerEmail: 'pending@example.test',
    bookingStatus: 'pending',
    paymentStatus: 'pending',
    totalAmount: 1899,
  });

  for (let i = 0; i < 5; i += 1) {
    await ensureBookingRequiresActionAlarmNotifications(booking, { queueFactory: () => null });
  }

  const adminIds = new Set((await User.find({ role: 'admin' }).select('_id').lean()).map((user) => String(user._id)));
  const notifications = await PartnerNotification.find({ bookingId: booking._id, eventType: 'BOOKING_REQUIRES_ACTION' }).lean();
  assert.equal(notifications.length, adminIds.size + 1);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(admin._id)).length, 1);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(partnerA._id)).length, 1);
  assert.equal(notifications.filter((n) => String(n.recipientUserId) === String(partnerB._id)).length, 0);
  assert.ok(notifications.every((n) => n.priority === 'critical' && n.alarmStatus === 'alarming'));
  assert.equal(notifications.find((n) => String(n.recipientUserId) === String(admin._id))?.metadata?.canRespond, false);
  assert.equal(notifications.find((n) => String(n.recipientUserId) === String(partnerA._id))?.metadata?.canRespond, true);

  const deliveries = await NotificationDelivery.find({ bookingId: booking._id, eventType: 'booking.requires_action' }).lean();
  assert.equal(deliveries.length, (adminIds.size + 1) * (1 + ALARM_PUSH_ATTEMPTS_PER_RECIPIENT));
  assert.equal(deliveries.filter((delivery) => delivery.channel === 'in_app').length, adminIds.size + 1);
  assert.equal(deliveries.filter((delivery) => delivery.channel === 'web_push').length, (adminIds.size + 1) * ALARM_PUSH_ATTEMPTS_PER_RECIPIENT);
});

dbTest('notification devices are unique per authenticated user and device id', async () => {
  const user = await createOwned(User, {
    name: 'Device Partner',
    email: `device-partner@${TEST_RUN}.test`,
    password: 'x',
    role: 'partner',
    partnerStatus: 'approved',
    phone: '5',
  });
  const first = await NotificationDevice.findOneAndUpdate(
    { userId: user._id, deviceId: TEST_DEVICE_ID },
    { $set: { userId: user._id, role: 'partner', deviceId: TEST_DEVICE_ID, permissionStatus: 'granted' } },
    { upsert: true, new: true }
  );
  const second = await NotificationDevice.findOneAndUpdate(
    { userId: user._id, deviceId: TEST_DEVICE_ID },
    { $set: { userId: user._id, role: 'partner', deviceId: TEST_DEVICE_ID, permissionStatus: 'denied' } },
    { upsert: true, new: true }
  );
  assert.equal(String(first._id), String(second._id));
  assert.equal(await NotificationDevice.countDocuments({ userId: user._id, deviceId: TEST_DEVICE_ID }), 1);
});
