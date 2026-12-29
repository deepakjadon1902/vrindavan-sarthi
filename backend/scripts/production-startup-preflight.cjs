'use strict';

const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { createRequire } = require('node:module');
const { createHash } = require('node:crypto');
const { runInNewContext } = require('node:vm');

const backend = join(__dirname, '..');
const maxTimeMS = 15000;
const binary = { locale: 'simple' };
const indexOptions = ['unique', 'sparse', 'hidden', 'partialFilterExpression', 'expireAfterSeconds', 'collation'];
const listedIndexFields = new Set(['name', 'key', 'v', 'ns', 'background', 'buildUUID', 'spec', 'ready', ...indexOptions]);
const oauthIndexContract = [
  { key: { stateHash: 1 }, unique: true },
  { key: { transactionExpiresAt: 1 } },
  { key: { status: 1 } },
  { key: { handoffCodeHash: 1 }, unique: true, sparse: true },
  { key: { client: 1, clientTransactionId: 1 }, unique: true, partialFilterExpression: { clientTransactionId: { $type: 'string' } } },
  { key: { cleanupAt: 1 }, expireAfterSeconds: 0 },
  { key: { status: 1, processingLeaseUntil: 1 } },
];
const readSource = path => readFileSync(join(backend, path), 'utf8');
const check = (status, details = {}) => ({ status, ...details });

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

const equal = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
const sameKeys = (left, right) => equal(Object.entries(left || {}), Object.entries(right || {}));
const simpleCollation = value => value?.locale === 'simple' ? undefined : value;
const nameFor = key => Object.entries(key).flat().join('_');

function indexDifferences(expected, actual) {
  const differences = [];
  if (!sameKeys(expected.key, actual.key)) differences.push('orderedKeys');
  for (const field of indexOptions) {
    const defaultValue = ['unique', 'sparse', 'hidden'].includes(field) ? false : undefined;
    const wanted = expected[field] ?? defaultValue;
    const found = actual[field] ?? defaultValue;
    if (!equal(field === 'collation' ? simpleCollation(wanted) : wanted,
               field === 'collation' ? simpleCollation(found) : found)) differences.push(field);
  }
  if (actual.buildUUID || actual.spec || actual.ready === false) differences.push('indexNotReady');
  if (Object.keys(actual).some(field => !listedIndexFields.has(field))) differences.push('otherIndexOptions');
  return differences;
}

