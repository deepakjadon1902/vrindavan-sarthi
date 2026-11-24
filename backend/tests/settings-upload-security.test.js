const assert = require('node:assert/strict');
const test = require('node:test');
const jwt = require('jsonwebtoken');
const express = require('express');

const Settings = require('../models/Settings');
const User = require('../models/User');
const cloudinary = require('../utils/cloudinary');
const {
  hasValidImageSignature,
} = require('../utils/settingsImageUpload');

const TEST_JWT_SECRET = 'settings-upload-security-test-secret';
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

test('settings logo and favicon uploads enforce admin access, file bounds, and image content without database/storage access', async (t) => {
  const oldJwtSecret = process.env.JWT_SECRET;
  const originalFindById = User.findById;
  const originalSettingsFindOne = Settings.findOne;
  const originalSettingsCreate = Settings.create;
  const originalCloudinaryEnabled = cloudinary.isCloudinaryEnabled;
  const originalUploadDataUri = cloudinary.uploadDataUri;
  const previousRouter = require.cache[require.resolve('../routes/settings.routes')];

  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cloudinary.isCloudinaryEnabled = () => false;
  cloudinary.uploadDataUri = async () => {
    throw new Error('Cloudinary must not be called by this test');
  };

  const settings = {
    logoUrl: 'https://example.test/current-logo.png',
    ogImageUrl: '',
    faviconUrl: 'https://example.test/current-favicon.png',
    saveCount: 0,
    async save() { this.saveCount += 1; return this; },
  };
  Settings.findOne = async () => settings;
  Settings.create = async () => settings;
  User.findById = (id) => ({
    select: async () => ({ _id: id, role: id === 'test-partner' ? 'partner' : 'admin' }),
  });

  delete require.cache[require.resolve('../routes/settings.routes')];
  const settingsRoutes = require('../routes/settings.routes');
  const app = express();
  app.use('/api/settings', settingsRoutes);
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
  const server = app.listen(0, '127.0.0.1');

  const restore = () => {
    server.close();
    User.findById = originalFindById;
    Settings.findOne = originalSettingsFindOne;
    Settings.create = originalSettingsCreate;
    cloudinary.isCloudinaryEnabled = originalCloudinaryEnabled;
    cloudinary.uploadDataUri = originalUploadDataUri;
    if (previousRouter) require.cache[require.resolve('../routes/settings.routes')] = previousRouter;
    else delete require.cache[require.resolve('../routes/settings.routes')];
    if (oldJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldJwtSecret;
  };
  t.after(restore);

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/settings`;
  const adminToken = jwt.sign({ id: 'test-admin' }, TEST_JWT_SECRET);
  const partnerToken = jwt.sign({ id: 'test-partner' }, TEST_JWT_SECRET);

  const upload = async ({ path, token, files = [], fields = [] }) => {
    const form = new FormData();
    for (const file of files) form.append('file', new Blob([file.bytes], { type: file.mime }), file.name);
    for (const [name, value] of fields) form.append(name, value);
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
  };

  await t.test('rejects missing and non-admin authentication before upload parsing', async () => {
    const missing = await upload({ path: '/logo', files: [{ name: 'logo.png', mime: 'image/png', bytes: PNG_BYTES }] });
    assert.equal(missing.status, 401);
    const partner = await upload({ path: '/logo', token: partnerToken, files: [{ name: 'logo.png', mime: 'image/png', bytes: PNG_BYTES }] });
    assert.equal(partner.status, 403);
    assert.equal(settings.saveCount, 0);
  });

  await t.test('accepts a supported, signature-matching image in memory', async () => {
    const response = await upload({
      path: '/logo',
      token: adminToken,
      files: [{ name: 'brand.png', mime: 'image/png', bytes: PNG_BYTES }],
    });
    assert.equal(response.status, 200);
    assert.equal(settings.saveCount, 1);
  });

  await t.test('rejects unsupported MIME types and extension/MIME mismatches', async () => {
    const unsupported = await upload({
      path: '/logo', token: adminToken,
      files: [{ name: 'payload.txt', mime: 'text/plain', bytes: Buffer.from('not an image') }],
    });
    assert.equal(unsupported.status, 400);
    assert.equal((await unsupported.json()).code, 'INVALID_IMAGE_TYPE');

    const mismatch = await upload({
      path: '/logo', token: adminToken,
      files: [{ name: 'brand.jpg', mime: 'image/png', bytes: PNG_BYTES }],
    });
    assert.equal(mismatch.status, 400);
    assert.equal((await mismatch.json()).code, 'INVALID_IMAGE_TYPE');
    assert.equal(settings.saveCount, 1);
  });

  await t.test('rejects spoofed image content before settings persistence', async () => {
    const response = await upload({
      path: '/favicon', token: adminToken,
      files: [{ name: 'fake.png', mime: 'image/png', bytes: Buffer.from('not png bytes') }],
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, 'INVALID_IMAGE_CONTENT');
    assert.equal(settings.saveCount, 1);
  });

  await t.test('enforces one-file and no-extra-field limits', async () => {
    const tooMany = await upload({
      path: '/logo', token: adminToken,
      files: [
        { name: 'first.png', mime: 'image/png', bytes: PNG_BYTES },
        { name: 'second.png', mime: 'image/png', bytes: PNG_BYTES },
      ],
    });
    assert.equal(tooMany.status, 400);
    assert.equal((await tooMany.json()).code, 'LIMIT_FILE_COUNT');

    const extraField = await upload({
      path: '/logo', token: adminToken,
      files: [{ name: 'brand.png', mime: 'image/png', bytes: PNG_BYTES }],
      fields: [['unexpected', 'value']],
    });
    assert.equal(extraField.status, 400);
    assert.equal((await extraField.json()).code, 'LIMIT_FIELD_COUNT');
    assert.equal(settings.saveCount, 1);
  });

  await t.test('enforces separate logo and favicon byte limits', async () => {
    const tooLargeLogoBytes = Buffer.alloc(2 * 1024 * 1024 + 1);
    PNG_BYTES.copy(tooLargeLogoBytes);
    const logo = await upload({
      path: '/logo', token: adminToken,
      files: [{ name: 'large.png', mime: 'image/png', bytes: tooLargeLogoBytes }],
    });
    assert.equal(logo.status, 413);
    assert.equal((await logo.json()).code, 'LIMIT_FILE_SIZE');

    const tooLargeFaviconBytes = Buffer.alloc(1024 * 1024 + 1);
    PNG_BYTES.copy(tooLargeFaviconBytes);
    const favicon = await upload({
      path: '/favicon', token: adminToken,
      files: [{ name: 'large.png', mime: 'image/png', bytes: tooLargeFaviconBytes }],
    });
    assert.equal(favicon.status, 413);
    assert.equal((await favicon.json()).code, 'LIMIT_FILE_SIZE');
    assert.equal(settings.saveCount, 1);
  });
});

test('image signature validation rejects data that does not match its declared MIME type', () => {
  assert.equal(hasValidImageSignature(PNG_BYTES, 'image/png'), true);
  assert.equal(hasValidImageSignature(PNG_BYTES, 'image/jpeg'), false);
  assert.equal(hasValidImageSignature(Buffer.from('RIFF0000WEBP'), 'image/webp'), true);
  assert.equal(hasValidImageSignature(Buffer.from('not an image'), 'image/png'), false);
});
