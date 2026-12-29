import { test, expect } from '@playwright/test';

const avatarDataUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

test('signed-in mobile customer navigation shows the saved profile photo', async ({ page }) => {
  const user = {
    id: 'phase8-avatar-user',
    name: 'Profile Photo User',
    email: 'profile@example.test',
    phone: '',
    address: { street: '', city: '', state: '', pin: '' },
    avatar: avatarDataUrl,
    role: 'user',
    createdAt: new Date().toISOString(),
  };

  await page.addInitScript(({ user }) => {
    localStorage.setItem('vvs-auth', JSON.stringify({ state: { user, token: 'phase8-avatar-token', isAuthenticated: true }, version: 0 }));
  }, { user });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: { success: true, user } });
    return route.fulfill({ json: { success: true, data: [] } });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8081'}/`, { waitUntil: 'domcontentloaded' });

  const navigation = page.getByRole('navigation', { name: 'Customer navigation' });
  await expect(navigation).toBeVisible();
  await expect(navigation.locator('img')).toHaveCount(1);
  await expect(navigation.locator('img')).toBeVisible();
});