function loadInventory() {
  // Only create Schema objects. The facade captures model declarations without registering or initializing models.
  const mongoose = require('mongoose');
  const policy = require('../utils/accountDeletionPolicy');
  const files = readdirSync(join(backend, 'models')).filter(name => name.endsWith('.js')).sort();
  const models = new Map();
  const hash = createHash('sha256');
  const auditedSource = path => {
    const source = readSource(path);
    hash.update(path + '\0' + source.replace(/\r\n/g, '\n') + '\0');
    return source;
  };
  for (const file of files) {
    const modelExports = { exports: {} };
    const facade = {
      Schema: mongoose.Schema,
      model(name, schema, collection) {
        if (models.has(name)) throw new Error('Duplicate model declaration.');
        const options = schema.options;
        if (options.capped || options.timeseries || options.collectionOptions || options.collation ||
            options.autoIndex === false || options.autoCreate === false) {
          throw new Error('Collection creation options need review.');
        }
        const indexes = schema.indexes().map(([key, definition]) => {
          if (Object.values(key).some(direction => direction !== 1 && direction !== -1) ||
              Object.keys(definition).some(option => !['name', 'background', ...indexOptions].includes(option))) {
            throw new Error('Unsupported index declaration.');
          }
          const { background, ...spec } = definition;
          return { ...spec, name: spec.name ?? nameFor(key), key };
        });
        if (new Set(indexes.map(index => index.name)).size !== indexes.length) {
          throw new Error('Conflicting schema index names.');
        }
        models.set(name, {
          name: collection || options.collection || mongoose.pluralize()(name),
          indexes,
          // In this API bootstrap the ledger is loaded from request/job code.
          apiStartup: name !== 'FinancialLedgerEntry',
        });
        return {};
      },
    };
    runInNewContext(auditedSource('models/' + file), {
      module: modelExports,
      Buffer,
      require(id) {
        if (id === 'mongoose') return facade;
        if (id === 'bcryptjs') return {};
        if (id === '../utils/accountDeletionPolicy') return policy;
        throw new Error('Model dependency needs review.');
      },
    }, { filename: file, timeout: 1000 });
  }
  auditedSource('utils/accountDeletionPolicy.js');

  // Read bootstrap code as text. Executing these modules could connect, seed, or call createIndexes.
  const ensure = auditedSource('config/ensureIndexes.js');
  const batch = ensure.match(/const models = \[([^\]]+)\]/)?.[1]?.split(',').map(name => name.trim());
  const explicit = ensure.match(/User\.collection\.createIndex\(\s*({[^{}]+}),\s*({[^{}]+})\s*\)/);
  if (!batch?.length || batch.some(name => !models.has(name)) || !explicit ||
      !/await Model\.createIndexes\(\)/.test(ensure) ||
      !/await OAuthTransaction\.createIndexes\(\)/.test(ensure)) {
    throw new Error('Bootstrap index source needs review.');
  }
  const googleIndex = {
    key: runInNewContext('(' + explicit[1] + ')', {}, { timeout: 1000 }),
    ...runInNewContext('(' + explicit[2] + ')', {}, { timeout: 1000 }),
  };
  const declaredGoogleIndex = models.get('User')?.indexes.find(index => index.name === 'google_subject_unique');
  if (!declaredGoogleIndex || googleIndex.name !== 'google_subject_unique' ||
      !equal(googleIndex.key, { googleId: 1 }) || googleIndex.unique !== true || googleIndex.sparse !== true ||
      indexDifferences(googleIndex, declaredGoogleIndex).length) {
    throw new Error('Google subject index requirements need review.');
  }
  const startupCollections = new Set([...batch, 'OAuthTransaction'].map(name => models.get(name).name));
  const toursSource = auditedSource('config/seedTours.js');
  const tourNames = [...toursSource.matchAll(/^\s*name:\s*'([^']+)',/gm)].map(match => match[1]);
  if (new Set(tourNames).size !== 5 || tourNames.length !== 5 ||
      !/Tour\.exists\(\{ name: item\.name, partnerSubmitted: false \}\)/.test(toursSource)) {
    throw new Error('Default tour seed source needs review.');
  }

  for (const path of ['server.js', 'worker.js', 'config/db.js', 'config/seedAdmin.js',
    'config/productionConfig.js', 'middleware/oauthV2IndexReadiness.js', 'routes/settings.routes.js']) {
    auditedSource(path);
  }
  const declarations = [...models.values()].sort((left, right) => left.name.localeCompare(right.name));
  if (new Set(declarations.map(item => item.name)).size !== declarations.length) {
    throw new Error('Shared collection declarations need review.');
  }
  const oauthDeclarations = models.get('OAuthTransaction')?.indexes;
  if (oauthDeclarations?.length !== oauthIndexContract.length ||
      oauthIndexContract.some(expected => !oauthDeclarations.some(spec => !indexDifferences(expected, spec).length))) {
    throw new Error('OAuth index declarations need review.');
  }
  return {
    declarations, startupCollections, googleIndex, tourNames, oauthDeclarations,
    schemaSourceSha256: hash.digest('hex'),
  };
}

const atlasHost = value => typeof value === 'string' &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}mongodb\.net$/i.test(value);
const applicationDatabase = value => typeof value === 'string' &&
  /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,62}$/.test(value) && !/^(admin|config|local)$/i.test(value);

