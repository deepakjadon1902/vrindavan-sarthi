const assert = require('node:assert/strict');
const test = require('node:test');
const crypto = require('node:crypto');
const express = require('express');
const mongoose = require('mongoose');

const googleOAuthV2Routes = require('../routes/googleOAuthV2.routes');
const { createGoogleOAuthV2Router, readGoogleOAuthV2Config } = googleOAuthV2Routes;
const { sha256Hex, pkceChallengeFromVerifier } = require('../utils/googleOAuthV2Crypto');
const OAuthTransaction = require('../models/OAuthTransaction');
const { createMongooseOAuthTransactionStore } = require('../utils/googleOAuthV2Store');

const TEST_VERIFIER = 'v'.repeat(43);
const TEST_CHALLENGE = pkceChallengeFromVerifier(TEST_VERIFIER);
const TEST_CLIENT_TRANSACTION_ID = Buffer.alloc(32, 7).toString('base64url');
const TEST_ANDROID_CALLBACK_URL = 'https://android-test.example/oauth/callback';
const TEST_CONFIG = Object.freeze({
  clientId: 'oauth-v2-test-client',
  clientSecret: 'oauth-v2-test-secret',
  googleCallbackUri: 'https://oauth-test.example/api/auth/google/v2/callback',
  webCallbackUrl: 'https://web-test.example/auth/google/callback',
  frontendOrigin: 'https://web-test.example',
  webOriginAllowlist: [
    'https://web-test.example',
    'https://www.vrindavansarthi.in',
    'https://www.vrindavansarthi.com',
  ],
  transactionTtlMs: 5 * 60 * 1000,
  handoffTtlMs: 2 * 60 * 1000,
  processingLeaseMs: 2 * 60 * 1000,
  cleanupRetentionMs: 24 * 60 * 60 * 1000,
});

const createMemoryStore = () => {
  const records = new Map();
  return {
    records,
    async create(record) {
      const created = { _id: new mongoose.Types.ObjectId(), ...record };
      records.set(String(created._id), created);
      return created;
    },
    async findByStateHash(stateHash) {
      return [...records.values()].find((record) => record.stateHash === stateHash) || null;
    },
    async claimState(stateHash, client, claimId, now, leaseUntil) {
      const record = [...records.values()].find((item) =>
        item.stateHash === stateHash && item.client === client && item.purpose === 'login' &&
        item.status === 'pending' && item.transactionExpiresAt > now
      );
      if (!record) return null;
      Object.assign(record, { status: 'processing', processingClaimId: claimId, processingLeaseUntil: leaseUntil });
      return record;
    },
    async expirePending(id, client, now) {
      const record = records.get(String(id));
      if (!record || record.client !== client || record.status !== 'pending' || record.transactionExpiresAt > now) return null;
      record.status = 'expired';
      return record;
    },
    async failClaim(id, claimId, failureCode) {
      const record = records.get(String(id));
      if (!record || record.status !== 'processing' || record.processingClaimId !== claimId) return null;
      Object.assign(record, { status: 'failed', failureCode });
      delete record.processingClaimId;
      delete record.processingLeaseUntil;
      return record;
    },
    async recoverAbandoned(stateHash, now) {
      const record = [...records.values()].find((item) =>
        item.stateHash === stateHash && item.status === 'processing' && item.processingLeaseUntil <= now
      );
      if (!record) return null;
      Object.assign(record, { status: 'failed', failureCode: 'processing_timeout' });
      delete record.processingClaimId;
      delete record.processingLeaseUntil;
      return record;
    },
    async issueHandoff({ id, client, clientTransactionId, clientCallbackUrl, claimId, userId, handoffCodeHash, now, handoffExpiresAt }) {
      const record = records.get(String(id));
      if (!record || record.client !== client || record.clientCallbackUrl !== clientCallbackUrl ||
        record.clientTransactionId !== clientTransactionId || record.status !== 'processing' || record.processingClaimId !== claimId ||
        record.processingLeaseUntil <= now || record.transactionExpiresAt <= now) return null;
      Object.assign(record, {
        status: 'handoff_issued', userId, handoffCodeHash, handoffExpiresAt,
        cleanupAt: new Date(handoffExpiresAt.getTime() + TEST_CONFIG.cleanupRetentionMs),
      });
      delete record.processingClaimId;
      delete record.processingLeaseUntil;
      return record;
    },
    async findHandoff({ handoffCodeHash, client, clientTransactionId, codeChallenge, now }) {
      return [...records.values()].find((record) => record.handoffCodeHash === handoffCodeHash &&
        record.client === client && record.clientTransactionId === clientTransactionId && record.purpose === 'login' && record.status === 'handoff_issued' &&
        record.codeChallenge === codeChallenge && record.handoffExpiresAt > now) || null;
    },
    async consumeHandoff({ id, handoffCodeHash, client, clientTransactionId, codeChallenge, now }) {
      const record = records.get(String(id));
      if (!record || record.handoffCodeHash !== handoffCodeHash || record.client !== client ||
        record.clientTransactionId !== clientTransactionId ||
        record.purpose !== 'login' || record.status !== 'handoff_issued' ||
        record.codeChallenge !== codeChallenge || record.handoffExpiresAt <= now) return null;
      Object.assign(record, { status: 'exchanged', exchangedAt: now });
      return record;
    },
  };
};

