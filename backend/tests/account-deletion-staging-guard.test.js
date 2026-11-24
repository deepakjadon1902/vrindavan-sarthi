'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {
  APPROVED_STAGING_TARGETS,
  connectAccountDeletionStagingMongo,
  createIsolatedStagingStorage,
  createStagingCloudinaryDeleter,
  createStagingDocumentDeleter,
  validateAccountDeletionStagingTarget,
} = require('./helpers/accountDeletionStagingTarget');

const baseEnv = (overrides = {}) => ({
  NODE_ENV: 'test',
  ACCOUNT_DELETION_STAGING_MODE: '1',
  ACCOUNT_DELETION_STAGING_SYNTHETIC_ONLY: '1',
  ACCOUNT_DELETION_STAGING_STORAGE_MODE: 'isolated-temp',
  ACCOUNT_DELETION_STAGING_MONGO_URI: 'mongodb+srv://test-user:test-secret@example.invalid/disposable?tls=true',
  ...overrides,
});

test('staging target allowlist remains empty until a disposable target is independently approved', () => {
  assert.deepEqual(APPROVED_STAGING_TARGETS, []);
});

test('missing staging URI fails closed without inspecting fallback database variables', () => {
  const env = baseEnv({ ACCOUNT_DELETION_STAGING_MONGO_URI: undefined, MONGO_URI: 'not-read' });
  assert.throws(() => validateAccountDeletionStagingTarget(env), /generic or existing test database variables must be unset/);
  delete env.MONGO_URI;
  assert.throws(() => validateAccountDeletionStagingTarget(env), /ACCOUNT_DELETION_STAGING_MONGO_URI is required/);
});

test('production mode and missing synthetic-only confirmation are rejected', () => {
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({ NODE_ENV: 'production' })), /NODE_ENV=production/);
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({ ACCOUNT_DELETION_STAGING_SYNTHETIC_ONLY: '0' })), /SYNTHETIC_ONLY=1 is required/);
});

test('missing isolated storage mode is rejected', () => {
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({ ACCOUNT_DELETION_STAGING_STORAGE_MODE: undefined })), /STORAGE_MODE=isolated-temp is required/);
});

test('known nonempty Atlas test database is refused even when staging switches are set', () => {
  const uri = 'mongodb+srv://test-user:test-secret@cluster0.jtpto1v.mongodb.net/VrindavanSarthi?tls=true';
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({ ACCOUNT_DELETION_STAGING_MONGO_URI: uri })), /existing nonempty test database is protected/);
});

test('unapproved hostname and database pairs are rejected', () => {
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({
    ACCOUNT_DELETION_STAGING_MONGO_URI: 'mongodb+srv://test-user:test-secret@prod-atlas.example.mongodb.net/prod_database?tls=true',
  })), /not in the source-controlled disposable target allowlist/);
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({
    ACCOUNT_DELETION_STAGING_MONGO_URI: 'mongodb+srv://test-user:test-secret@cluster0.jtpto1v.mongodb.net/OtherDb?tls=true',
  })), /not in the source-controlled disposable target allowlist/);
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({
    ACCOUNT_DELETION_STAGING_MONGO_URI: 'not-a-mongodb-uri',
  })), /MongoDB URI is malformed/);
});

test('non-SRV, missing TLS and TLS validation bypasses are rejected', () => {
  for (const uri of [
    'mongodb://test-user:test-secret@example.invalid/disposable?tls=true',
    'mongodb+srv://test-user:test-secret@example.invalid/disposable',
    'mongodb+srv://test-user:test-secret@example.invalid/disposable?tls=false',
    'mongodb+srv://test-user:test-secret@example.invalid/disposable?tls=true&tlsInsecure=true',
    'mongodb+srv://test-user:test-secret@example.invalid/disposable?tls=true&tlsAllowInvalidHostnames=true',
    'mongodb+srv://test-user:test-secret@example.invalid/disposable?tls=true&options=%7B%22tlsInsecure%22%3Atrue%7D',
  ]) {
    assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({ ACCOUNT_DELETION_STAGING_MONGO_URI: uri })));
  }
});

test('process-wide TLS validation overrides are rejected', () => {
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({ NODE_TLS_REJECT_UNAUTHORIZED: '0' })), /TLS certificate verification is disabled/);
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({ NODE_OPTIONS: '--tls-reject-unauthorized=0' })), /TLS certificate verification is disabled/);
});

test('guard rejects target before invoking a database connection', async () => {
  let connects = 0;
  const mongoose = {
    connect: async () => { connects += 1; throw new Error('unexpected connection'); },
    disconnect: async () => {},
  };
  await assert.rejects(connectAccountDeletionStagingMongo({ mongoose, env: baseEnv() }), /not in the source-controlled disposable target allowlist/);
  assert.equal(connects, 0);
});