function validateTarget(input) {
  return input?.authorized === true && input.readOnlyAccountConfirmed === true && input.cluster === 'Cluster0' &&
    atlasHost(input.atlasHost) && atlasHost(input.renderHost) &&
    input.atlasHost.toLowerCase() === input.renderHost.toLowerCase() &&
    applicationDatabase(input.atlasDatabase) && input.renderDatabase === input.atlasDatabase;
}

function hasReadOnlyRole(result, database) {
  const info = result?.authInfo;
  return info?.authenticatedUsers?.length === 1 &&
    info.authenticatedUserRoles?.length === 1 &&
    info.authenticatedUserRoles[0]?.role === 'read' &&
    info.authenticatedUserRoles[0].db === database;
}

function compareDeclaredCollection(declaration, actual, indexes, inventory) {
  const { name } = declaration;
  const scope = { collection: name, apiStartup: declaration.apiStartup };
  const required = [
    { name: '_id_', key: { _id: 1 } },
    ...declaration.indexes,
  ];
  if (!actual) return check('FAIL', { ...scope, missingCollection: true, missingIndexes: required.map(spec => spec.name) });
  if (actual.type !== 'collection') return check('FAIL', { ...scope, collectionTypeMismatch: true });
  if (!indexes) return check('BLOCKED', { ...scope, reason: 'Index metadata could not be read.' });

  // The current declarations create ordinary collections with binary collation and no server validator.
  const options = actual.options || {};
  const collectionOptionDrift = Object.keys(options).filter(key =>
    !(key === 'collation' && !simpleCollation(options[key])) &&
    !(key === 'capped' && options[key] === false) &&
    !(key === 'validator' && Object.keys(options[key] || {}).length === 0));
  const missingIndexes = [];
  const indexConflicts = [];
  for (const spec of required) {
    const sameName = indexes.find(existing => existing.name === spec.name);
    if (!sameName) {
      const equivalent = indexes.some(existing => !indexDifferences(spec, existing).length);
      if (equivalent) indexConflicts.push({ index: spec.name, differences: ['name'] });
      else missingIndexes.push(spec.name);
      continue;
    }
    // MongoDB enforces _id uniqueness intrinsically and may omit the unique attribute.
    const normalized = spec.name === '_id_' ? { ...sameName, unique: false } : sameName;
    const differences = indexDifferences(spec, normalized);
    if (differences.length) indexConflicts.push({ index: spec.name, differences });
  }
  const extraIndexes = indexes.filter(index => !required.some(spec => spec.name === index.name));
  return check(collectionOptionDrift.length || missingIndexes.length || indexConflicts.length ? 'FAIL' : 'PASS', {
    ...scope,
    indexSource: inventory.startupCollections.has(name) ? 'mongooseAndEnsureIndexes' :
      name === 'users' ? 'mongooseAndExplicitGoogleSubjectIndex' : 'mongoose',
    declaredIndexes: required.length,
    existingIndexes: indexes.length,
    missingIndexes,
    indexConflicts,
    // Never return unknown field names, filter literals, or index metadata from Atlas.
    unexpectedCollectionOptions: collectionOptionDrift.length,
    extraIndexes: extraIndexes.length,
    extraUniqueIndexes: extraIndexes.filter(index => index.unique === true).length,
    extraTtlIndexes: extraIndexes.filter(index => Object.hasOwn(index, 'expireAfterSeconds')).length,
  });
}

