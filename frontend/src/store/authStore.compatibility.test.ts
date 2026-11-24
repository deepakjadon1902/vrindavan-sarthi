import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiMocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('@/lib/api', () => ({
  api: apiMocks,
  withAuth: (token?: string | null) => token ? { headers: { Authorization: `Bearer ${token}` } } : {},
}));

import { useAuthStore } from './authStore';

const testUser = { _id: 'user-test-1', name: 'Test User', email: 'user@example.test', role: 'user' };

describe('existing password, registration and OTP authentication compatibility', () => {
  beforeEach(() => {
    localStorage.clear();
    apiMocks.post.mockReset();
    apiMocks.get.mockReset();
    useAuthStore.setState({ user: null, token: null, isAuthenticated: false, isLoading: false });
  });

  it('keeps email/password login on the existing endpoint and auth state contract', async () => {
    apiMocks.post.mockResolvedValue({ data: { token: 'password-session', user: testUser } });
    const result = await useAuthStore.getState().login({ email: testUser.email, password: 'example-password' });
    expect(apiMocks.post).toHaveBeenCalledWith('/auth/login', { email: testUser.email, password: 'example-password' });
    expect(result.success).toBe(true);
    expect(useAuthStore.getState()).toMatchObject({ token: 'password-session', isAuthenticated: true, user: { id: testUser._id } });
  });

  it('keeps registration on the existing endpoint', async () => {
    apiMocks.post.mockResolvedValue({ data: { token: 'registration-session', user: testUser } });
    const payload = {
      name: testUser.name,
      email: testUser.email,
      phone: '0000000000',
      street: 'Test Street',
      city: 'Test City',
      state: 'Test State',
      pin: '000000',
      password: 'example-password',
      role: 'user' as const,
    };
    const result = await useAuthStore.getState().register(payload);
    expect(apiMocks.post).toHaveBeenCalledWith('/auth/register', payload);
    expect(result.success).toBe(true);
    expect(useAuthStore.getState()).toMatchObject({ token: 'registration-session', isAuthenticated: true });
  });

  it('keeps OTP request and verification endpoints and session behavior', async () => {
    apiMocks.post
      .mockResolvedValueOnce({ data: { message: 'Code sent' } })
      .mockResolvedValueOnce({ data: { token: 'otp-session', user: testUser, linkedBookingsCount: 2 } });
    const send = await useAuthStore.getState().sendLoginOtp(testUser.email);
    expect(apiMocks.post).toHaveBeenNthCalledWith(1, '/auth/send-otp', { email: testUser.email });
    expect(send).toMatchObject({ success: true, message: 'Code sent' });

    const verify = await useAuthStore.getState().verifyLoginOtp(testUser.email, '123456');
    expect(apiMocks.post).toHaveBeenNthCalledWith(2, '/auth/verify-otp', { email: testUser.email, otp: '123456' });
    expect(verify).toMatchObject({ success: true, user: { id: testUser._id }, linkedBookingsCount: 2 });
    expect(useAuthStore.getState()).toMatchObject({ token: 'otp-session', isAuthenticated: true });
  });
});
