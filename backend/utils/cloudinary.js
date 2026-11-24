const cloudinary = require('cloudinary').v2;
const crypto = require('crypto');

let configured = false;
let enabled = false;

const configureIfNeeded = () => {
  if (configured) return;
  configured = true;

  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();

  enabled = Boolean(cloudName && apiKey && apiSecret);
  if (!enabled) return;

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });
};

const isCloudinaryEnabled = () => {
  configureIfNeeded();
  return enabled;
};

const getDefaultFolder = () => String(process.env.CLOUDINARY_FOLDER || 'vrindavan-sarthi').trim();

const uploadDataUri = async (dataUri, opts = {}) => {
  configureIfNeeded();
  if (!enabled) return null;

  const folder = String(opts.folder || getDefaultFolder()).trim();
  const uploadOpts = {
    folder,
    resource_type: opts.resourceType || 'image',
    overwrite: true,
  };

  if (Array.isArray(opts.tags) && opts.tags.length) uploadOpts.tags = opts.tags;
  if (opts.publicId) uploadOpts.public_id = String(opts.publicId);

  const res = await cloudinary.uploader.upload(String(dataUri), uploadOpts);
  return res?.secure_url || res?.url || null;
};

const uploadPrivateDataUri = async (dataUri, opts = {}) => {
  configureIfNeeded();
  if (!enabled) {
    const error = new Error('Private document storage is not configured');
    error.code = 'PRIVATE_STORAGE_UNAVAILABLE';
    throw error;
  }

  const uploadOpts = {
    folder: String(opts.folder || 'vrindavan-sarthi/partner-documents').trim(),
    resource_type: opts.resourceType || 'raw',
    type: 'authenticated',
    overwrite: false,
    unique_filename: true,
    public_id: String(opts.publicId || `kyc-${crypto.randomUUID()}`),
  };
  if (Array.isArray(opts.tags) && opts.tags.length) uploadOpts.tags = opts.tags;

  const result = await cloudinary.uploader.upload(String(dataUri), uploadOpts);
  return {
    publicId: result?.public_id || '',
    resourceType: result?.resource_type || uploadOpts.resource_type,
    format: result?.format || '',
  };
};

const createPrivateDownloadUrl = ({ publicId, format, resourceType, expiresInSeconds = 90, now = Date.now() }) => {
  configureIfNeeded();
  if (!enabled) throw new Error('Private document storage is not configured');
  if (!publicId || !format || !['image', 'raw', 'video'].includes(resourceType)) {
    throw new Error('Private document reference is incomplete');
  }
  const ttl = Math.min(300, Math.max(30, Number(expiresInSeconds) || 90));
  return cloudinary.utils.private_download_url(String(publicId), String(format), {
    resource_type: resourceType,
    type: 'authenticated',
    expires_at: Math.floor(Number(now) / 1000) + ttl,
  });
};

const deleteCloudinaryAsset = async ({ publicId, resourceType, deliveryType = 'authenticated' }) => {
  configureIfNeeded();
  if (!enabled) throw new Error('Private document storage is not configured');
  if (!publicId || !['image', 'raw', 'video'].includes(resourceType) || !['authenticated', 'upload'].includes(deliveryType)) {
    throw new Error('Document storage reference is invalid');
  }
  const result = await cloudinary.uploader.destroy(String(publicId), {
    resource_type: resourceType,
    type: deliveryType,
    invalidate: true,
  });
  if (result?.result !== 'ok' && result?.result !== 'not found') {
    throw new Error('Cloudinary did not confirm document deletion');
  }
  return { deleted: result.result === 'ok', alreadyAbsent: result.result === 'not found' };
};

const dataUriFromBuffer = (buf, mime) => {
  const contentType = String(mime || 'image/png');
  const b64 = Buffer.isBuffer(buf) ? buf.toString('base64') : Buffer.from(buf || '').toString('base64');
  return `data:${contentType};base64,${b64}`;
};

module.exports = {
  isCloudinaryEnabled,
  uploadDataUri,
  uploadPrivateDataUri,
  createPrivateDownloadUrl,
  deleteCloudinaryAsset,
  dataUriFromBuffer,
  getDefaultFolder,
};
