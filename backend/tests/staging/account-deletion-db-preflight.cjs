'use strict';

const assert = require('node:assert/strict');
const { MongoClient } = require('mongodb');
const mongoose = require('mongoose');
const {
  connectAccountDeletionStagingMongo,
  validateAccountDeletionStagingTarget,
} = require('../helpers/accountDeletionStagingTarget');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readIndexes = async (Model) => Model.collection.indexes();

const main = async () => {
  const target = validateAccountDeletionStagingTarget(process.env);
  const runId = String(process.env.ACCOUNT_DELETION_STAGING_DOCKER_RUN_ID || '');
  assert.match(runId, /^[a-f0-9]{32}$/);
  assert.equal(target.hostname, 'mongo');
  assert.equal(target.databaseName, `account_deletion_test_${runId}`);

  const adminUsername = process.env.ACCOUNT_DELETION_DOCKER_ADMIN_USERNAME;
  const adminPassword = process.env.ACCOUNT_DELETION_DOCKER_ADMIN_PASSWORD;
  const appUsername = process.env.ACCOUNT_DELETION_DOCKER_APP_USERNAME;
  const appPassword = process.env.ACCOUNT_DELETION_DOCKER_APP_PASSWORD;
  assert.ok(adminUsername && adminPassword && appUsername && appPassword);

  const rootUri = `mongodb://${encodeURIComponent(adminUsername)}:${encodeURIComponent(adminPassword)}@mongo:27017/admin?authSource=admin`;
  let rootClient = new MongoClient(rootUri, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
  let mongooseConnected = false;

  try {
    await rootClient.connect();
    const adminDb = rootClient.db('admin');
    const databaseList = await adminDb.admin().listDatabases({ nameOnly: true });
    assert.equal(databaseList.databases.some(({ name }) => name === target.databaseName), false, 'run database must not exist before provisioning');

    await adminDb.command({
      replSetInitiate: {
        _id: 'rs0',
        members: [{ _id: 0, host: 'mongo:27017' }],
      },
    });

    await rootClient.close();
    const replicaSetRootUri = `mongodb://${encodeURIComponent(adminUsername)}:${encodeURIComponent(adminPassword)}@mongo:27017/admin?authSource=admin&replicaSet=rs0`;
    rootClient = new MongoClient(replicaSetRootUri, { serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
    await rootClient.connect();
    const replicaAdminDb = rootClient.db('admin');

    let primary = false;
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      try {
        const hello = await replicaAdminDb.command({ hello: 1 });
        primary = hello.setName === 'rs0' && hello.isWritablePrimary === true;
        if (primary) break;
      } catch {
        // The first election may briefly reject hello while the new replica set initializes.
      }
      await sleep(250);
    }
    assert.equal(primary, true, 'single-node replica set did not become primary');

    const targetDb = rootClient.db(target.databaseName);
    await targetDb.command({
      createUser: appUsername,
      pwd: appPassword,
      roles: [{ role: 'readWrite', db: target.databaseName }],
    });

    await connectAccountDeletionStagingMongo({ mongoose, env: process.env });
    mongooseConnected = true;
    assert.equal(mongoose.connection.db.databaseName, target.databaseName);

    const expectedCollections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
    const unexpectedCollections = expectedCollections.filter(({ name }) => !['system.users', 'system.version'].includes(name));
    assert.deepEqual(unexpectedCollections, [], 'fresh per-run database must contain no pre-existing application collections');

    const User = require('../../models/User');
    const OAuthTransaction = require('../../models/OAuthTransaction');
    const AccountDeletionRequest = require('../../models/AccountDeletionRequest');

    const duplicateGoogleSubjects = await User.aggregate([
      { $match: { googleId: { $type: 'string', $ne: '' } } },
      { $group: { _id: '$googleId', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $limit: 1 },
    ]).exec();
    assert.deepEqual(duplicateGoogleSubjects, [], 'fresh database has duplicate Google subjects');

    await Promise.all([User.init(), OAuthTransaction.init(), AccountDeletionRequest.init()]);

    const [userIndexes, oauthIndexes, deletionIndexes] = await Promise.all([
      readIndexes(User),
      readIndexes(OAuthTransaction),
      readIndexes(AccountDeletionRequest),
    ]);
    assert.ok(userIndexes.some((index) => index.name === 'google_subject_unique' && index.unique === true && index.sparse === true));
    assert.ok(oauthIndexes.some((index) => index.key?.stateHash === 1 && index.unique === true));
    assert.ok(oauthIndexes.some((index) => index.key?.handoffCodeHash === 1 && index.unique === true && index.sparse === true));
    assert.ok(oauthIndexes.some((index) => index.key?.cleanupAt === 1 && index.expireAfterSeconds === 0));
    assert.ok(deletionIndexes.some((index) => index.key?.requestId === 1 && index.unique === true));

    const databaseUser = await targetDb.command({ usersInfo: appUsername });
    assert.equal(databaseUser.users.length, 1);
    assert.deepEqual(databaseUser.users[0].roles, [{ role: 'readWrite', db: target.databaseName }]);

    const currentCollections = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
    const appCollections = currentCollections.filter(({ name }) => !['system.users', 'system.version'].includes(name));
    console.log(JSON.stringify({
      result: 'PASS',
      databaseIdentityVerified: true,
      replicaSetReady: true,
      leastPrivilegeUserVerified: true,
      duplicateGoogleSubjects: 0,
      modelIndexesVerified: true,
      applicationCollections: appCollections.length,
      databaseBackedDeletionScenarios: 'NOT RUN: no DB-backed account-deletion scenario suite is present',
    }));
  } finally {
    if (mongooseConnected) await mongoose.disconnect();
    await rootClient.close();
  }
};

main().catch((error) => {
  console.error(`Account-deletion local Docker preflight failed: ${error?.name || 'Error'}`);
  process.exitCode = 1;
});
