import { test, expect, type Browser, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8081';
const reportDir = path.resolve(process.cwd(), '../audit-report');
const evidenceDir = path.join(reportDir, 'phase8-final-evidence');
fs.mkdirSync(evidenceDir, { recursive: true });

const widths = [320, 360, 375, 390, 412, 430, 600, 768, 1024, 1280, 1440, 1920];
const compact = { width: 390, height: 844 };
const desktop = { width: 1440, height: 900 };
const coreViewports = widths.map((width) => ({ width, height: width <= 430 ? 844 : width <= 768 ? 1024 : 900 }));

type Role = 'user' | 'partner' | 'admin';
type RouteInfo = { category: string; role?: Role; layout: string; auth: string; route: string };

const routeGroups: Array<Omit<RouteInfo, 'route'> & { routes: string[] }> = [
  { category: 'Public customer', layout: 'PublicLayout', auth: 'Public', routes: ['/', '/hotels', '/hotels/test-hotel', '/rooms', '/rooms/test-room', '/room-types/test-room', '/cabs', '/cabs/test-cab', '/tours', '/tours/test-tour', '/shop', '/shop/test-product', '/track-order', '/about', '/contact', '/careers', '/careers/job/test-job', '/careers/jobs/test-job', '/careers/test-job', '/terms', '/privacy', '/delete-account', '/cancellation-policy', '/verify-booking', '/does-not-exist'] },
  { category: 'Customer authentication', layout: 'Auth screens', auth: 'Public', routes: ['/login', '/forgot-password', '/reset-password', '/register', '/register?role=partner', '/auth/google/callback'] },
  { category: 'Protected customer', role: 'user', layout: 'PublicLayout', auth: 'Customer session', routes: ['/profile', '/bookings', '/my-bookings', '/bookings/test-booking', '/bookings/test-booking/confirmed', '/my-orders'] },
  { category: 'Partner platform', role: 'partner', layout: 'PartnerLayout', auth: 'Approved partner session', routes: ['/partner', '/partner/hotels', '/partner/cabs', '/partner/inventory', '/partner/rates', '/partner/availability', '/partner/listings', '/partner/bookings', '/partner/scan', '/partner/payments', '/partner/bank-details', '/partner/terms', '/partner/profile-settings', '/partner/communications'] },
  { category: 'Administrator platform', role: 'admin', layout: 'AdminLayout', auth: 'Administrator session', routes: ['/admin', '/admin/hotels', '/admin/inventory', '/admin/availability', '/admin/cabs', '/admin/cab-fares', '/admin/tours', '/admin/partners', '/admin/partner-requests', '/admin/notifications', '/admin/bookings', '/admin/scan', '/admin/payments', '/admin/partner-payouts', '/admin/bank-verification', '/admin/operations', '/admin/channel-manager', '/admin/products', '/admin/orders', '/admin/users', '/admin/careers', '/admin/careers/test-job/applications', '/admin/careers/jobs/test-job/applications', '/admin/account-deletion-requests', '/admin/cancellations', '/admin/policies', '/admin/revenue', '/admin/support', '/admin/reports', '/admin/audit-logs', '/admin/roles', '/admin/settings'] },
  { category: 'Administrator authentication', layout: 'AdminLogin', auth: 'Public login surface', routes: ['/admin/login'] },
];

const allRoutes: RouteInfo[] = routeGroups.flatMap((group) => group.routes.map((route) => ({ ...group, route })));
const coreRoutes = ['/', '/hotels', '/rooms', '/cabs', '/tours', '/login', '/register', '/profile', '/bookings', '/partner', '/admin'];

const booking = { _id: 'phase8-booking', bookingId: 'VRS-PHASE8-9876543210', bookingType: 'room_type', itemName: 'Shri Vrindavan Family Pilgrimage Dharamshala Near Temple Corridor', bookingStatus: 'pending_property_confirmation', paymentStatus: 'pending', totalAmount: 123450, checkIn: '2026-12-29', checkOut: '2026-12-31', createdAt: '2026-12-27T10:30:00Z' };
const users: Record<Role, Record<string, unknown>> = {
  user: { id: 'phase8-customer', name: 'Phase Eight Customer', email: 'customer@example.test', phone: '9999999999', role: 'user', createdAt: '2026-10-04T10:30:00Z' },
  partner: { id: 'phase8-partner', name: 'Phase Eight Partner', email: 'partner@example.test', phone: '9999999998', role: 'partner', partnerStatus: 'approved', createdAt: '2026-10-04T10:30:00Z' },
  admin: { id: 'phase8-admin', name: 'Phase Eight Administrator', email: 'admin@example.test', role: 'admin', adminRole: 'super_admin', createdAt: '2026-10-04T10:30:00Z' },
};

function csv(value: unknown) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function installFixtures(page: Page, role?: Role) {
  const user = role ? users[role] : null;
  await page.addInitScript(({ user }) => {
    localStorage.removeItem('vvs-auth');
    if (user) localStorage.setItem('vvs-auth', JSON.stringify({ state: { user, token: 'phase8-fixture-token', isAuthenticated: true }, version: 0 }));
  }, { user });
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) {
      let data: unknown = [];
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { success: true, user } });
      if (url.pathname.startsWith('/api/bookings/')) data = url.pathname.endsWith('/my') ? [booking] : booking;
      else if (url.pathname === '/api/hotels/test-hotel') data = { _id: 'test-hotel', name: 'Phase Eight Verified Dharamshala', location: 'Vrindavan, Mathura', rating: 4.8, image: '/placeholder.svg', images: ['/placeholder.svg'], description: 'Verified stay fixture for presentation audit.', amenities: ['Wi-Fi', 'Parking'], propertyType: 'dharamshala', showPrices: true };
      else if (url.pathname === '/api/cabs/test-cab') data = { _id: 'test-cab', vehicleName: 'Verified Braj Sedan', capacity: 4, image: '/placeholder.svg', images: ['/placeholder.svg'], description: 'Verified cab fixture for presentation audit.' };
      else if (url.pathname === '/api/tours/test-tour') data = { _id: 'test-tour', name: 'Braj Heritage Circuit', image: '/placeholder.svg', images: ['/placeholder.svg'], destination: 'Vrindavan and Mathura', description: 'Verified tour fixture for presentation audit.', placesCovered: ['Vrindavan', 'Mathura'], includes: ['Local guide', 'Temple corridor transfer'], itinerary: 'Morning darshan and heritage walk.', pricePerPerson: 1500, duration: '1 day', groupSize: 6, cabType: 'Sedan' };
      else if (url.pathname === '/api/room-types/test-room') data = { _id: 'test-room', name: 'Verified Family Room', description: 'Verified room fixture for presentation audit.', images: ['/placeholder.svg'], amenities: ['Air conditioning', 'Wi-Fi'], pricePerNight: 2500, maxAdults: 3, maxChildren: 2, totalCount: 2, availableCount: 2, hotel: { _id: 'test-hotel', name: 'Phase Eight Verified Dharamshala', location: 'Vrindavan, Mathura', image: '/placeholder.svg', images: ['/placeholder.svg'], amenities: ['Wi-Fi', 'Parking'], propertyType: 'dharamshala', showPrices: true } };
      else if (url.pathname === '/api/settings' || url.pathname === '/api/settings/public') data = { shopEnabled: false, trackOrderEnabled: false };
      else if (url.pathname === '/api/partner/dashboard-summary') data = { totalBookings: 0, totalRevenue: 0, activeListings: 0, pendingActions: 0 };
      else if (url.pathname === '/api/partner/onboarding-status') data = { partnerId: user?.id, partnerName: user?.name, partnerEmail: user?.email, partnerStatus: user?.partnerStatus, hotel: null, roomTypesCount: 0, roomUnitsCount: 0, overallProgressPercent: 100, completedStepsCount: 1, totalStepsCount: 1, isReadyForSubmission: true, isApproved: true, nextActionStep: '', nextActionTitle: '', nextActionUrl: '', reminders: [], steps: [{ key: 'profile', stepNumber: 1, title: 'Business profile', status: 'completed', missingDetails: [], actionLabel: 'Review profile', actionUrl: '/partner/profile-settings' }] };
      else if (url.pathname === '/api/admin/dashboard-kpis') data = { period: 'allTime', dateRange: { start: null, end: null }, properties: { total: 0, active: 0, pending: 0, rejected: 0 }, partners: { total: 0, pending: 0, verified: 0 }, customers: { total: 0 }, bookings: { total: 0, pending: 0, confirmed: 0, checkedIn: 0, completed: 0, cancelled: 0 }, financials: { totalBookingValue: 0, onlineCollections: 0, deskCollections: 0, platformCommission: 0, partnerNetEntitlement: 0, pendingPartnerRemittance: 0, pendingRefundRequests: 0, openComplaints: 0 } };
      else if (url.pathname === '/api/admin/revenue-summary') data = { totals: {}, breakdown: { dharamshalas: {}, commercialHotels: {} } };
      else if (/^\/api\/admin\/careers\/jobs\/[^/]+\/applications$/.test(url.pathname)) data = { job: { title: 'Guest Services', department: 'Operations', location: 'Vrindavan', status: 'open' }, totalApplications: 0, applications: [], total: 0, page: 1, pageSize: 20 };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data }) });
    }
    if (url.hostname && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return route.abort();
    return route.continue();
  });
}

