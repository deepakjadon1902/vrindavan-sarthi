const toPlainObject = (value) => {
  if (!value) return {};
  return typeof value.toObject === 'function' ? value.toObject() : value;
};

const serializePartnerDocumentMetadata = (document) => ({
  id: String(document?._id || document?.id || ''),
  name: String(document?.name || document?.originalName || 'Document'),
  originalName: String(document?.originalName || document?.name || 'Document'),
  type: String(document?.type || 'other'),
  mimeType: String(document?.mimeType || ''),
  sizeBytes: Number(document?.sizeBytes || 0),
  storage: String(document?.storage || ''),
  uploadedAt: document?.uploadedAt || null,
});

const serializeSelfUser = (value, options = {}) => {
  const user = toPlainObject(value);
  const result = {
    _id: String(user._id || user.id || ''),
    name: String(user.name || ''),
    email: String(user.email || ''),
    phone: String(user.phone || ''),
    address: user.address && typeof user.address === 'object'
      ? {
        street: String(user.address.street || ''),
        city: String(user.address.city || ''),
        state: String(user.address.state || ''),
        pin: String(user.address.pin || ''),
      }
      : undefined,
    avatar: user.avatar || undefined,
    role: String(user.role || 'user'),
    createdAt: user.createdAt || undefined,
  };

  if (user.role === 'admin') result.adminRole = user.adminRole || undefined;
  if (user.role === 'partner') {
    Object.assign(result, {
      businessName: user.businessName || '',
      gstNumber: user.gstNumber || '',
      businessType: user.businessType || '',
      businessAddress: user.businessAddress || '',
      businessPhone: user.businessPhone || '',
      businessEmail: user.businessEmail || '',
      businessDescription: user.businessDescription || '',
      profileDisplayName: user.profileDisplayName || '',
      profileBio: user.profileBio || '',
      profilePicture: user.profilePicture || '',
      partnerStatus: user.partnerStatus || 'pending',
      adminRemarks: user.adminRemarks || '',
      partnerLocation: user.partnerLocation || undefined,
      partnerDocuments: Array.isArray(user.partnerDocuments)
        ? user.partnerDocuments.map(serializePartnerDocumentMetadata)
        : [],
    });
  }

  if (typeof options.hasPassword === 'boolean') result.hasPassword = options.hasPassword;
  return result;
};

const serializeUserDirectoryEntry = (value) => {
  const user = toPlainObject(value);
  return {
    _id: String(user._id || user.id || ''),
    name: String(user.name || ''),
    email: String(user.email || ''),
    phone: String(user.phone || ''),
    role: String(user.role || 'user'),
    createdAt: user.createdAt || null,
  };
};

const serializeCustomerAdminEntry = (value) => {
  const user = toPlainObject(value);
  return {
    _id: String(user._id || user.id || ''),
    name: String(user.name || ''),
    email: String(user.email || ''),
    phone: String(user.phone || ''),
    address: user.address && typeof user.address === 'object'
      ? {
        street: String(user.address.street || ''),
        city: String(user.address.city || ''),
        state: String(user.address.state || ''),
        pin: String(user.address.pin || ''),
      }
      : undefined,
    avatar: user.avatar || undefined,
    role: 'user',
    isSuspended: Boolean(user.isSuspended),
    suspensionReason: String(user.suspensionReason || ''),
    createdAt: user.createdAt || null,
  };
};

const serializePartnerAdminEntry = (value) => {
  const user = toPlainObject(value);
  return {
    _id: String(user._id || user.id || ''),
    name: String(user.name || ''),
    email: String(user.email || ''),
    phone: String(user.phone || ''),
    role: 'partner',
    businessName: user.businessName || '',
    gstNumber: user.gstNumber || '',
    businessType: user.businessType || '',
    businessAddress: user.businessAddress || '',
    businessPhone: user.businessPhone || '',
    businessEmail: user.businessEmail || '',
    businessDescription: user.businessDescription || '',
    partnerStatus: user.partnerStatus || 'pending',
    adminRemarks: user.adminRemarks || '',
    isSuspended: Boolean(user.isSuspended),
    createdAt: user.createdAt || null,
    partnerDocuments: Array.isArray(user.partnerDocuments)
      ? user.partnerDocuments.map(serializePartnerDocumentMetadata)
      : [],
  };
};

const serializeAdminDirectoryEntry = (value) => {
  const user = toPlainObject(value);
  return {
    _id: String(user._id || user.id || ''),
    name: String(user.name || ''),
    email: String(user.email || ''),
    adminRole: String(user.adminRole || ''),
    isSuspended: Boolean(user.isSuspended),
    suspensionReason: String(user.suspensionReason || ''),
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null,
  };
};

module.exports = {
  serializePartnerDocumentMetadata,
  serializeSelfUser,
  serializeUserDirectoryEntry,
  serializeCustomerAdminEntry,
  serializePartnerAdminEntry,
  serializeAdminDirectoryEntry,
};
