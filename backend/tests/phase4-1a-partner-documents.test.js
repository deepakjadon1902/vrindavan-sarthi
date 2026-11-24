const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-key';
process.env.CLOUDINARY_API_SECRET = 'test-secret';

const cloudinarySdk = require('cloudinary').v2;
const { createPartnerDocumentRouter } = require('../routes/partner-document.routes');
const {
  storePartnerDocument,
  readLocalLegacyDocument,
  readCloudinaryDocument,
} = require('../utils/partnerDocumentStorage');
const {
  serializeSelfUser,
  serializeUserDirectoryEntry,
  serializePartnerAdminEntry,
} = require('../utils/userSerialization');
const { ADMIN_ROLE_PERMISSIONS, authorizeAdminExplicit } = require('../middleware/auth');
const { denyPublicPartnerDocuments } = require('../middleware/privateUploads');
const { createPrivateDownloadUrl } = require('../utils/cloudinary');

const partnerId = '64b000000000000000000001';
const otherPartnerId = '64b000000000000000000003';
const documentId = '64b000000000000000000002';
const missingDocumentId = '64b000000000000000000004';
const bytes = Buffer.from('%PDF-1.4 test document', 'utf8');

const startServer = async (app) => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const address = server.address();
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
};

const makeAuth = (actors) => (req, res, next) => {
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const actor = actors[token];
  if (!actor) return res.status(401).json({ success: false, message: 'Not authorized' });
  req.user = actor;
  return next();
};

const makeDocumentApp = (overrides = {}) => {
  const app = express();
  const actors = {
    customer: { _id: '64b000000000000000000010', role: 'user' },
    owner: { _id: partnerId, role: 'partner', partnerStatus: 'pending' },
    otherPartner: { _id: otherPartnerId, role: 'partner' },
    superAdmin: { _id: '64b000000000000000000020', role: 'admin', adminRole: 'super_admin' },
    operationsAdmin: { _id: '64b000000000000000000021', role: 'admin', adminRole: 'operations_admin' },
    financeAdmin: { _id: '64b000000000000000000022', role: 'admin', adminRole: 'finance_admin' },
    supportAdmin: { _id: '64b000000000000000000023', role: 'admin', adminRole: 'support_admin' },
    unassignedAdmin: { _id: '64b000000000000000000024', role: 'admin' },
  };
  const document = {
    _id: documentId,
    name: 'id-document.pdf',
    originalName: 'id-document.pdf',
    type: 'aadhar_card',
    mimeType: 'application/pdf',
    storage: 'cloudinary_private',
    publicId: 'private/kyc-id',
    resourceType: 'raw',
    format: 'pdf',
  };
  const auditEvents = [];
  const readEvents = [];
  const router = createPartnerDocumentRouter({
    authenticate: makeAuth(actors),
    findPartnerById: overrides.findPartnerById || (async (id) => id === partnerId ? { _id: partnerId, partnerDocuments: [document] } : null),
    readDocument: overrides.readDocument || (async (doc) => { readEvents.push(doc); return bytes; }),
    audit: overrides.audit || (async (entry) => { auditEvents.push(entry); return { _id: 'audit' }; }),
  });
  app.use('/api/partner-documents', router);
  return { app, actors, document, auditEvents, readEvents };
};

