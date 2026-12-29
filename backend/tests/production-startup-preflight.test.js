'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  loadInventory, createReport, runLive, startupEffects, combine,
} = require('../scripts/production-startup-preflight.cjs');

const inventory = loadInventory();
const verifiedRender = {
  sourceAndApiStartVerified: true,
  noDatabaseChangingPredeploy: true,
  workerAndCronExcluded: true,
  readinessHealthCheckVerified: true,
  seedAdminEnabled: false,
};
const target = {
  authorized: true,
  readOnlyAccountConfirmed: true,
  cluster: 'Cluster0',
  atlasHost: 'cluster0.fixture.mongodb.net',
  renderHost: 'cluster0.fixture.mongodb.net',
  atlasDatabase: 'test',
  renderDatabase: 'test',
  username: 'test-readonly-account',
  password: 'test-password-only',
  render: verifiedRender,
};

function makeFixture() {
  const metadata = new Map(inventory.declarations.map(({ name, indexes }) => [
    name, { name, type: 'collection', options: {}, indexes: [{ name: '_id_', key: { _id: 1 } }, ...structuredClone(indexes)] },
  ]));
  const fixture = {
    metadata,
    roles: [{ role: 'read', db: 'test' }],
    duplicates: [],
    tours: inventory.tourNames.map(name => ({ _id: name, matches: 1, activeApproved: 1 })),
    settings: 1,
    queries: [],
    closed: false,
  };
  const db = {
    async command(command) {
      fixture.queries.push('connectionStatus');
      assert.deepEqual(command, { connectionStatus: 1 });
      return { authInfo: { authenticatedUsers: [{ user: target.username }], authenticatedUserRoles: fixture.roles } };
    },
    listCollections() {
      fixture.queries.push('listCollections');
      return { toArray: async () => [...metadata.values()] };
    },
    collection(name) {
      assert.ok(metadata.has(name), 'queries may only inspect existing collections');
      return {
        listIndexes() {
          fixture.queries.push('listIndexes');
          return { toArray: async () => {
            if (metadata.get(name).indexError) throw metadata.get(name).indexError;
            return metadata.get(name).indexes;
          } };
        },
        aggregate(pipeline, options) {
          fixture.queries.push('aggregate:' + name);
          assert.ok(pipeline.every(stage => !stage.$out && !stage.$merge));
          assert.equal(options.allowDiskUse, false);
          assert.ok(options.maxTimeMS > 0);
          assert.deepEqual(options.collation, { locale: 'simple' });
          if (name === 'users') {
            assert.deepEqual(pipeline.at(-1), { $project: { _id: 0 } });
            assert.equal(pipeline.at(-2).$group._id, null);
            return { toArray: async () => fixture.duplicates };
          }
          assert.equal(name, 'tours');
          assert.equal(pipeline[0].$match.partnerSubmitted, false);
          assert.deepEqual(pipeline[0].$match.name.$in, inventory.tourNames);
          return { toArray: async () => fixture.tours };
        },
        async countDocuments(filter, options) {
          fixture.queries.push('count:' + name);
          if (name === 'users') {
            assert.deepEqual(filter, { role: 'admin' });
            assert.equal(options.limit, 1);
            return 1;
          }
          assert.equal(name, 'settings');
          assert.equal(options.limit, 2);
          return fixture.settings;
        },
      };
    },
  };
  fixture.client = {
    connect: async () => { fixture.queries.push('connect'); },
    db(name) { assert.equal(name, 'test'); return db; },
    close: async () => { fixture.closed = true; },
  };
  return fixture;
}

async function inspectFixture(fixture, input = target) {
  const report = createReport(inventory);
  await runLive(input, inventory, report, () => fixture.client);
  return { ...report, status: combine(Object.values(report.checks)), effects: startupEffects(report.checks) };
}

