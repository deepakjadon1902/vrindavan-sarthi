const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../.env.staging') });

const STAGING_MONGO_URI = String(process.env.STAGING_MONGO_URI || '').trim();
const STAGING_CLOUDINARY = {
  cloudName: String(process.env.STAGING_CLOUDINARY_CLOUD_NAME || '').trim(),
  apiKey: String(process.env.STAGING_CLOUDINARY_API_KEY || '').trim(),
  apiSecret: String(process.env.STAGING_CLOUDINARY_API_SECRET || '').trim(),
};

// Never inherit the backend's default Cloudinary account for a staging migration.
if (STAGING_CLOUDINARY.cloudName && STAGING_CLOUDINARY.apiKey && STAGING_CLOUDINARY.apiSecret) {
  process.env.CLOUDINARY_CLOUD_NAME = STAGING_CLOUDINARY.cloudName;
  process.env.CLOUDINARY_API_KEY = STAGING_CLOUDINARY.apiKey;
  process.env.CLOUDINARY_API_SECRET = STAGING_CLOUDINARY.apiSecret;
} else {
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
}

const mongoose = require('mongoose');
const User = require('../models/User');
const { dataUriFromBuffer, uploadPrivateDataUri } = require('../utils/cloudinary');
const { readLocalLegacyDocument } = require('../utils/partnerDocumentStorage');
const { assertIsolatedStagingEnvironment } = require('../utils/stagingGuard');

const applyChanges = process.argv.includes('--apply');
const localBaseDir = path.resolve(__dirname, '../uploads', 'partner-documents');

const parseLegacyCloudinaryUrl = (value) => {
  try {
    const url = new URL(String(value || ''));
    const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim().toLowerCase();
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.cloudinary.com') || !cloudName) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0]?.toLowerCase() !== cloudName || !['image', 'raw', 'video'].includes(parts[1]) || parts[2] !== 'upload') return null;
    let assetParts = parts.slice(3);
    if (/^v\d+$/.test(assetParts[0] || '')) assetParts = assetParts.slice(1);
    if (!assetParts.length) return null;
    const last = assetParts[assetParts.length - 1];
    const format = path.posix.extname(last).slice(1).toLowerCase();
    if (!format) return null;
    let publicId = assetParts.join('/');
    if (parts[1] === 'image' || parts[1] === 'video') publicId = publicId.slice(0, -(format.length + 1));
    return { publicId, resourceType: parts[1], format };
  } catch {
    return null;
  }
};

const getMigrationPlan = (document) => {
  if (document.storage === 'cloudinary_private') {
    const hasPrivateReference = Boolean(
      document.publicId && document.format && ['image', 'raw', 'video'].includes(document.resourceType)
    );
    return hasPrivateReference ? { kind: 'already_private' } : { kind: 'manual_review' };
  }
  if (document.storage === 'local') return { kind: 'local' };
  const parsed = parseLegacyCloudinaryUrl(document.url);
  if (parsed && ['cloudinary', 'external'].includes(document.storage)) return { kind: 'cloudinary', ...parsed };
  return { kind: 'manual_review' };
};

const migrateCloudinaryDocument = async (plan) => {
  const cloudinary = require('cloudinary').v2;
  let result;
  try {
    result = await cloudinary.api.resource(plan.publicId, {
      resource_type: plan.resourceType,
      type: 'authenticated',
    });
  } catch (error) {
    if (Number(error?.http_code) !== 404) throw error;
    result = await cloudinary.uploader.rename(plan.publicId, plan.publicId, {
      resource_type: plan.resourceType,
      type: 'upload',
      to_type: 'authenticated',
      invalidate: true,
    });
  }
  return {
    storage: 'cloudinary_private',
    publicId: result.public_id || plan.publicId,
    resourceType: result.resource_type || plan.resourceType,
    format: result.format || plan.format,
  };
};