const createMemoryUsers = () => {
  const users = new Map();
  const returnable = (user) => user ? { ...user, toObject: () => ({ ...user }) } : null;
  const model = {
    users,
    find(filter) {
      return { limit: (count) => ({ lean: async () => [...users.values()]
        .filter((user) => user.googleId === filter.googleId).slice(0, count) }) };
    },
    findOne(filter) {
      return { lean: async () => [...users.values()].find((user) => user.email === filter.email) || null };
    },
    findById(id) {
      return { lean: async () => [...users.values()].find((user) => String(user._id) === String(id)) || null };
    },
    async updateOne(filter, update) {
      const user = [...users.values()].find((candidate) =>
        String(candidate._id) === String(filter._id) &&
        candidate.googleId === filter.googleId &&
        !candidate.avatar
      );
      if (!user) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      Object.assign(user, update.$set || {});
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    },
    async create(input) {
      if ([...users.values()].some((user) => user.email === input.email || (input.googleId && user.googleId === input.googleId))) {
        const error = new Error('Duplicate test identity');
        error.code = 11000;
        throw error;
      }
      const user = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...input };
      users.set(String(user._id), user);
      return returnable(user);
    },
  };
  return model;
};

const defaultClaims = (nonce, overrides = {}) => ({
  iss: 'https://accounts.google.com',
  aud: TEST_CONFIG.clientId,
  azp: TEST_CONFIG.clientId,
  exp: Math.floor(Date.now() / 1000) + 300,
  iat: Math.floor(Date.now() / 1000),
  nonce,
  sub: 'google-subject-test-1',
  email: 'oauth-v2-user@example.test',
  email_verified: true,
  name: 'OAuth Test User',
  picture: '',
  ...overrides,
});

const createScenario = async (options = {}) => {
  const store = createMemoryStore();
  const users = createMemoryUsers();
  let now = Date.now();
  let lastAuthorization = null;
  let lastTokenRequest = null;
  let claims = null;
  let verificationError = false;
  const claimsByToken = new Map();
  const config = { ...TEST_CONFIG, ...options.configOverrides };
  const router = createGoogleOAuthV2Router({
    UserModel: users,
    transactionStore: store,
    configProvider: () => config,
    clock: () => now,
    tokenIssuer: () => 'test-jwt-body-only',
    requireAuth: options.requireAuth || ((_req, _res, next) => next()),
    googleClientFactory: () => ({
      generateAuthUrl(authOptions) {
        lastAuthorization = authOptions;
        const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        url.searchParams.set('state', authOptions.state);
        url.searchParams.set('nonce', authOptions.nonce);
        return url.toString();
      },
      async getToken(request) {
        lastTokenRequest = request;
        return { tokens: { id_token: `mock-id-token-${request.code}` } };
      },
      async verifyIdToken({ idToken }) {
        if (verificationError) throw new Error('Mock signature verification failure');
        return { getPayload: () => claimsByToken.get(idToken) || claims };
      },
    }),
  });
  const app = express();
  app.use(express.json());
  app.use('/api/auth/google/v2', router);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const start = async (extra = {}) => {
    const url = new URL('/api/auth/google/v2/start', origin);
    url.searchParams.set('client', 'web');
    url.searchParams.set('code_challenge', TEST_CHALLENGE);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('redirect_path', '/bookings');
    for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
    return fetch(url, { redirect: 'manual' });
  };
  const startAndroid = async (extra = {}) => {
    const url = new URL('/api/auth/google/v2/start', origin);
    url.searchParams.set('client', 'android');
    url.searchParams.set('code_challenge', TEST_CHALLENGE);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('client_transaction_id', TEST_CLIENT_TRANSACTION_ID);
    for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
    return fetch(url, { redirect: 'manual' });
  };
  const begin = async () => {
    const response = await start();
    const authorizationUrl = new URL(response.headers.get('location'));
    return {
      response,
      state: authorizationUrl.searchParams.get('state'),
      nonce: authorizationUrl.searchParams.get('nonce'),
    };
  };
  const beginAndroid = async (extra = {}) => {
    const response = await startAndroid(extra);
    const authorizationUrl = response.headers.get('location') ? new URL(response.headers.get('location')) : null;
    return {
      response,
      state: authorizationUrl?.searchParams.get('state'),
      nonce: authorizationUrl?.searchParams.get('nonce'),
    };
  };
  const callback = (state, code = 'mock-provider-code') =>
    fetch(`${origin}/api/auth/google/v2/callback?${new URLSearchParams({ state, code })}`, { redirect: 'manual' });
  const setValidClaims = (nonce, overrides = {}) => { claims = defaultClaims(nonce, overrides); };
  const close = () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));

  return {
    origin, store, users, config, start, startAndroid, begin, beginAndroid, callback, close,
    setValidClaims,
    setClaims: (value) => { claims = value; },
    setClaimsForCode: (code, value) => claimsByToken.set(`mock-id-token-${code}`, value),
    setVerificationError: (value) => { verificationError = value; },
    advance: (ms) => { now += ms; },
    getNow: () => now,
    getLastAuthorization: () => lastAuthorization,
    getLastTokenRequest: () => lastTokenRequest,
  };
};

const codeFromCallback = (response) => {
  const callbackUrl = new URL(response.headers.get('location'));
  return new URLSearchParams(callbackUrl.hash.slice(1)).get('code');
};

const androidHandoffFromCallback = (response) => {
  const callbackUrl = new URL(response.headers.get('location'));
  return {
    url: callbackUrl,
    code: callbackUrl.searchParams.get('code'),
    clientTransactionId: callbackUrl.searchParams.get('client_transaction_id'),
  };
};

const exchange = (scenario, code, body = {}) => fetch(`${scenario.origin}/api/auth/google/v2/exchange`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ client: 'web', code, code_verifier: TEST_VERIFIER, ...body }),
});