test('reads all 39 schemas and bootstrap requirements without initializing any Mongoose models', () => {
  const mongoose = require('mongoose');
  const before = mongoose.modelNames();
  const current = loadInventory();
  assert.deepEqual(mongoose.modelNames(), before);
  assert.equal(mongoose.connection.readyState, 0);
  assert.equal(current.declarations.length, 39);
  assert.equal(current.declarations.reduce((sum, collection) => sum + collection.indexes.length, 0), 327);
  assert.equal(current.startupCollections.size, 26);
  assert.deepEqual(JSON.parse(JSON.stringify(current.googleIndex)), {
    name: 'google_subject_unique', key: { googleId: 1 }, unique: true, sparse: true,
  });
  assert.deepEqual(current.tourNames, [
    'Govardhan Darshan',
    'Mathura - Vrindavan Darshan',
    'Gokul - Mahavan Tour',
    'Barsana - Nandgaon Tour',
    'Braj 84 Kos Yatra',
  ]);
});

test('blocks before opening a client when authorization, target or read-only attestation is missing', async () => {
  for (const changes of [
    { authorized: false }, { readOnlyAccountConfirmed: false }, { renderDatabase: 'other-db' },
    { atlasHost: 'mongodb+srv://username:password@cluster0.fixture.mongodb.net/test' },
    { renderHost: 'cluster0.other.mongodb.net' }, { renderDatabase: 'admin', atlasDatabase: 'admin' },
  ]) {
    const report = createReport(inventory);
    await runLive({ ...target, ...changes }, inventory, report, () => assert.fail('client must remain unopened'));
    assert.equal(report.liveConnectionAttempted, false);
    assert.equal(report.checks.target.status, 'BLOCKED');
  }
});

test('rejects write access before querying any collection', async () => {
  const fixture = makeFixture();
  fixture.roles.push({ role: 'readWrite', db: 'test' });
  const report = await inspectFixture(fixture);
  assert.equal(report.status, 'FAIL');
  assert.equal(report.checks.account.status, 'FAIL');
  assert.deepEqual(fixture.queries, ['connect', 'connectionStatus']);
  assert.equal(fixture.closed, true);
});

test('passes a complete matching database with an API-only startup and disabled admin seed', async () => {
  const fixture = makeFixture();
  const report = await inspectFixture(fixture);
  assert.equal(report.status, 'PASS');
  assert.equal(report.checks.metadata.items.length, 39);
  assert.equal(report.checks.oauthIndexes.items.length, 8);
  assert.equal(report.checks.settings.documentsObserved, 1);
  assert.equal(report.effects.createCollections, 'NO_TRIGGER_FOUND');
  assert.equal(report.effects.createIndexes, 'NO_TRIGGER_FOUND');
  assert.equal(report.effects.indexDefinitionConflicts, 'NO_TRIGGER_FOUND');
  assert.equal(report.effects.insertRecords, 'NO_TRIGGER_FOUND');
  assert.equal(report.effects.modifyExistingRecords, 'NO_TRIGGER_FOUND');
  assert.ok(report.effects.ttlCleanupIndependentOfRestart > 0);
  const serialized = JSON.stringify(report);
  assert.ok(!serialized.includes(target.password) && !serialized.includes(target.username));
  assert.ok(!serialized.includes(target.atlasHost));
  assert.equal(fixture.closed, true);
});

test('detects uniqueness, sparse, ordered key, exact filter and TTL drift without returning raw metadata', async () => {
  const fixture = makeFixture();
  const googleIndex = fixture.metadata.get('users').indexes.find(index => index.name === 'google_subject_unique');
  googleIndex.unique = false;
  googleIndex.sparse = false;
  const oauthIndexes = fixture.metadata.get('oauthtransactions').indexes;
  const client = oauthIndexes.find(index => index.name === 'client_1_clientTransactionId_1');
  client.key = { clientTransactionId: 1, client: 1 };
  client.partialFilterExpression.privateReviewNote = 'sensitive-filter-decoy';
  oauthIndexes.find(index => index.name === 'cleanupAt_1').expireAfterSeconds = 4;
  const report = await inspectFixture(fixture);
  assert.equal(report.status, 'FAIL');
  const items = report.checks.oauthIndexes.items;
  assert.deepEqual(items.find(item => item.expectedName === 'google_subject_unique').differences, ['unique', 'sparse']);
  assert.deepEqual(items.find(item => item.expectedName === client.name).differences, ['orderedKeys', 'partialFilterExpression']);
  assert.deepEqual(items.find(item => item.expectedName === 'cleanupAt_1').differences, ['expireAfterSeconds']);
  assert.equal(report.effects.indexDefinitionConflicts, 'POSSIBLE');
  assert.equal(report.effects.createIndexes, 'NO_TRIGGER_FOUND');
  assert.ok(!JSON.stringify(report).includes('sensitive-filter-decoy'));
});