function verifyOAuthIndexes(collections, indexesByCollection, inventory) {
  const rules = [
    ['users', inventory.googleIndex],
    ...inventory.oauthDeclarations.map(spec => ['oauthtransactions', spec]),
  ];
  const items = rules.map(([collection, spec]) => {
    const indexes = indexesByCollection.get(collection);
    const details = { collection, expectedName: spec.name, expectedKey: spec.key };
    for (const option of indexOptions) if (Object.hasOwn(spec, option)) details[option] = spec[option];
    if (!collections.has(collection)) return check('FAIL', { ...details, differences: ['missingCollection'] });
    if (collections.get(collection).type !== 'collection') return check('FAIL', { ...details, differences: ['collectionType'] });
    if (!indexes) return check('BLOCKED', details);
    const actual = indexes.find(index => index.name === spec.name);
    const differences = actual ? indexDifferences(spec, actual) : ['missingExpectedName'];
    return check(differences.length ? 'FAIL' : 'PASS', { ...details, differences });
  });
  return check(combine(items), { items });
}

const combine = items => items.some(item => item.status === 'FAIL') ? 'FAIL' :
  items.some(item => item.status === 'BLOCKED') ? 'BLOCKED' : 'PASS';
const pending = reason => check('BLOCKED', { reason });
const safeFailure = reason => error => pending(
  Number.isSafeInteger(error?.code) ? reason + ' MongoDB error code ' + error.code + '.' : reason
);

async function metadataChecks(db, inventory, report) {
  const collections = await db.listCollections({}, { maxTimeMS, nameOnly: false }).toArray();
  const byName = new Map(collections.map(item => [item.name, item]));
  const indexes = new Map();
  let extraCollections = 0;
  let extraIndexes = 0;
  let extraUniqueIndexes = 0;
  let extraTtlIndexes = 0;
  let extraViews = 0;
  let unreadExtras = 0;
  let systemCollections = 0;
  const declaredNames = new Set(inventory.declarations.map(item => item.name));
  for (const item of collections) {
    if (item.name.startsWith('system.')) {
      systemCollections++;
      continue;
    }
    const declared = declaredNames.has(item.name);
    if (!declared) {
      extraCollections++;
      if (item.type === 'view') extraViews++;
    }
    // Views have no indexes of their own.
    if (item.type === 'view') continue;
    try {
      const listed = await db.collection(item.name).listIndexes({ maxTimeMS }).toArray();
      indexes.set(item.name, listed);
      if (!declared) {
        extraIndexes += listed.length;
        extraUniqueIndexes += listed.filter(index => index.unique === true).length;
        extraTtlIndexes += listed.filter(index => Object.hasOwn(index, 'expireAfterSeconds')).length;
      }
    } catch {
      if (!declared) unreadExtras++;
    }
  }
  const items = inventory.declarations.map(spec => compareDeclaredCollection(spec, byName.get(spec.name), indexes.get(spec.name), inventory));
  report.checks.metadata = check(combine([...items, check(unreadExtras ? 'BLOCKED' : 'PASS')]), {
    items, extraCollections, extraViews, extraIndexes, extraUniqueIndexes, extraTtlIndexes, unreadExtras, systemCollections,
    existingTtlIndexes: [...indexes.values()].flat().filter(index => Object.hasOwn(index, 'expireAfterSeconds')).length,
  });
  report.checks.oauthIndexes = verifyOAuthIndexes(byName, indexes, inventory);
  return byName;
}

const validSubject = {
  $cond: [
    { $eq: [{ $type: '$googleId' }, 'string'] },
    { $ne: [{ $trim: { input: '$googleId' } }, ''] },
    false,
  ],
};
const duplicateGroup = { $and: ['$_id.valid', { $gt: ['$records', 1] }] };
const isCount = value => Number.isSafeInteger(value) && value >= 0;