test('Android partner login issues a provider PKCE challenge and accepts an approved linked partner', async (t) => {
  const scenario = await createScenario({ configOverrides: { androidCallbackUrl: TEST_ANDROID_CALLBACK_URL } });
  t.after(scenario.close);
  const partner = await scenario.users.create({
    name: 'Approved partner', email: 'approved@example.test', googleId: 'linked-partner', role: 'partner', partnerStatus: 'approved',
  });
  const start = await scenario.beginAndroid({ redirect_path: '/partner' });
  scenario.setValidClaims(start.nonce, { sub: partner.googleId, email: partner.email });
  const callback = await scenario.callback(start.state);
  const authorization = scenario.getLastAuthorization();
  const providerVerifier = scenario.getLastTokenRequest().codeVerifier;
  assert.equal(authorization.code_challenge_method, 'S256');
  assert.equal(authorization.code_challenge, pkceChallengeFromVerifier(providerVerifier));
  assert.notEqual(providerVerifier, TEST_VERIFIER);
  const { code, clientTransactionId } = androidHandoffFromCallback(callback);
  const response = await exchange(scenario, code, { client: 'android', client_transaction_id: clientTransactionId });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.user.role, 'partner');
  assert.equal(body.redirectPath, '/partner');
});

test('Android partner login cannot create an account or sign in a customer, unapproved partner, or admin', async (t) => {
  const scenario = await createScenario({ configOverrides: { androidCallbackUrl: TEST_ANDROID_CALLBACK_URL } });
  t.after(scenario.close);
  const rejected = [
    { role: 'user' },
    { role: 'partner', partnerStatus: 'pending' },
    { role: 'partner', partnerStatus: 'rejected' },
    { role: 'partner', partnerStatus: 'approved', isSuspended: true },
    { role: 'admin' },
    {},
  ];
  for (const [index, account] of rejected.entries()) {
    const email = `account-${index}@example.test`;
    const sub = `subject-${index}`;
    if (account.role) await scenario.users.create({ ...account, email, googleId: sub });
    const start = await scenario.beginAndroid({
      redirect_path: '/partner',
      client_transaction_id: Buffer.alloc(32, index + 20).toString('base64url'),
      role: 'admin',
    });
    scenario.setValidClaims(start.nonce, { sub, email });
    const { code, url } = androidHandoffFromCallback(await scenario.callback(start.state));
    assert.equal(code, null);
    assert.equal(url.searchParams.get('error'), 'partner_account_required');
  }
  assert.equal(scenario.users.users.size, rejected.length - 1);
});

test('OAuth V2 config accepts fixed HTTPS callbacks and rejects malformed destinations', () => {
  const valid = {
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_OAUTH_V2_CALLBACK_URI: 'https://backend.example/api/auth/google/v2/callback',
    GOOGLE_OAUTH_V2_WEB_CALLBACK_URL: 'https://web.example/auth/google/callback',
  };
  assert.equal(readGoogleOAuthV2Config(valid).googleCallbackUri, valid.GOOGLE_OAUTH_V2_CALLBACK_URI);
  assert.equal(readGoogleOAuthV2Config(valid).androidCallbackUrl, null);
  assert.equal(readGoogleOAuthV2Config({ ...valid, GOOGLE_OAUTH_ANDROID_CALLBACK_URL: TEST_ANDROID_CALLBACK_URL }).androidCallbackUrl, TEST_ANDROID_CALLBACK_URL);
  assert.throws(() => readGoogleOAuthV2Config({ ...valid, GOOGLE_OAUTH_V2_CALLBACK_URI: 'http://backend.example/api/auth/google/v2/callback' }));
  assert.throws(() => readGoogleOAuthV2Config({ ...valid, GOOGLE_OAUTH_V2_CALLBACK_URI: 'https://localhost/api/auth/google/v2/callback' }));
  assert.throws(() => readGoogleOAuthV2Config({ ...valid, GOOGLE_OAUTH_V2_WEB_CALLBACK_URL: 'https://web.example/elsewhere' }));
  assert.throws(() => readGoogleOAuthV2Config({ ...valid, GOOGLE_CLIENT_SECRET: '' }));
  for (const invalidAndroidUrl of [
    'http://android.example/oauth/callback',
    'https://localhost/oauth/callback',
    'https://127.0.0.1/oauth/callback',
    'https://android.example/oauth/callback?next=/evil',
    'https://android.example/oauth/callback#fragment',
    'https://user:password@android.example/oauth/callback',
    'https://android.example:8443/oauth/callback',
    'https://android.example/',
    'https://android.example/oauth%2fcallback',
    'not a url',
  ]) {
    assert.equal(readGoogleOAuthV2Config({ ...valid, GOOGLE_OAUTH_ANDROID_CALLBACK_URL: invalidAndroidUrl }).androidCallbackUrl, null);
  }
});

test('OAuth V2 allows localhost HTTP callbacks only with an explicit non-production opt-in', () => {
  const local = {
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_OAUTH_V2_CALLBACK_URI: 'http://localhost:8081/api/auth/google/v2/callback',
    GOOGLE_OAUTH_V2_WEB_CALLBACK_URL: 'http://localhost:8081/auth/google/callback',
    NODE_ENV: 'development',
    OAUTH_V2_ALLOW_LOCAL_HTTP: 'true',
  };
  const config = readGoogleOAuthV2Config(local);
  assert.equal(config.googleCallbackUri, local.GOOGLE_OAUTH_V2_CALLBACK_URI);
  assert.equal(config.webCallbackUrl, local.GOOGLE_OAUTH_V2_WEB_CALLBACK_URL);
  assert.throws(() => readGoogleOAuthV2Config({ ...local, OAUTH_V2_ALLOW_LOCAL_HTTP: 'false' }));
  assert.throws(() => readGoogleOAuthV2Config({ ...local, NODE_ENV: 'production' }));
});

