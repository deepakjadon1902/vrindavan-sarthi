const express = require('express');

const NotificationDelivery = require('../models/NotificationDelivery');
const PartnerNotification = require('../models/PartnerNotification');
const NotificationDevice = require('../models/NotificationDevice');
const { protect, authorize } = require('../middleware/auth');
const { rejectInvalidObjectId } = require('../utils/security');
const { enqueueNotificationDelivery, getBookingAlarmDurationSeconds } = require('../utils/notificationDelivery');
const { getWebPushConfig, sendWebPush, isInvalidSubscriptionError } = require('../utils/webPushProvider');
const { getFcmConfig, sendFcmAlarm, isInvalidFcmTokenError } = require('../utils/fcmProvider');

const router = express.Router();

const publicFields = '-payload.providerHeaders -payload.secret -payload.token';
const alarmPublicFields = '-__v';

const sanitizeDeviceId = (value) => String(value || '').trim().slice(0, 128);
const sanitizeText = (value, max = 240) => String(value || '').trim().slice(0, max);
const safePushErrorMessage = (err) => {
  const statusCode = Number(err?.statusCode || err?.status || 0);
  const body = sanitizeText(err?.body || err?.message || err || 'Push provider rejected this device subscription', 300);
  const suffix = statusCode ? ` (provider status ${statusCode})` : '';
  return `${body}${suffix}`.slice(0, 360);
};
const validPermission = (value) => ['default', 'granted', 'denied', 'unsupported'].includes(String(value || ''))
  ? String(value)
  : 'default';

const sanitizePushSubscription = (value) => {
  if (!value || typeof value !== 'object') return null;
  const endpoint = sanitizeText(value.endpoint, 2000);
  const p256dh = sanitizeText(value.keys?.p256dh, 500);
  const auth = sanitizeText(value.keys?.auth, 500);
  if (!endpoint || !p256dh || !auth) return null;
  return {
    endpoint,
    expirationTime: value.expirationTime || null,
    keys: { p256dh, auth },
  };
};
const sanitizeFcmToken = (value) => sanitizeText(value, 4096);

const devicePublicFields = '-pushSubscription -fcmToken';

const notificationAccessFilter = (user) => {
  if (user.role === 'admin') {
    return {
      type: 'notification',
      $or: [
        { recipientUserId: user._id },
        { audience: 'admin', recipientUserId: { $exists: false } },
      ],
    };
  }
  if (user.role === 'partner') {
    return {
      type: 'notification',
      $or: [
        { recipientUserId: user._id },
        { audience: 'partner', partnerId: user._id },
        { audience: 'all_partners' },
      ],
    };
  }
  return { type: 'notification', recipientUserId: user._id };
};

router.param('id', (req, res, next, value) => {
  if (rejectInvalidObjectId(res, value, 'notification delivery id')) return;
  next();
});

router.get('/', protect, authorize('admin', 'partner'), async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const limit = Math.max(1, Math.min(200, Number(req.query?.limit || 100)));
    const notifications = await PartnerNotification.find(notificationAccessFilter(req.user))
      .select(alarmPublicFields)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json({
      success: true,
      data: notifications,
      config: { bookingAlarmDurationSeconds: getBookingAlarmDurationSeconds() },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Notifications could not be loaded' });
  }
});

router.get('/push-config', protect, authorize('admin', 'partner'), async (req, res) => {
  const config = getWebPushConfig();
  res.json({
    success: true,
    data: {
      configured: config.configured,
      publicKey: config.publicKey || '',
      requiresSecureContext: true,
    },
  });
});

