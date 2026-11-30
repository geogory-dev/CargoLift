import { expect, test } from '@playwright/test';

const now = Math.floor(Date.now() / 1000);

const replay = {
  source: 'replay',
  reason: 'OpenSky terms are not confirmed.',
  generated_at: now,
  poll_interval_sec: 300,
  stale: false,
  aircraft: [
    {
      icao24: 'aa0001',
      callsign: 'UPS123',
      origin_country: 'United States',
      latitude: 3.1,
      longitude: 101.9,
      baro_altitude_m: 11278,
      on_ground: false,
      velocity_ms: 240,
      true_track_deg: 45,
      time_position: now,
      last_contact: now,
      icao_type: 'B77L',
      model: '777F',
      operator: 'UPS',
      body_category: 'freighter',
      estimated_payload_kg: 107_000,
      quality_flags: [],
      hub: 'KUL',
    },
  ],
};

test('live replay renders a plane and opens the side panel', async ({ page }) => {
  await page.route('**/*liberty*', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 8,
        sources: {
          base: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
            attribution: '© OpenStreetMap contributors',
          },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#d9e2ec' } },
          {
            id: 'base',
            type: 'circle',
            source: 'base',
            paint: { 'circle-radius': 0 },
          },
        ],
      }),
    }),
  );
  await page.route('**/api/v1/live/snapshot', (route) => route.fulfill({ json: replay }));
  await page.route('**/api/v1/live/stream', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify(replay)}\n\n`,
    }),
  );

  await page.goto('/live');
  await expect(page.getByTestId('live-source')).toHaveText('Replay');
  await expect(page.getByText('Updated just now')).toBeVisible();
  await expect(page.getByText('Flight data © The OpenSky Network')).toBeVisible();
  await expect(page.getByText(/OpenStreetMap/)).toBeVisible();
  await page.getByRole('button', { name: /UPS123/ }).click();
  const panel = page.getByTestId('aircraft-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('B77L · 777F');
  await expect(panel).toContainText('Freighter');
  await expect(panel).toContainText('107 t');
  await expect(panel).toContainText('United States');
  await expect(panel).toContainText('11,278 m');
});
