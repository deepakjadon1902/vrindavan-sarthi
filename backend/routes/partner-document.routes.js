const express = require('express');
const mongoose = require('mongoose');
const User = require('../models/User');
const { protect, ADMIN_ROLE_PERMISSIONS } = require('../middleware/auth');
const { logAdminAction } = require('../utils/adminAuditLogger');
const { readPartnerDocument } = require('../utils/partnerDocumentStorage');

const hasKycPermission = (user) => Boolean(
  user?.role === 'admin' &&
  ADMIN_ROLE_PERMISSIONS[String(user.adminRole || '')]?.includes('view_partner_kyc')
);

const authorizeDocumentOwnerOrAdmin = (user, partnerId) => {
  if (user?.role === 'partner' && String(user._id || user.id || '') === String(partnerId)) {
    return { allowed: true, admin: false };
  }
  if (hasKycPermission(user)) return { allowed: true, admin: true };
  return { allowed: false, admin: false };
};

const defaultFindPartnerById = async (partnerId) => User.findOne({ _id: partnerId, role: 'partner' }).select('partnerDocuments');

const safeDownloadName = (value) => {
  const name = String(value || 'partner-document').replace(/[\\/\r\n\0]/g, '_').replace(/[^a-z0-9._ -]/gi, '_').slice(0, 120);
  return name || 'partner-document';
};

const createPartnerDocumentRouter = (options = {}) => {
  const router = express.Router();
  const authenticate = options.authenticate || protect;
  const findPartnerById = options.findPartnerById || defaultFindPartnerById;
  const readDocument = options.readDocument || readPartnerDocument;
  const audit = options.audit || logAdminAction;

  router.get('/:partnerId/:documentId', authenticate, async (req, res) => {
    try {
      const { partnerId, documentId } = req.params;
      if (!mongoose.isValidObjectId(partnerId) || !mongoose.isValidObjectId(documentId)) {
        return res.status(400).json({ success: false, message: 'Invalid document reference' });
      }

      const access = authorizeDocumentOwnerOrAdmin(req.user, partnerId);
      if (!access.allowed) return res.status(403).json({ success: false, message: 'Not authorized to access this document' });

      const partner = await findPartnerById(partnerId);
      if (!partner) return res.status(404).json({ success: false, message: 'Document not found' });
      const documents = Array.isArray(partner.partnerDocuments) ? partner.partnerDocuments : [];
      const document = documents.find((item) => String(item?._id || item?.id || '') === String(documentId));
      if (!document) return res.status(404).json({ success: false, message: 'Document not found' });

      const auditEntry = await audit({
        actor: req.user,
        action: 'partner_kyc_document_accessed',
        targetEntityType: 'partner',
        targetEntityId: partnerId,
        reason: 'Authorized KYC document retrieval',
        metadata: {
          documentId: String(documentId),
          documentType: String(document.type || 'other'),
          storage: String(document.storage || 'unknown'),
          accessType: access.admin ? 'admin' : 'owner',
        },
        req,
      });
      if (!auditEntry) return res.status(503).json({ success: false, message: 'Document access audit is temporarily unavailable' });

      const bytes = await readDocument(document);
      if (!Buffer.isBuffer(bytes)) return res.status(502).json({ success: false, message: 'Document storage is temporarily unavailable' });

      const allowedMimeTypes = new Set([
        'image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ]);
      const mimeType = allowedMimeTypes.has(String(document.mimeType || '').toLowerCase())
        ? String(document.mimeType).toLowerCase()
        : 'application/octet-stream';

      res.set({
        'Cache-Control': 'private, no-store, max-age=0',
        Pragma: 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Content-Type': mimeType,
        'Content-Disposition': `attachment; filename="${safeDownloadName(document.originalName || document.name)}"`,
      });
      return res.status(200).send(bytes);
    } catch (error) {
      const statusCode = [404, 409, 413, 503].includes(error.statusCode) ? error.statusCode : 502;
      const message = statusCode === 409
        ? 'Document must be migrated to private storage before it can be opened.'
        : statusCode === 404
          ? 'Document is unavailable.'
          : statusCode === 413
            ? 'Document exceeds the allowed size.'
            : 'Document storage is temporarily unavailable.';
      return res.status(statusCode).json({ success: false, message });
    }
  });

  return router;
};

const router = createPartnerDocumentRouter();
router.createPartnerDocumentRouter = createPartnerDocumentRouter;
router.authorizeDocumentOwnerOrAdmin = authorizeDocumentOwnerOrAdmin;
router.hasKycPermission = hasKycPermission;

module.exports = router;
