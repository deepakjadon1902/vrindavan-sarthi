'use strict';

// Read-only Phase 2 residue inventory. This file imports only the MongoDB
// driver; it does not load application startup code or Mongoose models.
// Its only database operations are collection.find() and countDocuments().

const { MongoClient } = require('mongodb');

const URI_ENV = 'PHASE_2_1_MONGO_URI';
const EXPECTED_HOST = 'cluster0.jtpto1v.mongodb.net';
const EXPECTED_DATABASE = 'VrindavanSarthi';
const TEST_RUN_ID = 'phase21-1795000958271-64539136e6d398';
const TEST_RUN_TIMESTAMP_MS = 1795000958271;
const MAX_DOCUMENTS_PER_COLLECTION = 1000;

// These are the default Mongoose collection names for the model names shown.
// The corresponding source models use mongoose.model(name, schema) without an
// explicit schema collection override. WebhookEvent is included as a
// supplemental collection because the Phase 2 suite creates a run-specific
// webhook event and the request asks for exact event-id inspection.
const COLLECTIONS = Object.freeze([
  { model: 'RatePlan', name: 'rateplans', fields: ['_id', 'createdAt', 'hotelId', 'roomTypeId', 'code', 'isDefault'] },
  { model: 'NotificationDelivery', name: 'notificationdeliveries', fields: ['_id', 'createdAt', 'bookingId', 'orderId', 'modificationId', 'recipientUserId', 'partnerId', 'hotelId', 'eventType', 'channel', 'template', 'notificationKey'] },
  { model: 'PartnerNotification', name: 'partnernotifications', fields: ['_id', 'createdAt', 'bookingId', 'hotelId', 'recipientUserId', 'partnerId', 'recipientRole', 'eventType', 'eventKey'] },
  { model: 'RoomUnitBookingDay', name: 'roomunitbookingdays', fields: ['_id', 'createdAt', 'bookingId', 'hotelId', 'roomTypeId', 'roomUnitId', 'date'] },
  { model: 'Booking', name: 'bookings', fields: ['_id', 'createdAt', 'bookingId', 'userId', 'hotelId', 'roomTypeId', 'roomUnitId', 'roomUnitIds', 'bookingStatus', 'propertyType', 'checkIn', 'checkOut'] },
  { model: 'User', name: 'users', fields: ['_id', 'createdAt', 'name', 'email', 'role'] },
  { model: 'Hotel', name: 'hotels', fields: ['_id', 'createdAt', 'name', 'partnerId', 'propertyType', 'bookingMode'] },
  { model: 'RoomType', name: 'roomtypes', fields: ['_id', 'createdAt', 'name', 'hotelId', 'partnerId'] },
  { model: 'RoomUnit', name: 'roomunits', fields: ['_id', 'createdAt', 'number', 'roomId', 'hotelId', 'roomTypeId'] },
  { model: 'WebhookEvent', name: 'webhookevents', fields: ['_id', 'createdAt', 'eventId', 'bookingId', 'provider', 'status', 'eventType'] },
]);

const RUN_WEBHOOK_EVENT_IDS = Object.freeze([
  `${TEST_RUN_ID}-duplicate-webhook`,
]);

const normalizeOptionName = (name) => String(name).replace(/[^a-z0-9]/gi, '').toLowerCase();
const isTruthy = (value) => [true, 1, '1', 'true', 'yes', 'on'].includes(
  typeof value === 'string' ? value.trim().toLowerCase() : value
);
const isExplicitlyFalse = (value) => [false, 0, '0', 'false', 'no', 'off'].includes(
  typeof value === 'string' ? value.trim().toLowerCase() : value
);
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const asStringId = (value) => value == null ? null : String(value);
const hasAny = (set, value) => value != null && set.has(asStringId(value));
const toIso = (value) => value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : null;

const TLS_BYPASS_OPTIONS = new Set([
  'tlsinsecure',
  'sslinsecure',
  'tlsallowinvalidcertificates',
  'sslallowinvalidcertificates',
  'tlsallowinvalidhostnames',
  'sslallowinvalidhostnames',
  'allowinvalidcertificate',
  'allowinvalidcertificates',
  'allowinvalidhostname',
  'allowinvalidhostnames',
  'insecureskipverify',
  'skipverify',
  'nocertverification',
  'disablecertverification',
  'skiphostnameverification',
  'disablehostnameverification',
]);