test('OAuth V2 production configuration uses the canonical public website hostname', () => {
  const production = {
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    NODE_ENV: 'production',
    GOOGLE_OAUTH_V2_CALLBACK_URI: 'https://www.vrindavansarthi.com/api/auth/google/v2/callback',
    GOOGLE_OAUTH_V2_WEB_CALLBACK_URL: 'https://www.vrindavansarthi.com/auth/google/callback',
  };

  const config = readGoogleOAuthV2Config(production);
  assert.equal(config.googleCallbackUri, production.GOOGLE_OAUTH_V2_CALLBACK_URI);
  assert.equal(config.webCallbackUrl, production.GOOGLE_OAUTH_V2_WEB_CALLBACK_URL);
});

test('OAuth V2 authorization sends the exact configured production callback to Google', async (t) => {
  const callbackUri = 'https://www.vrindavansarthi.com/api/auth/google/v2/callback';
  const scenario = await createScenario({
    configOverrides: {
      googleCallbackUri: callbackUri,
      webCallbackUrl: 'https://www.vrindavansarthi.com/auth/google/callback',
    },
  });
  t.after(scenario.close);

  const started = await scenario.begin();
  assert.equal(started.response.status, 302);
  assert.equal(scenario.getLastAuthorization().redirect_uri, callbackUri);
});

test('website OAuth returns each approved domain to its own callback origin', async (t) => {
  for (const origin of ['https://www.vrindavansarthi.in', 'https://www.vrindavansarthi.com']) {
    const scenario = await createScenario({
      configOverrides: {
        frontendOrigin: 'https://www.vrindavansarthi.com',
        webOriginAllowlist: [
          'https://www.vrindavansarthi.in',
          'https://www.vrindavansarthi.com',
        ],
      },
    });
    t.after(scenario.close);
    const started = await scenario.start({ site_origin: origin });
    assert.equal(started.status, 302);
    const authorization = new URL(started.headers.get('location'));
    const state = authorization.searchParams.get('state');
    scenario.setValidClaims(state && authorization.searchParams.get('nonce'));
    const callback = await scenario.callback(state);
    const handoff = new URL(callback.headers.get('location'));
    assert.equal(handoff.origin, origin);
    assert.equal(handoff.pathname, '/auth/google/callback');
    assert.match(handoff.hash, /^#code=[A-Za-z0-9_-]{43}$/);
  }
});

test('website OAuth rejects an unallowlisted return origin', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const response = await scenario.start({ site_origin: 'https://attacker.example' });
  assert.equal(response.status, 400);
  assert.equal(scenario.store.records.size, 0);
});

test('website OAuth handoff is bound to the originating domain session', async (t) => {
  const scenario = await createScenario({
    configOverrides: {
      frontendOrigin: 'https://www.vrindavansarthi.com',
      webOriginAllowlist: [
        'https://www.vrindavansarthi.in',
        'https://www.vrindavansarthi.com',
      ],
    },
  });
  t.after(scenario.close);

  const started = await scenario.start({ site_origin: 'https://www.vrindavansarthi.in' });
  const authorization = new URL(started.headers.get('location'));
  scenario.setValidClaims(authorization.searchParams.get('nonce'));
  const callback = await scenario.callback(authorization.searchParams.get('state'));
  const code = codeFromCallback(callback);

  const wrongDomain = await exchange(scenario, code, { site_origin: 'https://www.vrindavansarthi.com' });
  assert.equal(wrongDomain.status, 400);

  const correctDomain = await exchange(scenario, code, { site_origin: 'https://www.vrindavansarthi.in' });
  assert.equal(correctDomain.status, 200);
});

test('start creates hashed state and nonce; web remains available without Android configuration', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const invalid = await scenario.start({ client: 'android' });
  assert.equal(invalid.status, 503);
  const started = await scenario.begin();
  assert.equal(started.response.status, 302);
  assert.match(started.state, /^[A-Za-z0-9_-]{43}$/);
  assert.match(started.nonce, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(scenario.store.records.size, 1);
  const transaction = [...scenario.store.records.values()][0];
  assert.equal(transaction.stateHash, sha256Hex(started.state));
  assert.equal(transaction.nonceHash, sha256Hex(started.nonce));
  assert.notEqual(transaction.stateHash, started.state);
  assert.notEqual(transaction.nonceHash, started.nonce);
  assert.equal(transaction.codeChallenge, TEST_CHALLENGE);
  assert.equal(transaction.status, 'pending');
});

test('Android start requires a configured callback, S256 PKCE, and a strict client transaction ID', async (t) => {
  const scenario = await createScenario({ configOverrides: { androidCallbackUrl: TEST_ANDROID_CALLBACK_URL } });
  t.after(scenario.close);
  const missingId = await scenario.startAndroid({ client_transaction_id: '' });
  assert.equal(missingId.status, 400);
  const malformedId = await scenario.startAndroid({ client_transaction_id: 'too-short' });
  assert.equal(malformedId.status, 400);
  const badMethod = await scenario.startAndroid({ code_challenge_method: 'plain' });
  assert.equal(badMethod.status, 400);
  const suppliedCallback = await scenario.startAndroid({ callback_url: 'https://attacker.example/callback' });
  assert.equal(suppliedCallback.status, 400);

  const started = await scenario.beginAndroid();
  assert.equal(started.response.status, 302);
  const transaction = [...scenario.store.records.values()][0];
  assert.equal(transaction.client, 'android');
  assert.equal(transaction.clientTransactionId, TEST_CLIENT_TRANSACTION_ID);
  assert.equal(transaction.clientCallbackUrl, TEST_ANDROID_CALLBACK_URL);
  assert.equal(Object.hasOwn(transaction, 'code_verifier'), false);
  assert.equal(Object.hasOwn(transaction, 'nonce'), false);
  assert.equal(Object.hasOwn(transaction, 'state'), false);
});

