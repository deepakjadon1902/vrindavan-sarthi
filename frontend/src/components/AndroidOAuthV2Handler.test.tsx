import { act, render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listeners: {} as Record<string, (event: { url?: string; isActive?: boolean }) => void>,
  launchUrl: null as { url: string } | null,
  addListener: vi.fn(),
  getLaunchUrl: vi.fn(),
  handleCallback: vi.fn(),
  resumePending: vi.fn(),
  loadStorage: vi.fn(),
  completeOAuth: vi.fn(),
  navigate: vi.fn(),
  toastError: vi.fn(),
  enabled: true,
}));

vi.mock('@capacitor/app', () => ({
  App: { addListener: mocks.addListener, getLaunchUrl: mocks.getLaunchUrl },
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'android' } }));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }));
vi.mock('@/store/authStore', () => ({
  getAndroidAuthRevision: () => 1,
  useAuthStore: { getState: () => ({ completeOAuth: mocks.completeOAuth }) },
}));
vi.mock('@/lib/androidOAuthV2', () => ({
  ANDROID_OAUTH_CONFIG: { get enabled() { return mocks.enabled; }, callbackUrl: 'https://login.example.test/oauth/android/callback' },
  exchangeAndroidOAuthHandoff: vi.fn(),
  handleAndroidOAuthCallback: mocks.handleCallback,
  loadAndroidOAuthSecureStorage: mocks.loadStorage,
  resumePendingAndroidOAuth: mocks.resumePending,
}));

import { App } from '@capacitor/app';
import AndroidOAuthV2Handler from './AndroidOAuthV2Handler';

describe('Android OAuth callback launch handling', () => {
  beforeEach(() => {
    mocks.listeners = {};
    mocks.launchUrl = null;
    mocks.enabled = true;
    mocks.addListener.mockReset().mockImplementation(async (event: string, handler: (value: { url?: string; isActive?: boolean }) => void) => {
      mocks.listeners[event] = handler;
      return { remove: vi.fn(async () => undefined) };
    });
    mocks.getLaunchUrl.mockReset().mockImplementation(async () => mocks.launchUrl);
    mocks.handleCallback.mockReset().mockResolvedValue({ status: 'ignored' });
    mocks.resumePending.mockReset().mockResolvedValue({ status: 'ignored' });
    mocks.loadStorage.mockReset().mockResolvedValue({});
    mocks.completeOAuth.mockReset();
    mocks.navigate.mockReset();
    mocks.toastError.mockReset();
  });

  it('forwards a cold-start HTTPS callback after registering native listeners', async () => {
    const url = 'https://login.example.test/oauth/android/callback?code=handoff&client_transaction_id=transaction';
    mocks.launchUrl = { url };
    render(<AndroidOAuthV2Handler />);
    await waitFor(() => expect(mocks.handleCallback).toHaveBeenCalledWith(url, expect.objectContaining({ config: expect.any(Object) })));
    expect(App.addListener).toHaveBeenCalledTimes(2);
  });

  it('forwards a warm callback delivered by appUrlOpen', async () => {
    render(<AndroidOAuthV2Handler />);
    await waitFor(() => expect(mocks.listeners.appUrlOpen).toBeTypeOf('function'));
    const url = 'https://login.example.test/oauth/android/callback?code=handoff&client_transaction_id=transaction';
    await act(async () => {
      mocks.listeners.appUrlOpen({ url });
    });
    await waitFor(() => expect(mocks.handleCallback).toHaveBeenCalledWith(url, expect.objectContaining({ config: expect.any(Object) })));
  });

  it('does not register callback handlers while App Link V2 is disabled', async () => {
    mocks.enabled = false;
    render(<AndroidOAuthV2Handler />);
    await waitFor(() => expect(App.addListener).not.toHaveBeenCalled());
    expect(mocks.handleCallback).not.toHaveBeenCalled();
  });
});
