import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DeleteAccount from './DeleteAccount';
import { useAuthStore } from '@/store/authStore';
import { api } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  withAuth: (token: string) => ({ headers: { Authorization: `Bearer ${token}` } }),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'web', isNativePlatform: () => false } }));

describe('DeleteAccount public request flow', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
    useAuthStore.setState({ user: null, token: null, isAuthenticated: false, isLoading: false });
  });

  it('verifies email before accepting the request and keeps status access out of the URL', async () => {
    vi.mocked(api.post)
      .mockResolvedValueOnce({ data: { success: true, message: 'If an account matches, a code will be sent.' } } as never)
      .mockResolvedValueOnce({ data: {
        success: true,
        requestId: 'AD-ABC12345',
        status: 'requested',
        statusToken: 'test-only-status-token',
        message: 'Request recorded.',
      } } as never);

    render(<MemoryRouter><DeleteAccount /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('Account email'), { target: { value: 'person@example.test' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/auth/account-deletion/send-code', { email: 'person@example.test' }));
    fireEvent.change(await screen.findByLabelText('6-digit email code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify code and submit request' }));

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/auth/account-deletion/confirm', {
      email: 'person@example.test', otp: '123456', channel: 'web',
    }));
    expect(await screen.findByText(/Reference:/)).toBeTruthy();
    expect(window.location.href).not.toContain('test-only-status-token');
    expect(sessionStorage.getItem('vrs-account-deletion-status-access')).toContain('test-only-status-token');
  });
});