router.post('/devices', protect, authorize('admin', 'partner'), async (req, res) => {
  try {
    const deviceId = sanitizeDeviceId(req.body?.deviceId);
    if (!deviceId) return res.status(400).json({ success: false, message: 'deviceId is required' });
    const permissionStatus = validPermission(req.body?.permissionStatus);
    const hasPushSubscription = Object.prototype.hasOwnProperty.call(req.body || {}, 'pushSubscription');
    const pushSubscription = sanitizePushSubscription(req.body?.pushSubscription);
    const fcmToken = sanitizeFcmToken(req.body?.fcmToken);
    const appPlatform = String(req.body?.appPlatform || '') === 'android_native' ? 'android_native' : 'web';
    const update = {
      userId: req.user._id,
      role: req.user.role,
      partnerId: req.user.role === 'partner' ? req.user._id : undefined,
      deviceId,
      platform: sanitizeText(req.body?.platform),
      browser: sanitizeText(req.body?.browser),
      userAgent: sanitizeText(req.body?.userAgent, 500),
      permissionStatus,
      alarmEnabled: typeof req.body?.alarmEnabled === 'undefined' ? true : Boolean(req.body.alarmEnabled),
      appPlatform,
      lastSeenAt: new Date(),
      revokedAt: null,
    };
    if (fcmToken) {
      update.fcmToken = fcmToken;
      update.notificationEnabled = permissionStatus === 'granted';
      update.pushSubscriptionError = '';
    }
    if (hasPushSubscription && !fcmToken) {
      update.pushSubscription = pushSubscription;
      update.notificationEnabled = permissionStatus === 'granted' && Boolean(pushSubscription);
      update.pushSubscriptionRevokedAt = null;
      update.pushSubscriptionError = '';
    } else if (permissionStatus !== 'granted') {
      update.notificationEnabled = false;
    }
    const device = await NotificationDevice.findOneAndUpdate(
      { userId: req.user._id, deviceId },
      { $set: update, $setOnInsert: { registeredAt: new Date() } },
      { new: true, upsert: true }
    ).select(devicePublicFields).lean();
    console.log('[device_registered]', JSON.stringify({
      userId: req.user._id,
      role: req.user.role,
      deviceId,
      timestamp: new Date().toISOString(),
    }));
    res.status(201).json({ success: true, data: device });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Device could not be registered' });
  }
});

router.get('/devices', protect, authorize('admin', 'partner'), async (req, res) => {
  try {
    const devices = await NotificationDevice.find({ userId: req.user._id, revokedAt: null })
      .select(devicePublicFields)
      .sort({ lastSeenAt: -1 })
      .limit(50)
      .lean();
    res.json({ success: true, data: devices });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Devices could not be loaded' });
  }
});

router.delete('/devices/:deviceId', protect, authorize('admin', 'partner'), async (req, res) => {
  try {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = await NotificationDevice.findOneAndUpdate(
      { userId: req.user._id, deviceId, revokedAt: null },
      { $set: { revokedAt: new Date(), alarmEnabled: false, notificationEnabled: false } },
      { new: true }
    ).select(devicePublicFields).lean();
    if (!device) return res.status(404).json({ success: false, message: 'Device not found' });
    console.log('[device_revoked]', JSON.stringify({
      userId: req.user._id,
      role: req.user.role,
      deviceId,
      timestamp: new Date().toISOString(),
    }));
    res.json({ success: true, data: device });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Device could not be revoked' });
  }
});

