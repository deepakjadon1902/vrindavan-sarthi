import { test, expect } from '@playwright/test';

const room = {
  _id: 'phase8-room-order',
  name: 'AC Double Bed Room',
  description: 'A comfortable room for pilgrims.',
  images: ['/photos/hotel-1.jpg'],
  amenities: ['Wi-Fi', 'Attached bathroom'],
  pricePerNight: 1800,
  maxAdults: 2,
  maxChildren: 1,
  totalCount: 5,
  availableCount: 5,
  hotel: {
    _id: 'phase8-hotel-order',
    name: 'Swaminarayan Stay',
    propertyType: 'hotel',
    location: 'Vrindavan',
    showPrices: true,
    taxEnabled: false,
    checkInTime: '12:00',
    checkOutTime: '11:00',
  },
};

async function installRoomFixture(page: import('@playwright/test').Page) {
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/room-types/phase8-room-order')) return route.fulfill({ json: { success: true, data: room } });
    if (pathname.endsWith('/room-availability')) return route.fulfill({ json: { success: true, data: { roomAvailability: [] } } });
    if (pathname.endsWith('/calendar')) return route.fulfill({ json: { success: true, data: { calendar: [] } } });
    if (pathname.endsWith('/settings')) return route.fulfill({ json: { success: true, data: { hotelTaxPercent: 12 } } });
    return route.fulfill({ json: { success: true, data: [] } });
  });
}

test('room detail places booking immediately after gallery on mobile and keeps desktop booking beside it', async ({ page }) => {
  await installRoomFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:8081'}/room-types/phase8-room-order`, { waitUntil: 'domcontentloaded' });

  await expect(page.getByTestId('room-gallery')).toBeVisible();
  await expect(page.locator('#booking-form-section')).toBeVisible();
  await expect(page.getByTestId('room-information')).toBeVisible();
  const mobileTops = await Promise.all([
    page.getByTestId('room-gallery').evaluate((element) => Math.round(element.getBoundingClientRect().top)),
    page.locator('#booking-form-section').evaluate((element) => Math.round(element.getBoundingClientRect().top)),
    page.getByTestId('room-information').evaluate((element) => Math.round(element.getBoundingClientRect().top)),
  ]);
  expect(mobileTops[0]).toBeLessThan(mobileTops[1]);
  expect(mobileTops[1]).toBeLessThan(mobileTops[2]);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const desktopBoxes = await Promise.all([
    page.getByTestId('room-gallery').evaluate((element) => { const rect = element.getBoundingClientRect(); return { top: Math.round(rect.top), left: Math.round(rect.left) }; }),
    page.locator('#booking-form-section').evaluate((element) => { const rect = element.getBoundingClientRect(); return { top: Math.round(rect.top), left: Math.round(rect.left) }; }),
    page.getByTestId('room-information').evaluate((element) => { const rect = element.getBoundingClientRect(); return { top: Math.round(rect.top), left: Math.round(rect.left) }; }),
  ]);
  expect(desktopBoxes[0].left).toBeLessThan(desktopBoxes[1].left);
  expect(desktopBoxes[2].top).toBeGreaterThan(desktopBoxes[0].top);
});