async function googleDuplicates(users) {
  const [counts] = await users.aggregate([
    { $match: { googleId: { $exists: true } } },
    { $group: {
      _id: { valid: validSubject, subject: { $cond: [validSubject, '$googleId', null] } },
      records: { $sum: 1 },
    } },
    { $group: {
      _id: null,
      duplicateSubjectGroups: { $sum: { $cond: [duplicateGroup, 1, 0] } },
      recordsInDuplicateGroups: { $sum: { $cond: [duplicateGroup, '$records', 0] } },
      excessDuplicateRecords: { $sum: { $cond: [duplicateGroup, { $subtract: ['$records', 1] }, 0] } },
      malformedPresentFields: { $sum: { $cond: ['$_id.valid', 0, '$records'] } },
    } },
    { $project: { _id: 0 } },
  ], { collation: binary, maxTimeMS, allowDiskUse: false }).toArray();
  const summary = {
    duplicateSubjectGroups: counts?.duplicateSubjectGroups ?? 0,
    recordsInDuplicateGroups: counts?.recordsInDuplicateGroups ?? 0,
    excessDuplicateRecords: counts?.excessDuplicateRecords ?? 0,
    malformedPresentFields: counts?.malformedPresentFields ?? 0,
  };
  if (counts && Object.keys(summary).some(key => !isCount(counts[key]))) {
    return pending('Unexpected Google subject count result.');
  }
  return check(summary.duplicateSubjectGroups || summary.malformedPresentFields ? 'FAIL' : 'PASS', summary);
}

async function tourChecks(collection, names) {
  const rows = await collection.aggregate([
    { $match: { name: { $in: names }, partnerSubmitted: false } },
    { $group: {
      _id: '$name',
      matches: { $sum: 1 },
      activeApproved: { $sum: { $cond: [{ $and: [
        { $eq: ['$status', 'active'] }, { $eq: ['$approvalStatus', 'approved'] },
      ] }, 1, 0] } },
    } },
  ], { collation: binary, maxTimeMS, allowDiskUse: false }).toArray();
  if (rows.some(row => !names.includes(row._id) || !isCount(row.matches) || !isCount(row.activeApproved))) {
    return pending('Unexpected default tour count result.');
  }
  const items = names.map(name => {
    const row = rows.find(item => item._id === name);
    const matches = row?.matches ?? 0;
    return { name, matches, activeApproved: row?.activeApproved ?? 0, couldSeed: matches === 0 };
  });
  return check(items.some(item => item.matches !== 1) ? 'FAIL' : 'PASS', { items });
}

function adminSeedCheck(attestation, adminPresent = null) {
  const details = { adminPresent };
  for (const field of ['seedAdminEnabled', 'adminEmailPresent', 'adminPasswordPresent',
    'adminLegacyEmailPresent', 'adminForcePassword', 'adminMigrateAnyAdmin']) {
    details[field] = typeof attestation[field] === 'boolean' ? attestation[field] : null;
  }
  const credentialsMissing = details.adminEmailPresent === false || details.adminPasswordPresent === false;
  return check(details.seedAdminEnabled === false ? 'PASS' : details.seedAdminEnabled === true ? 'FAIL' : 'BLOCKED', {
    ...details,
    mayWrite: details.seedAdminEnabled === false || credentialsMissing ? false :
      details.seedAdminEnabled === true && details.adminEmailPresent && details.adminPasswordPresent ? true : null,
  });
}

function renderCheck(attestation) {
  const fields = ['sourceAndApiStartVerified', 'noDatabaseChangingPredeploy', 'workerAndCronExcluded', 'readinessHealthCheckVerified'];
  const evidence = Object.fromEntries(fields.map(field => [field,
    typeof attestation[field] === 'boolean' ? attestation[field] : null]));
  return check(combine(Object.values(evidence).map(value =>
    check(value === true ? 'PASS' : value === false ? 'FAIL' : 'BLOCKED'))), evidence);
}

