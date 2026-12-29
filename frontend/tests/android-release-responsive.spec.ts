import { expect, test, type Locator, type Page } from '@playwright/test';

const widths = [320, 360, 375, 390, 393, 412, 430, 480, 600, 768, 1024, 1440];
const booking = {
  _id: 'test-booking',
  bookingId: 'VRINDAVAN-SARTHI-' + '9876543210'.repeat(9),
  itemName: 'Shri Vrindavan Family Pilgrimage and Heritage Dharamshala near the Temple',
  bookingType: 'room_type',
  bookingStatus: 'pending_property_confirmation',
  paymentStatus: 'pending',
  totalAmount: 123450,
  createdAt: '2026-11-15T10:30:00Z',
};
type Role = 'user' | 'partner' | 'admin';

async function installFixtures(page: Page, role?: Role, native = false) {
  const user = {
    id: 'test-actor',
    name: 'Responsive Test Account',
    email: 'layout@example.test',
    createdAt: '2026-10-04T10:30:00Z',
    role,
    adminRole: role === 'admin' ? 'super_admin' : undefined,
    partnerStatus: role === 'partner' ? 'approved' : undefined,
  };
  await page.addInitScript(({ actor, native }) => {
    if (native) {
      const generation = 'test-generation';
      const plugin = (name: string, ...methods: string[]) => ({
        name, methods: methods.map(name => ({ name, rtype: 'promise' })),
      });
      Object.assign(window, {
        androidBridge: {},
        Capacitor: {
          PluginHeaders: [
            plugin('AuthSession', 'read'),
            plugin('SecureStorage', 'internalGetItem', 'internalSetItem', 'internalRemoveItem'),
          ],
          nativePromise: async (name: string, method: string) => {
            if (name === 'AuthSession' && method === 'read') return { generation, active: Boolean(actor.role) };
            if (name === 'SecureStorage' && method === 'internalRemoveItem') return { success: false };
            if (name === 'SecureStorage' && method === 'internalGetItem') {
              return { data: JSON.stringify({ generation, user: actor, token: 'fixture' }) };
            }
            if (name === 'SecureStorage' && method === 'internalSetItem') return {};
            throw new Error(`Unexpected test bridge call ${name}.${method}`);
          },
        },
      });
      return;
    }
    if (actor.role && !localStorage.getItem('vvs-auth')) {
      localStorage.setItem('vvs-auth', JSON.stringify({
        state: { user: actor, token: 'fixture', isAuthenticated: true },
        version: 0,
      }));
    }
  }, { actor: user, native });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      let data: unknown = [];
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { success: true, user } });
      if (url.pathname.startsWith('/api/bookings/')) {
        data = url.pathname === '/api/bookings/test-booking' ? booking : [booking];
      }
      if (url.pathname.startsWith('/api/settings')) data = {};
      if (url.pathname === '/api/partner/dashboard-summary' || url.pathname === '/api/admin/dashboard-kpis') data = null;
      if (url.pathname === '/api/partner/onboarding-status') {
        data = {
          partnerId: user.id, partnerName: user.name, partnerEmail: user.email, partnerStatus: user.partnerStatus,
          hotel: null, roomTypesCount: 0, roomUnitsCount: 0, overallProgressPercent: 100,
          completedStepsCount: 1, totalStepsCount: 1, isReadyForSubmission: true, isApproved: true,
          nextActionStep: '', nextActionTitle: '', nextActionUrl: '', reminders: [],
          steps: [{
            key: 'profile', stepNumber: 1, title: 'Business profile', status: 'completed',
            missingDetails: [], actionLabel: 'Review profile', actionUrl: '/partner/profile-settings',
          }],
        };
      }
      if (url.pathname === '/api/admin/revenue-summary') {
        data = { totals: {}, breakdown: { dharamshalas: {}, commercialHotels: {} } };
      }
      if (/^\/api\/admin\/careers\/jobs\/[^/]+\/applications$/.test(url.pathname)) {
        data = {
          job: { title: 'Guest Services', department: 'Operations', location: 'Vrindavan', status: 'open' },
          totalApplications: 0, applications: [], total: 0, page: 1, pageSize: 20,
        };
      }
      return route.fulfill({ json: { success: true, data } });
    }
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return route.abort();
    return route.continue();
  });
}

async function expectNoPageOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => Math.max(
    document.documentElement.scrollWidth, document.body.scrollWidth
  ) - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

