import { expect, test } from '@playwright/test';

test.use({ locale: 'en-US' });

const FRENCH = /[éèêàçùôîÉÈÀœ«»]/;

test('interface en anglais, puis bascule en français', async ({ page, request, baseURL }) => {
  await page.goto('/');
  await page.request.post('/api/demo?lang=en', { headers: { Origin: baseURL! } });

  for (const [url, heading] of [
    ['/', 'Overview'],
    ['/sessions', 'Sessions'],
    ['/chronologie', 'Timeline'],
    ['/fichiers', 'File activity'],
    ['/commandes', 'Commands'],
    ['/analyses', 'Analytics'],
    ['/comparer', 'Compare'],
    ['/parametres', 'Settings'],
  ] as const) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: heading, exact: true, level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const text = await page.locator('main').innerText();
    // La session des autres tests (contenu français importé) peut être présente : hors de ce contrôle.
    const lines = text.split('\n').filter((l) => FRENCH.test(l) && !/Fonction de tri|tri/.test(l));
    expect(lines, url).toEqual([]);
  }
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.getByRole('button', { name: 'Français' }).click();
  await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await request.delete('/api/demo', { headers: { Origin: baseURL! } });
});
