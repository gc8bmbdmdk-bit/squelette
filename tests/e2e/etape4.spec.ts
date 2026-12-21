import { expect, test, type Page } from '@playwright/test';
import { allData, createRanger, createTable, docJson, joinTable, me, newPage, tokenIdByName, tokenScreen } from './helpers';

/** Étape 4 : la partie. Dés, initiative, tours, mouvement, états, santé approximative, documents privés, bibliothèque. */

type Rec = { label: string; visibility: string; by: string; parts: { label: string; formula: string; result: { total: number } }[] };
const rolls = (page: Page, doc: string) =>
  page.evaluate((d) => (window as unknown as { __squelette: { docs: Map<string, { getArray: (n: string) => { toJSON: () => Rec[] } }> } }).__squelette.docs.get(d)?.getArray('rolls').toJSON() ?? [], doc);
const scale = (page: Page) => page.evaluate(() => (window as unknown as { __board: { viewport: { scale: { x: number } } } }).__board.viewport.scale.x);
const dragInfo = (page: Page) => page.evaluate(() => (window as unknown as { __board: { dragInfo: () => { used: number; budget: number | null; text: string } | null } }).__board.dragInfo());

async function selectToken(page: Page, id: string) {
  const p = await tokenScreen(page, id);
  await page.mouse.click(p.x, p.y);
}