async function expectReachable(control: Locator) {
  await control.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(control).toBeInViewport();
  await expect.poll(() => control.evaluate((node) => {
    const bounds = node.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2;
    const y = bounds.top + bounds.height / 2;
    return node.contains(document.elementFromPoint(x, y));
  })).toBe(true);
}

for (const [role, path] of [['guest', '/'], ['user', '/profile'], ['partner', '/partner/bookings'], ['admin', '/admin/bookings']] as const) {
  test(`Android starts as ${role} with the Capacitor storage proxy`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await installFixtures(page, role === 'guest' ? undefined : role, true);
    if (role === 'guest') await page.route('**/api/settings**', route => route.fulfill({ status: 503 }));
    await page.setViewportSize({ width: 320, height: 520 });
    await page.goto(path);
    const customerLayout = role === 'guest' || role === 'user';
    const content = customerLayout ? page.locator('main').first() : page.getByRole('button', { name: 'Toggle navigation' });
    await expect(content).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Opening Vrindavan Sarthi/)).toHaveCount(0);
    if (role !== 'guest') await expect(page.getByText(booking.bookingId, { exact: true }).first()).toBeVisible();
    for (const width of [320, 393, 430]) {
      await page.setViewportSize({ width, height: 520 });
      await expect(content).toBeVisible();
      await expectNoPageOverflow(page);
      if (customerLayout) {
        const logo = page.locator('nav img').first();
        await expect(logo).toBeVisible();
        const bounds = await logo.boundingBox();
        expect(bounds?.width).toBe(40);
        expect(bounds?.height).toBe(40);
      }
    }
    expect(pageErrors).toEqual([]);
  });
}

test('Recent Bookings retains long names, references and status across the width matrix', async ({ page }, testInfo) => {
  test.setTimeout(100_000);
  await installFixtures(page, 'user');
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/profile');
  const statusCard = page.locator('.booking-heading').filter({ hasText: booking.bookingId });
  await expect(statusCard.getByRole('link', { name: booking.itemName })).toBeVisible();
  await expect(statusCard.getByText('Property Confirmation Pending')).toBeVisible();
  for (const width of widths) {
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: width < 600 ? 480 : 900 });
      await expectNoPageOverflow(page);
      const reference = statusCard.getByText(booking.bookingId, { exact: true });
      await expect(reference).toBeVisible();
      expect((await reference.boundingBox())?.width).toBeGreaterThan(90);
      await expectReachable(statusCard.getByRole('button', { name: 'Copy booking reference' }));
    });
  }
  await page.setViewportSize({ width: 320, height: 600 });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await statusCard.getByRole('button', { name: 'Copy booking reference' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(booking.bookingId);
  await statusCard.screenshot({ path: testInfo.outputPath('recent-booking-320.png') });
});

test('authentication remains reachable at all widths and short heights', async ({ page }, testInfo) => {
  test.setTimeout(100_000);
  await installFixtures(page);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Or sign in with password' }).click();
  const password = page.getByLabel('Password', { exact: true });
  const otp = page.getByRole('button', { name: 'Sign in with One-Time Code' });
  const forgot = page.getByRole('link', { name: 'Forgot password?' });
  for (const width of widths) {
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: width < 600 ? 315 : 820 });
      await expectReachable(password);
      await expectReachable(otp);
      await expectReachable(forgot);
      const separated = await forgot.evaluate((node) => {
        const other = [...document.querySelectorAll('button')].find((button) =>
          button.textContent?.includes('Sign in with One-Time Code'));
        if (!other) return false;
        const a = node.getBoundingClientRect();
        const b = other.getBoundingClientRect();
        return a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom;
      });
      expect(separated).toBe(true);
      await expectNoPageOverflow(page);
    });
  }
  await page.setViewportSize({ width: 320, height: 555 });
  await page.screenshot({ path: testInfo.outputPath('login-320.png'), fullPage: true });
  for (const path of ['/register', '/register?role=partner', '/forgot-password', '/reset-password', '/admin/login']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expectNoPageOverflow(page);
    await expectReachable(page.locator('form button[type=submit]').first());
  }
});