test('unauthenticated callers, customers, and other partners cannot retrieve partner KYC files', async (t) => {
  const { app } = makeDocumentApp();
  const { server, baseUrl } = await startServer(app);
  t.after(() => server.close());

  const route = `${baseUrl}/api/partner-documents/${partnerId}/${documentId}`;
  assert.equal((await fetch(route)).status, 401);
  assert.equal((await fetch(route, { headers: { Authorization: 'Bearer customer' } })).status, 403);
  assert.equal((await fetch(route, { headers: { Authorization: 'Bearer otherPartner' } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/partner-documents/${otherPartnerId}/${documentId}`, { headers: { Authorization: 'Bearer owner' } })).status, 403);
});

test('partner owners can retrieve their existing files and manipulated document IDs do not resolve', async (t) => {
  const state = makeDocumentApp();
  const { server, baseUrl } = await startServer(state.app);
  t.after(() => server.close());

  const response = await fetch(`${baseUrl}/api/partner-documents/${partnerId}/${documentId}`, { headers: { Authorization: 'Bearer owner' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store, max-age=0');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal(state.auditEvents[0].metadata.accessType, 'owner');

  const manipulated = await fetch(`${baseUrl}/api/partner-documents/${partnerId}/${missingDocumentId}`, { headers: { Authorization: 'Bearer owner' } });
  assert.equal(manipulated.status, 404);
});

test('only super and operations admins with the KYC permission can retrieve documents', async (t) => {
  const state = makeDocumentApp();
  const { server, baseUrl } = await startServer(state.app);
  t.after(() => server.close());
  const url = `${baseUrl}/api/partner-documents/${partnerId}/${documentId}`;

  for (const role of ['superAdmin', 'operationsAdmin']) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${role}` } });
    assert.equal(response.status, 200, `${role} should be allowed`);
  }
  for (const role of ['financeAdmin', 'supportAdmin', 'unassignedAdmin']) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${role}` } });
    assert.equal(response.status, 403, `${role} should be denied`);
  }
  assert.equal(state.auditEvents.length, 2);
  assert.ok(state.auditEvents.every((entry) => entry.action === 'partner_kyc_document_accessed'));
  assert.ok(state.auditEvents.every((entry) => !JSON.stringify(entry.metadata).includes('private/kyc-id')));
  assert.ok(ADMIN_ROLE_PERMISSIONS.super_admin.includes('view_partner_kyc'));
  assert.ok(ADMIN_ROLE_PERMISSIONS.operations_admin.includes('view_partner_kyc'));
  assert.ok(!ADMIN_ROLE_PERMISSIONS.finance_admin.includes('view_partner_kyc'));
  assert.ok(!ADMIN_ROLE_PERMISSIONS.support_admin.includes('view_partner_kyc'));
});

test('explicit admin permission middleware rejects unassigned roles and allows only granted roles', () => {
  const middleware = authorizeAdminExplicit('view_partner_kyc');
  const invoke = (user) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; },
    };
    let nextCalled = false;
    middleware({ user }, res, () => { nextCalled = true; });
    return { res, nextCalled };
  };
  assert.equal(invoke({ role: 'admin' }).res.statusCode, 403);
  assert.equal(invoke({ role: 'admin', adminRole: 'finance_admin' }).res.statusCode, 403);
  assert.equal(invoke({ role: 'admin', adminRole: 'operations_admin' }).nextCalled, true);
});

test('document audit failure stops retrieval before file bytes are read', async (t) => {
  const state = makeDocumentApp({ audit: async () => null });
  const { server, baseUrl } = await startServer(state.app);
  t.after(() => server.close());
  const response = await fetch(`${baseUrl}/api/partner-documents/${partnerId}/${documentId}`, { headers: { Authorization: 'Bearer operationsAdmin' } });
  assert.equal(response.status, 503);
  assert.equal(state.readEvents.length, 0);
});

test('document download failures return a generic error without exposing storage details', async (t) => {
  const state = makeDocumentApp({ readDocument: async () => { throw new Error('private Cloudinary credential detail'); } });
  const { server, baseUrl } = await startServer(state.app);
  t.after(() => server.close());
  const response = await fetch(`${baseUrl}/api/partner-documents/${partnerId}/${documentId}`, { headers: { Authorization: 'Bearer owner' } });
  const body = await response.json();
  assert.equal(response.status, 502);
  assert.equal(body.message, 'Document storage is temporarily unavailable.');
  assert.equal(JSON.stringify(body).includes('credential'), false);
});

test('user and partner serializers omit credentials, bank data, and KYC provider URLs', () => {
  const source = {
    _id: partnerId,
    name: 'Partner Name',
    email: 'partner@example.test',
    phone: '1234567890',
    role: 'partner',
    password: 'hash-value',
    authProvider: 'google',
    googleId: 'google-id',
    bankDetails: { account_number: '123456789', ifsc_code: 'ABC123' },
    payoutSettlement: { note: 'sensitive payout' },
    partnerDocuments: [{
      _id: documentId,
      name: 'identity.pdf',
      type: 'aadhar_card',
      mimeType: 'application/pdf',
      url: 'https://res.cloudinary.com/test-cloud/raw/upload/secret.pdf',
      publicId: 'secret-public-id',
      resourceType: 'raw',
      format: 'pdf',
    }],
  };
  const self = serializeSelfUser(source);
  const directory = serializeUserDirectoryEntry(source);
  const partnerAdmin = serializePartnerAdminEntry(source);

  for (const result of [self, directory, partnerAdmin]) {
    const serialized = JSON.stringify(result);
    for (const forbidden of ['password', 'bankDetails', 'account_number', 'payoutSettlement', 'googleId', 'authProvider', 'cloudinary.com', 'secret-public-id']) {
      assert.equal(serialized.includes(forbidden), false, `${forbidden} should not be serialized`);
    }
  }
  assert.equal(self.partnerDocuments[0].id, documentId);
  assert.equal(directory.name, 'Partner Name');
});

test('expired Cloudinary signed downloads and storage failures are returned as safe failures', async () => {
  const error = await readCloudinaryDocument({
    storage: 'cloudinary_private', publicId: 'private/kyc-id', resourceType: 'raw', format: 'pdf',
  }, {
    createPrivateDownloadUrl: async () => 'https://api.cloudinary.com/v1_1/test-cloud/raw/download?expired=true',
    fetchImpl: async () => new Response('expired', { status: 401 }),
  }).then(() => null, (err) => err);
  assert.equal(error.statusCode, 502);
  assert.match(error.message, /expired/i);

  await assert.rejects(
    storePartnerDocument({ data: 'data:application/pdf;base64,JVBERi0xLjQ=', name: 'id.pdf', type: 'aadhar_card', mimeType: 'application/pdf' }, 0, {
      uploadPrivateDataUri: async () => { throw new Error('provider token must not be returned'); },
    }),
    (err) => err.statusCode === 503 && !err.message.includes('provider token'),
  );
});

test('new uploads use private storage references and reject public URLs', async () => {
  const stored = await storePartnerDocument({
    data: 'data:application/pdf;base64,JVBERi0xLjQ=',
    name: 'id.pdf',
    type: 'aadhar_card',
    mimeType: 'application/pdf',
  }, 0, {
    uploadPrivateDataUri: async (_data, options) => ({ publicId: `private/${options.publicId}`, resourceType: options.resourceType, format: 'pdf' }),
  });
  assert.equal(stored.storage, 'cloudinary_private');
  assert.equal(stored.resourceType, 'raw');
  assert.equal(Object.hasOwn(stored, 'url'), false);
  assert.ok(stored.publicId.startsWith('private/'));

  await assert.rejects(
    storePartnerDocument({ data: 'https://example.test/personal-doc.pdf', name: 'id.pdf', mimeType: 'application/pdf' }, 0, { uploadPrivateDataUri: async () => null }),
    (err) => err.statusCode === 400,
  );
});

test('Cloudinary signed download URLs are authenticated and short lived', () => {
  const original = cloudinarySdk.utils.private_download_url;
  let call;
  cloudinarySdk.utils.private_download_url = (...args) => { call = args; return 'https://api.cloudinary.com/v1_1/test-cloud/raw/download'; };
  try {
    createPrivateDownloadUrl({ publicId: 'private/kyc-id', format: 'pdf', resourceType: 'raw', expiresInSeconds: 90, now: 1_700_000_000_000 });
    assert.equal(call[0], 'private/kyc-id');
    assert.equal(call[2].type, 'authenticated');
    assert.equal(call[2].resource_type, 'raw');
    assert.equal(call[2].expires_at, 1_700_000_090);
  } finally {
    cloudinarySdk.utils.private_download_url = original;
  }
});

test('existing local KYC files remain available only through safe authenticated storage resolution', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'partner-kyc-'));
  try {
    await fs.writeFile(path.join(dir, 'legacy.pdf'), bytes);
    const existing = await readLocalLegacyDocument({ url: '/uploads/partner-documents/legacy.pdf' }, dir);
    assert.deepEqual(existing, bytes);
    await assert.rejects(readLocalLegacyDocument({ url: '/uploads/partner-documents/../../private.txt' }, dir), (err) => err.statusCode === 404);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Express static serving denies partner document paths and keeps other uploads available', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'public-uploads-'));
  await fs.mkdir(path.join(dir, 'partner-documents'), { recursive: true });
  await fs.mkdir(path.join(dir, 'public'), { recursive: true });
  await fs.writeFile(path.join(dir, 'partner-documents', 'legacy.pdf'), bytes);
  await fs.writeFile(path.join(dir, 'public', 'logo.txt'), 'public asset');
  const app = express();
  app.use('/uploads/partner-documents', denyPublicPartnerDocuments);
  app.use('/uploads', express.static(dir));
  const { server, baseUrl } = await startServer(app);
  t.after(async () => {
    server.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  assert.equal((await fetch(`${baseUrl}/uploads/partner-documents/legacy.pdf`)).status, 404);
  const publicAsset = await fetch(`${baseUrl}/uploads/public/logo.txt`);
  assert.equal(publicAsset.status, 200);
  assert.equal(await publicAsset.text(), 'public asset');
});
