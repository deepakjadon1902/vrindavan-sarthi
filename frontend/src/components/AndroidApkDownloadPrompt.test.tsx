import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AndroidApkDownloadPrompt from './AndroidApkDownloadPrompt';

const platform = vi.hoisted(() => ({ native: false }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => platform.native } }));

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

it('offers the website APK in an Android browser', () => {
  platform.native = false;
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android browser');
  render(<AndroidApkDownloadPrompt role="partner" />);
  expect(screen.getByRole('link', { name: 'Download APK' })).toHaveAttribute('href', '/downloads/vrindavan-sarthi.apk');
});

it('keeps the APK prompt out of native Android without a legacy marker', () => {
  platform.native = true;
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Android WebView');
  render(<AndroidApkDownloadPrompt role="admin" />);
  expect(screen.queryByRole('link', { name: 'Download APK' })).not.toBeInTheDocument();
});