router.post('/devices/:deviceId/test-push', protect, authorize('admin', 'partner'), async (req, res) => {
  try {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const device = await NotificationDevice.findOne({
      userId: req.user._id,
      deviceId,
      revokedAt: null,
      notificationEnabled: true,
      permissionStatus: 'granted',
      $or: [
        { 'pushSubscription.endpoint': { $exists: true, $ne: '' } },
        { fcmToken: { $exists: true, $ne: '' } },
      ],
    });
    if (!device) {
      return res.status(404).json({ success: false, message: 'No active push token or subscription found for this device' });
    }

    const payload = {
      version: 1,
      notificationId: `test-${Date.now()}`,
      type: 'BOOKING_PUSH_TEST',
      priority: 'critical',
      title: 'Vrindavan Sarthi booking alerts enabled',
      body: 'This is a test notification for this device notification center.',
      deepLink: req.user.role === 'partner' ? '/partner/bookings' : '/admin/bookings',
    };
    let result;
    if (device.fcmToken) {
      if (!getFcmConfig().configured) {
        return res.status(503).json({ success: false, message: 'FCM is not configured on this server for Android app notifications' });
      }
      result = await sendFcmAlarm(device.fcmToken, {
        ...payload,
        ttl: Math.max(30, getBookingAlarmDurationSeconds()),
      });
    } else {
      const config = getWebPushConfig();
      if (!config.configured) {
        return res.status(503).json({ success: false, message: 'Web Push is not configured on this server' });
      }
      result = await sendWebPush(device.pushSubscription, payload, {
        ttl: Math.max(30, getBookingAlarmDurationSeconds()),
        urgency: 'high',
      });
    }

    await NotificationDevice.updateOne(
      { _id: device._id },
      { $set: { lastPushSuccessAt: new Date(), pushSubscriptionError: '' } }
    );
    res.json({ success: true, data: { providerMessageId: result.providerMessageId } });
  } catch (err) {
    const deviceId = sanitizeDeviceId(req.params.deviceId);
    const message = safePushErrorMessage(err);
    const update = {
      lastPushFailureAt: new Date(),
      pushSubscriptionError: message,
    };
    if (isInvalidSubscriptionError(err)) {
      update.notificationEnabled = false;
      update.pushSubscription = null;
      update.pushSubscriptionRevokedAt = new Date();
    } else if (isInvalidFcmTokenError(err)) {
      update.notificationEnabled = false;
      update.fcmToken = '';
    }
    await NotificationDevice.updateOne(
      { userId: req.user._id, deviceId },
      { $set: update, $inc: { failureCount: 1 } }
    ).catch(() => undefined);
    res.status(502).json({ success: false, message: `Test push failed: ${message}` });
  }
});

router.post('/:id/acknowledge', protect, authorize('admin', 'partner'), async (req, res) => {
  try {
    const filter = { _id: req.params.id, ...notificationAccessFilter(req.user) };
    const now = new Date();
    const deviceId = sanitizeDeviceId(req.body?.deviceId);
    const notification = await PartnerNotification.findOneAndUpdate(
      filter,
      {
        $set: {
          alarmStatus: 'acknowledged',
          acknowledgedAt: now,
          readAt: now,
          acknowledgedBy: req.user._id,
          acknowledgedDeviceId: deviceId || undefined,
        },
      },
      { new: true }
    ).lean();
    if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' });
    console.log('[alarm_acknowledged]', JSON.stringify({
      notificationId: notification._id,
      bookingId: notification.bookingId,
      recipientUserId: req.user._id,
      recipientRole: req.user.role,
      eventType: notification.eventType,
      timestamp: now.toISOString(),
    }));
    res.json({ success: true, data: notification });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Notification could not be acknowledged' });
  }
});

router.get('/reconciliation', protect, authorize('admin'), async (req, res) => {
  try {
    const status = String(req.query?.status || '').trim();
    const filter = status ? { status } : {};
    const deliveries = await NotificationDelivery.find(filter)
      .select(publicFields)
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json({ success: true, data: deliveries });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Notification deliveries could not be loaded' });
  }
});

router.get('/:id', protect, authorize('admin'), async (req, res) => {
  try {
    const delivery = await NotificationDelivery.findById(req.params.id).select(publicFields).lean();
    if (!delivery) return res.status(404).json({ success: false, message: 'Notification delivery not found' });
    res.json({ success: true, data: delivery });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Notification delivery could not be loaded' });
  }
});

router.post('/:id/retry', protect, authorize('admin'), async (req, res) => {
  try {
    const delivery = await NotificationDelivery.findById(req.params.id);
    if (!delivery) return res.status(404).json({ success: false, message: 'Notification delivery not found' });
    if (delivery.status === 'sent') {
      return res.status(409).json({ success: false, message: 'Notification already sent' });
    }

    delivery.status = 'queued';
    delivery.nextAttemptAt = new Date();
    delivery.processingStartedAt = undefined;
    delivery.failedAt = undefined;
    delivery.lastError = undefined;
    delivery.lastErrorAt = undefined;
    await delivery.save();

    const enqueueResult = await enqueueNotificationDelivery(delivery);
    res.json({ success: true, data: delivery, enqueue: enqueueResult });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Notification retry could not be queued' });
  }
});

module.exports = router;
