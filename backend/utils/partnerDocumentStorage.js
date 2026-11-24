const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { uploadPrivateDataUri, createPrivateDownloadUrl, deleteCloudinaryAsset } = require('./cloudinary');

const MAX_PARTNER_DOCUMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const DOCUMENT_TYPES = new Set([
  'aadhar_card', 'gstin_registration', 'property_registry_document', 'business_license', 'pan_card', 'other',
]);

const createDocumentError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const safeFileName = (value) => {
  const parsed = path.parse(String(value || 'document'));
  const base = String(parsed.name || 'document').replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'document';
  const ext = String(parsed.ext || '').replace(/[^a-z0-9.]/gi, '').slice(0, 12);
  return `${base}${ext}`;
};

const getDocumentPayload = (item) => {
  if (typeof item === 'string') return { data: item.trim(), name: 'document', type: 'other' };
  if (!item || typeof item !== 'object') return { data: '', name: 'document', type: 'other' };
  return {
    data: String(item.data || '').trim(),
    name: String(item.name || 'document').trim() || 'document',
    type: String(item.documentType || item.category || item.type || 'other').trim(),
    mimeType: String(item.mimeType || item.fileType || '').trim(),
  };
};

const getDataUriInfo = (data) => {
  const match = String(data || '').match(/^data:([^;,]+);base64,([a-z0-9+/=\s]+)$/i);
  if (!match) throw createDocumentError('Upload must contain a base64 encoded document.', 400);
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!buffer.length) throw createDocumentError('The uploaded document is empty or invalid.', 400);
  if (buffer.length > MAX_PARTNER_DOCUMENT_BYTES) {
    throw createDocumentError('Each legal document must be 10 MB or smaller.', 400);
  }
  return { mimeType: match[1].toLowerCase(), buffer };
};

const storePartnerDocument = async (doc, index, options = {}) => {
  const data = String(doc.data || '').trim();
  const originalName = safeFileName(doc.name || `document-${index + 1}`);
  const { mimeType: dataMimeType, buffer } = getDataUriInfo(data);
  const requestedMimeType = String(doc.mimeType || dataMimeType).toLowerCase();
  const mimeType = dataMimeType || requestedMimeType;
  const category = DOCUMENT_TYPES.has(doc.type) ? doc.type : 'other';

  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(mimeType) || !ALLOWED_DOCUMENT_MIME_TYPES.has(requestedMimeType)) {
    throw createDocumentError('Upload only PNG, JPG, WEBP, PDF, DOC, or DOCX legal documents.', 400);
  }
  if (requestedMimeType !== dataMimeType) {
    throw createDocumentError('The document type does not match the uploaded file.', 400);
  }

  const upload = options.uploadPrivateDataUri || uploadPrivateDataUri;
  let stored;
  try {
    stored = await upload(data, {
      folder: 'vrindavan-sarthi/partner-documents',
      tags: ['partner', 'document', category],
      resourceType: mimeType.startsWith('image/') ? 'image' : 'raw',
      publicId: `kyc-${crypto.randomUUID()}`,
    });
  } catch {
    throw createDocumentError('Secure document storage is temporarily unavailable. Please retry.', 503);
  }

  if (!stored?.publicId || !stored?.resourceType) {
    throw createDocumentError('Secure document storage did not confirm the upload.', 503);
  }

  return {
    name: originalName,
    originalName,
    type: category,
    mimeType,
    sizeBytes: buffer.length,
    storage: 'cloudinary_private',
    publicId: stored.publicId,
    resourceType: stored.resourceType,
    format: stored.format || path.extname(originalName).slice(1).toLowerCase(),
    uploadedAt: new Date(),
  };
};

const normalizePartnerDocuments = async (docsInput, { max = 10, uploadPrivateDataUri: upload } = {}) => {
  const docs = (Array.isArray(docsInput) ? docsInput : []).map(getDocumentPayload).filter((doc) => doc.data);
  const limited = docs.slice(0, Math.max(0, Number(max) || 0) || 10);
  if (!limited.length) return [];
  const stored = [];
  for (let index = 0; index < limited.length; index += 1) {
    stored.push(await storePartnerDocument(limited[index], index, { uploadPrivateDataUri: upload }));
  }
  return stored;
};

