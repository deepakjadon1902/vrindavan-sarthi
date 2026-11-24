'use strict';

const { isTrustedTestRunOwnership } = require('./testRunOwnership');

const withTestRunBookingScope = async ({ Booking, bookingIds, ownership }, work) => {
  if (!Booking || !Array.isArray(bookingIds) || bookingIds.length === 0 ||
      !isTrustedTestRunOwnership(ownership) || typeof work !== 'function') {
    throw new TypeError('A Booking model, non-empty booking ids, ownership tracker, and scoped work callback are required');
  }

  const idsByString = new Map();
  for (const id of bookingIds) {
    const idString = id && typeof id.toHexString === 'function'
      ? id.toHexString()
      : typeof id === 'string' ? id : '';
    if (!idString || !ownership.ownsId(Booking, id)) {
      throw new Error('Refusing to scope expiration to a booking not owned by this test run');
    }
    idsByString.set(idString, id);
  }

  const ids = [...idsByString.values()];
  const exactIdScope = { _id: { $in: ids } };
  const intersect = (filter) => ({ $and: [filter && typeof filter === 'object' ? filter : {}, exactIdScope] });
  const originalFind = Booking.find;
  const originalFindOneAndUpdate = Booking.findOneAndUpdate;
  const scopedFind = function scopedBookingFind(filter, ...args) {
    return originalFind.call(this, intersect(filter), ...args);
  };
  const scopedFindOneAndUpdate = function scopedBookingFindOneAndUpdate(filter, ...args) {
    return originalFindOneAndUpdate.call(this, intersect(filter), ...args);
  };

  try {
    Booking.find = scopedFind;
    Booking.findOneAndUpdate = scopedFindOneAndUpdate;
    return await work();
  } finally {
    if (Booking.findOneAndUpdate === scopedFindOneAndUpdate) {
      Booking.findOneAndUpdate = originalFindOneAndUpdate;
    }
    if (Booking.find === scopedFind) Booking.find = originalFind;
  }
};

module.exports = { withTestRunBookingScope };
