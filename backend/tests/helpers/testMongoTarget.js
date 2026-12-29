'use strict';

const TEST_DB_NAME = 'VrindavanSarthi';
const TEST_ATLAS_HOST = 'cluster0.jtpto1v.mongodb.net';
const TEST_LOCAL_HOST = '127.0.0.1';
const TEST_LOCAL_PORT = 27018;
const TEST_LOCAL_CONFIRMATION = 'VrindavanSarthi-local-isolated';
const ALLOWED_CONNECT_OPTIONS = new Set(['serverSelectionTimeoutMS', 'connectTimeoutMS']);

const truthyValue = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  return ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());
};

const explicitlyFalse = (value) => {
  if (value === false || value === 0) return true;
  return ['false', '0', 'no', 'off'].includes(String(value).trim().toLowerCase());
};

const normalizedOptionName = (name) => String(name).replace(/[^a-z0-9]/gi, '').toLowerCase();

const assertSecureTlsValue = (name, value) => {
  const option = normalizedOptionName(name);
  const tlsSwitch = option === 'tls' || option === 'ssl';
  const mustBeFalse = new Set([
    'tlsinsecure',
    'sslinsecure',
    'tlsallowinvalidcertificates',
    'sslallowinvalidcertificates',
    'allowinvalidcertificate',
    'allowinvalidhostname',
    'tlsallowinvalidhostnames',
    'sslallowinvalidhostnames',
    'allowinvalidcertificates',
    'allowinvalidhostnames',
    'allowinvalidcerts',
    'insecureskipverify',
    'skipverify',
    'nocertverification',
    'disablecertverification',
    'skiphostnameverification',
    'disablehostnameverification',
  ]);
  const mustBeTrue = new Set([
    'rejectunauthorized',
    'sslvalidate',
    'tlsvalidate',
    'validatecertificate',
    'certificatevalidation',
    'hostnamevalidation',
    'verifyhostname',
    'verifypeer',
    'verifyservercertificate',
    'enabletls',
    'enablessl',
    'tlson',
    'tlsenabled',
    'sslenabled',
  ]);

  if (tlsSwitch && !truthyValue(value)) {
    throw new Error('Refusing MongoDB test connection with TLS disabled');
  }
  if (mustBeFalse.has(option) && !explicitlyFalse(value)) {
    throw new Error(`Refusing MongoDB test connection with insecure TLS option: ${name}`);
  }
  if (mustBeTrue.has(option) && !truthyValue(value)) {
    throw new Error(`Refusing MongoDB test connection with insecure TLS option: ${name}`);
  }
  if (option === 'checkserveridentity') {
    throw new Error('Refusing MongoDB test connection with custom hostname validation option');
  }
};

const inspectOptionPath = (name, value, parentPath = '') => {
  assertSecureTlsValue(name, value);
  const pathSegments = String(name).match(/[a-z0-9]+/gi) || [];
  for (const segment of pathSegments) {
    if (segment.toLowerCase() !== String(name).toLowerCase()) assertSecureTlsValue(segment, value);
  }
  const normalizedPath = normalizedOptionName(`${parentPath}.${name}`);
  const hasTransportContext = /(?:tls|ssl)/.test(normalizedPath);
  const hasCertificateOrHostnameContext = /(?:cert|certificate|host|hostname|serveridentity)/.test(normalizedPath);
  const hasBypassLanguage = /(?:insecure|allowinvalid|skip|disable|ignore|noverify|unverified)/.test(normalizedPath);
  const hasValidationLanguage = /(?:validate|verification|verify|check)/.test(normalizedPath);
  if (hasTransportContext && hasBypassLanguage && !explicitlyFalse(value)) {
    throw new Error(`Refusing MongoDB test connection with insecure nested TLS option: ${name}`);
  }
  if (hasTransportContext && normalizedOptionName(name) === 'enabled' && !truthyValue(value)) {
    throw new Error('Refusing MongoDB test connection with TLS disabled');
  }
  if (hasCertificateOrHostnameContext && hasValidationLanguage && !truthyValue(value)) {
    throw new Error(`Refusing MongoDB test connection with disabled certificate or hostname validation: ${name}`);
  }
};