const readLocalLegacyDocument = async (document, baseDir = path.join(process.cwd(), 'uploads', 'partner-documents')) => {
  const match = String(document?.url || '').match(/^\/uploads\/partner-documents\/([a-z0-9._-]+)$/i);
  if (!match || match[1] === '.' || match[1] === '..') throw createDocumentError('Document storage reference is invalid.', 404);
  const root = path.resolve(baseDir);
  const filePath = path.resolve(root, match[1]);
  if (!filePath.startsWith(`${root}${path.sep}`)) throw createDocumentError('Document storage reference is invalid.', 404);
  let stat;
  try { stat = await fs.stat(filePath); } catch { throw createDocumentError('Document is unavailable.', 404); }
  if (!stat.isFile() || stat.size > MAX_PARTNER_DOCUMENT_BYTES) throw createDocumentError('Document is unavailable.', 404);
  return fs.readFile(filePath);
};

const cloudinaryHostAllowed = (url) => {
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password || (url.port && url.port !== '443')) return false;
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim().toLowerCase();
  if (!cloudName || !url.hostname.endsWith('.cloudinary.com')) return false;
  const segments = url.pathname.split('/').filter(Boolean).map((segment) => segment.toLowerCase());
  if (url.hostname === 'api.cloudinary.com') return segments[0] === `v1_1` && segments[1] === cloudName;
  return segments[0] === cloudName;
};

const readCloudinaryDocument = async (document, options = {}) => {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw createDocumentError('Document storage is unavailable.', 503);

  let deliveryUrl;
  if (document.storage === 'cloudinary_private' && document.publicId && document.resourceType && document.format) {
    const makeSignedUrl = options.createPrivateDownloadUrl || createPrivateDownloadUrl;
    deliveryUrl = await makeSignedUrl({
      publicId: document.publicId,
      format: document.format,
      resourceType: document.resourceType,
      expiresInSeconds: 90,
    });
  } else if (document.storage === 'cloudinary' && document.url) {
    // Temporary compatibility path for existing public Cloudinary assets until the controlled migration runs.
    deliveryUrl = String(document.url);
  } else {
    throw createDocumentError('Document must be migrated to private storage before it can be opened.', 409);
  }

  let parsedUrl;
  try { parsedUrl = new URL(deliveryUrl); } catch { throw createDocumentError('Document storage reference is invalid.', 502); }
  if (!cloudinaryHostAllowed(parsedUrl)) throw createDocumentError('Document storage reference is invalid.', 502);

  let response;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  timeout.unref?.();
  try { response = await fetchImpl(parsedUrl, { redirect: 'error', signal: controller.signal }); } catch {
    clearTimeout(timeout);
    throw createDocumentError('Document storage is temporarily unavailable.', 502);
  }
  try {
    if (!response.ok) {
      throw createDocumentError(response.status === 401 || response.status === 403 ? 'Document access has expired. Please retry.' : 'Document storage is temporarily unavailable.', 502);
    }

    const contentLength = Number(response.headers?.get?.('content-length') || 0);
    if (contentLength > MAX_PARTNER_DOCUMENT_BYTES) throw createDocumentError('Document exceeds the allowed size.', 413);
    const chunks = [];
    let total = 0;
    if (response.body && Symbol.asyncIterator in response.body) {
      for await (const chunk of response.body) {
        const part = Buffer.from(chunk);
        total += part.length;
        if (total > MAX_PARTNER_DOCUMENT_BYTES) throw createDocumentError('Document exceeds the allowed size.', 413);
        chunks.push(part);
      }
    } else {
      const body = Buffer.from(await response.arrayBuffer());
      if (body.length > MAX_PARTNER_DOCUMENT_BYTES) throw createDocumentError('Document exceeds the allowed size.', 413);
      chunks.push(body);
      total = body.length;
    }
    return Buffer.concat(chunks, total);
  } finally {
    clearTimeout(timeout);
  }
};

const readPartnerDocument = async (document, options = {}) => {
  if (document?.storage === 'local') return readLocalLegacyDocument(document, options.localBaseDir);
  return readCloudinaryDocument(document, options);
};

