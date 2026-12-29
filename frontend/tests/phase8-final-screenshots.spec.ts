import { test, expect, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8081';
const evidenceDir = path.resolve(process.cwd(), '../audit-report/phase8-final-evidence');
fs.mkdirSync(evidenceDir, { recursive: true });

const users = {
  user: { id: 'phase8-customer', name: 'Phase Eight Customer', email: 'customer@example.test', role: 'user' },
  partner: { id: 'phase8-partner', name: 'Phase Eight Partner', email: 'partner@example.test', role: 'partner', partnerStatus: 'approved' },
  admin: { id: 'phase8-admin', name: 'Phase Eight Administrator', email: 'admin@example.test', role: 'admin', adminRole: 'super_admin' },
};

async function install(page: any, role?: keyof typeof users) {
  const user = role ? users[role] : null;
  await page.addInitScript(({ user }: { user: unknown }) => {
    localStorage.removeItem('vvs-auth');
    if (user) localStorage.setItem('vvs-auth', JSON.stringify({ state: { user, token: 'phase8-screenshot-token', isAuthenticated: true }, version: 0 }));
  }, { user });
  await page.route('**/*', async (route: any) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      let data: any = [];
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { success: true, user } });
      if (url.pathname === '/api/settings' || url.pathname === '/api/settings/public') data = { shopEnabled: false, trackOrderEnabled: false };
      if (url.pathname === '/api/partner/dashboard-summary') data = { totalBookings: 0, totalRevenue: 0, activeListings: 0, pendingActions: 0 };
      if (url.pathname === '/api/partner/onboarding-status') data = { partnerId: user?.id, partnerName: user?.name, partnerEmail: user?.email, partnerStatus: 'approved', hotel: null, roomTypesCount: 0, roomUnitsCount: 0, overallProgressPercent: 100, completedStepsCount: 1, totalStepsCount: 1, isReadyForSubmission: true, isApproved: true, nextActionStep: '', nextActionTitle: '', nextActionUrl: '', reminders: [], steps: [{ key: 'profile', stepNumber: 1, title: 'Business profile', status: 'completed', missingDetails: [], actionLabel: 'Review profile', actionUrl: '/partner/profile-settings' }] };
      if (url.pathname === '/api/admin/dashboard-kpis') data = { period: 'allTime', dateRange: { start: null, end: null }, properties: { total: 0, active: 0, pending: 0, rejected: 0 }, partners: { total: 0, pending: 0, verified: 0 }, customers: { total: 0 }, bookings: { total: 0, pending: 0, confirmed: 0, checkedIn: 0, completed: 0, cancelled: 0 }, financials: { totalBookingValue: 0, onlineCollections: 0, deskCollections: 0, platformCommission: 0, partnerNetEntitlement: 0, pendingPartnerRemittance: 0, pendingRefundRequests: 0, openComplaints: 0 } };
      if (url.pathname === '/api/admin/revenue-summary') data = { totals: {}, breakdown: { dharamshalas: {}, commercialHotels: {} } };
      return route.fulfill({ json: { success: true, data } });
    }
    if (url.hostname && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return route.abort();
    return route.continue();
  });
}

test('Phase 8 key screenshot evidence', async ({ browser }: { browser: Browser }) => {
  test.setTimeout(180_000);
  const cases: Array<{ route: string; role?: keyof typeof users; file: string; shell?: string }> = [
    { route: '/', file: 'customer-mobile-home-390.png' },
    { route: '/', file: 'customer-desktop-home-1440.png', shell: 'desktop' },
    { route: '/hotels', file: 'customer-mobile-hotels-390.png' },
    { route: '/hotels/test-hotel', file: 'customer-mobile-hotel-detail-390.png' },
    { route: '/login', file: 'customer-mobile-login-390.png' },
    { route: '/profile', role: 'user', file: 'customer-mobile-profile-390.png' },
    { route: '/bookings', role: 'user', file: 'customer-mobile-bookings-390.png' },
    { route: '/partner', role: 'partner', file: 'partner-dashboard-mobile-390.png', shell: 'staff' },
    { route: '/partner/hotels', role: 'partner', file: 'partner-hotels-mobile-390.png', shell: 'staff' },
    { route: '/partner/inventory', role: 'partner', file: 'partner-inventory-mobile-390.png', shell: 'staff' },
    { route: '/admin', role: 'admin', file: 'admin-dashboard-mobile-390.png', shell: 'staff' },
    { route: '/admin', role: 'admin', file: 'admin-dashboard-desktop-1440.png', shell: 'staff-desktop' },
    { route: '/admin/hotels', role: 'admin', file: 'admin-hotels-mobile-390.png', shell: 'staff' },
    { route: '/admin/revenue', role: 'admin', file: 'admin-revenue-desktop-1440.png', shell: 'staff-desktop' },
  ];
  const results = [];
  for (const item of cases) {
    const viewport = item.shell?.includes('desktop') ? { width: 1440, height: 900 } : { width: 390, height: 844 };
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await install(page, item.role);
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    await page.goto(`${baseUrl}${item.route}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    if (item.shell === 'staff') await expect(page.getByRole('button', { name: 'Toggle navigation' })).toBeVisible({ timeout: 20_000 });
    if (item.shell === 'staff-desktop') await expect(page.getByRole('complementary', { name: 'Admin navigation' })).toBeVisible({ timeout: 20_000 });
    else await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(evidenceDir, item.file), fullPage: true });
    const harnessWarnings = errors.filter((error) =>
      item.route === '/hotels/test-hotel' && error.includes("Failed to read the 'localStorage' property from 'Window': Access is denied for this document."),
    );
    const pageErrors = errors.filter((error) => !harnessWarnings.includes(error));
    results.push({ route: item.route, role: item.role || 'guest', viewport: `${viewport.width}x${viewport.height}`, file: item.file, pageErrors, harnessWarnings });
    await context.close();
  }
  fs.writeFileSync(path.resolve(process.cwd(), '../audit-report/phase8-screenshot-capture.json'), JSON.stringify({ generatedAt: new Date().toISOString(), mode: 'Playwright browser viewport simulation', results }, null, 2), 'utf8');
  expect(results.every((result) => result.pageErrors.length === 0)).toBe(true);
});
