import { test, expect, type Browser } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

test('Phase 8 browser laboratory performance sample', async ({ browser }: { browser: Browser }) => {
  test.setTimeout(120_000);
  const routes = ['/', '/hotels', '/login'];
  const samples = [];
  for (const route of routes) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const startedAt = Date.now();
    await page.goto(`${process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8081'}${route}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.waitForTimeout(500);
    const metrics = await page.evaluate(() => {
      const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const lcp = performance.getEntriesByType('largest-contentful-paint').at(-1) as PerformanceEntry | undefined;
      const layoutShifts = performance.getEntriesByType('layout-shift') as Array<PerformanceEntry & { value?: number; hadRecentInput?: boolean }>;
      const cls = layoutShifts.filter((entry) => !entry.hadRecentInput).reduce((total, entry) => total + Number(entry.value || 0), 0);
      return {
        domContentLoadedMs: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null,
        loadEventMs: navigation ? Math.round(navigation.loadEventEnd) : null,
        responseEndMs: navigation ? Math.round(navigation.responseEnd) : null,
        lcpMs: lcp ? Math.round((lcp as PerformanceEntry & { startTime: number }).startTime) : null,
        cls: Number(cls.toFixed(4)),
        resourceCount: performance.getEntriesByType('resource').length,
      };
    });
    samples.push({ route, wallClockMs: Date.now() - startedAt, ...metrics });
    await context.close();
  }
  const output = { generatedAt: new Date().toISOString(), environment: { browser: 'Playwright Chromium headless', baseUrl: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8081', cache: 'new browser context per route; normal local Vite dev server', network: 'local Vite development server; third-party resources not treated as field data' }, samples, notes: ['Laboratory browser timings only; not real-user Core Web Vitals.', 'TBT and INP were not measured by this sample.', 'Android WebView and physical-device performance were not measured.'] };
  fs.writeFileSync(path.resolve(process.cwd(), '../audit-report/phase8-performance-lab.json'), JSON.stringify(output, null, 2), 'utf8');
  expect(samples).toHaveLength(routes.length);
});
