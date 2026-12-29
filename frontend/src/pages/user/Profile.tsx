import BookingReference from '@/components/shared/BookingReference';
import { useEffect, useRef, useState } from 'react';
import { useAuthStore } from '@/store/authStore';
import { useBookingStore } from '@/store/bookingStore';
import { User, Camera, Save, X, Mail, Phone, MapPin, Calendar, Shield, CreditCard, ClipboardList, Edit3, Building2, FileText, Upload, Lock, KeyRound, Check, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';
import { api, resolveBackendAssetUrl, withAuth } from '@/lib/api';
import { getApiErrorMessage } from '@/lib/apiError';
import { formatBookingStatus } from '@/lib/bookingStatus';
import type { PartnerDocumentUpload, User as AuthUser } from '@/types/auth.types';
import { downloadBlob, fetchPartnerDocument } from '@/lib/partnerDocuments';

const DOCUMENT_TYPES = [
  { value: 'aadhar_card', label: 'Aadhaar Card' },
  { value: 'pan_card', label: 'PAN Card' },
  { value: 'gstin_registration', label: 'GST Registration Certificate' },
  { value: 'property_registry_document', label: 'Property Registry / Lease Document' },
  { value: 'business_license', label: 'Business License' },
  { value: 'other', label: 'Other Government / Legal Document' },
] as const;

type DocumentType = (typeof DOCUMENT_TYPES)[number]['value'];

const getDocumentLabel = (value?: string) =>
  DOCUMENT_TYPES.find((item) => item.value === value)?.label || 'Other Government / Legal Document';

const getProfileForm = (user: AuthUser) => ({
  name: user.name || '',
  phone: user.phone || '',
  street: user.address?.street || '',
  city: user.address?.city || '',
  state: user.address?.state || '',
  pin: user.address?.pin || '',
  businessName: user.businessName || '',
  gstNumber: user.gstNumber || '',
  businessType: user.businessType || '',
  businessAddress: user.businessAddress || '',
  businessPhone: user.businessPhone || '',
  businessEmail: user.businessEmail || '',
  businessDescription: user.businessDescription || '',
});

const Profile = () => {
  const { user, updateProfile, token, refreshMe } = useAuthStore();
  const { myBookings, fetchMyBookings } = useBookingStore();
  const [editing, setEditing] = useState(false);
  const [selectedDocumentType, setSelectedDocumentType] = useState<DocumentType>('aadhar_card');
  const [newDocuments, setNewDocuments] = useState<PartnerDocumentUpload[]>([]);
  // Password management state
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const avatarUrl = user?.avatar ? resolveBackendAssetUrl(user.avatar) : '';
  const [avatarImageFailed, setAvatarImageFailed] = useState(false);
  const { createOrUpdatePassword } = useAuthStore();

  useEffect(() => {
    setAvatarImageFailed(false);
  }, [avatarUrl]);

  const handleAvatarChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Please choose a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error('Profile images must be smaller than 8 MB.');
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Unable to read image'));
        reader.onload = () => {
          const image = new Image();
          image.onerror = () => reject(new Error('Unable to decode image'));
          image.onload = () => {
            const max = 512;
            const scale = Math.min(1, max / Math.max(image.width, image.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(image.width * scale));
            canvas.height = Math.max(1, Math.round(image.height * scale));
            const context = canvas.getContext('2d');
            if (!context) return reject(new Error('Image processing is unavailable'));
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          };
          image.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });
      const result = await updateProfile({ avatar: dataUrl });
      if (!result.success) throw new Error(result.error || 'Profile picture update failed');
      await refreshMe();
      toast.success('Profile picture updated successfully');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Profile picture upload failed');
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const downloadPartnerDocument = async (documentId?: string, fileName?: string) => {
    if (!token || !user?.id || !documentId) return toast.error('This document is missing its secure reference.');
    try {
      const blob = await fetchPartnerDocument(user.id, documentId, token);
      downloadBlob(blob, fileName || 'partner-document');
    } catch {
      toast.error('Unable to download this document. Please try again.');
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirm password do not match');
      return;
    }
    setIsSavingPassword(true);
    const res = await createOrUpdatePassword({
      newPassword,
      currentPassword: user?.hasPassword ? currentPassword : undefined,
    });
    setIsSavingPassword(false);
    if (res.success) {
      toast.success(res.message || 'Password saved successfully');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswordForm(false);
      void refreshMe();
    } else {
      toast.error(res.error || 'Failed to save password');
    }
  };

  const [form, setForm] = useState(() => user ? getProfileForm(user) : {
    name: '',
    phone: '',
    street: '',
    city: '',
    state: '',
    pin: '',
    businessName: '',
    gstNumber: '',
    businessType: '',
    businessAddress: '',
    businessPhone: '',
    businessEmail: '',
    businessDescription: '',
  });

  useEffect(() => {
    if (!user) return;
    void fetchMyBookings();
  }, [fetchMyBookings, user]);

  useEffect(() => {
    if (!user) return;
    setForm(getProfileForm(user));
  }, [user]);

  const bookings = myBookings;
  const totalBookings = bookings.length;
  const activeBookings = bookings.filter(b => b.bookingStatus === 'confirmed').length;
  const totalSpent = bookings.filter(b => b.paymentStatus === 'paid').reduce((s, b) => s + b.totalAmount, 0);

  const handleDocumentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const data = String(reader.result || '');
        if (!data) return;
        setNewDocuments((prev) => [
          ...prev,
          {
            data,
            name: file.name,
            type: selectedDocumentType,
            mimeType: file.type || 'application/octet-stream',
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = '';
  };

  const removeNewDocument = (index: number) => {
    setNewDocuments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSave = async () => {
    if (user?.role === 'partner' && !form.businessName.trim()) {
      toast.error('Business name is required');
      return;
    }

    const result = await updateProfile({
      name: form.name,
      phone: form.phone,
      address: { street: form.street, city: form.city, state: form.state, pin: form.pin },
      ...(user?.role === 'partner' ? {
        businessName: form.businessName,
        gstNumber: form.gstNumber,
        businessType: form.businessType,
        businessAddress: form.businessAddress,
        businessPhone: form.businessPhone,
        businessEmail: form.businessEmail,
        businessDescription: form.businessDescription,
      } : {}),
    });

    if (!result.success) {
      toast.error(result.error || 'Update failed');
      return;
    }

    if (user?.role === 'partner' && newDocuments.length > 0) {
      if (!token) {
        toast.error('Login expired. Please login again.');
        return;
      }
      try {
        await api.post('/auth/me/partner-verification', { documents: newDocuments }, withAuth(token));
        await refreshMe();
        setNewDocuments([]);
      } catch (err) {
        toast.error(getApiErrorMessage(err, 'Document upload failed'));
        return;
      }
    }

    if (result.success) {
      setEditing(false);
      toast.success(user?.role === 'partner' ? 'Profile updated and sent for verification' : 'Profile updated successfully');
    }
  };

  if (!user) return null;

  const memberSince = new Date(user.createdAt).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  return (
    <div className="phase4-account pt-20 sm:pt-24 px-4">
        <div className="container mx-auto max-w-5xl">
          {/* Hero Banner */}
          <div className="relative mb-6 h-24 overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] sm:h-32">
            <div className="absolute inset-0 bg-gradient-to-r from-[var(--color-primary-soft)] via-transparent to-[var(--color-accent-soft)] opacity-70" aria-hidden="true" />
          </div>

          {/* Profile Avatar - overlapping banner */}
          <div className="relative -mt-14 mb-5 px-2 sm:px-6 flex flex-col sm:flex-row items-start sm:items-end gap-4">
            <div className="relative">
              <div className="w-24 h-24 rounded-2xl bg-card border-4 border-background flex items-center justify-center overflow-hidden shadow-sm sm:w-24 sm:h-24">
                {avatarUrl && !avatarImageFailed ? (
                  <img
                    src={avatarUrl}
                    alt={`${user.name} profile`}
                    className="h-full w-full object-cover"
                    onError={() => setAvatarImageFailed(true)}
                  />
                ) : (
                  <span className="text-5xl font-brand text-brand-gold">{user.name.charAt(0)}</span>
                )}
              </div>
              <button type="button" onClick={() => avatarInputRef.current?.click()} disabled={isUploadingAvatar} aria-label="Change profile picture" aria-busy={isUploadingAvatar} className="absolute -bottom-2 -right-2 inline-flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-primary)] text-primary-foreground transition-colors hover:bg-[var(--color-primary-hover)] disabled:opacity-60">
                {isUploadingAvatar ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}
              </button>
              <input ref={avatarInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarChange} className="sr-only" aria-label="Choose a profile picture" />
            </div>
            <div className="flex-1 min-w-0 pb-1">
              <h1 className="font-heading text-2xl sm:text-3xl font-bold text-foreground">{user.name}</h1>
              <div className="flex flex-wrap items-center gap-3 mt-1">
                <span className="font-body text-sm text-muted-foreground flex items-center gap-1"><Mail size={13} /> {user.email}</span>
                {user.phone && <span className="font-body text-sm text-muted-foreground flex items-center gap-1"><Phone size={13} /> {user.phone}</span>}
              </div>
            </div>
            <div className="flex gap-2">
              {!editing ? (
                <button onClick={() => setEditing(true)} className="btn-emerald px-5 py-2.5 rounded-xl text-sm flex items-center gap-2 font-medium">
                  <Edit3 size={14} /> Edit Profile
                </button>
              ) : (
                <>
                  <button onClick={handleSave} className="btn-emerald px-5 py-2.5 rounded-xl text-sm flex items-center gap-2 font-medium"><Save size={14} /> Save</button>
                  <button onClick={() => { setEditing(false); setNewDocuments([]); setForm(getProfileForm(user)); }} className="px-5 py-2.5 rounded-xl text-sm border border-border font-body hover:bg-muted transition-colors flex items-center gap-2"><X size={14} /> Cancel</button>
                </>
              )}
            </div>
          </div>

          {/* Stats Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
            <div className="phase4-stat bg-card rounded-xl border border-border p-4 text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-brand-crimson/10 flex items-center justify-center mb-2">
                <ClipboardList size={18} className="text-brand-crimson" />
              </div>
              <p className="font-heading text-xl font-bold text-foreground">{totalBookings}</p>
              <p className="font-body text-xs text-muted-foreground">Total Bookings</p>
            </div>
            <div className="phase4-stat bg-card rounded-xl border border-border p-4 text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-brand-green/10 flex items-center justify-center mb-2">
                <Shield size={18} className="text-brand-green" />
              </div>
              <p className="font-heading text-xl font-bold text-foreground">{activeBookings}</p>
              <p className="font-body text-xs text-muted-foreground">Active Bookings</p>
            </div>
            <div className="phase4-stat bg-card rounded-xl border border-border p-4 text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-brand-gold/10 flex items-center justify-center mb-2">
                <CreditCard size={18} className="text-brand-gold" />
              </div>
              <p className="font-heading text-xl font-bold text-foreground">₹{totalSpent.toLocaleString('en-IN')}</p>
              <p className="font-body text-xs text-muted-foreground">Total Spent</p>
            </div>
            <div className="phase4-stat bg-card rounded-xl border border-border p-4 text-center">
              <div className="w-10 h-10 mx-auto rounded-lg bg-brand-saffron/10 flex items-center justify-center mb-2">
                <Calendar size={18} className="text-brand-saffron" />
              </div>
              <p className="font-heading text-sm font-bold text-foreground">{memberSince}</p>
              <p className="font-body text-xs text-muted-foreground">Member Since</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Personal Info */}
            <div className="phase4-surface lg:col-span-2 bg-card rounded-lg border border-border p-4 sm:p-5">
              <h3 className="font-heading text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
                <User size={18} className="text-brand-crimson" /> Personal Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="font-body text-xs text-muted-foreground block mb-1.5">Full Name</label>
                  {editing ? (
                    <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all" />
                  ) : (
                    <p className="font-body text-sm text-foreground font-medium">{user.name}</p>
                  )}
                </div>
                <div>
                  <label className="font-body text-xs text-muted-foreground block mb-1.5">Email Address</label>
                  <p className="font-body text-sm text-foreground font-medium flex items-center gap-1.5"><Mail size={13} className="text-muted-foreground" /> {user.email}</p>
                </div>
                <div>
                  <label className="font-body text-xs text-muted-foreground block mb-1.5">Phone Number</label>
                  {editing ? (
                    <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all" placeholder="+91 XXXXX XXXXX" />
                  ) : (
                    <p className="font-body text-sm text-foreground font-medium">{user.phone || '—'}</p>
                  )}
                </div>
                <div>
                  <label className="font-body text-xs text-muted-foreground block mb-1.5">Role</label>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-crimson/10 text-brand-crimson font-body text-xs font-medium capitalize">
                    <Shield size={12} /> {user.role}
                  </span>
                </div>
              </div>

              {/* Address Section */}
              <div className="mt-8 pt-6 border-t border-border">
                <h4 className="font-heading text-base font-semibold text-foreground mb-4 flex items-center gap-2">
                  <MapPin size={16} className="text-brand-gold" /> Address
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {(['street', 'city', 'state', 'pin'] as const).map((field) => (
                    <div key={field}>
                      <label className="font-body text-xs text-muted-foreground block mb-1.5 capitalize">
                        {field === 'pin' ? 'PIN Code' : field}
                      </label>
                      {editing ? (
                        <input
                          value={form[field]}
                          onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                          className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all"
                          placeholder={field === 'pin' ? '281121' : `Enter ${field}`}
                        />
                      ) : (
                        <p className="font-body text-sm text-foreground font-medium">{user.address?.[field] || '—'}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Account Security & Password */}
              <div className="mt-8 pt-6 border-t border-border">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <h4 className="font-heading text-base font-semibold text-foreground flex items-center gap-2">
                    <Lock size={16} className="text-brand-crimson" /> Account Security & Password
                  </h4>
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-body text-xs font-medium ${
                    user.hasPassword ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-brand-gold/10 text-brand-gold border border-brand-gold/30'
                  }`}>
                    <KeyRound size={12} /> {user.hasPassword ? 'Password Set' : 'OTP Sign-in Active (No Password)'}
                  </span>
                </div>

                <div className="p-4 rounded-xl border border-border bg-muted/20">
                  <p className="font-body text-xs text-muted-foreground">
                    {user.hasPassword
                      ? 'Your account has a password configured. You can sign in using your password or fast Email OTP anytime.'
                      : 'You currently sign in password-free using Email OTP. You can optionally create a password below to enable traditional email/password login as well.'}
                  </p>

                  {!showPasswordForm ? (
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => setShowPasswordForm(true)}
                        className="btn-outline px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Lock size={13} /> {user.hasPassword ? 'Change Password' : 'Create Optional Password'}
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleSavePassword} className="mt-4 space-y-3 pt-3 border-t border-border">
                      {user.hasPassword && (
                        <div>
                          <label className="font-body text-xs text-muted-foreground block mb-1">Current Password</label>
                          <input
                            type="password"
                            required
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            placeholder="Enter current password"
                            className="w-full max-w-sm px-3.5 py-2 rounded-lg border border-border bg-background font-body text-xs focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                          />
                        </div>
                      )}
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1">New Password (min 6 characters)</label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Enter new password"
                          className="w-full max-w-sm px-3.5 py-2 rounded-lg border border-border bg-background font-body text-xs focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                        />
                      </div>
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1">Confirm New Password</label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="w-full max-w-sm px-3.5 py-2 rounded-lg border border-border bg-background font-body text-xs focus:outline-none focus:ring-2 focus:ring-brand-gold/50"
                        />
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="submit"
                          disabled={isSavingPassword || !newPassword || newPassword.length < 6}
                          className="btn-crimson px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50"
                        >
                          {isSavingPassword ? 'Saving...' : user.hasPassword ? 'Update Password' : 'Set Password'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPasswordForm(false);
                            setCurrentPassword('');
                            setNewPassword('');
                            setConfirmPassword('');
                          }}
                          className="px-3 py-2 rounded-lg border border-border text-xs text-muted-foreground hover:bg-muted"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>

              <div className="mt-8 rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:p-5">
                <h4 className="font-heading text-base font-semibold text-foreground">Account deletion</h4>
                <p className="mt-2 font-body text-sm text-muted-foreground">
                  Submit a verified deletion request. We review bookings, payments, partner listings and records that may need restricted retention before completing account deletion.
                </p>
                <Link to="/delete-account" className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-destructive/40 px-4 py-2 font-body text-sm font-semibold text-destructive hover:bg-destructive/10">
                  Review deletion and submit request
                </Link>
              </div>


              {user.role === 'partner' && (
                <>
                  <div className="mt-8 pt-6 border-t border-border">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                      <h4 className="font-heading text-base font-semibold text-foreground flex items-center gap-2">
                        <Building2 size={16} className="text-brand-gold" /> Business Details
                      </h4>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-saffron/10 text-brand-saffron font-body text-xs font-medium capitalize">
                        <Shield size={12} /> {user.partnerStatus || 'pending'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1.5">Business Name</label>
                        {editing ? (
                          <input value={form.businessName} onChange={(e) => setForm({ ...form, businessName: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all" placeholder="Business name" />
                        ) : (
                          <p className="font-body text-sm text-foreground font-medium">{user.businessName || '-'}</p>
                        )}
                      </div>
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1.5">Business Type</label>
                        {editing ? (
                          <select value={form.businessType} onChange={(e) => setForm({ ...form, businessType: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all">
                            <option value="">Select type</option>
                            <option>Hotel</option>
                            <option>Dharamshala</option>
                          </select>
                        ) : (
                          <p className="font-body text-sm text-foreground font-medium">{user.businessType || '-'}</p>
                        )}
                      </div>
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1.5">GST Number</label>
                        {editing ? (
                          <input value={form.gstNumber} onChange={(e) => setForm({ ...form, gstNumber: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all" placeholder="GST number" />
                        ) : (
                          <p className="font-body text-sm text-foreground font-medium">{user.gstNumber || '-'}</p>
                        )}
                      </div>
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1.5">Business Phone</label>
                        {editing ? (
                          <input value={form.businessPhone} onChange={(e) => setForm({ ...form, businessPhone: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all" placeholder="Business phone" />
                        ) : (
                          <p className="font-body text-sm text-foreground font-medium">{user.businessPhone || '-'}</p>
                        )}
                      </div>
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1.5">Business Email</label>
                        {editing ? (
                          <input type="email" value={form.businessEmail} onChange={(e) => setForm({ ...form, businessEmail: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all" placeholder="business@email.com" />
                        ) : (
                          <p className="font-body text-sm text-foreground font-medium">{user.businessEmail || '-'}</p>
                        )}
                      </div>
                      <div>
                        <label className="font-body text-xs text-muted-foreground block mb-1.5">Business Address</label>
                        {editing ? (
                          <input value={form.businessAddress} onChange={(e) => setForm({ ...form, businessAddress: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all" placeholder="Business location" />
                        ) : (
                          <p className="font-body text-sm text-foreground font-medium">{user.businessAddress || '-'}</p>
                        )}
                      </div>
                      <div className="sm:col-span-2">
                        <label className="font-body text-xs text-muted-foreground block mb-1.5">Business Description</label>
                        {editing ? (
                          <textarea rows={3} value={form.businessDescription} onChange={(e) => setForm({ ...form, businessDescription: e.target.value })} className="w-full px-4 py-2.5 rounded-xl border border-border bg-background font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50 transition-all resize-none" placeholder="Tell admin about your business" />
                        ) : (
                          <p className="font-body text-sm text-foreground font-medium whitespace-pre-wrap">{user.businessDescription || '-'}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-8 pt-6 border-t border-border">
                    <h4 className="font-heading text-base font-semibold text-foreground mb-4 flex items-center gap-2">
                      <FileText size={16} className="text-brand-crimson" /> Legal Documents
                    </h4>

                    {editing && (
                      <div className="rounded-xl border border-border bg-background p-4 mb-4">
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3">
                          <select value={selectedDocumentType} onChange={(e) => setSelectedDocumentType(e.target.value as DocumentType)} className="w-full px-4 py-2.5 rounded-xl border border-border bg-card font-body text-sm focus:outline-none focus:ring-2 focus:ring-brand-gold/50">
                            {DOCUMENT_TYPES.map((docType) => (
                              <option key={docType.value} value={docType.value}>{docType.label}</option>
                            ))}
                          </select>
                          <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-border bg-card font-body text-sm hover:bg-muted cursor-pointer">
                            <Upload size={15} /> Add Documents
                            <input type="file" accept="image/*,application/pdf,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" multiple onChange={handleDocumentUpload} className="sr-only" />
                          </label>
                        </div>
                        <p className="font-body text-xs text-muted-foreground mt-2">New documents are sent to admin verification when you save.</p>
                      </div>
                    )}

                    <div className="space-y-2">
                      {(user.partnerDocuments || []).map((doc, index) => (
                        <div key={`${doc.id || doc.name}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background px-3 py-2">
                          <span className="min-w-0">
                            <span className="block font-body text-sm text-foreground truncate">{doc.name || `Document ${index + 1}`}</span>
                            <span className="block font-body text-xs text-muted-foreground">{getDocumentLabel(doc.type)} - {doc.mimeType || 'file'}</span>
                          </span>
                          <button type="button" onClick={() => void downloadPartnerDocument(doc.id, doc.name)} className="inline-flex items-center gap-1 font-body text-xs text-brand-gold hover:underline"><Download size={14} /> Download</button>
                        </div>
                      ))}

                      {newDocuments.map((doc, index) => (
                        <div key={`${doc.name}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-brand-gold/30 bg-brand-gold/5 px-3 py-2">
                          <span className="min-w-0">
                            <span className="block font-body text-sm text-foreground truncate">{doc.name}</span>
                            <span className="block font-body text-xs text-muted-foreground">{getDocumentLabel(doc.type)} - pending save</span>
                          </span>
                          <button type="button" onClick={() => removeNewDocument(index)} className="font-body text-xs text-destructive hover:underline">Remove</button>
                        </div>
                      ))}

                      {(user.partnerDocuments || []).length === 0 && newDocuments.length === 0 && (
                        <p className="font-body text-sm text-muted-foreground rounded-xl border border-border bg-background p-4">No legal documents uploaded yet.</p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Quick Links Sidebar */}
            <div className="space-y-6">
              <div className="phase4-surface bg-card rounded-2xl border border-border p-6">
                <h3 className="font-heading text-lg font-semibold text-foreground mb-4">Quick Links</h3>
                <div className="space-y-2">
                  <Link to="/bookings" className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted transition-colors group">
                    <div className="w-9 h-9 rounded-lg bg-brand-crimson/10 flex items-center justify-center group-hover:bg-brand-crimson/20 transition-colors">
                      <ClipboardList size={16} className="text-brand-crimson" />
                    </div>
                    <div>
                      <p className="font-body text-sm font-medium text-foreground">My Bookings</p>
                      <p className="font-body text-[10px] text-muted-foreground">{totalBookings} booking(s)</p>
                    </div>
                  </Link>
                  <Link to="/hotels" className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted transition-colors group">
                    <div className="w-9 h-9 rounded-lg bg-brand-gold/10 flex items-center justify-center group-hover:bg-brand-gold/20 transition-colors">
                      <MapPin size={16} className="text-brand-gold" />
                    </div>
                    <div>
                      <p className="font-body text-sm font-medium text-foreground">Browse Hotels</p>
                      <p className="font-body text-[10px] text-muted-foreground">Explore stays across Braj</p>
                    </div>
                  </Link>
                  <Link to="/my-orders" className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted transition-colors group">
                    <div className="w-9 h-9 rounded-lg bg-brand-saffron/10 flex items-center justify-center group-hover:bg-brand-saffron/20 transition-colors">
                      <CreditCard size={16} className="text-brand-saffron" />
                    </div>
                    <div>
                      <p className="font-body text-sm font-medium text-foreground">My Orders</p>
                      <p className="font-body text-[10px] text-muted-foreground">Track your purchases</p>
                    </div>
                  </Link>
                  <Link to="/shop" className="flex items-center gap-3 p-3 rounded-xl hover:bg-muted transition-colors group">
                    <div className="w-9 h-9 rounded-lg bg-brand-green/10 flex items-center justify-center group-hover:bg-brand-green/20 transition-colors">
                      <Calendar size={16} className="text-brand-green" />
                    </div>
                    <div>
                      <p className="font-body text-sm font-medium text-foreground">Divine Shop</p>
                      <p className="font-body text-[10px] text-muted-foreground">Sacred items & souvenirs</p>
                    </div>
                  </Link>
                </div>
              </div>

              {/* Recent Bookings */}
              {bookings.length > 0 && (
                <div className="phase4-surface min-w-0 rounded-2xl border border-border bg-card p-3 sm:p-6">
                  <h3 className="font-heading text-base font-semibold text-foreground mb-4">Recent Bookings</h3>
                  <div className="space-y-3">
                    {bookings.slice(0, 3).map((b) => (
                      <div key={b.id} className="booking-heading rounded-xl border border-border px-3 py-2">
                        <div className="booking-heading-details">
                          <Link to={`/bookings/${b.id}`} className="block rounded py-1 font-body text-sm font-semibold text-foreground hover:underline [overflow-wrap:anywhere]">
                            {b.itemName}
                          </Link>
                          <div className="text-muted-foreground">
                            <BookingReference value={b.bookingId} copyable />
                          </div>
                        </div>
                        <span className={`booking-status font-body ${
                            b.bookingStatus === 'confirmed' ? 'bg-brand-green/10 text-brand-green' :
                            b.bookingStatus === 'cancelled' ? 'bg-destructive/10 text-destructive' :
                            'bg-brand-gold/10 text-foreground'
                        }`}>{formatBookingStatus(b.bookingStatus)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
  );
};

export default Profile;
