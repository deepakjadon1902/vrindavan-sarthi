'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');

// No disposable account-deletion target has been independently provisioned yet.
// Add one exact host/database pair only after owner verification and backup.
// Environment variables can select a target, but can never approve it.
const APPROVED_STAGING_TARGETS = Object.freeze([]);
const APPROVED_STAGING_CLOUD_NAMES = Object.freeze([]);
const LOCAL_DOCKER_MONGO_HOST = 'mongo';
const LOCAL_DOCKER_MONGO_PORT = 27017;

// This is the known nonempty Atlas test database. It must never be repurposed
// for destructive account-deletion integration tests.
const PROTECTED_NONEMPTY_TARGETS = Object.freeze([
  Object.freeze({ hostname: 'cluster0.jtpto1v.mongodb.net', databaseName: 'VrindavanSarthi' }),
]);

const STAGING_MODE_ENV = 'ACCOUNT_DELETION_STAGING_MODE';
const STAGING_URI_ENV = 'ACCOUNT_DELETION_STAGING_MONGO_URI';
const SYNTHETIC_ONLY_ENV = 'ACCOUNT_DELETION_STAGING_SYNTHETIC_ONLY';
const STORAGE_MODE_ENV = 'ACCOUNT_DELETION_STAGING_STORAGE_MODE';
const ownedStorageRoots = new Set();

const truthy = (value) => ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
const normalizeHost = (value) => String(value || '').trim().toLowerCase().replace(/\.$/, '');
const uriError = (message) => new Error(`Account-deletion staging preflight refused: ${message}`);

const getDatabaseName = (uri) => {
  let databaseName;
  try {
    const pathname = uri.pathname;
    if (!pathname.startsWith('/') || pathname.slice(1).includes('/')) throw new Error('invalid path');
    databaseName = decodeURIComponent(pathname.slice(1));
  } catch {
    throw uriError('database path is invalid');
  }
  if (!databaseName) throw uriError('database name is required');
  return databaseName;
};

const assertSafeUriParameters = (uri) => {
  let sawTls = false;
  const unsafeTlsFlags = new Set([
    'tlsinsecure', 'sslinsecure', 'tlsallowinvalidcertificates', 'sslallowinvalidcertificates',
    'tlsallowinvalidhostnames', 'sslallowinvalidhostnames', 'allowinvalidcertificates',
    'allowinvalidhostnames', 'skipverify', 'insecureskipverify',
  ]);
  const inspectNested = (value) => {
    if (Array.isArray(value)) return value.forEach(inspectNested);
    if (!value || typeof value !== 'object') return;
    for (const [rawName, nestedValue] of Object.entries(value)) {
      const name = rawName.replace(/[^a-z0-9]/gi, '').toLowerCase();
      if (unsafeTlsFlags.has(name) && truthy(nestedValue)) {
        throw uriError('TLS certificate or hostname validation bypass is not permitted');
      }
      if ((name === 'tls' || name === 'ssl') && !truthy(nestedValue)) {
        throw uriError('TLS must be explicitly enabled');
      }
      inspectNested(nestedValue);
    }
  };

  for (const [rawName, rawValue] of uri.searchParams.entries()) {
    const name = rawName.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const value = String(rawValue).trim().toLowerCase();
    if (['dbname', 'database', 'host', 'hostname', 'hosts', 'srvservicename'].includes(name)) {
      throw uriError('URI host/database override options are not permitted');
    }
    if (name === 'tls' || name === 'ssl') {
      if (!truthy(value)) throw uriError('TLS must be explicitly enabled');
      sawTls = true;
    }
    if (
      unsafeTlsFlags.has(name) && truthy(value)
    ) {
      throw uriError('TLS certificate or hostname validation bypass is not permitted');
    }
    if (name === 'w' && value === '0') throw uriError('unacknowledged writes are not permitted');
    if (name === 'options') {
      let parsed;
      try { parsed = JSON.parse(rawValue); }
      catch { throw uriError('nested connection options are malformed'); }
      inspectNested(parsed);
    }
  }
  if (!sawTls) throw uriError('URI must explicitly enable TLS');
};