const TLS_VALIDATION_OPTIONS = new Set([
  'rejectunauthorized',
  'sslvalidate',
  'tlsvalidate',
  'validatecertificate',
  'certificatevalidation',
  'hostnamevalidation',
  'verifyhostname',
  'verifypeer',
  'verifyservercertificate',
]);

function inspectTlsOptions(options, context = 'URI options') {
  if (Array.isArray(options)) {
    for (const item of options) inspectTlsOptions(item, context);
    return;
  }
  if (!options || typeof options !== 'object') return;

  for (const [name, value] of Object.entries(options)) {
    const normalized = normalizeOptionName(name);
    if ((normalized === 'tls' || normalized === 'ssl') && !isTruthy(value)) {
      throw new Error(`Refusing unsafe ${context}: TLS is disabled`);
    }
    if (TLS_BYPASS_OPTIONS.has(normalized) && !isExplicitlyFalse(value)) {
      throw new Error(`Refusing unsafe ${context}: TLS validation bypass is enabled`);
    }
    if (TLS_VALIDATION_OPTIONS.has(normalized) && !isTruthy(value)) {
      throw new Error(`Refusing unsafe ${context}: certificate or hostname validation is disabled`);
    }
    if (normalized === 'checkserveridentity') {
      throw new Error(`Refusing unsafe ${context}: custom hostname validation is not permitted`);
    }
    inspectTlsOptions(value, context);
  }
}

function validateConnectionTarget(uri) {
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    throw new Error('Refusing inventory connection while NODE_ENV is production');
  }
  if (typeof uri !== 'string' || uri.length === 0) {
    throw new Error(`${URI_ENV} is required`);
  }
  if (typeof process.env.NODE_TLS_REJECT_UNAUTHORIZED !== 'undefined' &&
      String(process.env.NODE_TLS_REJECT_UNAUTHORIZED) !== '1') {
    throw new Error('Refusing inventory connection with process-wide TLS validation disabled');
  }
  if (/(?:^|\s)--tls-reject-unauthorized(?:=|\s+)0(?:\s|$)/i.test(String(process.env.NODE_OPTIONS || ''))) {
    throw new Error('Refusing inventory connection with process-wide TLS validation disabled');
  }

  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error(`${URI_ENV} is not a valid MongoDB URI`);
  }

  if (parsed.protocol !== 'mongodb+srv:' ||
      parsed.hostname.toLowerCase() !== EXPECTED_HOST ||
      parsed.port || parsed.hash) {
    throw new Error('Refusing inventory connection: unexpected MongoDB SRV target');
  }

  let databaseName;
  try {
    if (!parsed.pathname.startsWith('/') || parsed.pathname.slice(1).includes('/')) {
      throw new Error('Invalid database path');
    }
    databaseName = decodeURIComponent(parsed.pathname.slice(1));
  } catch {
    throw new Error('Refusing inventory connection: invalid database path');
  }
  if (databaseName !== EXPECTED_DATABASE) {
    throw new Error('Refusing inventory connection: unexpected database name');
  }

  for (const [name, value] of parsed.searchParams.entries()) {
    const normalized = normalizeOptionName(name);
    if (['dbname', 'database', 'host', 'hostname', 'hosts', 'srvservicename'].includes(normalized)) {
      throw new Error('Refusing inventory connection: URI host/database override is not permitted');
    }
    if ((normalized === 'tls' || normalized === 'ssl') && !isTruthy(value)) {
      throw new Error('Refusing inventory connection: TLS is disabled in URI options');
    }
    if (TLS_BYPASS_OPTIONS.has(normalized) && !isExplicitlyFalse(value)) {
      throw new Error('Refusing inventory connection: TLS validation bypass is enabled in URI options');
    }
    if (TLS_VALIDATION_OPTIONS.has(normalized) && !isTruthy(value)) {
      throw new Error('Refusing inventory connection: certificate or hostname validation is disabled');
    }
    if (normalized === 'checkserveridentity') {
      throw new Error('Refusing inventory connection: custom hostname validation is not permitted');
    }
    if (normalized === 'options') {
      let nestedOptions;
      try {
        nestedOptions = JSON.parse(value);
      } catch {
        throw new Error('Refusing inventory connection: nested URI options are malformed');
      }
      inspectTlsOptions(nestedOptions);
    }
  }

  return parsed;
}

