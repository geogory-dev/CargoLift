import { expect, test } from '@playwright/test';

test('dashboard, a filter, and a mocked analyst answer', async ({ page }) => {
  await page.goto('/overview');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(page.getByText('Weekly departing lift by airport')).toBeVisible();

  await page.goto('/explore?airport=WMKK');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('result-or-empty')).toBeVisible();

  await page.route('**/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: '00000000-0000-4000-8000-000000000001',
        email: 'viewer@cargolift.local',
        role: 'viewer',
      }),
    });
  });
  await page.route('**/ai/ask', async (route) => {
    const body = [
      `data: ${JSON.stringify({ type: 'tool', name: 'get_capacity_by_airport' })}\n\n`,
      `data: ${JSON.stringify({ type: 'text', delta: 'WMKK freighter and belly estimates come from the loaded rollups.' })}\n\n`,
      `data: ${JSON.stringify({ type: 'done', groundingWarning: null, tools: ['get_capacity_by_airport'], traceId: null })}\n\n`,
    ].join('');
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body,
    });
  });

  await page.goto('/analyst');
  await page.getByRole('button', { name: 'Ask' }).click();
  await expect(page.getByText('WMKK freighter and belly estimates come from the loaded rollups.')).toBeVisible();
  await expect(page.getByText('get_capacity_by_airport')).toBeVisible();
});