const validateAccountDeletionStagingTarget = (env = process.env) => {
  if (String(env.NODE_ENV || '').trim().toLowerCase() === 'production') {
    throw uriError('NODE_ENV=production is not permitted');
  }
  if (typeof env.NODE_TLS_REJECT_UNAUTHORIZED !== 'undefined' && String(env.NODE_TLS_REJECT_UNAUTHORIZED) !== '1') {
    throw uriError('process-wide TLS certificate verification is disabled');
  }
  if (/(?:^|\s)--tls-reject-unauthorized(?:=|\s+)0(?:\s|$)/i.test(String(env.NODE_OPTIONS || ''))) {
    throw uriError('process-wide TLS certificate verification is disabled');
  }
  if (env[STAGING_MODE_ENV] !== '1') throw uriError(`${STAGING_MODE_ENV}=1 is required`);
  if (!truthy(env[SYNTHETIC_ONLY_ENV])) throw uriError(`${SYNTHETIC_ONLY_ENV}=1 is required`);
  if (env[STORAGE_MODE_ENV] !== 'isolated-temp') throw uriError(`${STORAGE_MODE_ENV}=isolated-temp is required`);
  if (env.MONGO_URI || env.MONGODB_URI || env.PHASE_2_1_MONGO_URI) {
    throw uriError('generic or existing test database variables must be unset');
  }

  const rawConnectionUri = env[STAGING_URI_ENV];
  if (typeof rawConnectionUri !== 'string' || rawConnectionUri.length === 0) {
    throw uriError(`${STAGING_URI_ENV} is required`);
  }

  let uri;
  try {
    uri = new URL(rawConnectionUri);
  } catch {
    throw uriError('MongoDB URI is malformed');
  }
  const dockerMode = env.ACCOUNT_DELETION_STAGING_DOCKER === '1';
  const hostname = normalizeHost(uri.hostname);
  const databaseName = getDatabaseName(uri);
  if (uri.hash) throw uriError('MongoDB URI fragments are not permitted');
  if (!uri.username || !uri.password) throw uriError('a dedicated staging database user is required');

  if (dockerMode) {
    const runId = String(env.ACCOUNT_DELETION_STAGING_DOCKER_RUN_ID || '');
    const expectedDatabaseName = `account_deletion_test_${runId}`;
    if (!/^[a-f0-9]{32}$/.test(runId) || databaseName !== expectedDatabaseName) {
      throw uriError('Docker database name must be generated from this run identifier');
    }
    if (uri.protocol !== 'mongodb:' || hostname !== LOCAL_DOCKER_MONGO_HOST || Number(uri.port) !== LOCAL_DOCKER_MONGO_PORT) {
      throw uriError('local test mode accepts only the private Docker MongoDB service');
    }
    if (uri.searchParams.get('replicaSet') !== 'rs0' || uri.searchParams.get('authSource') !== databaseName) {
      throw uriError('local Docker target must use its authenticated single-node replica set');
    }
    if (uri.searchParams.get('tls') !== 'false') throw uriError('local Docker URI must explicitly use only its isolated internal transport');
    for (const [name, value] of uri.searchParams.entries()) {
      const normalized = name.replace(/[^a-z0-9]/gi, '').toLowerCase();
      if (['host', 'hostname', 'hosts', 'dbname', 'database', 'srvservicename'].includes(normalized)) {
        throw uriError('URI host/database override options are not permitted');
      }
      if (normalized === 'tls' && truthy(value)) throw uriError('local Docker URI must not enable unexpected TLS');
      if (normalized === 'tlsinsecure' || normalized === 'tlsallowinvalidcertificates' || normalized === 'tlsallowinvalidhostnames') {
        throw uriError('TLS override options are not permitted');
      }
    }
  } else {
    if (uri.protocol !== 'mongodb+srv:' || uri.port) {
      throw uriError('only a MongoDB SRV URI without a port is permitted');
    }
    assertSafeUriParameters(uri);
  }

  if (PROTECTED_NONEMPTY_TARGETS.some((target) => target.hostname === hostname && target.databaseName === databaseName)) {
    throw uriError('the existing nonempty test database is protected');
  }
  const approved = dockerMode
    ? hostname === LOCAL_DOCKER_MONGO_HOST && Number(uri.port) === LOCAL_DOCKER_MONGO_PORT
    : APPROVED_STAGING_TARGETS.some((target) =>
    target.hostname === hostname && target.databaseName === databaseName
    );
  if (!approved) throw uriError('host/database pair is not in the source-controlled disposable target allowlist');

  return Object.freeze({
    connectionUri: rawConnectionUri,
    hostname,
    databaseName,
    connectOptions: Object.freeze({ serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 }),
  });
};