for (const role of ['partner', 'admin'] as const) {
  test(`${role} booking cards and navigation work on a short screen`, async ({ page }, testInfo) => {
    await installFixtures(page, role);
    await page.setViewportSize({ width: 320, height: 320 });
    await page.goto(`/${role}/bookings`);
    await expect(page.getByText(booking.bookingId, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(booking.itemName, { exact: true }).first()).toBeVisible();
    const toggle = page.getByRole('button', { name: 'Toggle navigation' });
    await toggle.click();
    const sidebar = page.locator(`#${role}-navigation`);
    await expect(sidebar.getByRole('link', { name: /^Bookings/ })).toHaveAttribute('aria-current', 'page');
    await expectReachable(sidebar.getByRole('button', { name: 'Sign Out' }));
    await page.screenshot({ path: testInfo.outputPath(`${role}-navigation-320.png`) });
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    for (const width of [320, 393, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 625 });
      await expectNoPageOverflow(page);
    }
  });
}

test('customers cannot open either staff panel through its URL', async ({ page }) => {
  await installFixtures(page, 'user');
  for (const route of ['/admin/bookings', '/partner/bookings']) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('button', { name: 'Toggle navigation' })).toHaveCount(0);
  }
});

test('customer OTP and partner password still submit through their original routes', async ({ page }) => {
  await installFixtures(page);
  const user = { id: 'fixture', email: 'layout@example.test', name: 'Fixture Account' };
  await page.route('**/api/auth/send-otp', (route) => route.fulfill({ json: { success: true } }));
  await page.route('**/api/auth/verify-otp', (route) => route.fulfill({
    json: { success: true, token: 'fixture-otp', user: { ...user, role: 'user' } },
  }));
  await page.route('**/api/auth/login', (route) => route.fulfill({
    json: { success: true, token: 'fixture-password', user: { ...user, role: 'partner', partnerStatus: 'approved' } },
  }));
  await page.route('**/api/auth/me', (route) => route.fulfill({
    json: { success: true, user: { ...user, role: 'partner', partnerStatus: 'approved' } },
  }));
  await page.setViewportSize({ width: 320, height: 430 });
  await page.goto('/login');
  await page.getByLabel('Email Address').fill(user.email);
  await page.getByRole('button', { name: 'Send Login Code' }).click();
  await page.getByLabel('6-Digit Verification Code').fill('123456');
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/$/);
  await page.evaluate(() => localStorage.removeItem('vvs-auth'));
  await page.goto('/login?staff=1&role=partner');
  await page.getByLabel('Email', { exact: true }).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('fixture-password');
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/partner$/);
});

test('staff dashboard routes fit a 320px viewport with isolated empty data', async ({ browser }) => {
  test.setTimeout(180_000);
  const routes = {
    partner: ['', '/hotels', '/cabs', '/inventory', '/rates', '/availability', '/scan', '/payments', '/bank-details', '/terms', '/profile-settings', '/communications'],
    admin: ['', '/hotels', '/inventory', '/availability', '/cabs', '/cab-fares', '/tours', '/partners', '/partner-requests', '/notifications', '/scan', '/payments', '/partner-payouts', '/bank-verification', '/operations', '/channel-manager', '/products', '/orders', '/users', '/careers', '/careers/test-job/applications', '/account-deletion-requests', '/cancellations', '/policies', '/revenue', '/support', '/reports', '/audit-logs', '/roles', '/settings'],
  };
  for (const role of ['partner', 'admin'] as const) {
    const page = await browser.newPage({ viewport: { width: 320, height: 550 } });
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await installFixtures(page, role);
    for (const suffix of routes[role]) {
      const path = `/${role}${suffix}`;
      await test.step(path, async () => {
        await page.goto(new URL(path, process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8080').href);
        await expect.soft(page.getByRole('button', { name: 'Toggle navigation' }), path).toBeVisible({ timeout: 20_000 });
        await expectNoPageOverflow(page);
        expect.soft(pageErrors.splice(0), `Uncaught errors in ${path}`).toEqual([]);
      });
    }
    await page.close();
  }
});

test('customer browsing and booking routes fit a narrow viewport', async ({ page }) => {
  test.setTimeout(120_000);
  await installFixtures(page, 'user');
  await page.setViewportSize({ width: 320, height: 480 });
  for (const path of ['/', '/hotels', '/cabs', '/tours', '/contact', '/careers', '/terms', '/privacy',
    '/delete-account', '/verify-booking', '/bookings', '/bookings/test-booking', '/bookings/test-booking/confirmed']) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect.soft(page.locator('main').first(), path).toBeVisible();
      await expectNoPageOverflow(page);
    });
  }
});
