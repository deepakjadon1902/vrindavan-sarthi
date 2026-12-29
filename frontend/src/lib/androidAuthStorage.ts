import { Capacitor, registerPlugin } from '@capacitor/core';
import type { User } from '@/types/auth.types';

const SESSION_KEY = 'vvs-auth';
export const ANDROID_OAUTH_PENDING_KEY = 'vvs_android_oauth_v2_pending';

interface SessionGrant {
  generation: string;
  active: boolean;
}

interface AuthSessionPlugin {
  read(): Promise<SessionGrant>;
  activate(options: { generation: string }): Promise<{ generation: string }>;
  revoke(): Promise<{ generation: string }>;
}

interface Session {
  token: string;
  user: User;
}

export interface AndroidLogoutResult {
  invalidated: boolean;
  credentialsRemoved: boolean;
}

let grantPlugin: AuthSessionPlugin | undefined;
const nativeGrant = () => {
  if (Capacitor.getPlatform() !== 'android') throw new Error('Android session storage is unavailable.');
  return grantPlugin ??= registerPlugin<AuthSessionPlugin>('AuthSession');
};

const loadSecureStorage = () => {
  if (Capacitor.getPlatform() !== 'android') throw new Error('Android session storage is unavailable.');
  // Capacitor plugin proxies synthesize a `then` method, so resolve the module instead of the proxy.
  return import('@aparajita/capacitor-secure-storage');
};

let queue = Promise.resolve();
function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation);
  // Keep the queue usable after an error while returning that error to the caller.
  queue = result.then(() => undefined, () => undefined);
  return result;
}

function discardLegacyWebSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Restoration never reads this key from localStorage, even if cleanup fails.
  }
}

function parseSession(value: string | null, generation: string): Session | null {
  try {
    const record = JSON.parse(value ?? 'null');
    if (!record || record.generation !== generation || typeof record.token !== 'string' ||
        !record.token || typeof record.user?.id !== 'string' || !record.user.id ||
        !['user', 'partner', 'admin'].includes(record.user.role)) return null;
    return { token: record.token, user: record.user };
  } catch {
    return null;
  }
}

async function removeCredentials(keys: string[]): Promise<boolean> {
  try {
    const { SecureStorage: secure } = await loadSecureStorage();
    const results = await Promise.allSettled(keys.map(key => secure.remove(key)));
    // The Android implementation deletes the Keystore entry, or confirms it was absent.
    return results.every(result => result.status === 'fulfilled');
  } catch {
    return false;
  }
}

async function revokeGrant(): Promise<boolean> {
  try {
    await nativeGrant().revoke();
    return true;
  } catch {
    return false;
  }
}

export const androidAuthStorage = {
  restore: () => enqueue(async (): Promise<Session | null> => {
    discardLegacyWebSession();
    try {
      const { generation, active } = await nativeGrant().read();
      if (!active || !generation) {
        // Earlier versions could leave a signed-out session behind. Require fresh credentials.
        await removeCredentials([SESSION_KEY]);
        return null;
      }
      const { SecureStorage: secure } = await loadSecureStorage();
      return parseSession(await secure.getItem(SESSION_KEY), generation);
    } catch {
      return null;
    }
  }),

  save: (session: Session, isCurrent: () => boolean) => enqueue(async () => {
    if (!isCurrent()) return false;
    discardLegacyWebSession();
    const { SecureStorage: secure } = await loadSecureStorage();
    if (!isCurrent()) return false;
    const { generation } = await nativeGrant().revoke();
    if (!isCurrent()) return false;
    try {
      await secure.setItem(SESSION_KEY, JSON.stringify({ ...session, generation }));
      if (isCurrent()) {
        await nativeGrant().activate({ generation });
        if (isCurrent()) return true;
      }
    } catch {
      await revokeGrant();
      await removeCredentials([SESSION_KEY]);
      throw new Error('Android could not save your sign-in securely. Please try again.');
    }
    await revokeGrant();
    await removeCredentials([SESSION_KEY]);
    return false;
  }),

  updateUser: (session: Session, isCurrent: () => boolean) => enqueue(async () => {
    if (!isCurrent()) return;
    const { generation, active } = await nativeGrant().read();
    if (!active) return;
    const { SecureStorage: secure } = await loadSecureStorage();
    const saved = parseSession(await secure.getItem(SESSION_KEY), generation);
    if (saved?.token === session.token && isCurrent()) {
      await secure.setItem(SESSION_KEY, JSON.stringify({ ...session, generation }));
    }
  }),

  logout: () => enqueue(async (): Promise<AndroidLogoutResult> => {
    discardLegacyWebSession();
    const revoked = await revokeGrant();
    const credentialsRemoved = await removeCredentials([SESSION_KEY, ANDROID_OAUTH_PENDING_KEY]);
    return { invalidated: revoked || credentialsRemoved, credentialsRemoved };
  }),
};

// A pending browser exchange may only be resumed in the same durable session generation.
export const openAndroidOAuthStorage = () => enqueue(async () => {
  const { SecureStorage: secure } = await loadSecureStorage();
  const { generation } = await nativeGrant().read();
  return {
    getItem: (key: string) => enqueue(async () => {
      if ((await nativeGrant().read()).generation !== generation) return null;
      const stored = await secure.getItem(key);
      if (!stored) return null;
      try {
        const record = JSON.parse(stored);
        return record?.generation === generation && typeof record.value === 'string' ? record.value : null;
      } catch {
        return null;
      }
    }),
    setItem: (key: string, value: string) => enqueue(async () => {
      if ((await nativeGrant().read()).generation !== generation) throw new Error('Android sign-in was superseded.');
      await secure.setItem(key, JSON.stringify({ generation, value }));
    }),
    removeItem: (key: string) => enqueue(async () => {
      if ((await nativeGrant().read()).generation === generation) await secure.removeItem(key);
    }),
  };
});