const connectAccountDeletionStagingMongo = async ({ mongoose, env = process.env } = {}) => {
  if (!mongoose || typeof mongoose.connect !== 'function') throw uriError('Mongoose connection adapter is required');
  const target = validateAccountDeletionStagingTarget(env);
  let connected;
  try {
    connected = await mongoose.connect(target.connectionUri, target.connectOptions);
  } catch {
    throw uriError('MongoDB connection failed; provider details are withheld');
  }
  const actualDatabaseName = connected?.connection?.db?.databaseName || connected?.connection?.name;
  if (actualDatabaseName !== target.databaseName) {
    await mongoose.disconnect().catch(() => {});
    throw uriError('connected database identity does not match the approved database');
  }
  return Object.freeze({
    hostname: target.hostname,
    databaseName: actualDatabaseName,
    connection: connected.connection,
  });
};

const createIsolatedStagingStorage = async () => {
  const prefix = path.join(os.tmpdir(), 'vrindavan-sarthi-account-deletion-');
  const root = await fs.mkdtemp(prefix);
  ownedStorageRoots.add(root);
  return Object.freeze({
    root,
    cleanup: async () => {
      if (!ownedStorageRoots.has(root)) return;
      await fs.rm(root, { recursive: true, force: true });
      ownedStorageRoots.delete(root);
    },
  });
};

const createStagingDocumentDeleter = (root, { cloudinaryDeleter } = {}) => {
  const resolvedRoot = typeof root === 'string' ? path.resolve(root) : '';
  if (!resolvedRoot || !ownedStorageRoots.has(resolvedRoot)) {
    throw uriError('isolated temporary storage root is required');
  }
  const { deletePartnerDocument } = require('../../utils/partnerDocumentStorage');
  return async (document) => {
    if (document?.storage === 'local') {
      return deletePartnerDocument(document, { localBaseDir: resolvedRoot });
    }
    if (['cloudinary_private', 'cloudinary'].includes(document?.storage) && typeof cloudinaryDeleter === 'function') {
      return deletePartnerDocument(document, { deleteCloudinaryAsset: cloudinaryDeleter });
    }
    throw uriError('document storage is not approved for this staging run');
  };
};

const createStagingCloudinaryDeleter = ({ env = process.env, client } = {}) => {
  const cloudName = String(env.ACCOUNT_DELETION_STAGING_CLOUDINARY_CLOUD_NAME || '').trim().toLowerCase();
  const apiKey = String(env.ACCOUNT_DELETION_STAGING_CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(env.ACCOUNT_DELETION_STAGING_CLOUDINARY_API_SECRET || '').trim();
  if (!cloudName || !apiKey || !apiSecret) throw uriError('dedicated staging Cloudinary configuration is incomplete');
  const productionConfig = [env.CLOUDINARY_CLOUD_NAME, env.CLOUDINARY_API_KEY, env.CLOUDINARY_API_SECRET];
  const stagingConfig = [cloudName, apiKey, apiSecret];
  if (stagingConfig.some((value, index) => productionConfig[index] && value === String(productionConfig[index]).trim())) {
    throw uriError('staging Cloudinary configuration matches a production-configured value');
  }
  if (!APPROVED_STAGING_CLOUD_NAMES.includes(cloudName)) throw uriError('Cloudinary cloud name is not source-approved for staging');

  const cloudinaryClient = client || require('cloudinary').v2;
  cloudinaryClient.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  return async ({ publicId, resourceType, deliveryType = 'authenticated' }) => {
    if (!publicId || !['image', 'raw', 'video'].includes(resourceType) || !['authenticated', 'upload'].includes(deliveryType)) {
      throw uriError('staging Cloudinary asset reference is invalid');
    }
    let result;
    try {
      result = await cloudinaryClient.uploader.destroy(String(publicId), {
        resource_type: resourceType,
        type: deliveryType,
        invalidate: true,
      });
    } catch {
      throw uriError('staging Cloudinary deletion failed; provider details are withheld');
    }
    if (result?.result !== 'ok' && result?.result !== 'not found') {
      throw uriError('staging Cloudinary did not confirm deletion');
    }
    return { deleted: result.result === 'ok', alreadyAbsent: result.result === 'not found' };
  };
};

module.exports = {
  APPROVED_STAGING_TARGETS,
  APPROVED_STAGING_CLOUD_NAMES,
  PROTECTED_NONEMPTY_TARGETS,
  createIsolatedStagingStorage,
  createStagingDocumentDeleter,
  createStagingCloudinaryDeleter,
  connectAccountDeletionStagingMongo,
  validateAccountDeletionStagingTarget,
};
