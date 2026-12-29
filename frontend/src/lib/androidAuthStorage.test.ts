import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  disk: new Map<string, string>(),
  grant: { generation: '', active: false },
  secure: { getItem: vi.fn(), setItem: vi.fn(), remove: vi.fn(), removeItem: vi.fn(), then: vi.fn() },
  bridge: { read: vi.fn(), activate: vi.fn(), revoke: vi.fn() },
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn() },
  toastError: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android' },
  registerPlugin: () => mocks.bridge,
}));
vi.mock('@aparajita/capacitor-secure-storage', () => ({ SecureStorage: mocks.secure }));
vi.mock('@/lib/api', () => ({ api: mocks.api, withAuth: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }));

const key = 'vvs-auth';
const person = { id: 'customer-1', name: 'Customer', role: 'user' };
const credentials = { email: 'customer@example.test', password: 'test-password' };
const loginResponse = (token = 'test-session', user = person) => ({ data: { token, user } });
const failure = new Error('simulated native storage failure');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(ready => { resolve = ready; });
  return { promise, resolve };
}

async function restart() {
  vi.resetModules();
  const store = await import('@/store/authStore');
  await store.restoreAndroidAuth();
  return store;
}

describe('Android authentication persistence and logout', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.disk.clear();
    localStorage.clear();
    mocks.grant = { generation: '', active: false };
    mocks.bridge.read.mockImplementation(async () => ({ ...mocks.grant }));
    mocks.bridge.activate.mockImplementation(async ({ generation }) => {
      if (mocks.grant.generation !== 'revoked:' + generation) throw failure;
      mocks.grant = { generation, active: true };
      return { generation };
    });
    mocks.bridge.revoke.mockImplementation(async () => {
      const generation = crypto.randomUUID();
      mocks.grant = { generation: 'revoked:' + generation, active: false };
      return { generation };
    });
    mocks.secure.getItem.mockImplementation(async name => mocks.disk.get(name) ?? null);
    mocks.secure.setItem.mockImplementation(async (name, value) => { mocks.disk.set(name, value); });
    mocks.secure.remove.mockImplementation(async name => mocks.disk.delete(name));
    mocks.secure.removeItem.mockImplementation(async name => { mocks.disk.delete(name); });
    mocks.secure.then.mockImplementation((resolve) => resolve(null));
    mocks.api.post.mockResolvedValue(loginResponse());
  });

  it('saves only to encrypted storage, restores after restart, clears memory immediately and logs out durably', async () => {
    let { useAuthStore } = await restart();
    expect(await useAuthStore.getState().login(credentials)).toEqual({ success: true });
    expect(localStorage.getItem(key)).toBeNull();
    expect(mocks.grant.active).toBe(true);
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState()).toMatchObject({ token: 'test-session', isAuthenticated: true, user: person });

    const logout = useAuthStore.getState().logout();
    expect(useAuthStore.getState()).toMatchObject({ token: null, user: null, isAuthenticated: false });
    expect(await logout).toEqual({ invalidated: true, credentialsRemoved: true });
    expect(mocks.disk.has(key)).toBe(false);
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().token).toBeNull();
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.secure.then).not.toHaveBeenCalled();
  });

  it('finishes startup signed out when the native read stalls and ignores a late session', async () => {
    const { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    vi.resetModules();
    const store = await import('@/store/authStore');
    const read = deferred<string | null>();
    mocks.secure.getItem.mockReturnValueOnce(read.promise);
    vi.useFakeTimers();
    try {
      const restoring = store.restoreAndroidAuth();
      await vi.advanceTimersByTimeAsync(5000);
      await restoring;
      expect(store.useAuthStore.getState()).toMatchObject({ token: null, user: null, isAuthenticated: false });

      read.resolve(mocks.disk.get(key) ?? null);
      await vi.advanceTimersByTimeAsync(0);
      expect(store.useAuthStore.getState()).toMatchObject({ token: null, user: null, isAuthenticated: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects both legacy migration sources on upgrade and accepts a fresh sign-in', async () => {
    const legacy = JSON.stringify({ state: { token: 'unverified-old-session', user: person } });
    localStorage.setItem(key, legacy);
    mocks.disk.set(key, legacy);
    const { useAuthStore } = await restart();
    expect(useAuthStore.getState().token).toBeNull();
    expect(mocks.disk.has(key)).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();
    expect(mocks.secure.setItem).not.toHaveBeenCalled();
    expect(await useAuthStore.getState().login(credentials)).toEqual({ success: true });
  });

  it('ignores a plaintext legacy record even when Android cannot remove it', async () => {
    localStorage.setItem(key, JSON.stringify({ state: { token: 'legacy-session', user: person } }));
    const remove = vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => { throw failure; });
    try {
      const { useAuthStore } = await restart();
      expect(useAuthStore.getState().token).toBeNull();
      expect(localStorage.getItem(key)).toContain('legacy-session');
      expect(mocks.secure.setItem).not.toHaveBeenCalled();
    } finally {
      remove.mockRestore();
    }
  });

  it('blocks restart restoration and reports cleanup failure when encrypted deletion rejects', async () => {
    let { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    mocks.secure.remove.mockRejectedValue(failure);
    expect(await useAuthStore.getState().logout()).toEqual({ invalidated: true, credentialsRemoved: false });
    expect(mocks.disk.has(key)).toBe(true);
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('could not remove'));
    localStorage.setItem(key, JSON.stringify({ state: { token: 'stale-legacy', user: person } }));
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().token).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it('uses Keystore deletion if the independent durable revocation write fails', async () => {
    let { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    mocks.bridge.revoke.mockRejectedValueOnce(failure);
    expect(await useAuthStore.getState().logout()).toEqual({ invalidated: true, credentialsRemoved: true });
    expect(mocks.grant.active).toBe(true);
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('never reports durable logout if both Android storage operations fail', async () => {
    const { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    mocks.bridge.revoke.mockRejectedValueOnce(failure);
    mocks.secure.remove.mockRejectedValue(failure);
    expect(await useAuthStore.getState().logout()).toEqual({ invalidated: false, credentialsRemoved: false });
    expect(useAuthStore.getState().token).toBeNull();
    expect(mocks.toastError).toHaveBeenCalledWith(expect.stringContaining('could not confirm sign-out after restart'), expect.any(Object));
  });

  it('fails closed if the marker cannot be read and if the secure record belongs to another generation', async () => {
    let { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    mocks.bridge.read.mockRejectedValueOnce(failure);
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().token).toBeNull();
    mocks.grant.generation = crypto.randomUUID();
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('does not activate a login whose encrypted write was delayed past logout', async () => {
    let { useAuthStore } = await restart();
    const writing = deferred<void>();
    mocks.secure.setItem.mockImplementationOnce(async (name, value) => {
      await writing.promise;
      mocks.disk.set(name, value);
    });
    const login = useAuthStore.getState().login(credentials);
    await vi.waitFor(() => expect(mocks.secure.setItem).toHaveBeenCalled());
    const logout = useAuthStore.getState().logout();
    writing.resolve();
    expect(await login).toMatchObject({ success: false });
    expect(await logout).toMatchObject({ invalidated: true });
    expect(mocks.bridge.activate).not.toHaveBeenCalled();
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().token).toBeNull();
  });

  it('revokes an activation already in flight and does not remove a subsequent login', async () => {
    let { useAuthStore } = await restart();
    const activating = deferred<void>();
    mocks.bridge.activate.mockImplementationOnce(async ({ generation }) => {
      await activating.promise;
      mocks.grant = { generation, active: true };
      return { generation };
    });
    const login = useAuthStore.getState().login(credentials);
    await vi.waitFor(() => expect(mocks.bridge.activate).toHaveBeenCalled());
    const logout = useAuthStore.getState().logout();
    mocks.api.post.mockResolvedValueOnce(loginResponse('next-session'));
    const nextLogin = useAuthStore.getState().login(credentials);
    activating.resolve();
    expect(await login).toMatchObject({ success: false });
    expect(await logout).toMatchObject({ invalidated: true });
    expect(await nextLogin).toEqual({ success: true });
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().token).toBe('next-session');
  });

  it('ignores a network login response arriving after logout and lets the last concurrent login win', async () => {
    const { useAuthStore } = await restart();
    const first = deferred<ReturnType<typeof loginResponse>>();
    mocks.api.post.mockReturnValueOnce(first.promise);
    const login = useAuthStore.getState().login(credentials);
    await useAuthStore.getState().logout();
    mocks.api.post.mockResolvedValueOnce(loginResponse('next-session'));
    expect(await useAuthStore.getState().login(credentials)).toMatchObject({ success: true });
    first.resolve(loginResponse('stale-session'));
    expect(await login).toMatchObject({ success: false });
    expect(useAuthStore.getState().token).toBe('next-session');
    expect(mocks.secure.setItem).toHaveBeenCalledTimes(1);
  });

  it('discards a stale session refresh even if a subsequent sign-in gets the same JWT', async () => {
    let { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    const response = deferred<{ data: { user: typeof person } }>();
    mocks.api.get.mockReturnValueOnce(response.promise);
    const refresh = useAuthStore.getState().refreshMe();
    await useAuthStore.getState().logout();
    await useAuthStore.getState().login(credentials);
    response.resolve({ data: { user: { ...person, name: 'Stale profile', role: 'admin' } } });
    await refresh;
    expect(useAuthStore.getState().user).toMatchObject(person);
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().user).toMatchObject(person);
  });

  it('discards a refresh started during a pending sign-in when the new session gets the same JWT', async () => {
    const { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    const loginResponsePending = deferred<ReturnType<typeof loginResponse>>();
    mocks.api.post.mockReturnValueOnce(loginResponsePending.promise);
    const login = useAuthStore.getState().login(credentials);
    const profile = deferred<{ data: { user: typeof person } }>();
    mocks.api.get.mockReturnValueOnce(profile.promise);
    const refresh = useAuthStore.getState().refreshMe();
    loginResponsePending.resolve(loginResponse());
    expect(await login).toMatchObject({ success: true });
    profile.resolve({ data: { user: { ...person, role: 'admin' } } });
    await refresh;
    expect(useAuthStore.getState().user).toMatchObject(person);
  });

  it('does not hydrate from a secure read that began before logout', async () => {
    const { useAuthStore } = await restart();
    await useAuthStore.getState().login(credentials);
    vi.resetModules();
    const store = await import('@/store/authStore');
    const read = deferred<string | null>();
    mocks.secure.getItem.mockReturnValueOnce(read.promise);
    const restoring = store.restoreAndroidAuth();
    await vi.waitFor(() => expect(mocks.secure.getItem).toHaveBeenCalledWith(key));
    const logout = store.useAuthStore.getState().logout();
    read.resolve(mocks.disk.get(key) ?? null);
    await restoring;
    await logout;
    expect(store.useAuthStore.getState()).toMatchObject({ token: null, user: null, isAuthenticated: false });
  });

  it.each(['partner', 'admin'])('keeps password sign-in and role restoration for %s accounts', async role => {
    let { useAuthStore } = await restart();
    mocks.api.post.mockResolvedValueOnce(loginResponse('role-session', { ...person, role }));
    expect(await useAuthStore.getState().login(credentials)).toEqual({ success: true });
    ({ useAuthStore } = await restart());
    expect(useAuthStore.getState().user?.role).toBe(role);
  });

  it('invalidates a pending OAuth exchange across restart even if its secure deletion failed', async () => {
    const { useAuthStore } = await restart();
    let storageModule = await import('./androidAuthStorage');
    const pendingKey = storageModule.ANDROID_OAUTH_PENDING_KEY;
    const oldStorage = await storageModule.openAndroidOAuthStorage();
    await oldStorage.setItem(pendingKey, 'browser-exchange');
    mocks.secure.remove.mockRejectedValue(failure);
    await useAuthStore.getState().logout();
    expect(mocks.disk.has(pendingKey)).toBe(true);
    await expect(oldStorage.setItem(pendingKey, 'delayed-browser-exchange')).rejects.toThrow('superseded');
    await restart();
    storageModule = await import('./androidAuthStorage');
    const newStorage = await storageModule.openAndroidOAuthStorage();
    expect(await newStorage.getItem(pendingKey)).toBeNull();
  });

  it('rejects a stale OAuth response and preserves the approved-partner and admin boundaries', async () => {
    const { useAuthStore, getAndroidAuthRevision } = await restart();
    const previousRevision = getAndroidAuthRevision();
    await useAuthStore.getState().logout();
    expect(await useAuthStore.getState().completeOAuth('stale', person, previousRevision)).toMatchObject({ success: false });
    expect(await useAuthStore.getState().completeOAuth('admin', { ...person, role: 'admin' })).toMatchObject({ success: false });
    expect(await useAuthStore.getState().completeOAuth('pending', { ...person, role: 'partner', partnerStatus: 'pending' })).toMatchObject({ success: false });
    expect(mocks.secure.setItem).not.toHaveBeenCalled();
    expect(await useAuthStore.getState().completeOAuth('approved', { ...person, role: 'partner', partnerStatus: 'approved' })).toEqual({ success: true });
    expect(useAuthStore.getState().user).toMatchObject({ role: 'partner', partnerStatus: 'approved' });
  });

  it('keeps an explicit password login in control when an old browser callback arrives', async () => {
    const { useAuthStore, getAndroidAuthRevision } = await restart();
    const response = deferred<ReturnType<typeof loginResponse>>();
    mocks.api.post.mockReturnValueOnce(response.promise);
    const login = useAuthStore.getState().login(credentials);
    const result = await useAuthStore.getState().completeOAuth('old-browser-session', person, getAndroidAuthRevision());
    expect(result).toMatchObject({ success: false });
    response.resolve(loginResponse('password-session'));
    expect(await login).toEqual({ success: true });
    expect(useAuthStore.getState().token).toBe('password-session');
  });

  it('fails a native sign-in if secure persistence fails and recovers on a fresh sign-in', async () => {
    const { useAuthStore } = await restart();
    mocks.secure.setItem.mockRejectedValueOnce(failure);
    expect(await useAuthStore.getState().login(credentials)).toMatchObject({ success: false });
    expect(useAuthStore.getState().token).toBeNull();
    expect(mocks.grant.active).toBe(false);
    expect(await useAuthStore.getState().login(credentials)).toMatchObject({ success: true });
  });
});
