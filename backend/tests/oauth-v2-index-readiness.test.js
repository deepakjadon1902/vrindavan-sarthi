const assert = require('node:assert/strict');
const test = require('node:test');
const {
  areOAuthV2IndexesReady,
  createOAuthV2IndexReadinessMiddleware,
} = require('../middleware/oauthV2IndexReadiness');

const userIndexes = [
  { name: '_id_', key: { _id: 1 } },
  { name: 'google_subject_unique', key: { googleId: 1 }, unique: true, sparse: true },
];

const transactionIndexes = [
  { name: '_id_', key: { _id: 1 } },
  { name: 'stateHash_1', key: { stateHash: 1 }, unique: true },
  { name: 'handoffCodeHash_1', key: { handoffCodeHash: 1 }, unique: true, sparse: true },
  {
    name: 'client_1_clientTransactionId_1',
    key: { client: 1, clientTransactionId: 1 },
    unique: true,
    partialFilterExpression: { clientTransactionId: { $type: 'string' } },
  },
  { name: 'cleanupAt_1', key: { cleanupAt: 1 }, expireAfterSeconds: 0 },
];

const invoke = async (middleware, readyState = 1) => {
  let nextCalled = false;
  let response;
  const res = {
    status(code) {
      response = { status: code };
      return this;
    },
    json(body) {
      response.body = body;
      return response;
    },
  };
  await middleware({}, res, () => { nextCalled = true; });
  return { nextCalled, response, readyState };
};

test('OAuth V2 index readiness accepts only every required security index', () => {
  assert.equal(areOAuthV2IndexesReady({ userIndexes, transactionIndexes }), true);
  assert.equal(areOAuthV2IndexesReady({ userIndexes, transactionIndexes: transactionIndexes.slice(0, -1) }), false);
  assert.equal(areOAuthV2IndexesReady({ userIndexes: [], transactionIndexes }), false);
});

test('OAuth V2 request gate continues only when required indexes are present', async () => {
  const middleware = createOAuthV2IndexReadinessMiddleware({
    connection: { readyState: 1 },
    readUserIndexes: async () => userIndexes,
    readTransactionIndexes: async () => transactionIndexes,
  });

  const result = await invoke(middleware);
  assert.equal(result.nextCalled, true);
  assert.equal(result.response, undefined);
});

test('OAuth V2 request gate fails closed for missing indexes, disconnected MongoDB, and inspection errors', async () => {
  const cases = [
    createOAuthV2IndexReadinessMiddleware({
      connection: { readyState: 1 },
      readUserIndexes: async () => userIndexes,
      readTransactionIndexes: async () => transactionIndexes.slice(0, -1),
    }),
    createOAuthV2IndexReadinessMiddleware({
      connection: { readyState: 0 },
      readUserIndexes: async () => userIndexes,
      readTransactionIndexes: async () => transactionIndexes,
    }),
    createOAuthV2IndexReadinessMiddleware({
      connection: { readyState: 1 },
      readUserIndexes: async () => { throw new Error('inspection failed'); },
      readTransactionIndexes: async () => transactionIndexes,
    }),
  ];

  for (const middleware of cases) {
    const result = await invoke(middleware);
    assert.equal(result.nextCalled, false);
    assert.equal(result.response.status, 503);
    assert.equal(result.response.body.code, 'OAUTH_INDEXES_NOT_READY');
  }
});