test('reports missing collections, orphaned seed tours and empty Settings as possible startup writes', async () => {
  const fixture = makeFixture();
  fixture.metadata.delete('careerjobs');
  fixture.settings = 0;
  fixture.tours.pop();
  const report = await inspectFixture(fixture);
  assert.equal(report.status, 'FAIL');
  assert.equal(report.checks.tours.items.at(-1).couldSeed, true);
  assert.equal(report.checks.settings.settingsGetCouldInsert, true);
  assert.equal(report.effects.createCollections, 'POSSIBLE');
  assert.equal(report.effects.createIndexes, 'POSSIBLE');
  assert.equal(report.effects.insertRecords, 'POSSIBLE');
});

test('distinguishes lazy financial-ledger schema drift from API boot mutations', async () => {
  const fixture = makeFixture();
  fixture.metadata.delete('financialledgerentries');
  const report = await inspectFixture(fixture);
  assert.equal(report.localInventory.apiStartupCollections, 38);
  assert.equal(report.status, 'FAIL');
  assert.equal(report.effects.createCollections, 'NO_TRIGGER_FOUND');
  assert.equal(report.effects.createIndexes, 'NO_TRIGGER_FOUND');
  assert.equal(report.effects.deferredCollectionOrIndexEffects, 'POSSIBLE');
});

test('reports only aggregate Google identity counts and flags duplicate tour and Settings records', async () => {
  const fixture = makeFixture();
  fixture.duplicates = [{
    duplicateSubjectGroups: 1, recordsInDuplicateGroups: 3, excessDuplicateRecords: 2, malformedPresentFields: 1,
    _id: 'redaction-decoy',
  }];
  fixture.tours[0].matches = 2;
  fixture.settings = 2;
  const report = await inspectFixture(fixture);
  assert.equal(report.status, 'FAIL');
  assert.equal(report.checks.googleDuplicates.duplicateSubjectGroups, 1);
  assert.equal(report.checks.tours.items[0].matches, 2);
  assert.equal(report.checks.tours.items[0].couldSeed, false);
  assert.equal(report.checks.settings.settingsGetCouldInsert, false);
  assert.ok(!JSON.stringify(report).includes('redaction-decoy'));
});

test('preserves extra metadata privacy and blocks a collection with unreadable indexes', async () => {
  const fixture = makeFixture();
  fixture.metadata.get('tours').indexError = new Error('sensitive-mongo-error');
  fixture.metadata.set('private-extra-name', {
    name: 'private-extra-name', type: 'collection',
    indexes: [{ name: 'private-index-name', key: { privateField: 1 }, expireAfterSeconds: 1 }],
  });
  const report = await inspectFixture(fixture);
  assert.equal(report.status, 'BLOCKED');
  assert.equal(report.checks.metadata.extraCollections, 1);
  assert.equal(report.checks.metadata.extraTtlIndexes, 1);
  assert.ok(!/private-extra-name|private-index-name|sensitive-mongo-error/.test(JSON.stringify(report)));
});

test('shows the admin seed write risk and does not infer Render settings from Atlas metadata', async () => {
  const enabled = await inspectFixture(makeFixture(), {
    ...target, render: { ...verifiedRender, seedAdminEnabled: true, adminEmailPresent: true, adminPasswordPresent: true },
  });
  assert.equal(enabled.checks.adminSeed.status, 'FAIL');
  assert.equal(enabled.effects.insertRecords, 'POSSIBLE');
  assert.equal(enabled.effects.modifyExistingRecords, 'POSSIBLE');

  const unknown = await inspectFixture(makeFixture(), { ...target, render: {} });
  assert.equal(unknown.status, 'BLOCKED');
  assert.equal(unknown.checks.adminSeed.mayWrite, null);
  assert.equal(unknown.effects.modifyExistingRecords, 'UNVERIFIED');
});