test('valid callback issues fragment handoff; exchange requires PKCE and succeeds once', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const started = await scenario.begin();
  scenario.setValidClaims(started.nonce);
  const callbackResponse = await scenario.callback(started.state);
  assert.equal(callbackResponse.status, 302);
  const callbackUrl = new URL(callbackResponse.headers.get('location'));
  assert.equal(callbackUrl.origin, 'https://web-test.example');
  assert.equal(callbackUrl.pathname, '/auth/google/callback');
  assert.equal(callbackUrl.search, '');
  assert.ok(codeFromCallback(callbackResponse));
  assert.equal(callbackUrl.hash.includes('token='), false);
  assert.equal(callbackResponse.headers.get('cache-control').includes('no-store'), true);
  assert.equal(scenario.users.users.size, 1);
  const user = [...scenario.users.users.values()][0];
  assert.equal(user.role, 'user');
  assert.equal(user.googleId, 'google-subject-test-1');

  const code = codeFromCallback(callbackResponse);
  const wrongVerifier = await exchange(scenario, code, { code_verifier: 'x'.repeat(43) });
  assert.equal(wrongVerifier.status, 400);
  const success = await exchange(scenario, code);
  assert.equal(success.status, 200);
  assert.equal(success.headers.get('cache-control').includes('no-store'), true);
  const payload = await success.json();
  assert.equal(payload.token, 'test-jwt-body-only');
  assert.equal(payload.user.role, 'user');
  assert.equal(payload.redirectPath, '/bookings');
  const replay = await exchange(scenario, code);
  assert.equal(replay.status, 400);
});

test('Google profile photos are saved, backfilled only when empty, and returned to clients', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const googlePicture = 'https://lh3.googleusercontent.com/a/test-photo=s96-c';

  const first = await scenario.begin();
  scenario.setValidClaims(first.nonce, { picture: googlePicture });
  const firstCallback = await scenario.callback(first.state);
  const firstCode = codeFromCallback(firstCallback);
  const firstUser = [...scenario.users.users.values()][0];
  assert.equal(firstUser.avatar, googlePicture);
  const firstExchange = await exchange(scenario, firstCode);
  assert.equal((await firstExchange.json()).user.avatar, googlePicture);

  const linked = await scenario.users.create({
    name: 'Existing Google User',
    email: 'existing-google@example.test',
    googleId: 'existing-google-subject',
    role: 'user',
    authProvider: 'google',
  });
  const second = await scenario.begin();
  scenario.setValidClaims(second.nonce, {
    sub: linked.googleId,
    email: linked.email,
    picture: googlePicture,
  });
  const secondCallback = await scenario.callback(second.state);
  assert.ok(codeFromCallback(secondCallback));
  assert.equal(scenario.users.users.get(String(linked._id)).avatar, googlePicture);

  const customPicture = 'https://res.cloudinary.com/example/image/upload/custom-avatar.jpg';
  const custom = await scenario.users.create({
    name: 'Custom Avatar User',
    email: 'custom-avatar@example.test',
    googleId: 'custom-avatar-subject',
    avatar: customPicture,
    role: 'user',
    authProvider: 'google',
  });
  const third = await scenario.begin();
  scenario.setValidClaims(third.nonce, {
    sub: custom.googleId,
    email: custom.email,
    picture: googlePicture,
  });
  const thirdCallback = await scenario.callback(third.state);
  assert.ok(codeFromCallback(thirdCallback));
  assert.equal(custom.avatar, customPicture);
});