test('la partie : dés, initiative, tours, mouvement, états, santé, documents, bibliothèque', async ({ browser }) => {
  test.setTimeout(240_000);
  const mjP = await newPage(browser);
  const mj = mjP.page;
  const { invite } = await createTable(mj);
  const plP = await newPage(browser);
  const pl = plP.page;
  await joinTable(pl, invite, 'Isaure');
  const brP = await newPage(browser);
  const br = brP.page;
  await joinTable(br, invite, 'Bran');
  await createRanger(pl);
  const isaure = await tokenIdByName(mj, 'Isaure');

  // --- Bibliothèque : le MJ glisse « Loup » sur la carte : jeton + fiche avec les bons PV ---
  await mj.getByTestId('onglet-biblio').click();
  await mj.getByLabel('Chercher une créature').fill('loup');
  const box = (await mj.getByTestId('carte').boundingBox())!;
  const ip = await tokenScreen(mj, isaure);
  await mj.getByTestId('creature-wolf').dragTo(mj.getByTestId('carte'), { targetPosition: { x: ip.x - box.x + 3 * 70 * (await scale(mj)), y: ip.y - box.y } });
  const loup = await tokenIdByName(mj, 'Loup');
  await expect(mj.getByTestId('fiche-perso')).toBeVisible();
  await expect(mj.getByTestId('pv')).toContainText('11');
  await expect(mj.getByTestId('ca')).toHaveText('12');

  // --- Santé approximative chez le joueur, jamais les PV exacts ---
  await mj.locator('.pv-rapide input').fill('4');
  await mj.getByRole('button', { name: 'Dégâts' }).click();
  await expect(mj.getByTestId('pv')).toContainText('7');
  await selectToken(pl, loup);
  await expect(pl.getByTestId('etat-sante')).toHaveText('Semble blessé');
  const plData = await allData(pl);
  expect(plData).not.toContain('"hpMax":11');
  expect(plData).not.toContain('Pack Tactics');

  // --- Jet depuis la fiche : « Tirer » à l'arc long → attaque puis dégâts, vus de tous ---
  await pl.getByTestId('onglet-perso').click();
  await pl.getByRole('button', { name: 'Tirer : Arc long' }).click();
  await expect.poll(async () => (await rolls(mj, 'public')).length).toBe(1);
  const r = (await rolls(mj, 'public'))[0];
  expect(r.label).toContain('Arc long');
  expect(r.parts[0].formula).toBe('1d20+5');
  expect(['1d8+3', '2d8+3']).toContain(r.parts[1].formula);
  await mj.getByTestId('onglet-fil').click();
  await expect(mj.getByTestId('jet').last()).toContainText('Arc long');
  await br.getByTestId('onglet-fil').click();
  await expect(br.getByTestId('jet').last()).toContainText('Arc long');

  // --- Jet caché du MJ : ni à l'écran ni dans les données des joueurs ---
  await mj.getByTestId('visibilite-jet').selectOption('cache');
  await mj.getByLabel('Formule de dés').fill('1d12+7');
  await mj.getByRole('button', { name: 'Lancer', exact: true }).click();
  await expect.poll(async () => (await rolls(mj, 'mj')).length).toBe(1);
  await expect(mj.getByTestId('jet').last()).toContainText('caché');
  await br.waitForTimeout(800);
  for (const p of [pl, br]) {
    const data = await allData(p);
    expect(data).not.toContain('1d12+7');
  }
  await expect(br.getByTestId('jet')).toHaveCount(1);
  await mj.getByTestId('visibilite-jet').selectOption('public');

  // --- Initiative : tout le monde trié ; Tour suivant ; « À toi de jouer » chez le bon joueur ---
  await mj.getByRole('button', { name: 'Lancer l’initiative' }).click(); // outil de la barre de gauche
  await expect(mj.getByTestId('combattant')).toHaveCount(2);
  const order = (await docJson(mj, 'public', 'combat')) as { order: { id: string; init: number }[]; current: string };
  expect(order.order[0].init).toBeGreaterThanOrEqual(order.order[1].init);
  if (order.current !== isaure) await mj.getByTestId('tour-suivant').click();
  await expect(pl.getByTestId('a-toi')).toBeVisible();
  await expect(br.getByTestId('a-toi')).toHaveCount(0);
  await expect(pl.getByTestId('mouvement-restant')).toHaveText('reste 10,5 m de mouvement');

  // --- Mouvement restant : il diminue pendant le glisser et bloque au-delà de la vitesse ---
  const s = await scale(pl);
  const start = await tokenScreen(pl, isaure);
  const cell = 70 * s;
  await pl.mouse.move(start.x, start.y);
  await pl.mouse.down();
  for (let i = 1; i <= 3; i++) await pl.mouse.move(start.x, start.y + i * cell, { steps: 4 });
  const mid = await dragInfo(pl);
  expect(mid?.used).toBeCloseTo(4.5, 1);
  expect(mid?.text).toBe('reste 6 m');
  for (let i = 4; i <= 10; i++) await pl.mouse.move(start.x, start.y + i * cell, { steps: 4 });
  const end = await dragInfo(pl);
  expect(end?.used).toBeCloseTo(10.5, 1);
  await pl.mouse.up();
  await expect(pl.getByTestId('mouvement-restant')).toHaveText('reste 0 m de mouvement');
  const after = await tokenScreen(pl, isaure);
  expect(Math.round((after.y - start.y) / cell)).toBe(7);
  // Le MJ, lui, n'est pas limité
  await mj.waitForTimeout(1500); // fin de l'animation du trajet chez le MJ
  const mjStart = await tokenScreen(mj, isaure);
  const ms = await scale(mj);
  await mj.mouse.move(mjStart.x, mjStart.y);
  await mj.mouse.down();
  for (let i = 1; i <= 9; i++) await mj.mouse.move(mjStart.x + i * 70 * ms, mjStart.y, { steps: 3 });
  await mj.mouse.up();
  const mjEnd = await tokenScreen(mj, isaure);
  expect(Math.round((mjEnd.x - mjStart.x) / (70 * ms))).toBe(9);

  // --- États : « Empoisonnée · 2 tours » disparaît après deux tours, avec un message ---
  await selectToken(mj, isaure);
  await mj.getByRole('button', { name: '+ État' }).click();
  await mj.getByLabel('État', { exact: true }).selectOption('poisoned');
  await mj.getByLabel('Durée en tours').fill('2');
  await mj.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(mj.getByTestId('etats').first()).toContainText('Empoisonnée · 2 tours');
  // Le joueur finit son tour : le MJ fait avancer automatiquement
  await pl.getByRole('button', { name: 'Finir mon tour' }).click();
  await expect(pl.getByTestId('a-toi')).toHaveCount(0);
  await expect(mj.getByTestId('etats').first()).toContainText('Empoisonnée · 1 tour');
  await mj.getByTestId('tour-suivant').click(); // fin du tour du loup
  await expect(pl.getByTestId('a-toi')).toBeVisible();
  await mj.getByTestId('tour-suivant').click(); // fin du 2e tour d'Isaure
  await expect(mj.getByTestId('etats').first()).not.toContainText('Empoisonnée');
  await mj.getByTestId('onglet-fil').click();
  await expect(mj.getByTestId('message-systeme').filter({ hasText: 'Empoisonnée prend fin' })).toHaveCount(1);
  await expect(pl.getByText('Isaure : Empoisonnée prend fin.')).toHaveCount(0); // dans le fil, onglet fermé chez le joueur
  await pl.getByTestId('onglet-fil').click();
  await expect(pl.getByTestId('message-systeme').filter({ hasText: 'Empoisonnée prend fin' })).toHaveCount(1);

  // --- Document privé : envoyé à Isaure seule ---
  await mj.getByTestId('onglet-docs').click();
  await mj.getByRole('button', { name: 'Envoyer un document' }).click();
  await mj.getByLabel('Titre du document').fill('Lettre scellée');
  await mj.getByLabel('Texte du document').fill('Rendez-vous au moulin à minuit.');
  await mj.getByRole('button', { name: 'Isaure' }).click();
  await mj.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(pl.getByTestId('document-recu')).toBeVisible();
  await expect(pl.getByTestId('document-recu')).toContainText('Rendez-vous au moulin');
  await pl.getByRole('button', { name: 'Ranger dans mes documents' }).click();
  await br.waitForTimeout(1000);
  await expect(br.getByTestId('document-recu')).toHaveCount(0);
  expect(await allData(br)).not.toContain('moulin');

  // --- Chat privé joueur → MJ : Bran ne le reçoit pas ---
  await pl.getByLabel('Message').fill('Je garde la lettre pour moi.');
  await pl.getByLabel('Destinataire').selectOption('mj');
  await pl.getByRole('button', { name: 'Envoyer' }).click();
  await mj.getByTestId('onglet-fil').click();
  await expect(mj.getByTestId('message').filter({ hasText: 'Je garde la lettre' })).toHaveCount(1);
  await br.waitForTimeout(800);
  expect(await allData(br)).not.toContain('Je garde la lettre');
  expect((await me(br))?.pseudo).toBe('Bran');

  if (process.env.SHOTS) {
    await pl.screenshot({ path: '/tmp/shots/e4-joueur.png' });
    await mj.screenshot({ path: '/tmp/shots/e4-mj.png' });
  }
  await mjP.ctx.close();
  await plP.ctx.close();
  await brP.ctx.close();
});
