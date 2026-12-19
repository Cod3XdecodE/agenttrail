import { expect, test } from '@playwright/test';
import path from 'node:path';

const fixture = path.resolve('tests/fixtures/claude-code-sample.jsonl');

test.describe.configure({ mode: 'serial' });

test('parcours complet : état vide, import, chronologie, recherche, export', async ({ page, request }) => {
  await request.delete('/api/data');

  // État vide
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Aucune session pour l’instant' })).toBeVisible();

  // Importation d'un fichier
  await page.getByRole('button', { name: 'Importer des sessions' }).first().click();
  await page.getByTestId('import-input').setInputFiles(fixture);
  await expect(page.getByText('Importé avec avertissements')).toBeVisible();
  await expect(page.getByText('1 session(s) · 24 événement(s)')).toBeVisible();
  await page.getByText('1 avertissement(s)').click();
  await expect(page.getByText('Ligne 14 : Ligne JSON invalide, ignorée.')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer' }).click();

  // Tableau de bord alimenté par les vraies données importées
  await expect(page.getByText('Commandes exécutées')).toBeVisible();
  await expect(page.locator('text=Sessions').locator('..').getByText('1').first()).toBeVisible();

  // Sessions → chronologie
  await page.getByRole('link', { name: 'Sessions' }).click();
  await expect(page.getByRole('heading', { name: 'Sessions', exact: true })).toBeVisible();
  await page.locator('article').getByRole('link', { name: /^Fonction de tri/ }).click();
  await expect(page).toHaveURL(/chronologie\?session=/);
  await expect(page.getByText('24 événements affichés sur 24 au total')).toBeVisible();

  // Filtre par catégorie
  await page.getByRole('group', { name: 'Filtrer par catégorie' }).getByRole('button', { name: /Exécution de commande/ }).click();
  await expect(page.getByText('4 événements affichés sur 24 au total')).toBeVisible();
  await page.getByRole('button', { name: 'Réinitialiser' }).click();

  // Dépliage d'un événement de fichier avec différences
  await page.getByText('Modification de /home/dev/projet/src/index.ts').click();
  await expect(page.getByTestId('diff-view').first()).toContainText("+export { tri } from './tri'");

  // Recherche globale → événement
  await page.getByPlaceholder('Rechercher sessions, messages, commandes, fichiers…').fill('npm test');
  await page.getByRole('option', { name: /npm test/ }).first().click();
  await expect(page.locator('[data-event-id]').filter({ hasText: 'npm test' }).first()).toBeVisible();

  // Export avec vérification des secrets
  await page.getByRole('button', { name: 'Exporter cette session' }).click();
  await expect(page.getByTestId('redaction-list')).toContainText('Clé API Anthropic');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: /Rapport HTML/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.html$/);
});

test('pages fichiers, commandes, analyses et démonstration', async ({ page, request }) => {
  await page.goto('/fichiers');
  await page.getByRole('radio', { name: 'Supprimés' }).click();
  await expect(page.getByText('…/dev/projet/tmp/cache.json')).toBeVisible();

  await page.goto('/commandes');
  await expect(page.getByTestId('commands-list')).toContainText('npm test');
  await page.getByRole('radio', { name: 'En erreur' }).click();
  await expect(page.getByTestId('commands-list').locator('li')).toHaveCount(1);

  await page.goto('/analyses');
  await page.getByRole('radio', { name: 'Toute la période' }).click();
  await expect(page.getByText('Fichiers les plus modifiés')).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'Charger la démo' }).click();
  await expect(page.getByText(/données de démonstration/)).toBeVisible();
  await page.getByRole('button', { name: 'Supprimer la démo' }).click();
  await expect(page.getByRole('button', { name: 'Charger la démo' })).toBeVisible();

  const health = await (await request.get('/api/health')).json();
  expect(health.sessions).toBe(1);
});

test('comparaison de deux sessions de deux agents', async ({ page, request, baseURL }) => {
  const aider = (await import('node:fs')).readFileSync(path.resolve('tests/fixtures/aider-sample.chat.history.md'), 'utf8');
  const res = await request.post('/api/import', { headers: { 'Content-Type': 'text/markdown', 'X-File-Name': '.aider.chat.history.md', Origin: baseURL! }, data: aider });
  expect(res.ok()).toBe(true);

  await page.goto('/sessions');
  await page.getByRole('link', { name: 'Comparer Fonction de tri' }).click();
  await expect(page).toHaveURL(/\/comparer\?a=claude-code/);
  await page.getByLabel('Session B').selectOption('aider:aider-2026-03-01T10-00-00');
  await expect(page.getByRole('columnheader', { name: 'Écart (B − A)' })).toBeVisible();
  await expect(page.getByRole('row', { name: /Agent Claude Code Aider/ })).toBeVisible();

  // Fichier modifié seulement par Aider, chemin relatif.
  await page.getByRole('radiogroup', { name: 'Fichiers à afficher' }).getByRole('radio', { name: 'Seulement B' }).click();
  await expect(page.getByRole('cell', { name: 'src/tri.py', exact: true })).toBeVisible();

  // Échange des côtés.
  await page.getByRole('button', { name: 'Échanger A et B' }).click();
  await expect(page).toHaveURL(/a=aider/);

  await request.delete('/api/sessions/' + encodeURIComponent('aider:aider-2026-03-01T10-00-00'), { headers: { Origin: baseURL! } });
  await request.delete('/api/sessions/' + encodeURIComponent('aider:aider-2026-03-01T11-30-00'), { headers: { Origin: baseURL! } });
});

test('navigation responsive sur mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Ouvrir le menu' }).click();
  await page.getByRole('link', { name: 'Paramètres' }).click();
  await expect(page.getByRole('heading', { name: 'Paramètres' })).toBeVisible();
});