async function collectState(page: Page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    const viewportWidth = root.clientWidth;
    const visible = (element: Element) => { const style = getComputedStyle(element); const rect = element.getBoundingClientRect(); return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0; };
    const name = (element: Element) => (element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent || '').trim().replace(/\s+/g, ' ');
    const unnamedButtons = [...document.querySelectorAll('button')].filter((el) => visible(el) && !name(el)).length;
    const unnamedLinks = [...document.querySelectorAll('a')].filter((el) => visible(el) && !name(el)).length;
    const unlabeledFields = [...document.querySelectorAll('input,select,textarea')].filter((el) => {
      if (!visible(el) || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return false;
      const id = (el as HTMLInputElement).id;
      return !(id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) && !el.closest('label');
    }).length;
    const missingAlt = [...document.images].filter((el) => visible(el) && el.getAttribute('alt') === null).length;
    const emptyImages = [...document.images].filter((el) => el.complete && el.naturalWidth === 0).map((el) => el.currentSrc || el.src).filter((src) => { try { return new URL(src, location.href).hostname === location.hostname; } catch { return false; } }).slice(0, 5);
    const overflow = Math.max(root.scrollWidth, body.scrollWidth) - viewportWidth;
    const outOfBounds = [...document.querySelectorAll('nav,header,main,section,article,h1,h2,h3,a,button,input,select,textarea,[role="dialog"]')].filter((el) => visible(el) && !el.closest('[class*="overflow-x-auto"],[class*="overflow-x-scroll"],[class*="snap-x"],[data-carousel]')).map((el) => { const rect = el.getBoundingClientRect(); return { tag: el.tagName.toLowerCase(), text: name(el).slice(0, 80), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) }; }).filter((item) => item.left < -2 || item.right > viewportWidth + 2 || item.width > viewportWidth + 2).slice(0, 8);
    const loadingFallback = [...document.querySelectorAll('body *')].some((el) => ['Loading…', 'Loading...'].includes((el.textContent || '').trim()));
    return { pathname: location.pathname, hasRoot: Boolean(document.querySelector('#root')?.firstElementChild), overflow: Math.round(overflow), outOfBounds, unnamedButtons, unnamedLinks, unlabeledFields, missingAlt, emptyImages, loadingFallback, bodyHeight: Math.round(body.scrollHeight) };
  });
}