function startupEffects(checks) {
  const collections = checks.metadata.items || [];
  const startupCollections = collections.filter(item => item.apiStartup);
  const requestCollections = collections.filter(item => !item.apiStartup);
  const tours = checks.tours.items || [];
  const safe = (possible, complete) => possible ? 'POSSIBLE' :
    complete && checks.renderStartup.status === 'PASS' ? 'NO_TRIGGER_FOUND' : 'UNVERIFIED';
  const metadataComplete = Array.isArray(checks.metadata.items) && !checks.metadata.unreadExtras &&
    collections.every(item => item.status !== 'BLOCKED' && !item.collectionTypeMismatch);
  const settingsEmpty = checks.settings.documentsObserved === 0;
  const potentialAdminWrite = checks.adminSeed.mayWrite === true;
  const externalEffects = checks.renderStartup.workerAndCronExcluded === false ||
    checks.renderStartup.noDatabaseChangingPredeploy === false;
  return {
    createCollections: safe(startupCollections.some(item => item.missingCollection), metadataComplete),
    createIndexes: safe(startupCollections.some(item => item.missingIndexes?.length), metadataComplete),
    indexDefinitionConflicts: safe(startupCollections.some(item => item.indexConflicts?.length), metadataComplete),
    deferredCollectionOrIndexEffects: safe(requestCollections.some(item =>
      item.missingCollection || item.missingIndexes?.length || item.indexConflicts?.length), metadataComplete),
    insertRecords: safe(tours.some(item => item.couldSeed) || settingsEmpty || potentialAdminWrite,
      checks.tours.status === 'PASS' && checks.settings.status === 'PASS' && checks.adminSeed.mayWrite === false),
    modifyExistingRecords: safe(potentialAdminWrite, checks.adminSeed.mayWrite === false),
    ttlCleanupIndependentOfRestart: checks.metadata.existingTtlIndexes ?? null,
    workerOrCustomHookEffects: externalEffects ? 'POSSIBLE' :
      checks.renderStartup.status === 'PASS' ? 'OUTSIDE_CONFIRMED_API_ROLLOUT' : 'UNVERIFIED',
  };
}

function createReport(inventory) {
  const names = ['target', 'account', 'metadata', 'oauthIndexes', 'googleDuplicates', 'tours', 'settings', 'adminSeed', 'renderStartup'];
  return {
    liveConnectionAttempted: false,
    localInventory: {
      collections: inventory.declarations.length,
      apiStartupCollections: inventory.declarations.filter(item => item.apiStartup).length,
      schemaIndexes: inventory.declarations.reduce((total, item) => total + item.indexes.length, 0),
      ensureIndexesBatchAndOAuthCollections: inventory.startupCollections.size,
      explicitGoogleIndex: inventory.googleIndex.name,
      defaultTours: inventory.tourNames,
      schemaSourceSha256: inventory.schemaSourceSha256,
    },
    checks: Object.fromEntries(names.map(name => [name, pending('Requires a verified target or owner evidence.')])),
  };
}

async function inspect(db, inventory, report) {
  const { checks } = report;
  const collections = await metadataChecks(db, inventory, report).catch(error => {
    checks.metadata = safeFailure('Collection metadata could not be read.')(error);
  });
  if (!collections) return;
  const regular = name => collections.get(name)?.type === 'collection';
  if (regular('users')) {
    checks.googleDuplicates = await googleDuplicates(db.collection('users')).catch(safeFailure('Google subject counts unavailable.'));
    try {
      const count = await db.collection('users').countDocuments({ role: 'admin' }, { limit: 1, maxTimeMS });
      if (!isCount(count)) throw new Error('Unexpected admin count.');
      checks.adminSeed.adminPresent = count > 0;
    } catch {
      checks.adminSeed.adminPresenceReadBlocked = true;
      if (checks.adminSeed.status === 'PASS') checks.adminSeed.status = 'BLOCKED';
    }
  }
  if (regular('tours')) {
    checks.tours = await tourChecks(db.collection('tours'), inventory.tourNames).catch(safeFailure('Default tour counts unavailable.'));
  } else if (!collections.has('tours')) {
    checks.tours = check('FAIL', { items: inventory.tourNames.map(name => ({ name, matches: 0, couldSeed: true })) });
  }
  if (regular('settings') || !collections.has('settings')) {
    try {
      const documentsObserved = regular('settings') ?
        await db.collection('settings').countDocuments({}, { limit: 2, maxTimeMS, hint: '_id_' }) : 0;
      if (!isCount(documentsObserved)) throw new Error('Unexpected Settings count.');
      checks.settings = check(documentsObserved === 1 ? 'PASS' : 'FAIL', {
        documentsObserved, cappedAtTwo: true, settingsGetCouldInsert: documentsObserved === 0,
      });
    } catch (error) {
      checks.settings = safeFailure('Settings singleton count unavailable.')(error);
    }
  }
}

