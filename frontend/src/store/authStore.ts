import { create } from 'zustand';
import type { StateCreator } from 'zustand';
import { persist } from 'zustand/middleware';
import { Capacitor } from '@capacitor/core';
import { androidAuthStorage } from '@/lib/androidAuthStorage';
import type { AndroidLogoutResult } from '@/lib/androidAuthStorage';
import type { User, LoginCredentials, RegisterData, PartnerDocument } from '@/types/auth.types';
import { api, withAuth } from '@/lib/api';
import axios from 'axios';
import { toast } from 'sonner';

interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (creds: LoginCredentials) => Promise<{ success: boolean; error?: string }>;
  register: (data: RegisterData) => Promise<{ success: boolean; error?: string }>;
  logout: () => void | Promise<AndroidLogoutResult>;
  updateProfile: (data: Partial<User>) => Promise<{ success: boolean; error?: string }>;
  uploadPartnerDocuments: (documents: Array<{ data: string; name: string; type: NonNullable<PartnerDocument['type']>; mimeType: string }>) => Promise<{ success: boolean; error?: string }>;
  refreshMe: () => Promise<void>;
  completeOAuth: (token: string, androidUser?: unknown, expectedRevision?: number) => Promise<{ success: boolean; error?: string }>;
  sendLoginOtp: (email: string) => Promise<{ success: boolean; error?: string; message?: string }>;
  verifyLoginOtp: (email: string, otp: string) => Promise<{ success: boolean; error?: string; user?: User; linkedBookingsCount?: number }>;
  createOrUpdatePassword: (payload: { newPassword: string; currentPassword?: string }) => Promise<{ success: boolean; error?: string; message?: string }>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

const getString = (obj: Record<string, unknown>, key: string) => (typeof obj[key] === 'string' ? obj[key] : '');

const mapPartnerDocuments = (value: unknown): PartnerDocument[] => {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((doc) => {
    const type = getString(doc, 'type');
    return {
      id: getString(doc, 'id') || getString(doc, '_id') || undefined,
      name: getString(doc, 'name') || 'Document',
      type:
        type === 'aadhar_card' ||
        type === 'gstin_registration' ||
        type === 'property_registry_document' ||
        type === 'business_license' ||
        type === 'pan_card' ||
        type === 'other'
          ? type
          : 'other',
      mimeType: getString(doc, 'mimeType') || undefined,
      originalName: getString(doc, 'originalName') || undefined,
      sizeBytes: typeof doc.sizeBytes === 'number' ? doc.sizeBytes : Number(doc.sizeBytes || 0) || undefined,
      storage: (getString(doc, 'storage') as PartnerDocument['storage']) || undefined,
      uploadedAt: getString(doc, 'uploadedAt') || undefined,
    };
  });
};

const mapUser = (u: unknown): User => {
  const obj = isRecord(u) ? u : {};
  const addressObj = isRecord(obj.address) ? obj.address : {};

  const role = getString(obj, 'role');
  const normalizedRole = role === 'admin' || role === 'partner' || role === 'user' ? role : 'user';

  const partnerStatus = getString(obj, 'partnerStatus');
  const normalizedPartnerStatus =
    partnerStatus === 'pending' || partnerStatus === 'approved' || partnerStatus === 'rejected'
      || partnerStatus === 'correction_required'
      ? partnerStatus
      : undefined;

  return {
    id: getString(obj, '_id') || getString(obj, 'id'),
    name: getString(obj, 'name'),
    email: getString(obj, 'email'),
    phone: getString(obj, 'phone'),
    address: {
      street: getString(addressObj, 'street'),
      city: getString(addressObj, 'city'),
      state: getString(addressObj, 'state'),
      pin: getString(addressObj, 'pin'),
    },
    avatar: getString(obj, 'avatar') || undefined,
    role: normalizedRole,
    adminRole: normalizedRole === 'admin' ? getString(obj, 'adminRole') || undefined : undefined,
    businessName: getString(obj, 'businessName') || undefined,
    gstNumber: getString(obj, 'gstNumber') || undefined,
    businessType: getString(obj, 'businessType') || undefined,
    businessAddress: getString(obj, 'businessAddress') || undefined,
    businessPhone: getString(obj, 'businessPhone') || undefined,
    businessEmail: getString(obj, 'businessEmail') || undefined,
    businessDescription: getString(obj, 'businessDescription') || undefined,
    profileDisplayName: getString(obj, 'profileDisplayName') || undefined,
    profileBio: getString(obj, 'profileBio') || undefined,
    profilePicture: getString(obj, 'profilePicture') || undefined,
    partnerStatus: normalizedPartnerStatus,
    partnerDocuments: mapPartnerDocuments(obj.partnerDocuments),
    hasPassword: typeof obj.hasPassword === 'boolean' ? obj.hasPassword : undefined,
    createdAt: getString(obj, 'createdAt') || new Date().toISOString(),
  };
};

