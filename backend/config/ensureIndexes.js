const Hotel = require('../models/Hotel');
const RoomType = require('../models/RoomType');
const RoomUnit = require('../models/RoomUnit');
const RoomUnitBookingDay = require('../models/RoomUnitBookingDay');
const Booking = require('../models/Booking');
const Cab = require('../models/Cab');
const Tour = require('../models/Tour');
const Order = require('../models/Order');
const Product = require('../models/Product');
const WebhookEvent = require('../models/WebhookEvent');
const RefundOperation = require('../models/RefundOperation');
const PaymentReconciliation = require('../models/PaymentReconciliation');
const NotificationDelivery = require('../models/NotificationDelivery');
const RatePlan = require('../models/RatePlan');
const RateCalendar = require('../models/RateCalendar');
const ChannelMapping = require('../models/ChannelMapping');
const ChannelSyncOperation = require('../models/ChannelSyncOperation');
const ChannelInboundEvent = require('../models/ChannelInboundEvent');
const ExternalReservation = require('../models/ExternalReservation');
const ChannelConnection = require('../models/ChannelConnection');
const ChannelReconciliation = require('../models/ChannelReconciliation');
const AuditLog = require('../models/AuditLog');
const EmailOtp = require('../models/EmailOtp');
const User = require('../models/User');
const OAuthTransaction = require('../models/OAuthTransaction');
const CareerJob = require('../models/CareerJob');
const CareerApplication = require('../models/CareerApplication');
const mongoose = require('mongoose');

const ensureIndexesOnce = (() => {
  let started = false;

  return async function ensureIndexes() {
    if (started) return;
    if (mongoose.connection.readyState !== 1) return;
    started = true;

    const models = [Hotel, RoomType, RoomUnit, RoomUnitBookingDay, Booking, Cab, Tour, Order, Product, WebhookEvent, RefundOperation, PaymentReconciliation, NotificationDelivery, RatePlan, RateCalendar, ChannelMapping, ChannelSyncOperation, ChannelInboundEvent, ExternalReservation, ChannelConnection, ChannelReconciliation, AuditLog, EmailOtp, CareerJob, CareerApplication];

    for (const Model of models) {
      try {
        // Creates any missing indexes declared in schemas.
        await Model.createIndexes();
      } catch (err) {
        const msg = String(err?.message || err || '');
        // If an index already exists with the same name/options, don't spam logs.
        if (msg.toLowerCase().includes('existing index has the same name')) continue;
        console.error(`Index ensure failed for ${Model.modelName}:`, msg);
      }
    }

    try {
      // Create only the new Google subject index here; avoid syncing unrelated
      // User indexes as part of the OAuth V2 rollout.
      await User.collection.createIndex(
        { googleId: 1 },
        { unique: true, sparse: true, name: 'google_subject_unique' }
      );
    } catch {
      console.error('Index ensure failed for User.googleId');
    }

    try {
      await OAuthTransaction.createIndexes();
    } catch {
      console.error('Index ensure failed for OAuthTransaction');
    }
  };
})();

module.exports = { ensureIndexesOnce };