test('dedicated Docker mode accepts only its generated database on the private mongo service', () => {
  const runId = 'a'.repeat(32);
  const databaseName = `account_deletion_test_${runId}`;
  const target = validateAccountDeletionStagingTarget(baseEnv({
    ACCOUNT_DELETION_STAGING_DOCKER: '1',
    ACCOUNT_DELETION_STAGING_DOCKER_RUN_ID: runId,
    ACCOUNT_DELETION_STAGING_MONGO_URI: `mongodb://test-user:test-secret@mongo:27017/${databaseName}?authSource=${databaseName}&replicaSet=rs0&tls=false`,
  }));
  assert.equal(target.hostname, 'mongo');
  assert.equal(target.databaseName, databaseName);
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({
    ACCOUNT_DELETION_STAGING_DOCKER: '1',
    ACCOUNT_DELETION_STAGING_DOCKER_RUN_ID: runId,
    ACCOUNT_DELETION_STAGING_MONGO_URI: `mongodb://test-user:test-secret@other-host:27017/${databaseName}?authSource=${databaseName}&replicaSet=rs0&tls=false`,
  })), /private Docker MongoDB service/);
  assert.throws(() => validateAccountDeletionStagingTarget(baseEnv({
    ACCOUNT_DELETION_STAGING_DOCKER: '1',
    ACCOUNT_DELETION_STAGING_DOCKER_RUN_ID: runId,
    ACCOUNT_DELETION_STAGING_MONGO_URI: 'mongodb://test-user:test-secret@mongo:27017/another_database?authSource=another_database&replicaSet=rs0&tls=false',
  })), /generated from this run identifier/);
});

test('local Docker connection verifies actual database identity and disconnects on mismatch', async () => {
  const runId = 'b'.repeat(32);
  const databaseName = `account_deletion_test_${runId}`;
  const env = baseEnv({
    ACCOUNT_DELETION_STAGING_DOCKER: '1',
    ACCOUNT_DELETION_STAGING_DOCKER_RUN_ID: runId,
    ACCOUNT_DELETION_STAGING_MONGO_URI: `mongodb://test-user:test-secret@mongo:27017/${databaseName}?authSource=${databaseName}&replicaSet=rs0&tls=false`,
  });
  let disconnects = 0;
  const mongoose = {
    connect: async () => ({ connection: { db: { databaseName }, name: databaseName } }),
    disconnect: async () => { disconnects += 1; },
  };
  const identity = await connectAccountDeletionStagingMongo({ mongoose, env });
  assert.equal(identity.databaseName, databaseName);

  const mismatchedMongoose = {
    connect: async () => ({ connection: { db: { databaseName: 'wrong_database' }, name: 'wrong_database' } }),
    disconnect: async () => { disconnects += 1; },
  };
  await assert.rejects(connectAccountDeletionStagingMongo({ mongoose: mismatchedMongoose, env }), /connected database identity/);
  assert.equal(disconnects, 1);
});

test('Cloudinary staging adapter refuses missing credentials, production credential reuse, and unapproved clouds', () => {
  const fakeClient = { config() { throw new Error('must not configure'); }, uploader: { destroy() {} } };
  assert.deepEqual(require('./helpers/accountDeletionStagingTarget').APPROVED_STAGING_CLOUD_NAMES, []);
  assert.throws(() => createStagingCloudinaryDeleter({ env: {}, client: fakeClient }), /configuration is incomplete/);
  const staging = {
    ACCOUNT_DELETION_STAGING_CLOUDINARY_CLOUD_NAME: 'candidate-stage-cloud',
    ACCOUNT_DELETION_STAGING_CLOUDINARY_API_KEY: 'same-key',
    ACCOUNT_DELETION_STAGING_CLOUDINARY_API_SECRET: 'stage-secret',
  };
  assert.throws(() => createStagingCloudinaryDeleter({
    env: { ...staging, CLOUDINARY_API_KEY: 'same-key' }, client: fakeClient,
  }), /matches a production-configured value/);
  assert.throws(() => createStagingCloudinaryDeleter({ env: staging, client: fakeClient }), /not source-approved for staging/);
});

test('isolated local staging storage deletes only synthetic local files and rejects external storage', async () => {
  const storage = await createIsolatedStagingStorage();
  try {
    const filename = 'synthetic-kyc-fixture.pdf';
    const filePath = path.join(storage.root, filename);
    await fs.writeFile(filePath, 'synthetic-only-test-file');
    const deleteDocument = createStagingDocumentDeleter(storage.root);
    const deleted = await deleteDocument({
      storage: 'local',
      url: `/uploads/partner-documents/${filename}`,
    });
    assert.equal(deleted.deleted, true);
    await assert.rejects(fs.stat(filePath), { code: 'ENOENT' });
    await assert.rejects(deleteDocument({ storage: 'cloudinary_private', publicId: 'fixture' }), /not approved for this staging run/);
  } finally {
    await storage.cleanup();
  }
});
