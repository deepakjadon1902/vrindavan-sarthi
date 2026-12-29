import { test, expect, type Page } from '@playwright/test';

const users = {
  admin: { id: 'phase8-admin', name: 'Phase Eight Admin', email: 'admin@example.test', phone: '', address: { street: '', city: '', state: '', pin: '' }, role: 'admin', adminRole: 'super_admin', createdAt: new Date().toISOString() },
  partner: { id: 'phase8-partner', name: 'Phase Eight Partner', email: 'partner@example.test', phone: '', address: { street: '', city: '', state: '', pin: '' }, role: 'partner', partnerStatus: 'approved', businessName: 'Phase Eight Stay', createdAt: new Date().toISOString() },
};

async function installPanelFixture(page: Page, user: typeof users.admin | typeof users.partner) {
  await page.addInitScript(({ user }) => {
    localStorage.setItem('vvs-auth', JSON.stringify({ state: { user, token: 'phase8-panel-token', isAuthenticated: true }, version: 0 }));
  }, { user });
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/auth/me')) return route.fulfill({ json: { success: true, user } });
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

test('admin and partner mobile headers expose a labeled notifications action', async ({ browser }) => {
  const cases = [
    { role: 'admin' as const, route: '/admin/notifications' },
    { role: 'partner' as const, route: '/partner/communications' },
  ];

  for (const item of cases) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await installPanelFixture(page, users[item.role]);
    await page.goto(`${process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8081'}${item.route}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Toggle navigation' })).toBeVisible({ timeout: 20_000 });

    const notifications = page.getByRole('button', { name: 'Notifications' });
    await expect(notifications).toBeVisible();
    await expect(notifications.locator('svg')).toHaveCount(1);
    await context.close();
  }
});