const parseCloudinaryDeliveryReference = (value) => {
  let url;
  try { url = new URL(String(value || '')); } catch { throw createDocumentError('Document storage reference is invalid.', 409); }
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim().toLowerCase();
  if (url.protocol !== 'https:' || url.hostname !== 'res.cloudinary.com' || url.username || url.password || url.port || !cloudName) {
    throw createDocumentError('Document storage reference is invalid.', 409);
  }
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments[0]?.toLowerCase() !== cloudName || !['image', 'raw', 'video'].includes(segments[1])) {
    throw createDocumentError('Document storage reference is invalid.', 409);
  }
  const deliveryType = segments[2];
  if (!['upload', 'authenticated'].includes(deliveryType)) throw createDocumentError('Document storage reference is invalid.', 409);
  const versionIndex = segments.findIndex((segment, index) => index > 2 && /^v\d+$/.test(segment));
  if (versionIndex !== 3) throw createDocumentError('Document storage reference needs manual review before deletion.', 409);
  const assetSegments = segments.slice(versionIndex + 1);
  if (!assetSegments.length || assetSegments.some((segment) => segment === '.' || segment === '..')) {
    throw createDocumentError('Document storage reference is invalid.', 409);
  }
  const last = assetSegments[assetSegments.length - 1];
  assetSegments[assetSegments.length - 1] = last.replace(/\.[a-z0-9]{1,12}$/i, '');
  if (assetSegments.some((segment) => !/^[a-z0-9_\- .]+$/i.test(segment))) {
    throw createDocumentError('Document storage reference is invalid.', 409);
  }
  return { publicId: assetSegments.join('/'), resourceType: segments[1], deliveryType };
};

const deletePartnerDocument = async (document, options = {}) => {
  if (!document || typeof document !== 'object') throw createDocumentError('Document storage reference is incomplete.', 409);

  if (document.storage === 'local') {
    const match = String(document.url || '').match(/^\/uploads\/partner-documents\/([a-z0-9._-]+)$/i);
    if (!match || match[1] === '.' || match[1] === '..') throw createDocumentError('Local document reference needs manual review before deletion.', 409);
    const root = path.resolve(options.localBaseDir || path.join(process.cwd(), 'uploads', 'partner-documents'));
    const filePath = path.resolve(root, match[1]);
    if (!filePath.startsWith(`${root}${path.sep}`)) throw createDocumentError('Local document reference is invalid.', 409);
    try {
      const stat = await fs.lstat(filePath);
      if (stat.isSymbolicLink() || !stat.isFile()) throw createDocumentError('Local document reference needs manual review before deletion.', 409);
      await fs.unlink(filePath);
      return { deleted: true, alreadyAbsent: false };
    } catch (error) {
      if (error?.code === 'ENOENT') return { deleted: false, alreadyAbsent: true };
      throw error;
    }
  }

  let asset;
  if (document.storage === 'cloudinary_private' && document.publicId && document.resourceType) {
    asset = { publicId: String(document.publicId), resourceType: String(document.resourceType), deliveryType: 'authenticated' };
  } else if (document.storage === 'cloudinary') {
    if (document.publicId && document.resourceType) {
      asset = { publicId: String(document.publicId), resourceType: String(document.resourceType), deliveryType: 'upload' };
    } else {
      asset = parseCloudinaryDeliveryReference(document.url);
    }
  } else {
    throw createDocumentError('Document storage provider cannot be safely deleted automatically.', 409);
  }

  const destroy = options.deleteCloudinaryAsset || deleteCloudinaryAsset;
  try {
    return await destroy(asset);
  } catch {
    throw createDocumentError('Document storage did not confirm deletion. Retry after checking the storage reference.', 503);
  }
};

module.exports = {
  MAX_PARTNER_DOCUMENT_BYTES,
  ALLOWED_DOCUMENT_MIME_TYPES,
  normalizePartnerDocuments,
  storePartnerDocument,
  readLocalLegacyDocument,
  readCloudinaryDocument,
  readPartnerDocument,
  parseCloudinaryDeliveryReference,
  deletePartnerDocument,
};
