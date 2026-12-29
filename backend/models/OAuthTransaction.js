const mongoose = require('mongoose');

const oauthTransactionSchema = new mongoose.Schema(
  {
    stateHash: { type: String, required: true, unique: true },
    nonceHash: { type: String, required: true },
    client: { type: String, enum: ['web', 'android'], required: true, immutable: true },
    purpose: { type: String, enum: ['login', 'link'], default: 'login', required: true },
    redirectPath: { type: String, default: '/', required: true },
    googleCallbackUri: { type: String, required: true },
    clientCallbackUrl: { type: String, required: true, immutable: true },
    // Website transactions retain the originating allowlisted domain so the
    // common Google callback can return the handoff to the same site.
    webOrigin: { type: String, default: undefined, immutable: true },
    clientTransactionId: {
      type: String,
      required: function isAndroidTransaction() { return this.client === 'android'; },
      match: /^[A-Za-z0-9_-]{43}$/,
      immutable: true,
      default: undefined,
    },
    codeChallenge: { type: String, required: true },
    transactionExpiresAt: { type: Date, required: true, index: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'handoff_issued', 'exchanged', 'failed', 'expired'],
      default: 'pending',
      required: true,
      index: true,
    },
    processingClaimId: { type: String, default: undefined },
    processingLeaseUntil: { type: Date, default: undefined },
    handoffCodeHash: { type: String, default: undefined },
    handoffExpiresAt: { type: Date, default: undefined },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: undefined },
    initiatingUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: undefined },
    failureCode: { type: String, enum: ['cancelled', 'provider_error', 'processing_timeout'], default: undefined },
    exchangedAt: { type: Date, default: undefined },
    cleanupAt: { type: Date, required: true },
  },
  { timestamps: true }
);

oauthTransactionSchema.pre('validate', function validateClientTransactionId(next) {
  if (this.client === 'web' && this.clientTransactionId !== undefined) {
    this.invalidate('clientTransactionId', 'Website OAuth transactions must not contain an Android transaction identifier');
  }
  next();
});

oauthTransactionSchema.index({ handoffCodeHash: 1 }, { unique: true, sparse: true });
oauthTransactionSchema.index(
  { client: 1, clientTransactionId: 1 },
  { unique: true, partialFilterExpression: { clientTransactionId: { $type: 'string' } } }
);
oauthTransactionSchema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0 });
oauthTransactionSchema.index({ status: 1, processingLeaseUntil: 1 });

module.exports = mongoose.model('OAuthTransaction', oauthTransactionSchema);
