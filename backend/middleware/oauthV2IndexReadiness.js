const mongoose = require('mongoose');
const User = require('../models/User');
const OAuthTransaction = require('../models/OAuthTransaction');

const hasKey = (index, expected) => {
  const keys = Object.entries(index?.key || {});
  return keys.length === expected.length && expected.every(([key, direction], position) =>
    keys[position]?.[0] === key && keys[position]?.[1] === direction
  );
};

const hasIndex = (indexes, expectedKey, predicate = () => true) =>
  indexes.some((index) => hasKey(index, expectedKey) && predicate(index));

const areOAuthV2IndexesReady = ({ userIndexes = [], transactionIndexes = [] } = {}) =>
  hasIndex(userIndexes, [['googleId', 1]], (index) =>
    index.name === 'google_subject_unique' && index.unique === true && index.sparse === true
  ) &&
  hasIndex(transactionIndexes, [['stateHash', 1]], (index) => index.unique === true) &&
  hasIndex(transactionIndexes, [['handoffCodeHash', 1]], (index) => index.unique === true && index.sparse === true) &&
  hasIndex(transactionIndexes, [['client', 1], ['clientTransactionId', 1]], (index) =>
    index.unique === true && index.partialFilterExpression?.clientTransactionId?.$type === 'string'
  ) &&
  hasIndex(transactionIndexes, [['cleanupAt', 1]], (index) => Number(index.expireAfterSeconds) === 0);

const unavailable = (res) => res.status(503).json({
  success: false,
  code: 'OAUTH_INDEXES_NOT_READY',
  message: 'Google sign-in is temporarily unavailable.',
});

const createOAuthV2IndexReadinessMiddleware = ({
  connection = mongoose.connection,
  readUserIndexes = () => User.collection.indexes(),
  readTransactionIndexes = () => OAuthTransaction.collection.indexes(),
} = {}) => async (_req, res, next) => {
  if (connection.readyState !== 1) return unavailable(res);

  try {
    const [userIndexes, transactionIndexes] = await Promise.all([
      readUserIndexes(),
      readTransactionIndexes(),
    ]);
    if (!areOAuthV2IndexesReady({ userIndexes, transactionIndexes })) return unavailable(res);
    return next();
  } catch {
    // Fail closed without returning database metadata or provider details.
    return unavailable(res);
  }
};

module.exports = createOAuthV2IndexReadinessMiddleware();
module.exports.createOAuthV2IndexReadinessMiddleware = createOAuthV2IndexReadinessMiddleware;
module.exports.areOAuthV2IndexesReady = areOAuthV2IndexesReady;