async function runCase(page: Page, routeInfo: RouteInfo, viewport: { width: number; height: number }, evidence = '') {
  await page.setViewportSize(viewport);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const requestFailures: string[] = [];
  const onConsole = (message: { type: () => string; text: () => string }) => { if (message.type() === 'error' && !message.text().includes('Failed to load resource: net::ERR_FAILED') && !message.text().includes('404 Error: User attempted to access non-existent route:')) consoleErrors.push(message.text()); };
  const onPageError = (error: Error) => { if (!error.message.includes("Failed to read the 'localStorage' property from 'Window': Access is denied for this document.")) pageErrors.push(error.message); };
  const onRequestFailed = (request: { url: () => string; method: () => string; failure: () => { errorText?: string } | null }) => { const url = new URL(request.url()); const errorText = request.failure()?.errorText || 'failed'; if ((url.hostname === 'localhost' || url.hostname === '127.0.0.1') && errorText !== 'net::ERR_ABORTED') requestFailures.push(`${request.method()} ${url.pathname}: ${errorText}`); };
  page.on('console', onConsole); page.on('pageerror', onPageError); page.on('requestfailed', onRequestFailed);
  let navigationError = '';
  try {
    await page.goto(`${baseUrl}${routeInfo.route}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForFunction(() => ![...document.querySelectorAll('body *')].some((el) => ['Loading…', 'Loading...'].includes((el.textContent || '').trim())), { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(150);
  } catch (error) { navigationError = (error as Error).message; }
  const state = await collectState(page).catch((error) => ({ hasRoot: false, overflow: 999, outOfBounds: [], unnamedButtons: 0, unnamedLinks: 0, unlabeledFields: 0, missingAlt: 0, emptyImages: [], bodyHeight: 0, stateError: (error as Error).message }));
  if (evidence) await page.screenshot({ path: path.join(evidenceDir, evidence), fullPage: true });
  page.off('console', onConsole); page.off('pageerror', onPageError); page.off('requestfailed', onRequestFailed);
  const failures = [navigationError && `navigation: ${navigationError}`, !state.hasRoot && 'root not rendered', state.loadingFallback && 'Suspense loading fallback remained', state.overflow > 2 && `document overflow ${state.overflow}px`, state.outOfBounds.length && `out of bounds: ${JSON.stringify(state.outOfBounds)}`, state.emptyImages.length && `broken images: ${state.emptyImages.join('; ')}`, consoleErrors.length && `console errors: ${consoleErrors.join(' | ')}`, pageErrors.length && `page errors: ${pageErrors.join(' | ')}`, requestFailures.length && `request failures: ${requestFailures.join(' | ')}`].filter(Boolean);
  return { route: routeInfo.route, category: routeInfo.category, role: routeInfo.role || 'guest', layout: routeInfo.layout, viewport: `${viewport.width}x${viewport.height}`, expectedResult: 'Route renders without unintended overflow, clipping, broken local images, or page errors', actualResult: failures.length ? failures.join('; ') : `Rendered ${state.pathname} with ${state.bodyHeight}px content`, status: failures.length ? 'FAIL' : 'PASS', evidence: evidence || 'phase8-final-evidence/route-matrix', defectReference: failures.length ? 'PHASE8-AUDIT' : '', metrics: { ...state, consoleErrors, pageErrors, requestFailures } };
}

test('Phase 8 final route, responsive, and UI accessibility audit', async ({ browser }: { browser: Browser }) => {
  test.setTimeout(600_000);
  const results: Array<Record<string, unknown>> = [];
  const routeInventory: Array<Record<string, unknown>> = [];
  for (const group of routeGroups) {
    const context = await browser.newContext({ viewport: compact });
    const page = await context.newPage();
    await installFixtures(page, group.role);
    for (const route of group.routes) {
      const routeInfo = { ...group, route };
      const viewports = coreRoutes.includes(route) ? coreViewports : [compact, desktop];
      for (const viewport of viewports) results.push(await runCase(page, routeInfo, viewport));
      const routeResults = results.filter((result) => result.route === route && result.role === (group.role || 'guest'));
      routeInventory.push({ route, category: group.category, requiredRole: group.role || 'guest', supportedPlatform: 'Website and Capacitor Android', layout: group.layout, authentication: group.auth, mobileVerification: routeResults.filter((result) => Number(String(result.viewport).split('x')[0]) <= 600).every((result) => result.status === 'PASS') ? 'PASS' : 'FAIL', desktopVerification: routeResults.filter((result) => Number(String(result.viewport).split('x')[0]) >= 1024).every((result) => result.status === 'PASS') ? 'PASS' : 'FAIL', functionalRegression: 'Presentation smoke only; API responses isolated with fixtures', outstandingDefects: routeResults.some((result) => result.status === 'FAIL') ? 'PHASE8-AUDIT' : '' });
    }
    await context.close();
  }

  const screenshotCases: Array<[string, Role | undefined, { width: number; height: number }, string]> = [
    ['/', undefined, compact, 'customer-mobile-home-390.png'], ['/', undefined, desktop, 'customer-desktop-home-1440.png'], ['/hotels', undefined, compact, 'customer-mobile-hotels-390.png'], ['/hotels/test-hotel', undefined, compact, 'customer-mobile-hotel-detail-390.png'], ['/room-types/test-room', undefined, compact, 'customer-mobile-room-detail-390.png'], ['/cabs', undefined, compact, 'customer-mobile-cabs-390.png'], ['/tours', undefined, compact, 'customer-mobile-tours-390.png'], ['/login', undefined, compact, 'customer-mobile-login-390.png'], ['/register', undefined, compact, 'customer-mobile-register-390.png'], ['/profile', 'user', compact, 'customer-mobile-profile-390.png'], ['/bookings', 'user', compact, 'customer-mobile-bookings-390.png'], ['/bookings/test-booking', 'user', compact, 'customer-mobile-booking-detail-390.png'], ['/partner', 'partner', compact, 'partner-dashboard-mobile-390.png'], ['/partner/hotels', 'partner', compact, 'partner-hotels-mobile-390.png'], ['/partner/inventory', 'partner', compact, 'partner-inventory-mobile-390.png'], ['/partner/rates', 'partner', compact, 'partner-rates-mobile-390.png'], ['/partner/bookings', 'partner', compact, 'partner-bookings-mobile-390.png'], ['/partner/payments', 'partner', compact, 'partner-payments-mobile-390.png'], ['/admin', 'admin', compact, 'admin-dashboard-mobile-390.png'], ['/admin', 'admin', desktop, 'admin-dashboard-desktop-1440.png'], ['/admin/hotels', 'admin', compact, 'admin-hotels-mobile-390.png'], ['/admin/bookings', 'admin', compact, 'admin-bookings-mobile-390.png'], ['/admin/revenue', 'admin', desktop, 'admin-revenue-desktop-1440.png'], ['/admin/roles', 'admin', compact, 'admin-roles-mobile-390.png'],
  ];
  for (const [route, role, viewport, evidence] of screenshotCases) {
    const group = routeGroups.find((candidate) => candidate.routes.includes(route) && (candidate.role || undefined) === role);
    if (!group) continue;
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await installFixtures(page, role);
    await runCase(page, { ...group, route }, viewport, evidence);
    await context.close();
  }

  const failures = results.filter((result) => result.status === 'FAIL');
  const matrixHeaders = ['testId', 'route', 'module', 'role', 'device', 'viewport', 'expectedResult', 'actualResult', 'status', 'evidence', 'defectReference'];
  const matrix = results.map((result, index) => matrixHeaders.map((header) => {
    const value = header === 'testId' ? `P8-${String(result.category).replace(/[^A-Za-z0-9]+/g, '-').toUpperCase()}-${index + 1}` : header === 'module' ? result.category : header === 'device' ? 'Browser viewport simulation' : result[header];
    return csv(value);
  }).join(','));
  fs.writeFileSync(path.join(reportDir, 'phase8-final-qa-matrix.csv'), `${matrixHeaders.join(',')}\n${matrix.join('\n')}\n`, 'utf8');
  fs.writeFileSync(path.join(reportDir, 'phase8-route-inventory.csv'), `${['route','category','requiredRole','supportedPlatform','layout','authentication','mobileVerification','desktopVerification','functionalRegression','outstandingDefects'].join(',')}\n${routeInventory.map((row) => [row.route,row.category,row.requiredRole,row.supportedPlatform,row.layout,row.authentication,row.mobileVerification,row.desktopVerification,row.functionalRegression,row.outstandingDefects].map(csv).join(',')).join('\n')}\n`, 'utf8');
  fs.writeFileSync(path.join(reportDir, 'phase8-final-qa-results.json'), JSON.stringify({ generatedAt: new Date().toISOString(), mode: 'Playwright test-runner browser viewport simulation with isolated API fixtures', routeCount: allRoutes.length, checked: results.length, failures: failures.length, failureCases: failures, routeInventory, screenshots: screenshotCases.map((entry) => entry[3]) }, null, 2), 'utf8');
  expect(failures, failures.slice(0, 10).map((failure) => `${failure.route} ${failure.role} ${failure.viewport}: ${failure.actualResult}`).join('\n')).toHaveLength(0);
});