const inspectNestedOptions = (value, path = 'options') => {
  if (Array.isArray(value)) {
    value.forEach((item, index) => inspectNestedOptions(item, `${path}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object') return;

  for (const [name, nestedValue] of Object.entries(value)) {
    inspectOptionPath(name, nestedValue, path);
    inspectNestedOptions(nestedValue, `${path}.${name}`);
  }
};

const validateConnectOptions = (connectOptions) => {
  if (!connectOptions || typeof connectOptions !== 'object' || Array.isArray(connectOptions)) {
    throw new Error('Refusing MongoDB test connection: invalid Mongoose connection options');
  }
  const prototype = Object.getPrototypeOf(connectOptions);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error('Refusing MongoDB test connection: unexpected Mongoose connection options object');
  }

  for (const name of Reflect.ownKeys(connectOptions)) {
    if (typeof name !== 'string' || !ALLOWED_CONNECT_OPTIONS.has(name)) {
      throw new Error(`Refusing MongoDB test connection: unexpected Mongoose connection option: ${String(name)}`);
    }
    const value = connectOptions[name];
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`Refusing MongoDB test connection: invalid Mongoose connection option: ${name}`);
    }
  }
};

const validateTestMongoTarget = ({
  uri,
  nodeEnv,
  nodeTlsRejectUnauthorized,
  nodeOptions,
  connectOptions = {},
  requireConnected = false,
  connectedDbName,
} = {}) => {
  if (String(nodeEnv || '').toLowerCase() === 'production') {
    throw new Error('Refusing MongoDB integration tests with NODE_ENV=production');
  }
  if (typeof uri !== 'string' || uri.length === 0) {
    throw new Error('PHASE_2_1_MONGO_URI is required for isolated MongoDB integration tests');
  }
  if (typeof nodeTlsRejectUnauthorized !== 'undefined' && String(nodeTlsRejectUnauthorized) !== '1') {
    throw new Error('Refusing MongoDB integration tests with process-wide TLS certificate verification disabled');
  }
  if (/(?:^|\s)--tls-reject-unauthorized(?:=|\s+)0(?:\s|$)/i.test(String(nodeOptions || ''))) {
    throw new Error('Refusing MongoDB integration tests with process-wide TLS certificate verification disabled');
  }

  let parsedUri;
  try {
    parsedUri = new URL(uri);
  } catch {
    throw new Error('PHASE_2_1_MONGO_URI is not a valid MongoDB URI');
  }

  const isApprovedAtlas = parsedUri.protocol === 'mongodb+srv:' &&
    parsedUri.hostname.toLowerCase() === TEST_ATLAS_HOST && !parsedUri.port;
  const isExplicitLocal = parsedUri.protocol === 'mongodb:' &&
    parsedUri.hostname === TEST_LOCAL_HOST &&
    Number(parsedUri.port) === TEST_LOCAL_PORT &&
    String(process.env.PHASE_2_1_ALLOW_LOCAL_MONGO || '').trim().toLowerCase() === 'true' &&
    String(process.env.PHASE_2_1_LOCAL_CONFIRMATION || '').trim() === TEST_LOCAL_CONFIRMATION &&
    !parsedUri.username && !parsedUri.password && !parsedUri.search;
  if (!isApprovedAtlas && !isExplicitLocal) {
    throw new Error(
      `Refusing MongoDB integration tests: use the approved Atlas target or explicit local target ${TEST_LOCAL_HOST}:${TEST_LOCAL_PORT}/${TEST_DB_NAME}`
    );
  }
  if (isExplicitLocal) {
    const configuredProductionUri = String(process.env.MONGO_URI || process.env.MONGODB_URI || '').trim();
    if (configuredProductionUri && configuredProductionUri === uri) {
      throw new Error('Refusing MongoDB integration tests: local target must not equal the configured application MongoDB URI');
    }
  }

  let configuredDbName;
  try {
    const encodedDbPath = parsedUri.pathname;
    if (!encodedDbPath.startsWith('/') || encodedDbPath.slice(1).includes('/')) {
      throw new Error('invalid path shape');
    }
    configuredDbName = decodeURIComponent(encodedDbPath.slice(1));
  } catch {
    throw new Error('Refusing MongoDB integration tests: invalid URI database name');
  }
  if (configuredDbName !== TEST_DB_NAME) {
    throw new Error(`Refusing MongoDB integration tests: URI database must be ${TEST_DB_NAME}`);
  }

  for (const [name, value] of parsedUri.searchParams.entries()) {
    const normalizedName = normalizedOptionName(name);
    if (['dbname', 'database', 'host', 'hostname', 'hosts', 'srvservicename'].includes(normalizedName)) {
      throw new Error(`Refusing MongoDB test connection: URI override is not permitted: ${name}`);
    }
    if (normalizedName === 'w' && String(value).trim() === '0') {
      throw new Error('Refusing MongoDB test connection with unacknowledged writes');
    }
    inspectOptionPath(name, value, 'uri');
    if (normalizedName === 'options' || normalizedName === 'writeconcern') {
      let nested;
      try {
        nested = JSON.parse(value);
      } catch {
        throw new Error('Refusing MongoDB integration tests: unparseable nested connection options');
      }
      if (normalizedName === 'writeconcern' && (nested?.w === 0 || nested?.w === '0' || nested?.acknowledged === false)) {
        throw new Error('Refusing MongoDB test connection with unacknowledged writes');
      }
      if (normalizedName === 'options' && (nested?.w === 0 || nested?.w === '0' || nested?.acknowledged === false)) {
        throw new Error('Refusing MongoDB test connection with unacknowledged writes');
      }
      inspectNestedOptions(nested, 'uri.options');
    }
  }
  validateConnectOptions(connectOptions);
  inspectNestedOptions(connectOptions, 'connectOptions');

  if (requireConnected && connectedDbName !== TEST_DB_NAME) {
    throw new Error('Refusing MongoDB integration tests: connected database identity mismatch');
  }

  return parsedUri;
};

module.exports = {
  TEST_ATLAS_HOST,
  TEST_LOCAL_HOST,
  TEST_LOCAL_PORT,
  TEST_LOCAL_CONFIRMATION,
  TEST_DB_NAME,
  validateTestMongoTarget,
};