test('Android callback and exchange use the configured App Link, client transaction ID, and PKCE', async (t) => {
  const scenario = await createScenario({ configOverrides: { androidCallbackUrl: TEST_ANDROID_CALLBACK_URL } });
  t.after(scenario.close);
  const started = await scenario.beginAndroid();
  scenario.setValidClaims(started.nonce);
  const callbackResponse = await scenario.callback(started.state);
  assert.equal(callbackResponse.status, 302);

  const handoff = androidHandoffFromCallback(callbackResponse);
  assert.equal(handoff.url.origin, 'https://android-test.example');
  assert.equal(handoff.url.pathname, '/oauth/callback');
  assert.equal(handoff.url.hash, '');
  assert.equal(handoff.clientTransactionId, TEST_CLIENT_TRANSACTION_ID);
  assert.match(handoff.code, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual([...handoff.url.searchParams.keys()].sort(), ['client_transaction_id', 'code']);
  assert.equal(handoff.url.href.includes('test-jwt-body-only'), false);
  assert.equal(handoff.url.href.includes('mock-id-token'), false);
  assert.equal(callbackResponse.headers.get('cache-control').includes('no-store'), true);

  const exchangeAndroid = (body = {}) => exchange(scenario, handoff.code, {
    client: 'android',
    client_transaction_id: TEST_CLIENT_TRANSACTION_ID,
    ...body,
  });
  const wrongId = await exchangeAndroid({ client_transaction_id: Buffer.alloc(32, 8).toString('base64url') });
  assert.equal(wrongId.status, 400);
  const wrongClient = await exchange(scenario, handoff.code);
  assert.equal(wrongClient.status, 400);
  const wrongVerifier = await exchangeAndroid({ code_verifier: 'x'.repeat(43) });
  assert.equal(wrongVerifier.status, 400);
  const concurrent = await Promise.all([exchangeAndroid(), exchangeAndroid()]);
  assert.equal(concurrent.filter((response) => response.status === 200).length, 1);
  assert.equal(concurrent.filter((response) => response.status === 400).length, 1);
  const success = concurrent.find((response) => response.status === 200);
  assert.equal(success.headers.get('cache-control').includes('no-store'), true);
  assert.equal((await success.json()).token, 'test-jwt-body-only');
  assert.equal((await exchangeAndroid()).status, 400);
});

test('Android provider errors return only safe parameters to the configured callback', async (t) => {
  const scenario = await createScenario({ configOverrides: { androidCallbackUrl: TEST_ANDROID_CALLBACK_URL } });
  t.after(scenario.close);
  const started = await scenario.beginAndroid();
  const response = await fetch(
    `${scenario.origin}/api/auth/google/v2/callback?${new URLSearchParams({ state: started.state, error: 'access_denied', error_description: 'private provider details' })}`,
    { redirect: 'manual' }
  );
  assert.equal(response.status, 302);
  const callbackUrl = new URL(response.headers.get('location'));
  assert.equal(callbackUrl.origin, 'https://android-test.example');
  assert.equal(callbackUrl.pathname, '/oauth/callback');
  assert.equal(callbackUrl.searchParams.get('client_transaction_id'), TEST_CLIENT_TRANSACTION_ID);
  assert.equal(callbackUrl.searchParams.get('error'), 'oauth_cancelled');
  assert.equal(callbackUrl.searchParams.has('error_description'), false);
  assert.equal(callbackUrl.searchParams.has('code'), false);
});

test('Android callback rejects a changed configured destination and replayed state', async (t) => {
  const scenario = await createScenario({ configOverrides: { androidCallbackUrl: TEST_ANDROID_CALLBACK_URL } });
  t.after(scenario.close);
  const started = await scenario.beginAndroid();
  scenario.setValidClaims(started.nonce);
  scenario.config.androidCallbackUrl = 'https://replacement-test.example/other/callback';
  const changedDestination = await scenario.callback(started.state);
  assert.equal(changedDestination.status, 400);
  assert.equal(changedDestination.headers.get('location'), null);
  const record = [...scenario.store.records.values()][0];
  assert.equal(record.status, 'pending');

  scenario.config.androidCallbackUrl = TEST_ANDROID_CALLBACK_URL;
  const firstCallback = await scenario.callback(started.state);
  assert.equal(firstCallback.status, 302);
  const replay = await scenario.callback(started.state);
  assert.equal(replay.status, 400);
});

test('Android expired transactions and handoffs remain unusable', async (t) => {
  const scenario = await createScenario({ configOverrides: { androidCallbackUrl: TEST_ANDROID_CALLBACK_URL } });
  t.after(scenario.close);

  const expiredTransaction = await scenario.beginAndroid();
  scenario.advance(TEST_CONFIG.transactionTtlMs + 1);
  const expiredStateResponse = await scenario.callback(expiredTransaction.state);
  const expiredStateUrl = new URL(expiredStateResponse.headers.get('location'));
  assert.equal(expiredStateResponse.status, 302);
  assert.equal(expiredStateUrl.origin, 'https://android-test.example');
  assert.equal(expiredStateUrl.searchParams.get('client_transaction_id'), TEST_CLIENT_TRANSACTION_ID);
  assert.equal(expiredStateUrl.searchParams.get('error'), 'oauth_expired');

  const activeTransaction = await scenario.beginAndroid({ client_transaction_id: Buffer.alloc(32, 9).toString('base64url') });
  scenario.setValidClaims(activeTransaction.nonce, { sub: 'expired-handoff-subject', email: 'expired-handoff@example.test' });
  const callbackResponse = await scenario.callback(activeTransaction.state);
  const handoff = androidHandoffFromCallback(callbackResponse);
  scenario.advance(TEST_CONFIG.handoffTtlMs + 1);
  const expiredHandoff = await exchange(scenario, handoff.code, {
    client: 'android',
    client_transaction_id: handoff.clientTransactionId,
  });
  assert.equal(expiredHandoff.status, 400);
});

test('OAuth transaction model requires immutable Android client binding', async () => {
  const base = {
    stateHash: 'a'.repeat(64),
    nonceHash: 'b'.repeat(64),
    purpose: 'login',
    redirectPath: '/',
    googleCallbackUri: TEST_CONFIG.googleCallbackUri,
    clientCallbackUrl: TEST_CONFIG.webCallbackUrl,
    codeChallenge: TEST_CHALLENGE,
    transactionExpiresAt: new Date(Date.now() + 60_000),
    cleanupAt: new Date(Date.now() + 24 * 60 * 60_000),
  };
  let missingAndroidId;
  try { await new OAuthTransaction({ ...base, client: 'android' }).validate(); } catch (error) { missingAndroidId = error; }
  assert.equal(missingAndroidId.errors.clientTransactionId.kind, 'required');
  let malformedAndroidId;
  try { await new OAuthTransaction({ ...base, client: 'android', clientTransactionId: 'not-random-enough' }).validate(); } catch (error) { malformedAndroidId = error; }
  assert.equal(malformedAndroidId.errors.clientTransactionId.kind, 'regexp');
  const android = new OAuthTransaction({ ...base, client: 'android', clientCallbackUrl: TEST_ANDROID_CALLBACK_URL, clientTransactionId: TEST_CLIENT_TRANSACTION_ID });
  await android.validate();
  const web = new OAuthTransaction({ ...base, client: 'web' });
  await web.validate();
  assert.equal(web.clientTransactionId, undefined);
  assert.equal(Object.hasOwn(web.toObject(), 'clientTransactionId'), false);
  let webWithAndroidId;
  try { await new OAuthTransaction({ ...base, client: 'web', clientTransactionId: TEST_CLIENT_TRANSACTION_ID }).validate(); } catch (error) { webWithAndroidId = error; }
  assert.match(webWithAndroidId.errors.clientTransactionId.message, /must not contain/);
  assert.equal(OAuthTransaction.schema.path('client').options.immutable, true);
  assert.equal(OAuthTransaction.schema.path('clientCallbackUrl').options.immutable, true);
  assert.equal(OAuthTransaction.schema.path('clientTransactionId').options.immutable, true);
  assert.equal(OAuthTransaction.schema.indexes().some(([keys, options]) =>
    keys.client === 1 && keys.clientTransactionId === 1 && options.unique === true
  ), true);
});

test('Mongoose transaction store applies client-bound filters and atomic one-time consumption', async () => {
  const calls = [];
  const model = {
    findOne(filter) {
      calls.push({ method: 'findOne', filter });
      return { lean: async () => null };
    },
    findOneAndUpdate(filter, update, options) {
      calls.push({ method: 'findOneAndUpdate', filter, update, options });
      return { lean: async () => null };
    },
  };
  const store = createMongooseOAuthTransactionStore(model);
  const now = new Date();
  const later = new Date(now.getTime() + 60_000);

  await store.claimState('state-hash', 'android', 'claim-id', now, later);
  assert.equal(calls[0].filter.client, 'android');
  assert.equal(calls[0].filter.status, 'pending');
  assert.deepEqual(calls[0].filter.transactionExpiresAt, { $gt: now });

  await store.issueHandoff({
    id: 'transaction-id', client: 'android', clientTransactionId: TEST_CLIENT_TRANSACTION_ID,
    clientCallbackUrl: TEST_ANDROID_CALLBACK_URL, claimId: 'claim-id', userId: 'user-id',
    handoffCodeHash: 'code-hash', now, handoffExpiresAt: later,
  });
  const issued = calls[1];
  assert.equal(issued.filter.client, 'android');
  assert.equal(issued.filter.clientTransactionId, TEST_CLIENT_TRANSACTION_ID);
  assert.equal(issued.filter.clientCallbackUrl, TEST_ANDROID_CALLBACK_URL);
  assert.equal(issued.filter.processingClaimId, 'claim-id');
  assert.equal(issued.update.$set.status, 'handoff_issued');
  assert.equal(issued.update.$set.handoffCodeHash, 'code-hash');

  await store.findHandoff({
    handoffCodeHash: 'code-hash', client: 'web', codeChallenge: TEST_CHALLENGE, now,
  });
  assert.deepEqual(calls[2].filter.clientTransactionId, { $exists: false });

  await store.consumeHandoff({
    id: 'transaction-id', handoffCodeHash: 'code-hash', client: 'android',
    clientTransactionId: TEST_CLIENT_TRANSACTION_ID, codeChallenge: TEST_CHALLENGE, now,
  });
  const consumed = calls[3];
  assert.equal(consumed.filter.client, 'android');
  assert.equal(consumed.filter.clientTransactionId, TEST_CLIENT_TRANSACTION_ID);
  assert.equal(consumed.filter.status, 'handoff_issued');
  assert.deepEqual(consumed.filter.handoffExpiresAt, { $gt: now });
  assert.equal(consumed.update.$set.status, 'exchanged');
});

test('invalid, missing, expired, reused, and concurrently replayed state is rejected', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const missing = await fetch(`${scenario.origin}/api/auth/google/v2/callback`, { redirect: 'manual' });
  assert.equal(missing.status, 400);
  const first = await scenario.begin();
  scenario.setValidClaims(first.nonce);
  const badState = await scenario.callback(`${first.state[0] === 'A' ? 'B' : 'A'}${first.state.slice(1)}`);
  assert.equal(badState.status, 400);
  const concurrent = await Promise.all([scenario.callback(first.state), scenario.callback(first.state)]);
  assert.equal(concurrent.filter((response) => response.status === 302).length, 1);
  assert.equal(concurrent.filter((response) => response.status === 400).length, 1);

  const expired = await scenario.begin();
  scenario.advance(TEST_CONFIG.transactionTtlMs + 1);
  const expiredResponse = await scenario.callback(expired.state);
  assert.equal(expiredResponse.status, 302);
  assert.equal(new URL(expiredResponse.headers.get('location')).hash.includes('oauth_expired'), true);

  const abandoned = await scenario.begin();
  const abandonedRecord = [...scenario.store.records.values()].find((record) => record.stateHash === sha256Hex(abandoned.state));
  Object.assign(abandonedRecord, {
    status: 'processing',
    processingClaimId: 'previous-worker',
    processingLeaseUntil: new Date(scenario.getNow() - 1),
  });
  const recovered = await scenario.callback(abandoned.state);
  assert.equal(recovered.status, 400);
  assert.equal(abandonedRecord.status, 'failed');
  assert.equal(abandonedRecord.failureCode, 'processing_timeout');
});