async function runLive(input, inventory, report, openClient) {
  if (!validateTarget(input) || typeof input.username !== 'string' || !input.username.trim() ||
      typeof input.password !== 'string' || !input.password) {
    report.checks.target = pending('Explicit authorization, matching Atlas and Render host/database values, and a confirmed read-only account are required.');
    return;
  }
  const evidence = input.render || {};
  report.checks.target = check('PASS', { cluster: 'Cluster0', database: input.atlasDatabase });
  report.checks.adminSeed = adminSeedCheck(evidence);
  report.checks.renderStartup = renderCheck(evidence);
  let client;
  try {
    report.liveConnectionAttempted = true;
    client = openClient(input);
    await client.connect();
    const db = client.db(input.atlasDatabase);
    const status = await db.command({ connectionStatus: 1 }, { maxTimeMS });
    if (!hasReadOnlyRole(status, input.atlasDatabase)) {
      report.checks.account = check('FAIL', { reason: 'Use one dedicated account with exactly the read role on the confirmed database.' });
      return;
    }
    report.checks.account = check('PASS');
    await inspect(db, inventory, report);
  } catch (error) {
    report.checks.account = safeFailure('Atlas connection or role verification could not complete.')(error);
  } finally {
    if (client) await client.close().catch(() => undefined);
  }
}

function atlasClient(input) {
  // Resolve the existing driver without loading the application or creating Mongoose connections.
  const { MongoClient } = createRequire(require.resolve('mongoose/package.json'))('mongodb');
  return new MongoClient('mongodb+srv://' + input.atlasHost.toLowerCase() + '/' + input.atlasDatabase + '?authSource=admin', {
    auth: { username: input.username, password: input.password },
    tls: true,
    appName: 'VRS Startup Preflight',
    readPreference: 'primary',
    retryReads: false,
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
    socketTimeoutMS: maxTimeMS + 5000,
    mongodbLogComponentSeverities: {
      default: 'off', command: 'off', topology: 'off', serverSelection: 'off', connection: 'off', client: 'off',
    },
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && !['--offline', '--live'].includes(args[0]))) {
    throw new Error('Expected --offline or --live.');
  }
  const inventory = loadInventory();
  const report = createReport(inventory);
  if (args[0] === '--live') {
    if (process.stdin.isTTY) {
      report.checks.target = pending('Use the PowerShell launcher instructions to supply confirmed inputs.');
    } else {
      const input = JSON.parse(readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
      try {
        await runLive(input, inventory, report, atlasClient);
      } finally {
        if (input && typeof input === 'object') {
          delete input.username;
          delete input.password;
        }
      }
    }
  } else {
    report.checks.target = pending('Offline mode. Confirm the production identity and obtain authorization before a live read.');
  }
  report.startupEffects = startupEffects(report.checks);
  report.status = combine(Object.values(report.checks));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = { PASS: 0, FAIL: 1, BLOCKED: 2 }[report.status];
}

if (require.main === module) {
  main().catch(() => {
    // Exceptions can carry connection details. Public output stays fixed and redacted.
    console.log(JSON.stringify({ status: 'BLOCKED', reason: 'Preflight input or schema inventory could not be verified.' }));
    process.exitCode = 2;
  });
}

module.exports = { loadInventory, createReport, runLive, startupEffects, combine };