function projectionFor(fields) {
  return Object.fromEntries(fields.map((field) => [field, 1]));
}

function candidateRecord({ collection, model, document, category, attribution, why, references = {} }) {
  return {
    collection,
    model,
    _id: asStringId(document._id),
    createdAt: toIso(document.createdAt),
    relevantReferences: references,
    why,
    category,
    attribution,
  };
}

function hasRunMarker(value, runPattern) {
  return typeof value === 'string' && runPattern.test(value);
}

async function runInventory() {
  const uri = process.env[URI_ENV];
  validateConnectionTarget(uri);

  const runTime = new Date(TEST_RUN_TIMESTAMP_MS);
  const runPattern = new RegExp(escapeRegex(TEST_RUN_ID), 'i');
  const client = new MongoClient(uri, {
    tls: true,
    tlsAllowInvalidCertificates: false,
    tlsAllowInvalidHostnames: false,
    serverSelectionTimeoutMS: 15_000,
    connectTimeoutMS: 10_000,
    retryReads: true,
  });

  try {
    await client.connect();
    const database = client.db();
    if (database.databaseName !== EXPECTED_DATABASE) {
      throw new Error('Connected database identity does not match the required test database');
    }

    // The run ID timestamp is the earliest useful reference. The upper bound
    // is the observation start, not an assertion that asynchronous work has
    // drained. This interval is a candidate scan, never proof of completeness.
    const observedThrough = new Date();
    const timeFilter = { createdAt: { $gte: runTime, $lte: observedThrough } };
    const loaded = new Map();
    const countReport = [];
    const limitReachedCollections = [];
    for (const definition of COLLECTIONS) {
      const collection = database.collection(definition.name);
      const count = await collection.countDocuments(timeFilter);
      let documents;
      if (definition.model === 'WebhookEvent') {
        // Keep the time-window count for reporting, but find the exact test
        // event independently so its createdAt can never exclude it.
        const exactEventFilter = { eventId: { $in: RUN_WEBHOOK_EVENT_IDS } };
        const exactEventCount = await collection.countDocuments(exactEventFilter);
        documents = await collection.find(exactEventFilter, {
          projection: projectionFor(definition.fields),
        }).toArray();
        loaded.set(definition.model, documents);
        countReport.push({
          collection: definition.name,
          model: definition.model,
          countInRunTimeInterval: count,
          scannedInRunTimeInterval: null,
          exactWebhookEventCount: exactEventCount,
          exactWebhookEventsFound: documents.length,
          limitReached: false,
          truncated: false,
          queryCoverage: 'interval count plus unbounded exact eventId lookup',
        });
        continue;
      }

      documents = await collection.find(timeFilter, {
        projection: projectionFor(definition.fields),
      }).sort({ createdAt: 1 }).limit(MAX_DOCUMENTS_PER_COLLECTION).toArray();
      loaded.set(definition.model, documents);
      const limitReached = documents.length >= MAX_DOCUMENTS_PER_COLLECTION;
      if (limitReached) limitReachedCollections.push(definition.name);
      countReport.push({
        collection: definition.name,
        model: definition.model,
        countInRunTimeInterval: count,
        scannedInRunTimeInterval: documents.length,
        limitReached,
        truncated: count > documents.length,
        queryCoverage: 'createdAt interval from test-run timestamp through inventory observation time; bounded candidate scan only',
      });
    }

    const users = loaded.get('User') || [];
    const hotels = loaded.get('Hotel') || [];
    const roomTypes = loaded.get('RoomType') || [];
    const roomUnits = loaded.get('RoomUnit') || [];
    const bookings = loaded.get('Booking') || [];
    const runUsers = users.filter((doc) => hasRunMarker(doc.name, runPattern) || hasRunMarker(doc.email, runPattern));
    const runHotels = hotels.filter((doc) => hasRunMarker(doc.name, runPattern));
    const runRoomTypes = roomTypes.filter((doc) => hasRunMarker(doc.name, runPattern));

    const userIds = new Set(runUsers.map((doc) => asStringId(doc._id)));
    const partnerIds = new Set(runUsers.filter((doc) => doc.role === 'partner').map((doc) => asStringId(doc._id)));
    const hotelIds = new Set(runHotels.map((doc) => asStringId(doc._id)));
    const roomTypeIds = new Set(runRoomTypes.map((doc) => asStringId(doc._id)));
    const runRoomUnits = roomUnits.filter((doc) => hasAny(hotelIds, doc.hotelId) || hasAny(roomTypeIds, doc.roomTypeId));
    const roomUnitIds = new Set(runRoomUnits.map((doc) => asStringId(doc._id)));

    const runBookings = bookings.filter((doc) =>
      hasRunMarker(doc.bookingId, runPattern) ||
      hasAny(userIds, doc.userId) ||
      hasAny(hotelIds, doc.hotelId) ||
      hasAny(roomTypeIds, doc.roomTypeId) ||
      hasAny(roomUnitIds, doc.roomUnitId) ||
      (Array.isArray(doc.roomUnitIds) && doc.roomUnitIds.some((id) => hasAny(roomUnitIds, id)))
    );
    const bookingIds = new Set(runBookings.map((doc) => asStringId(doc._id)));

    const candidates = [];
    for (const doc of runUsers) {
      candidates.push(candidateRecord({
        collection: 'users', model: 'User', document: doc,
        category: 'confirmed', attribution: 'exact_run_marker',
        why: 'Name or email contains the exact Phase 2 run identifier.',
        references: { role: doc.role || null, matchingFields: ['run marker in name/email; values intentionally omitted'] },
      }));
    }
    for (const doc of users.filter((item) => !runUsers.includes(item))) {
      candidates.push(candidateRecord({
        collection: 'users', model: 'User', document: doc,
        category: 'uncertain_time_window', attribution: 'cannot_be_reliably_attributed',
        why: 'Created in the run-to-observation interval without the run marker.',
        references: { role: doc.role || null },
      }));
    }
    for (const doc of runHotels) {
      candidates.push(candidateRecord({
        collection: 'hotels', model: 'Hotel', document: doc,
        category: 'confirmed', attribution: 'exact_run_marker',
        why: 'Hotel name contains the exact Phase 2 run identifier.',
        references: { partnerId: asStringId(doc.partnerId), propertyType: doc.propertyType || null, bookingMode: doc.bookingMode || null },
      }));
    }
    for (const doc of hotels.filter((item) => !runHotels.includes(item))) {
      candidates.push(candidateRecord({
        collection: 'hotels', model: 'Hotel', document: doc,
        category: 'uncertain_time_window', attribution: 'cannot_be_reliably_attributed',
        why: 'Created in the run-to-observation interval without the run marker.',
        references: { partnerId: asStringId(doc.partnerId), propertyType: doc.propertyType || null, bookingMode: doc.bookingMode || null },
      }));
    }
    for (const doc of runRoomTypes) {
      candidates.push(candidateRecord({
        collection: 'roomtypes', model: 'RoomType', document: doc,
        category: 'confirmed', attribution: 'exact_run_marker',
        why: 'Room type name contains the exact Phase 2 run identifier.',
        references: { hotelId: asStringId(doc.hotelId), partnerId: asStringId(doc.partnerId) },
      }));
    }
    for (const doc of roomTypes.filter((item) => !runRoomTypes.includes(item))) {
      candidates.push(candidateRecord({
        collection: 'roomtypes', model: 'RoomType', document: doc,
        category: 'uncertain_time_window', attribution: 'cannot_be_reliably_attributed',
        why: 'Created in the run-to-observation interval without the run marker.',
        references: { hotelId: asStringId(doc.hotelId), partnerId: asStringId(doc.partnerId) },
      }));
    }

    for (const definition of COLLECTIONS) {
      const docs = loaded.get(definition.model) || [];
      for (const doc of docs) {
        if (definition.model === 'User' || definition.model === 'Hotel' || definition.model === 'RoomType') continue;
        if (definition.model === 'WebhookEvent') {
          if (!RUN_WEBHOOK_EVENT_IDS.includes(doc.eventId)) continue;
          candidates.push(candidateRecord({
            collection: definition.name, model: definition.model, document: doc,
            category: 'confirmed', attribution: 'exact_webhook_event_id',
            why: 'Event id exactly matches the Phase 2 duplicate-webhook fixture key.',
            references: { eventId: doc.eventId, bookingId: asStringId(doc.bookingId), provider: doc.provider || null, status: doc.status || null, eventType: doc.eventType || null },
          }));
          continue;
        }

        if (definition.model === 'RoomUnit') {
          const linked = hasAny(hotelIds, doc.hotelId) || hasAny(roomTypeIds, doc.roomTypeId);
          candidates.push(candidateRecord({
            collection: definition.name, model: definition.model, document: doc,
            category: linked ? 'probable' : 'uncertain_time_window',
            attribution: linked ? 'exact_reference_to_surviving_run_fixture' : 'cannot_be_reliably_attributed',
            why: linked ? 'Created in the run-to-observation interval and references a run-matched hotel or room type.' : 'Created in the run-to-observation interval; no surviving run fixture reference was found.',
            references: { hotelId: asStringId(doc.hotelId), roomTypeId: asStringId(doc.roomTypeId), number: doc.number || null, roomId: doc.roomId || null },
          }));
          continue;
        }

        if (definition.model === 'Booking') {
          const runMarker = hasRunMarker(doc.bookingId, runPattern);
          const linked = hasAny(userIds, doc.userId) || hasAny(hotelIds, doc.hotelId);
          if (!runMarker && !linked) {
            candidates.push(candidateRecord({
              collection: definition.name, model: definition.model, document: doc,
              category: 'uncertain_time_window', attribution: 'cannot_be_reliably_attributed',
              why: 'Created in the run-to-observation interval but has no surviving run-specific id or fixture reference.',
              references: { userId: asStringId(doc.userId), hotelId: asStringId(doc.hotelId), roomTypeId: asStringId(doc.roomTypeId) },
            }));
          } else {
            candidates.push(candidateRecord({
              collection: definition.name, model: definition.model, document: doc,
              category: runMarker ? 'confirmed' : 'probable',
              attribution: runMarker ? 'exact_run_marker' : 'exact_reference_to_surviving_run_fixture',
              why: runMarker ? 'Booking id contains the exact Phase 2 run identifier.' : 'Booking references a run-matched user or hotel.',
              references: {
                bookingId: doc.bookingId || null,
                userId: asStringId(doc.userId), hotelId: asStringId(doc.hotelId), roomTypeId: asStringId(doc.roomTypeId),
                roomUnitId: asStringId(doc.roomUnitId), roomUnitIds: (doc.roomUnitIds || []).map(asStringId),
                bookingStatus: doc.bookingStatus || null, propertyType: doc.propertyType || null,
                checkIn: toIso(doc.checkIn), checkOut: toIso(doc.checkOut),
              },
            }));
          }
          continue;
        }

        if (definition.model === 'RatePlan') {
          const linked = hasAny(roomTypeIds, doc.roomTypeId);
          candidates.push(candidateRecord({
            collection: definition.name, model: definition.model, document: doc,
            category: linked ? 'probable' : 'uncertain_time_window',
            attribution: linked ? 'exact_reference_to_surviving_run_fixture' : 'cannot_be_reliably_attributed',
            why: linked ? 'Rate plan references a run-matched room type and was created in the run-to-observation interval.' : 'Created in the run-to-observation interval; no surviving run-matched room type reference was found.',
            references: { hotelId: asStringId(doc.hotelId), roomTypeId: asStringId(doc.roomTypeId), code: doc.code || null, isDefault: Boolean(doc.isDefault) },
          }));
          continue;
        }

        if (definition.model === 'RoomUnitBookingDay') {
          const linked = hasAny(bookingIds, doc.bookingId) || hasAny(hotelIds, doc.hotelId) ||
            hasAny(roomTypeIds, doc.roomTypeId) || hasAny(roomUnitIds, doc.roomUnitId);
          candidates.push(candidateRecord({
            collection: definition.name, model: definition.model, document: doc,
            category: linked ? 'probable' : 'uncertain_time_window',
            attribution: linked ? 'exact_reference_to_surviving_run_booking_or_fixture' : 'cannot_be_reliably_attributed',
            why: linked ? 'Inventory lock references a run-matched booking or fixture entity.' : 'Created in the run-to-observation interval; its fixture references did not match surviving run records.',
            references: { bookingId: asStringId(doc.bookingId), hotelId: asStringId(doc.hotelId), roomTypeId: asStringId(doc.roomTypeId), roomUnitId: asStringId(doc.roomUnitId), date: toIso(doc.date) },
          }));
          continue;
        }

        if (definition.model === 'NotificationDelivery') {
          const linked = hasAny(bookingIds, doc.bookingId) || hasAny(hotelIds, doc.hotelId) ||
            hasAny(userIds, doc.recipientUserId) || hasAny(partnerIds, doc.partnerId);
          candidates.push(candidateRecord({
            collection: definition.name, model: definition.model, document: doc,
            category: linked ? 'probable' : 'uncertain_time_window',
            attribution: linked ? 'exact_reference_to_surviving_run_booking_or_fixture' : 'cannot_be_reliably_attributed',
            why: linked ? 'Delivery references a run-matched booking, hotel, or user.' : 'Created in the run-to-observation interval; no surviving run-matched fixture reference was found.',
            references: {
              bookingId: asStringId(doc.bookingId), orderId: asStringId(doc.orderId), modificationId: asStringId(doc.modificationId),
              recipientUserId: asStringId(doc.recipientUserId), partnerId: asStringId(doc.partnerId), hotelId: asStringId(doc.hotelId),
              eventType: doc.eventType || null, channel: doc.channel || null, template: doc.template || null,
              notificationKey: doc.notificationKey || null,
            },
          }));
          continue;
        }

        if (definition.model === 'PartnerNotification') {
          const linked = hasAny(bookingIds, doc.bookingId) || hasAny(hotelIds, doc.hotelId) ||
            hasAny(userIds, doc.recipientUserId) || hasAny(partnerIds, doc.partnerId);
          candidates.push(candidateRecord({
            collection: definition.name, model: definition.model, document: doc,
            category: linked ? 'probable' : 'uncertain_time_window',
            attribution: linked ? 'exact_reference_to_surviving_run_booking_or_fixture' : 'cannot_be_reliably_attributed',
            why: linked ? 'Partner notification references a run-matched booking, hotel, or user.' : 'Created in the run-to-observation interval; no surviving run-matched fixture reference was found.',
            references: {
              bookingId: asStringId(doc.bookingId), hotelId: asStringId(doc.hotelId),
              recipientUserId: asStringId(doc.recipientUserId), partnerId: asStringId(doc.partnerId),
              recipientRole: doc.recipientRole || null, eventType: doc.eventType || null, eventKey: doc.eventKey || null,
            },
          }));
        }
      }
    }

    console.log(JSON.stringify({
      inventoryType: 'read-only Phase 2 Atlas residue inventory',
      runIdentifier: TEST_RUN_ID,
      runTimestampUtc: runTime.toISOString(),
      queryIntervalUtc: { fromInclusive: runTime.toISOString(), throughInclusive: observedThrough.toISOString() },
      overallStatus: limitReachedCollections.length ? 'INCOMPLETE' : 'BOUNDED_NOT_EXHAUSTIVE',
      exhaustive: false,
      collectionsAtDocumentLimit: limitReachedCollections,
      countsByCollection: countReport,
      candidateCount: candidates.length,
      candidateCountsByCategory: {
        confirmed: candidates.filter((item) => item.category === 'confirmed').length,
        probable: candidates.filter((item) => item.category === 'probable').length,
        uncertainTimeWindow: candidates.filter((item) => item.category === 'uncertain_time_window').length,
        cannotBeReliablyAttributed: candidates.filter((item) => item.attribution === 'cannot_be_reliably_attributed').length,
      },
      candidates,
      notes: [
        'User name/email values and all password, bank, KYC, payment, credential, payload, and notification-body fields are omitted.',
        'Confirmed records have an exact run marker or exact webhook event id; probable records match exact references to surviving run fixtures.',
        'Time-interval-only records are uncertain; records without surviving marker/reference evidence cannot be reliably attributed.',
        'The run-to-observation interval is a candidate filter, not proof that the test or asynchronous notification work had completed.',
        'Any collection that reaches the 1,000-document scan limit makes the overall inventory INCOMPLETE, even if count equals the limit.',
        'Records without createdAt, records created outside the interval, and asynchronous writes after observation may be missed; no candidate list is exhaustive.',
        'This report is for review only; it never deletes or alters candidate records.',
      ],
    }, null, 2));
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  runInventory().catch((error) => {
    // Do not print an error message that could contain a URI or credential.
    console.error(`Read-only residue inventory stopped (${error?.name || 'Error'}). No credentials or connection strings were printed.`);
    process.exitCode = 1;
  });
}