test('invalid Google claims and signature failures do not issue a handoff or create accounts', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const invalidCases = [
    { name: 'issuer', overrides: { iss: 'https://attacker.example' } },
    { name: 'audience', overrides: { aud: 'other-client' } },
    { name: 'expired token', overrides: { exp: 1 } },
    { name: 'unverified email', overrides: { email_verified: false } },
    { name: 'empty subject', overrides: { sub: '' } },
    { name: 'altered nonce', overrides: { nonce: 'wrong-nonce' } },
  ];
  for (const scenarioCase of invalidCases) {
    const started = await scenario.begin();
    scenario.setValidClaims(started.nonce, scenarioCase.overrides);
    const response = await scenario.callback(started.state);
    assert.equal(response.status, 302, scenarioCase.name);
    assert.equal(new URL(response.headers.get('location')).hash.includes('oauth_failed'), true, scenarioCase.name);
  }
  const signed = await scenario.begin();
  scenario.setValidClaims(signed.nonce);
  scenario.setVerificationError(true);
  const signatureFailure = await scenario.callback(signed.state);
  assert.equal(new URL(signatureFailure.headers.get('location')).hash.includes('oauth_failed'), true);
  assert.equal(scenario.users.users.size, 0);
  assert.equal([...scenario.store.records.values()].some((record) => record.status === 'handoff_issued'), false);
});

