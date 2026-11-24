const path = require('path');
const multer = require('multer');

const IMAGE_EXTENSIONS_BY_MIME = Object.freeze({
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
});

const createUploadValidationError = () => Object.assign(
  new Error('Only PNG, JPEG, or WebP image files are allowed.'),
  { code: 'INVALID_IMAGE_TYPE', statusCode: 400 }
);

const imageFileFilter = (_req, file, callback) => {
  const allowedExtensions = IMAGE_EXTENSIONS_BY_MIME[file.mimetype];
  const extension = path.extname(String(file.originalname || '')).toLowerCase();
  if (!allowedExtensions || !allowedExtensions.includes(extension)) {
    return callback(createUploadValidationError());
  }
  return callback(null, true);
};

const hasValidImageSignature = (buffer, mimeType) => {
  if (!Buffer.isBuffer(buffer)) return false;

  if (mimeType === 'image/png') {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  }
  if (mimeType === 'image/jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
};

const createSettingsImageUpload = ({ fileSize }) => multer({
  storage: multer.memoryStorage(),
  fileFilter: imageFileFilter,
  limits: { fileSize, files: 1, fields: 0, parts: 1 },
});

const handleSettingsUploadError = (uploadMiddleware) => (req, res, next) => {
  uploadMiddleware(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        success: false,
        code: err.code,
        message: tooLarge ? 'Image exceeds the upload size limit.' : 'Invalid image upload.',
      });
    }
    if (err.code === 'INVALID_IMAGE_TYPE') {
      return res.status(400).json({ success: false, code: err.code, message: err.message });
    }
    return next(err);
  });
};

module.exports = {
  createSettingsImageUpload,
  handleSettingsUploadError,
  hasValidImageSignature,
  imageFileFilter,
};