const getApiErrorMessage = (err: unknown, fallback: string) => {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data;
    if (isRecord(data) && typeof data.message === 'string') return data.message;
    return err.message || fallback;
  }
  if (err instanceof Error) return err.message || fallback;
  return fallback;
};

const isAndroid = Capacitor.getPlatform() === 'android';
let authRevision = 0;
export const getAndroidAuthRevision = () => authRevision;

const interruptedSignIn = { success: false, error: 'This sign-in was cancelled.' };
const changedSession = { success: false, error: 'Your session changed. Please try again.' };
const createAuthState: StateCreator<AuthState> = (set, get) => {
  let refreshSequence = 0;
  const beginSignIn = () => isAndroid ? ++authRevision : authRevision;
  const isCurrent = (revision: number) => !isAndroid || revision === authRevision;
  const finishSignIn = async (token: string, user: User, revision: number) => {
    if (isAndroid) {
      if (!isCurrent(revision)) return false;
      if (typeof token !== 'string' || !token.trim()) throw new Error('Invalid Android sign-in response.');
      const saved = await androidAuthStorage.save({ token, user }, () => isCurrent(revision));
      if (!saved || !isCurrent(revision)) return false;
      // Work started while a sign-in was pending belongs to the previous session.
      authRevision++;
    }
    set({ token, user, isAuthenticated: true, isLoading: false });
    return !isAndroid || get().user === user && get().token === token;
  };
  const persistProfile = async (user: User, token: string, current: () => boolean) => {
    if (isAndroid) {
      // Wait for the profile cache update so an app close/restart cannot lose a saved avatar.
      await androidAuthStorage.updateUser({ user, token }, current);
    }
  };

  return {
      user: null,
      token: null,
      isAuthenticated: false,
      isLoading: false,

      login: async (creds) => {
        const revision = beginSignIn();
        try {
          set({ isLoading: true });
          const res = await api.post('/auth/login', creds);
          if (!isCurrent(revision)) return interruptedSignIn;
          const token = res.data?.token;
          const user = mapUser(res.data?.user);
          if (!token || !user.id) {
            set({ isLoading: false });
            return { success: false, error: 'Login failed' };
          }
          return await finishSignIn(token, user, revision) ? { success: true } : interruptedSignIn;
        } catch (err: unknown) {
          if (!isCurrent(revision)) return interruptedSignIn;
          set({ isLoading: false });
          return { success: false, error: getApiErrorMessage(err, 'Login failed') };
        }
      },

      register: async (data) => {
        const revision = beginSignIn();
        try {
          set({ isLoading: true });
          const res = await api.post('/auth/register', data);
          if (!isCurrent(revision)) return interruptedSignIn;
          const token = res.data?.token;
          const user = mapUser(res.data?.user);
          if (!token || !user.id) {
            set({ isLoading: false });
            return { success: false, error: 'Registration failed' };
          }
          return await finishSignIn(token, user, revision) ? { success: true } : interruptedSignIn;
        } catch (err: unknown) {
          if (!isCurrent(revision)) return interruptedSignIn;
          set({ isLoading: false });
          return { success: false, error: getApiErrorMessage(err, 'Registration failed') };
        }
      },

      logout: () => {
        if (isAndroid) {
          authRevision++;
          const result = androidAuthStorage.logout();
          set({ user: null, token: null, isAuthenticated: false, isLoading: false });
          return result.then(outcome => {
            if (!outcome.invalidated) {
              toast.error('Signed out for now. Android could not confirm sign-out after restart. Clear the app’s storage in Android settings before reopening it.', { duration: Infinity });
            } else if (!outcome.credentialsRemoved) {
              toast.error('Signed out. Android blocked session restoration, but could not remove all saved sign-in data.');
            }
            return outcome;
          });
        }
        set({ user: null, token: null, isAuthenticated: false });
      },

      refreshMe: async () => {
        const token = get().token;
        if (!token) return;
        const revision = authRevision;
        const sequence = ++refreshSequence;
        const current = () => isCurrent(revision) && get().token === token && (!isAndroid || sequence === refreshSequence);
        try {
          const res = await api.get('/auth/me', withAuth(token));
          const user = mapUser(res.data?.user);
          if (!current()) return;
          if (!user.id) {
            get().logout();
            return;
          }
          set({ user, isAuthenticated: true });
          await persistProfile(user, token, () => current() && get().user === user);
        } catch (error) {
          if (!current()) return;
          if (!isAndroid ||
              (axios.isAxiosError(error) && [401, 403, 404].includes(error.response?.status ?? 0))) {
            get().logout();
          }
        }
      },

      
      sendLoginOtp: async (email: string) => {
        const revision = authRevision;
        try {
          set({ isLoading: true });
          const res = await api.post('/auth/send-otp', { email });
          return { success: true, message: res.data?.message };
        } catch (err) {
          return { success: false, error: getApiErrorMessage(err, 'Failed to send verification code') };
        } finally {
          if (isCurrent(revision)) set({ isLoading: false });
        }
      },

      verifyLoginOtp: async (email: string, otp: string) => {
        const revision = beginSignIn();
        try {
          set({ isLoading: true });
          const res = await api.post('/auth/verify-otp', { email, otp });
          if (!isCurrent(revision)) return interruptedSignIn;
          const token = res.data?.token;
          const user = mapUser(res.data?.user);
          if (token && (!isAndroid || user.id)) {
            if (!await finishSignIn(token, user, revision)) return interruptedSignIn;
            return { success: true, user, linkedBookingsCount: res.data?.linkedBookingsCount || 0 };
          }
          return { success: false, error: 'Authentication failed' };
        } catch (err) {
          return { success: false, error: getApiErrorMessage(err, 'Verification failed') };
        } finally {
          if (isCurrent(revision)) set({ isLoading: false });
        }
      },

      createOrUpdatePassword: async (payload: { newPassword: string; currentPassword?: string }) => {
        const token = get().token;
        if (!token) return { success: false, error: 'Not authenticated' };
        const revision = authRevision;
        try {
          const res = await api.post('/auth/me/password', payload, withAuth(token));
          if (res.data?.success) {
            if (isAndroid && (!isCurrent(revision) || get().token !== token)) return changedSession;
            set((state) => ({
              user: state.user ? { ...state.user, hasPassword: true } : null,
            }));
            const user = get().user;
            if (user) await persistProfile(user, token, () => isCurrent(revision) && get().user === user && get().token === token);
            return { success: true, message: res.data?.message };
          }
          return { success: false, error: res.data?.message || 'Failed to update password' };
        } catch (err) {
          return { success: false, error: getApiErrorMessage(err, 'Failed to update password') };
        }
      },

      completeOAuth: async (token, androidUser, expectedRevision) => {
        if (isAndroid && (get().isLoading || (expectedRevision !== undefined && !isCurrent(expectedRevision)))) {
          return interruptedSignIn;
        }
        const previousToken = get().token;
        if (isAndroid && previousToken && previousToken !== token) {
          return { success: false, error: 'An account is already signed in' };
        }
        const revision = beginSignIn();
        try {
          const user = mapUser(isAndroid && androidUser
            ? androidUser
            : (await api.get('/auth/me', withAuth(token))).data?.user);
          if (!isCurrent(revision)) return interruptedSignIn;
          if (!user.id || get().token !== previousToken) return { success: false, error: 'OAuth login failed' };
          if (isAndroid && (user.role === 'admin' || (user.role === 'partner' && user.partnerStatus !== 'approved'))) {
            return { success: false, error: 'This account cannot sign in with Google on Android' };
          }
          if (!isAndroid) {
            set({ token, user, isAuthenticated: true });
            return { success: true };
          }
          return await finishSignIn(token, user, revision) ? { success: true } : interruptedSignIn;
        } catch (err: unknown) {
          if (!isCurrent(revision)) return interruptedSignIn;
          return { success: false, error: getApiErrorMessage(err, 'OAuth login failed') };
        }
      },

      updateProfile: async (data) => {
        const token = get().token;
        if (!token) return { success: false, error: 'Not authenticated' };
        const revision = authRevision;
        const current = () => isCurrent(revision) && get().token === token;
        try {
          const res = await api.put('/auth/me', data, withAuth(token));
          const user = mapUser(res.data?.user);
          if (isAndroid && !current()) return changedSession;
          set({ user });
          await persistProfile(user, token, () => current() && get().user === user);
          return { success: true };
        } catch (err: unknown) {
          return { success: false, error: getApiErrorMessage(err, 'Update failed') };
        }
      },

      uploadPartnerDocuments: async (documents) => {
        const token = get().token;
        if (!token) return { success: false, error: 'Not authenticated' };
        const revision = authRevision;
        const current = () => isCurrent(revision) && get().token === token;
        try {
          const res = await api.post('/auth/me/partner-verification', { documents }, withAuth(token));
          const user = mapUser(res.data?.user);
          if (isAndroid && !current()) return changedSession;
          set({ user });
          await persistProfile(user, token, () => current() && get().user === user);
          return { success: true };
        } catch (err: unknown) {
          return { success: false, error: getApiErrorMessage(err, 'Document upload failed') };
        }
      },
  };
};

export const useAuthStore = isAndroid
  ? create<AuthState>()(createAuthState)
  : create<AuthState>()(persist(createAuthState, { name: 'vvs-auth' }));

const ANDROID_SESSION_RESTORE_TIMEOUT_MS = 5000;

export async function restoreAndroidAuth() {
  if (!isAndroid) return;
  const revision = authRevision;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>(resolve => {
    timeout = setTimeout(() => resolve(null), ANDROID_SESSION_RESTORE_TIMEOUT_MS);
  });
  // A stalled bridge must not block rendering or hydrate a session after startup has continued.
  const session = await Promise.race([androidAuthStorage.restore(), deadline])
    .finally(() => clearTimeout(timeout));
  if (session && authRevision === revision && !useAuthStore.getState().token) {
    useAuthStore.setState({ ...session, isAuthenticated: true });
  }
}
