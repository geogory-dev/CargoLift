import { expect, test } from '@playwright/test';

test('filter KUL and see a chart or an empty state', async ({ page }) => {
  await page.goto('/explore?airport=WMKK');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByTestId('result-or-empty')).toBeVisible();
  await expect(page.locator('main .page-description')).toContainText(/unsourced payloads/);
  await expect(
    page
      .getByText('Synthetic fixture', { exact: true })
      .or(page.getByText('OpenSky', { exact: true }))
      .or(page.getByText('Source unknown', { exact: true })),
  ).toBeVisible();
});
