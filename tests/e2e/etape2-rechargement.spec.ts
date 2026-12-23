import { test, expect, type Page } from '@playwright/test';
import { decodeExplored, exploredGrid } from '../../shared/src/vision';
import { FIX, createTable, docJson, joinTable, me, newPage, waitSynced } from './helpers';
type W = { __squelette: { docs: Map<string, unknown> }; __model: Record<string, (...a: unknown[]) => unknown>; __board: { fogInfo: () => unknown } };
const fogInfo = (p: Page) => p.evaluate(() => (window as unknown as W).__board.fogInfo());
/* Régression : après un rechargement, le joueur voyait la carte à travers le brouillard (zones explorées relues avec une mauvaise taille). */
test('Le brouillard reste en place quand un joueur recharge la page', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const pl = await newPage(browser);
  await joinTable(pl.page, invite, 'Cousin');
  const pid = (await me(pl.page)).id;
  await mj.page.getByTestId('import-carte').setInputFiles(`${FIX}/carte-4096.jpg`);
  await expect(pl.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee', { timeout: 15000 });
  await mj.page.evaluate((pid) => {
    const w = window as unknown as W;
    const pub = w.__squelette.docs.get('public');
    const s = w.__model.activeSceneId(pub);
    w.__model.addWalls(pub, [{ sceneId: s, x1: 700, y1: 0, x2: 700, y2: 2000, kind: 'plein', open: false, locked: false }]);
    w.__model.updateScene(pub, s, { fogMode: 'dynamique' });
    w.__model.addToken(pub, w.__model.newToken(s, { name: 'Hero', x: 300, y: 300, owners: [pid], kind: 'pj' }));
    w.__model.addToken(pub, w.__model.newToken(s, { name: 'Loup', x: 1200, y: 300, owners: [], kind: 'ennemi' }));
  }, pid);
  await expect.poll(() => fogInfo(pl.page)).toMatchObject({ visible: true, mode: 'dynamique' });
  await pl.page.waitForTimeout(1500);
  for (let n = 0; n < 2; n++) { await pl.page.reload(); await pl.page.mouse.click(10, 10); const b0 = pl.page.getByRole('button', { name: 'Voir le plateau' }); if (await b0.isVisible().catch(() => false)) await b0.click(); await waitSynced(pl.page); await pl.page.waitForTimeout(2500); }
  await pl.page.reload();
  await pl.page.mouse.click(10, 10);
  const btn = pl.page.getByRole('button', { name: 'Voir le plateau' });
  if (await btn.isVisible().catch(() => false)) await btn.click();
  await waitSynced(pl.page);
  await pl.page.waitForTimeout(2000);
  expect(await fogInfo(pl.page)).toMatchObject({ visible: true, mode: 'dynamique' });
  // Zones explorées enregistrées : rien au-delà du mur (x = 700), même après plusieurs rechargements.
  const explored = Object.values((await docJson(mj.page, 'public', 'explored')) as Record<string, string>);
  expect(explored).toHaveLength(1);
  const g = exploredGrid(4096, 4096);
  const bits = decodeExplored(explored[0], 4096, 4096);
  let seen = 0;
  let beyond = 0;
  for (let k = 0; k < g.cols * g.rows; k++) {
    if (!(bits[k >> 3] & (1 << (k & 7)))) continue;
    seen++;
    if ((k % g.cols) * g.cell > 700 + g.cell && Math.floor(k / g.cols) * g.cell < 1900) beyond++; // le mur s’arrête à y = 2000
  }
  expect(seen).toBeGreaterThan(0);
  expect(beyond).toBe(0);
});
