import { test, expect } from '@playwright/test';
import { createTable, docJson, joinTable, newPage } from './helpers';

/* « Créer la carte » : plan de l'IA (simulée), dessin dans le navigateur, grille, murs, portes et lumières. */

type Wall = { kind: string; x1: number; y1: number; x2: number; y2: number; locked?: boolean };

test('Créer la carte : aperçu, puis carte, grille, murs, portes et lumières posés d’un coup', async ({ browser }) => {
  test.setTimeout(240_000);
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page, 'Cartes');
  const pl = await newPage(browser);
  await joinTable(pl.page, invite, 'Léa');
  const m = mj.page;
  // Un jeton déjà là, à un endroit qui sera dans la roche.
  await m.getByRole('button', { name: 'Ajouter un jeton' }).click();
  await m.getByTestId('nom-jeton').fill('Garde');
  await m.getByRole('button', { name: 'Poser sur la carte' }).click();
  await m.evaluate(() => {
    const d = (window as unknown as { __squelette: { docs: Map<string, { getMap: (n: string) => Map<string, Map<string, unknown>> }> } }).__squelette.docs.get('public')!;
    d.getMap('tokens').forEach((t) => (t.set('x', 5), t.set('y', 5)));
  });

  await m.getByTestId('creer-carte').click();
  await m.getByTestId('carte-auto-souhait').fill('une crypte');
  await m.getByTestId('carte-auto-creer').click();
  await expect(m.getByTestId('carte-auto-image')).toBeVisible({ timeout: 90_000 });
  // Tant que le MJ n'a pas accepté, la scène ne change pas.
  expect(Object.keys((await docJson(m, 'public', 'walls')) as object)).toHaveLength(0);
  if (process.env.CAPTURES) await m.screenshot({ path: `${process.env.CAPTURES}/carte-apercu.png` });
  await m.getByTestId('carte-auto-utiliser').click();
  await expect(m.getByText(/Carte posée : \d+ murs, 2 portes, \d+ lumières\. Passage secret noté/)).toBeVisible({ timeout: 20_000 });

  const scene = Object.values((await docJson(m, 'public', 'scenes')) as Record<string, { map: { width: number; height: number }; grid: { size: number; offsetX: number }; fogMode: string }>)[0];
  expect(scene.map).toMatchObject({ width: 26 * 80, height: 17 * 80 });
  expect(scene.grid).toMatchObject({ size: 80, offsetX: 0 });
  expect(scene.fogMode).toBe('dynamique');
  const walls = Object.values((await docJson(m, 'public', 'walls')) as Record<string, Wall>);
  const doors = walls.filter((w) => w.kind === 'porte');
  expect(doors.map((d) => !!d.locked).sort()).toEqual([false, true]);
  // Une case de couloir, plus l'épaisseur des murs de chaque côté.
  for (const d of doors) expect(Math.abs(d.x2 - d.x1) + Math.abs(d.y2 - d.y1)).toBe(128);
  expect(Object.keys((await docJson(m, 'public', 'lights')) as object)).toHaveLength(7);

  // Le jeton est revenu au milieu d'une case, et le joueur reçoit la carte mais pas le secret.
  const token = Object.values((await docJson(m, 'public', 'tokens')) as Record<string, { x: number; y: number }>)[0];
  expect([token.x % 80, token.y % 80]).toEqual([40, 40]);
  await expect(pl.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee', { timeout: 20_000 });
  expect(JSON.stringify(await docJson(m, 'mj', 'prompter'))).toContain('Passage secret : entre « Nef des gisants » et « Trésor »');
  expect(JSON.stringify([await docJson(pl.page, 'public', 'walls'), await docJson(pl.page, 'public', 'scenes'), await docJson(pl.page, 'public', 'lights')])).not.toMatch(/secret|Trésor/i);
  // Le brouillard couvre exactement la carte, même si elle arrive après l'ouverture de la page (sinon il est étiré).
  const fogSize = () =>
    pl.page.evaluate(() => {
      // `_visualBounds` = proportions réellement dessinées (lire `width` les recalculerait et cacherait le problème).
      const f = (window as unknown as { __board: { fog: { sprite: { _visualBounds: { maxX: number; maxY: number }; scale: { x: number; y: number } } } } }).__board.fog.sprite;
      return [Math.round((f._visualBounds.maxX * f.scale.x) / 10), Math.round((f._visualBounds.maxY * f.scale.y) / 10)];
    });
  await expect.poll(fogSize).toEqual([208, 136]);
  await pl.page.reload();
  await expect(pl.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee', { timeout: 20_000 });
  await expect.poll(fogSize).toEqual([208, 136]);
  // Confié à Léa, le jeton lui montre la salle d'arrivée.
  if (process.env.CAPTURES) {
    await m.evaluate(() => {
      const s = (window as unknown as { __squelette: { snapshot: { participants: { id: string; pseudo: string }[] }; docs: Map<string, { getMap: (n: string) => Map<string, Map<string, unknown>> }> } }).__squelette;
      s.docs.get('public')!.getMap('tokens').forEach((t) => t.set('owners', [s.snapshot.participants.find((p) => p.pseudo === 'Léa')!.id]));
    });
    await pl.page.waitForTimeout(2500);
    await pl.page.screenshot({ path: `${process.env.CAPTURES}/carte-joueur.png` });
    await m.screenshot({ path: `${process.env.CAPTURES}/carte-plateau.png` });
  }

  // Refaire la carte remplace tout, sans doublons.
  await m.getByRole('button', { name: 'Créer une autre carte' }).click({ timeout: 5_000 }).catch(async () => {
    await m.keyboard.press('Escape');
    await m.getByRole('button', { name: 'Créer une autre carte' }).click();
  });
  await m.getByTestId('carte-auto-creer').click();
  await expect(m.getByTestId('carte-auto-image')).toBeVisible({ timeout: 90_000 });
  await expect(m.getByText('La carte actuelle de la scène et ses murs seront remplacés.')).toBeVisible();
  await m.getByTestId('carte-auto-utiliser').click();
  await expect(m.getByRole('dialog')).toHaveCount(0, { timeout: 20_000 });
  expect(Object.keys((await docJson(m, 'public', 'walls')) as object)).toHaveLength(walls.length);
  expect(Object.keys((await docJson(m, 'public', 'lights')) as object)).toHaveLength(7);
});