test('email matches require explicit linking; an existing Google subject preserves its account role', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  await scenario.users.create({ _id: new mongoose.Types.ObjectId(), name: 'Existing', email: 'oauth-v2-user@example.test', role: 'user', authProvider: 'local' });
  const byEmail = await scenario.begin();
  scenario.setValidClaims(byEmail.nonce);
  const linkedRequired = await scenario.callback(byEmail.state);
  assert.equal(new URL(linkedRequired.headers.get('location')).hash.includes('account_link_required'), true);
  assert.equal(scenario.users.users.size, 1);

  await scenario.users.create({ _id: new mongoose.Types.ObjectId(), name: 'Conflicting', email: 'conflict@example.test', googleId: 'different-google-subject', role: 'user', authProvider: 'google' });
  const conflict = await scenario.begin();
  scenario.setValidClaims(conflict.nonce, { sub: 'incoming-google-subject', email: 'conflict@example.test' });
  const conflictResponse = await scenario.callback(conflict.state);
  assert.equal(new URL(conflictResponse.headers.get('location')).hash.includes('oauth_failed'), true);
  assert.equal(scenario.users.users.size, 2);

  const partner = await scenario.users.create({ _id: new mongoose.Types.ObjectId(), name: 'Partner', email: 'partner@example.test', googleId: 'known-google-subject', role: 'partner', authProvider: 'google' });
  const bySubject = await scenario.begin();
  scenario.setValidClaims(bySubject.nonce, { sub: 'known-google-subject', email: partner.email });
  const authenticated = await scenario.callback(bySubject.state);
  assert.ok(codeFromCallback(authenticated));
  assert.equal(scenario.users.users.size, 3);
});

test('parallel first sign-ins for one Google subject converge on one account', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const [first, second] = await Promise.all([scenario.begin(), scenario.begin()]);
  const firstCode = 'provider-code-one';
  const secondCode = 'provider-code-two';
  scenario.setClaimsForCode(firstCode, defaultClaims(first.nonce));
  scenario.setClaimsForCode(secondCode, defaultClaims(second.nonce));
  const responses = await Promise.all([
    scenario.callback(first.state, firstCode),
    scenario.callback(second.state, secondCode),
  ]);
  assert.equal(responses.every((response) => response.status === 302), true);
  assert.equal(responses.every((response) => Boolean(codeFromCallback(response))), true);
  assert.equal(scenario.users.users.size, 1);
  assert.equal([...scenario.store.records.values()].filter((record) => record.status === 'handoff_issued').length, 2);
});

test('expired and wrong-client handoffs fail, and concurrent exchanges return a token only once', async (t) => {
  const scenario = await createScenario();
  t.after(scenario.close);
  const expiredStart = await scenario.begin();
  scenario.setValidClaims(expiredStart.nonce);
  const expiredCallback = await scenario.callback(expiredStart.state);
  const expiredCode = codeFromCallback(expiredCallback);
  scenario.advance(TEST_CONFIG.handoffTtlMs + 1);
  const expiredExchange = await exchange(scenario, expiredCode);
  assert.equal(expiredExchange.status, 400);

  const next = await scenario.begin();
  scenario.setValidClaims(next.nonce, { sub: 'second-subject', email: 'second@example.test' });
  const callbackResponse = await scenario.callback(next.state);
  const code = codeFromCallback(callbackResponse);
  const wrongClient = await exchange(scenario, code, { client: 'android' });
  assert.equal(wrongClient.status, 400);
  const concurrent = await Promise.all([exchange(scenario, code), exchange(scenario, code)]);
  assert.equal(concurrent.filter((response) => response.status === 200).length, 1);
  assert.equal(concurrent.filter((response) => response.status === 400).length, 1);
});

test('link start requires authentication and explicitly waits for reauthentication support', async (t) => {
  const scenario = await createScenario({ requireAuth: (_req, res) => res.status(401).json({ success: false }) });
  const unauthorized = await fetch(`${scenario.origin}/api/auth/google/v2/link/start`, { method: 'POST' });
  assert.equal(unauthorized.status, 401);
  await scenario.close();

  const authenticatedScenario = await createScenario({ requireAuth: (_req, _res, next) => next() });
  t.after(authenticatedScenario.close);
  const unavailable = await fetch(`${authenticatedScenario.origin}/api/auth/google/v2/link/start`, { method: 'POST' });
  assert.equal(unavailable.status, 501);
  assert.equal((await unavailable.json()).error, 'reauthentication_required');
  assert.equal(authenticatedScenario.store.records.size, 0);
});
