'use strict';

const trustedOwnershipTrackers = new WeakSet();

const createTestRunOwnership = ({ runId, trackedIds, mongoose }) => {
  if (!runId || !(trackedIds instanceof Map) || !mongoose?.Types?.ObjectId) {
    throw new TypeError('A unique run id, tracking map, and Mongoose ObjectId constructor are required');
  }

  const ownedIdsByModel = new Map();
  const registeredRunKeys = new Set();
  const pendingNewDocuments = new WeakMap();

  const idString = (id) => {
    if (id && typeof id.toHexString === 'function') return id.toHexString();
    if (typeof id === 'string' && id.length > 0) return id;
    return null;
  };

  const rememberConfirmedInsert = (Model, id) => {
    const normalizedId = idString(id);
    if (typeof Model !== 'function' || !normalizedId) {
      throw new TypeError('Cannot track a test fixture without a model and confirmed document id');
    }

    if (!ownedIdsByModel.has(Model)) ownedIdsByModel.set(Model, new Map());
    const modelOwnedIds = ownedIdsByModel.get(Model);
    const existingOwner = modelOwnedIds.get(normalizedId);
    if (existingOwner && existingOwner !== runId) {
      throw new Error('Refusing to claim a document owned by another test run');
    }
    modelOwnedIds.set(normalizedId, runId);

    if (!trackedIds.has(Model)) trackedIds.set(Model, new Map());
    trackedIds.get(Model).set(normalizedId, runId);
  };

  const ownsId = (Model, id) => {
    const normalizedId = idString(id);
    return Boolean(normalizedId && ownedIdsByModel.get(Model)?.get(normalizedId) === runId);
  };

  const saveOwned = async (Model, document) => {
    if (typeof Model !== 'function' || !document || !(document instanceof Model) || typeof document.save !== 'function') {
      throw new TypeError('Only a new Mongoose document of the supplied model can be tracked');
    }

    // Saving an existing document remains allowed for fixture behavior, but it
    // never creates ownership. Only a confirmed insert from isNew=true can.
    if (!document.isNew) return document.save();

    if (!document._id) document._id = new mongoose.Types.ObjectId();
    const idAtInsert = idString(document._id);
    if (!idAtInsert) throw new Error('Refusing to save a fixture with an invalid id');
    pendingNewDocuments.set(document, { Model, idAtInsert });

    try {
      const result = await document.save();
      const pending = pendingNewDocuments.get(document);
      if (!pending || pending.Model !== Model || document.isNew || idString(document._id) !== idAtInsert) {
        throw new Error('Mongoose did not confirm the expected new test fixture; ownership was not recorded');
      }
      rememberConfirmedInsert(Model, idAtInsert);
      return result;
    } finally {
      pendingNewDocuments.delete(document);
    }
  };

  const createOwned = async (Model, values) => {
    const document = new Model(values);
    if (!document.isNew) throw new Error('Refusing to track a non-new fixture document');
    if (!document._id) document._id = new mongoose.Types.ObjectId();
    await saveOwned(Model, document);
    return document;
  };

  const createOwnedMany = async (Model, valuesList) => {
    const documents = [];
    for (const values of valuesList) documents.push(await createOwned(Model, values));
    return documents;
  };

  const registerRunKey = (key) => {
    if (typeof key !== 'string' || key.length === 0 || /\s/.test(key)) {
      throw new TypeError('A non-empty run-specific key is required');
    }
    const hasRunNamespace = key.startsWith(`${runId}-`) || key.startsWith(`${runId}:`) ||
      key.includes(`:${runId}:`) || key.endsWith(`:${runId}`);
    if (!hasRunNamespace) throw new Error('Refusing to register a key outside this test run namespace');
    registeredRunKeys.add(key);
    return key;
  };

  const trackRelated = (Model, documents, evidence = {}) => {
    const relatedDocuments = Array.isArray(documents) ? documents : documents ? [documents] : [];
    const references = evidence.references || [];
    const runKeyFields = evidence.runKeyFields || [];
    if (typeof Model !== 'function' || !Array.isArray(references) || !Array.isArray(runKeyFields)) {
      throw new TypeError('Related-document tracking requires a model and explicit ownership evidence');
    }
    for (const reference of references) {
      if (!reference || typeof reference.field !== 'string' || typeof reference.Model !== 'function') {
        throw new TypeError('Related-document references require a field and trusted model');
      }
    }
    if (runKeyFields.some((field) => typeof field !== 'string' || !field)) {
      throw new TypeError('Related-document run-key evidence requires field names');
    }
    if (!references.length && !runKeyFields.length && relatedDocuments.length) {
      throw new Error('Refusing to track related documents without ownership evidence');
    }

    const confirmed = [];
    for (const document of relatedDocuments) {
      const normalizedId = idString(document?._id);
      if (!normalizedId) throw new Error('Refusing to track a related document without an exact id');

      let hasOwnedReference = false;
      for (const { field, Model: referencedModel } of references) {
        const rawValue = document[field];
        const values = Array.isArray(rawValue) ? rawValue : [rawValue];
        if (values.some((value) => ownsId(referencedModel, value?._id || value))) {
          hasOwnedReference = true;
          break;
        }
      }

      let hasRegisteredRunKey = false;
      for (const field of runKeyFields) {
        const rawValue = document[field];
        const values = Array.isArray(rawValue) ? rawValue : [rawValue];
        if (values.some((value) => typeof value === 'string' && registeredRunKeys.has(value))) {
          hasRegisteredRunKey = true;
          break;
        }
      }

      if (!hasOwnedReference && !hasRegisteredRunKey && !ownsId(Model, normalizedId)) {
        throw new Error('Refusing to track a related document without verified current-run ownership');
      }
      confirmed.push(normalizedId);
    }

    // Validate every candidate before registering any of them, so a partially
    // ambiguous result cannot leave a partially trusted cleanup set.
    for (const id of confirmed) {
      if (!ownsId(Model, id)) rememberConfirmedInsert(Model, id);
    }
    return documents;
  };

  const idsFor = (Model) => Array.from(ownedIdsByModel.get(Model) || [], ([id, ownerRunId]) =>
    ownerRunId === runId ? new mongoose.Types.ObjectId(id) : null
  ).filter(Boolean);

  const releaseOwned = (Model, ids) => {
    const owned = ownedIdsByModel.get(Model);
    const tracked = trackedIds.get(Model);
    for (const id of ids || []) {
      const normalizedId = idString(id);
      if (!normalizedId || owned?.get(normalizedId) !== runId) {
        throw new Error('Refusing to release an id not owned by this test run');
      }
      owned.delete(normalizedId);
      tracked?.delete(normalizedId);
    }
    if (owned && owned.size === 0) ownedIdsByModel.delete(Model);
    if (tracked && tracked.size === 0) trackedIds.delete(Model);
  };

  const clearOwnership = () => {
    ownedIdsByModel.clear();
    registeredRunKeys.clear();
    trackedIds.clear();
  };

  const ownershipTracker = {
    createOwned,
    createOwnedMany,
    saveOwned,
    trackRelated,
    registerRunKey,
    idsFor,
    ownsId,
    releaseOwned,
    clearOwnership,
  };
  trustedOwnershipTrackers.add(ownershipTracker);
  return ownershipTracker;
};

const isTrustedTestRunOwnership = (value) => Boolean(value && trustedOwnershipTrackers.has(value));

module.exports = { createTestRunOwnership, isTrustedTestRunOwnership };