const migrateLocalDocument = async (document) => {
  const buffer = await readLocalLegacyDocument(document, localBaseDir);
  const resourceType = String(document.mimeType || '').toLowerCase().startsWith('image/') ? 'image' : 'raw';
  const publicId = `kyc-migrated-${String(document._id || '').replace(/[^a-z0-9]/gi, '')}`;
  if (!publicId || publicId === 'kyc-migrated-') throw new Error('local_document_id_missing');
  const cloudinary = require('cloudinary').v2;
  try {
    const existing = await cloudinary.api.resource(publicId, { resource_type: resourceType, type: 'authenticated' });
    return {
      storage: 'cloudinary_private',
      publicId: existing.public_id || publicId,
      resourceType: existing.resource_type || resourceType,
      format: existing.format || path.extname(String(document.originalName || document.name || '')).slice(1).toLowerCase(),
    };
  } catch (error) {
    if (Number(error?.http_code) !== 404) throw error;
  }
  const result = await uploadPrivateDataUri(dataUriFromBuffer(buffer, document.mimeType), {
    folder: 'vrindavan-sarthi/partner-documents',
    resourceType,
    publicId,
    tags: ['partner', 'document', 'migrated'],
  });
  if (!result?.publicId) throw new Error('private_upload_failed');
  return { storage: 'cloudinary_private', ...result };
};

const main = async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to run KYC migration in production mode');
  if (!STAGING_MONGO_URI) throw new Error('STAGING_MONGO_URI is required');
  if (!STAGING_CLOUDINARY.cloudName || !STAGING_CLOUDINARY.apiKey || !STAGING_CLOUDINARY.apiSecret) {
    throw new Error('Staging Cloudinary configuration is required');
  }

  assertIsolatedStagingEnvironment(STAGING_MONGO_URI);

  const productionEnvPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(productionEnvPath)) {
    const productionEnv = dotenv.parse(fs.readFileSync(productionEnvPath, 'utf8'));
    if (
      productionEnv.CLOUDINARY_CLOUD_NAME === STAGING_CLOUDINARY.cloudName ||
      productionEnv.CLOUDINARY_API_KEY === STAGING_CLOUDINARY.apiKey ||
      productionEnv.CLOUDINARY_API_SECRET === STAGING_CLOUDINARY.apiSecret
    ) {
      throw new Error('Staging Cloudinary credentials must be separate from backend/.env credentials');
    }
  }

  await mongoose.connect(STAGING_MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  const partners = await User.find({ role: 'partner', 'partnerDocuments.0': { $exists: true } })
    .select('partnerDocuments').lean();

  let candidates = 0;
  let alreadyPrivate = 0;
  let manualReview = 0;
  let migrated = 0;
  let failed = 0;

  for (const partner of partners) {
    for (const document of partner.partnerDocuments || []) {
      const plan = getMigrationPlan(document);
      if (plan.kind === 'already_private') { alreadyPrivate += 1; continue; }
      if (plan.kind === 'manual_review') { manualReview += 1; continue; }
      candidates += 1;
      if (!applyChanges) continue;

      try {
        const privateReference = plan.kind === 'local'
          ? await migrateLocalDocument(document)
          : await migrateCloudinaryDocument(plan);
        const update = await User.updateOne(
          { _id: partner._id, 'partnerDocuments._id': document._id },
          {
            $set: {
              'partnerDocuments.$.storage': privateReference.storage,
              'partnerDocuments.$.publicId': privateReference.publicId,
              'partnerDocuments.$.resourceType': privateReference.resourceType,
              'partnerDocuments.$.format': privateReference.format || document.format || '',
            },
            $unset: { 'partnerDocuments.$.url': 1 },
          }
        );
        if (!update.matchedCount) { failed += 1; continue; }
        migrated += 1;
      } catch {
        failed += 1;
      }
    }
  }

  console.log(JSON.stringify({
    mode: applyChanges ? 'apply' : 'dry-run',
    candidateDocuments: candidates,
    alreadyPrivateDocuments: alreadyPrivate,
    manualReviewDocuments: manualReview,
    migratedDocuments: migrated,
    failedDocuments: failed,
    localFilesRetained: true,
  }));
  await mongoose.disconnect();
  if (failed) process.exitCode = 1;
};

main().catch(async () => {
  console.error('Private KYC migration failed. No document URLs or credentials were logged.');
  try { await mongoose.disconnect(); } catch { /* ignore disconnect errors */ }
  process.exitCode = 1;
});
