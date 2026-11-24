const createMongooseOAuthTransactionStore = (OAuthTransaction) => ({
  create: (data) => OAuthTransaction.create(data),

  findByStateHash: (stateHash) => OAuthTransaction.findOne({ stateHash }).lean(),

  claimState: (stateHash, client, claimId, now, leaseUntil) =>
    OAuthTransaction.findOneAndUpdate(
      {
        stateHash,
        client,
        purpose: 'login',
        status: 'pending',
        transactionExpiresAt: { $gt: now },
      },
      {
        $set: {
          status: 'processing',
          processingClaimId: claimId,
          processingLeaseUntil: leaseUntil,
        },
      },
      { new: true, runValidators: true }
    ).lean(),

  expirePending: (id, client, now) =>
    OAuthTransaction.findOneAndUpdate(
      { _id: id, client, status: 'pending', transactionExpiresAt: { $lte: now } },
      { $set: { status: 'expired' } },
      { new: true }
    ).lean(),

  failClaim: (id, claimId, failureCode) =>
    OAuthTransaction.updateOne(
      { _id: id, status: 'processing', processingClaimId: claimId },
      { $set: { status: 'failed', failureCode }, $unset: { processingClaimId: 1, processingLeaseUntil: 1 } }
    ),

  recoverAbandoned: (stateHash, now) =>
    OAuthTransaction.findOneAndUpdate(
      { stateHash, status: 'processing', processingLeaseUntil: { $lte: now } },
      {
        $set: { status: 'failed', failureCode: 'processing_timeout' },
        $unset: { processingClaimId: 1, processingLeaseUntil: 1 },
      },
      { new: true }
    ).lean(),

  issueHandoff: ({ id, client, clientTransactionId, clientCallbackUrl, claimId, userId, handoffCodeHash, now, handoffExpiresAt }) =>
    OAuthTransaction.findOneAndUpdate(
      {
        _id: id,
        client,
        clientCallbackUrl,
        ...(client === 'android' ? { clientTransactionId } : { clientTransactionId: { $exists: false } }),
        purpose: 'login',
        status: 'processing',
        processingClaimId: claimId,
        processingLeaseUntil: { $gt: now },
        transactionExpiresAt: { $gt: now },
      },
      {
        $set: {
          status: 'handoff_issued',
          userId,
          handoffCodeHash,
          handoffExpiresAt,
          cleanupAt: new Date(handoffExpiresAt.getTime() + 24 * 60 * 60 * 1000),
        },
        $unset: { processingClaimId: 1, processingLeaseUntil: 1 },
      },
      { new: true, runValidators: true }
    ).lean(),

  findHandoff: ({ handoffCodeHash, client, clientTransactionId, codeChallenge, now }) =>
    OAuthTransaction.findOne({
      handoffCodeHash,
      client,
      ...(client === 'android' ? { clientTransactionId } : { clientTransactionId: { $exists: false } }),
      purpose: 'login',
      status: 'handoff_issued',
      codeChallenge,
      handoffExpiresAt: { $gt: now },
    }).lean(),

  consumeHandoff: ({ id, handoffCodeHash, client, clientTransactionId, codeChallenge, now }) =>
    OAuthTransaction.findOneAndUpdate(
      {
        _id: id,
        handoffCodeHash,
        client,
        ...(client === 'android' ? { clientTransactionId } : { clientTransactionId: { $exists: false } }),
        purpose: 'login',
        status: 'handoff_issued',
        codeChallenge,
        handoffExpiresAt: { $gt: now },
      },
      { $set: { status: 'exchanged', exchangedAt: now } },
      { new: true }
    ).lean(),
});

module.exports = { createMongooseOAuthTransactionStore };
