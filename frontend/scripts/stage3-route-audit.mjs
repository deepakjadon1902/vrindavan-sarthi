import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const baseUrl = process.env.CHECK_BASE_URL || 'http://127.0.0.1:8081';
const inventoryPath = path.resolve(process.cwd(), '..', 'audit-report', 'phase8-route-inventory.csv');
const outputPath = path.resolve(process.cwd(), '..', 'audit-report', 'stage3-route-audit.json');
const routeRows = fs.readFileSync(inventoryPath, 'utf8')
  .split(/\r?\n/)
  .slice(1)
  .filter(Boolean)
  .map((line) => {
    const parts = line.split(',');
    return { route: parts[0], requiredRole: parts[2] || 'guest' };
  });

const roleProfiles = {
  guest: null,
  user: { id: 'stage3-user', name: 'Stage 3 Customer', email: 'stage3-user@example.test', role: 'user' },
  partner: { id: 'stage3-partner', name: 'Stage 3 Partner', email: 'stage3-partner@example.test', role: 'partner', partnerStatus: 'approved' },
  admin: { id: 'stage3-admin', name: 'Stage 3 Administrator', email: 'stage3-admin@example.test', role: 'admin' },
};

const setSession = async (page, role) => {
  await page.addInitScript(({ profile }) => {
    if (!profile) return;
    window.localStorage.setItem('vvs-auth', JSON.stringify({
      state: { token: `stage3-${profile.role}-token`, isAuthenticated: true, user: profile },
      version: 0,
    }));
  }, { profile: roleProfiles[role] || null });
};

const mockApi = async (route) => {
  const request = route.request();
  if (request.method() === 'GET') {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: [] }) });
    return;
  }
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, data: {} }) });
};

const browser = await chromium.launch({ headless: true });
const results = [];
const groups = new Map();
for (const row of routeRows) {
  const role = roleProfiles[row.requiredRole] ? row.requiredRole : 'guest';
  if (!groups.has(role)) groups.set(role, []);
  groups.get(role).push(row);
}

for (const [role, rows] of groups) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await setSession(page, role);
  await context.route('**/api/**', mockApi);
  for (const row of rows) {
    const consoleErrors = [];
    const pageErrors = [];
    const onConsole = (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); };
    const onPageError = (error) => pageErrors.push(String(error));
    page.on('console', onConsole);
    page.on('pageerror', onPageError);
    let status = 'passed';
    let finalUrl = '';
    let bodyText = '';
    try {
      const response = await page.goto(`${baseUrl}${row.route}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => {
        const text = (document.body?.innerText || '').trim();
        return text.length > 30 && !/^Loading…?$/i.test(text);
      }, { timeout: 8000 });
      finalUrl = page.url();
      bodyText = (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim().slice(0, 220);
      if (!response || response.status() >= 500) status = 'failed';
      if (pageErrors.length) status = 'failed';
    } catch (error) {
      status = 'failed';
      finalUrl = page.url();
      bodyText = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 220);
      pageErrors.push(String(error));
    } finally {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
    }
    results.push({ route: row.route, requiredRole: role, viewport: '390x844', status, finalUrl, bodyText, consoleErrors, pageErrors });
  }
  await context.close();
}

await browser.close();
const summary = {
  generatedAt: new Date().toISOString(),
  baseUrl,
  routeCount: results.length,
  passed: results.filter((item) => item.status === 'passed').length,
  failed: results.filter((item) => item.status === 'failed').length,
  results,
};
fs.writeFileSync(outputPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
console.log(JSON.stringify({ outputPath, routeCount: summary.routeCount, passed: summary.passed, failed: summary.failed }, null, 2));
if (summary.failed) process.exitCode = 1;
