import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createTable, docJson, joinTable, newPage } from './helpers';

/* Grande bibliothèque de sons : sélection livrée, ambiances prêtes, catalogue en ligne. */

type Audio = {
  __audio: {
    previewing: string | null;
    load: (r: { soundId: string; fileId: string | null }) => Promise<AudioBuffer | null>;
    debug: () => { ambiance: string | null; tracks: { name: string; started: boolean }[]; sfx: { name: string }[] };
  };
};
const previewing = (page: Page) => page.evaluate(() => (window as unknown as Audio).__audio.previewing);

test('Bibliothèque : recherche en français, écoute, touche, ambiance prête chez le joueur', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const joueur = await newPage(browser);
  await joinTable(joueur.page, invite, 'Bran');
  await joueur.page.mouse.click(5, 5);
  await mj.page.getByTestId('onglet-sons').click();

  // Recherche dans la sélection, écoute puis arrêt.
  const liste = mj.page.getByTestId('liste-sons');
  await mj.page.getByLabel('Chercher un son').fill('épées');
  await expect(liste.getByText('Choc d’épées, parade')).toBeVisible();
  await expect(liste.getByText('Pluie', { exact: true })).toHaveCount(0);
  await mj.page.getByLabel('Chercher un son').fill('taverne');
  await liste.getByRole('button', { name: 'Écouter Taverne animée' }).click();
  await expect.poll(() => previewing(mj.page)).toBe('lib:taverne');
  await liste.getByRole('button', { name: 'Arrêter Taverne animée' }).click();
  expect(await previewing(mj.page)).toBeNull();

  // « Utiliser… » pose le son sur une touche.
  await liste.getByLabel('Utiliser Taverne animée').selectOption('touche:8');
  await expect.poll(async () => ((await docJson(mj.page, 'public', 'audio')) as { board: { soundId: string }[] }).board[8].soundId).toBe('lib:taverne');

  // Une ambiance prête se lance chez le joueur, avec les vrais fichiers.
  await mj.page.getByTestId('lancer-Crypte hantée').click();
  await expect
    .poll(async () => joueur.page.evaluate(() => (window as unknown as Audio).__audio.debug()), { timeout: 15_000 })
    .toMatchObject({ ambiance: 'Crypte hantée', tracks: [{ started: true }, { started: true }, { started: true }, { started: true }] });

  await mj.ctx.close();
  await joueur.ctx.close();
});

test('Tous les sons livrés se chargent et ne sont pas muets', async ({ browser }) => {
  test.setTimeout(240_000); // 231 fichiers à décoder
  const mj = await newPage(browser);
  await mj.page.goto('/'); // l'accueil suffit : pas de plateau à dessiner pendant le décodage
  await mj.page.waitForFunction(() => '__audio' in window);
  const ids = (JSON.parse(readFileSync('data/sounds/pack.json', 'utf8')) as { id: string }[]).map((s) => s.id);
  const bad = await mj.page.evaluate(async (list) => {
    const out: string[] = [];
    const queue = [...list];
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const b = await (window as unknown as Audio).__audio.load({ soundId: id, fileId: null });
        let peak = 0;
        if (b) for (const v of b.getChannelData(0)) peak = Math.max(peak, Math.abs(v));
        if (!b || b.duration < 0.2 || peak < 0.05) out.push(`${id} ${b?.duration ?? 'absent'} ${peak}`);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return out;
  }, ids);
  expect(bad).toEqual([]);
  await mj.ctx.close();
});

test('Catalogue en ligne : chercher, ajouter à la table, retrouver dans « Mes sons »', async ({ browser }) => {
  const mj = await newPage(browser);
  // Le dépôt distant est remplacé par un son local : le test ne dépend pas du réseau.
  const body = readFileSync('app/public/sons/cloche.mp3');
  await mj.ctx.route('https://raw.githubusercontent.com/**', (r) => r.fulfill({ body, contentType: 'audio/mpeg', headers: { 'access-control-allow-origin': '*' } }));
  await createTable(mj.page);
  await mj.page.getByTestId('onglet-sons').click();
  await mj.page.getByRole('tab', { name: 'Catalogue en ligne' }).click();
  await mj.page.getByLabel('Chercher un son').fill('dragon');
  await mj.page.getByLabel('Type de sons').selectOption('ponctuel');
  const liste = mj.page.getByTestId('liste-sons');
  const premier = liste.getByRole('button', { name: /^Ajouter / }).first();
  await premier.click();
  await expect(liste.getByRole('button', { name: /^Ajouter / }).first()).toHaveText('Ajouté');
  await mj.page.getByRole('tab', { name: /Mes sons \(1\)/ }).click();
  await mj.page.getByLabel('Chercher un son').fill('');
  await expect(liste.getByRole('listitem')).toHaveCount(1);
  const mine = Object.values((await docJson(mj.page, 'mj', 'sounds')) as Record<string, { fileId: string; credit: { license: string } }>);
  expect(mine).toHaveLength(1);
  expect(mine[0].credit.license).toBe('CC0');
  await mj.ctx.close();
});
