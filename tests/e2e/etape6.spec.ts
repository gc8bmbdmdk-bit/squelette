import { test, expect, type Page } from '@playwright/test';
import { createTable, FIX, joinTable, me, newPage } from './helpers';

/* Étape 6 : déroulé de campagne et univers (cahier, section 8). */

type D = { toJSON: () => unknown; getMap: (n: string) => { get: (k: string) => unknown; set: (k: string, v: unknown) => void; toJSON: () => Record<string, unknown> }; getArray: (n: string) => { push: (v: unknown[]) => void; toJSON: () => unknown[] } };
type W = {
  __squelette: { docs: Map<string, D> };
  __model: { addToken: (doc: unknown, data: Record<string, unknown>) => string; newToken: (sceneId: string, p: Record<string, unknown>) => Record<string, unknown> };
  __board: {
    lightInfo: () => { target: number; weather: string };
    fogInfo: () => { mode: string | null };
    displayedPosition: (id: string) => { x: number; y: number } | null;
  };
  __audio: { debug: () => { ambiance: string | null } };
};

/** Tout ce que ce navigateur a reçu, en texte. */
const everything = (page: Page) =>
  page.evaluate(() => {
    const out: Record<string, unknown> = {};
    for (const [n, d] of (window as unknown as W).__squelette.docs) out[n] = d.toJSON();
    return JSON.stringify(out);
  });

const activeScene = (page: Page) => page.evaluate(() => (window as unknown as W).__squelette.docs.get('public')!.getMap('table').get('activeSceneId') as string);

async function addPlace(mj: Page, name: string) {
  await mj.getByTestId('ajouter-lieu').click();
  await mj.getByLabel('Nom du lieu').fill(name);
  await expect(mj.getByTestId(`lieu-${name}`)).toBeVisible();
}

test('Déroulé : un acte de 4 lieux avec une branche, scène suivante en fondu chez tous', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const joueur = await newPage(browser);
  await joinTable(joueur.page, invite, 'Bran');
  const m = mj.page;
  const p = joueur.page;
  await p.mouse.click(5, 5);

  // Le MJ crée un acte de 4 lieux.
  await m.getByTestId('ouvrir-campagne').click();
  await m.getByRole('button', { name: 'Créer le premier acte' }).click();
  for (const n of ['Corne-Noire', 'La route du nord', 'Le marché', 'Les docks']) {
    await addPlace(m, n);
    await m.getByTestId('nouvelle-scene-lieu').click();
  }
  // Corne-Noire a deux scènes.
  await m.getByTestId('lieu-Corne-Noire').click();
  await m.getByTestId('nouvelle-scene-lieu').click();
  await expect(m.getByTestId('lieu-choisi').locator('.scene-lieu')).toHaveCount(2);
  // Chemins : Corne-Noire → la route, puis la branche.
  await m.getByLabel('Relier à').selectOption({ label: 'La route du nord' });
  await m.getByRole('button', { name: 'Relier', exact: true }).click();
  await m.getByTestId('lieu-La route du nord').click();
  await m.getByLabel('Relier à').selectOption({ label: 'Le marché' });
  await m.getByLabel('Condition du chemin').fill('si Corvin est livré');
  await m.getByRole('button', { name: 'Relier', exact: true }).click();
  await m.getByLabel('Relier à').selectOption({ label: 'Les docks' });
  await m.getByLabel('Condition du chemin').fill('si Corvin est protégé');
  await m.getByRole('button', { name: 'Relier', exact: true }).click();
  await expect(m.locator('.lien-texte')).toHaveCount(2);
  for (const n of ['Corne-Noire', 'La route du nord', 'Le marché', 'Les docks']) await expect(m.getByTestId(`etat-${n}`)).toHaveText('À venir');

  // Préparation du marché : nuit, ambiance « Taverne », carte, brouillard et une marchande.
  await m.getByTestId('lieu-Le marché').click();
  await m.getByTestId('lieu-choisi').getByRole('button', { name: 'Préparer' }).click();
  await expect(m.getByTestId('campagne')).toHaveCount(0);
  await m.getByTestId('import-carte').setInputFiles(`${FIX}/ours.png`);
  await expect(m.getByText(/Carte de \d+ × \d+ px/)).toBeVisible({ timeout: 15_000 });
  await m.getByTestId('mode-brouillard').selectOption('dynamique');
  await m.getByRole('button', { name: 'Nuit', exact: true }).click();
  const marche = await m.evaluate(() => {
    const w = window as unknown as W;
    const pub = w.__squelette.docs.get('public')!;
    const scenes = pub.getMap('scenes').toJSON() as Record<string, { name: string }>;
    return Object.entries(scenes).find(([, v]) => v.name.startsWith('Le marché'))![0];
  });
  const marchande = await m.evaluate((sid) => {
    const w = window as unknown as W;
    return w.__model.addToken(w.__squelette.docs.get('public'), w.__model.newToken(sid, { name: 'Marchande', x: 105, y: 105, kind: 'neutre' }));
  }, marche);
  await m.getByTestId('onglet-sons').click();
  await m.getByLabel('Ambiance de la scène').selectOption({ label: 'Taverne' });

  // Scène suivante, pas à pas : Corne-Noire (2 scènes), la route, puis le choix de la branche.
  await m.getByTestId('ouvrir-campagne').click();
  await m.getByTestId('passer-scene-suivante').click();
  await expect(m.getByTestId('etat-Corne-Noire')).toHaveText('En cours');
  await expect(p.getByTestId('nom-scene')).toHaveText('Corne-Noire : scène 1');
  await m.getByTestId('passer-scene-suivante').click();
  await expect(p.getByTestId('nom-scene')).toHaveText('Corne-Noire : scène 2');
  await m.getByTestId('passer-scene-suivante').click();
  await expect(m.getByTestId('etat-Corne-Noire')).toHaveText('Joué');
  await expect(m.getByTestId('etat-La route du nord')).toHaveText('En cours');
  await expect(m.getByTestId('etat-Le marché')).toHaveText('À venir');
  await expect(m.getByTestId('etat-Les docks')).toHaveText('À venir');
  await expect(m.getByTestId('branches')).toBeVisible();

  // Le MJ choisit la branche « si Corvin est livré » : tout change chez le joueur, en fondu.
  await m.getByRole('button', { name: 'si Corvin est livré → Le marché' }).click();
  await expect(p.getByTestId('voile-scene')).toHaveCount(1);
  await expect(p.getByTestId('nom-scene')).toHaveText('Le marché : scène 1');
  expect(await activeScene(p)).toBe(marche);
  await expect(m.getByTestId('etat-La route du nord')).toHaveText('Joué');
  await expect(m.getByTestId('etat-Le marché')).toHaveText('En cours');
  await expect(m.getByTestId('etat-Les docks')).toHaveText('À venir');
  await expect(m.locator('.lien-pris')).toHaveCount(2);
  // Carte, brouillard, lumières, musique et jetons.
  await expect(p.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee', { timeout: 15_000 });
  await expect.poll(() => p.evaluate(() => (window as unknown as W).__board.fogInfo().mode)).toBe('dynamique');
  await expect.poll(() => p.evaluate(() => (window as unknown as W).__board.lightInfo().target)).toBe(0.9);
  await expect.poll(() => p.evaluate(() => (window as unknown as W).__audio.debug().ambiance)).toBe('Taverne');
  await expect.poll(() => p.evaluate((id) => (window as unknown as W).__board.displayedPosition(id), marchande)).not.toBeNull();

  await mj.ctx.close();
  await joueur.ctx.close();
});

test('Journal automatique, résumé sans secret, souffleur (touche S), modules d’exemple', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const joueur = await newPage(browser);
  await joinTable(joueur.page, invite, 'Bran');
  const bran = (await me(joueur.page))!;
  const m = mj.page;
  const p = joueur.page;
  await m.getByRole('button', { name: 'Commencer la séance' }).click();
  await expect(m.getByRole('button', { name: 'Finir la séance' })).toBeVisible();
  await expect.poll(() => p.evaluate(() => !!(window as unknown as W).__squelette.docs.get('public')!.getMap('table').get('session'))).toBe(true);

  // Un coup critique de Bran (jet poussé tel quel : le hasard ne se commande pas).
  await p.evaluate(() => {
    const w = window as unknown as W;
    w.__squelette.docs.get('public')!.getArray('rolls').push([
      { id: 'crit1', at: Date.now(), by: 'x', byName: 'Bran', color: '#fff', label: 'Tirer : Arc long', visibility: 'public', parts: [{ label: 'Attaque', formula: '1d20+5', result: { total: 25, natural: 20, crit: true, fumble: false, terms: [] } }] },
    ]);
  });
  // Une créature vaincue : le loup tombe à 0 PV.
  await m.getByTestId('onglet-biblio').click();
  await m.getByLabel('Chercher une créature').fill('Loup');
  await m.getByTestId('creature-wolf').click();
  await m.getByRole('button', { name: 'Poser sur la carte' }).first().click();
  await m.evaluate(() => {
    const w = window as unknown as W;
    const sheets = w.__squelette.docs.get('mj')!.getMap('sheets');
    const [id, s] = Object.entries(sheets.toJSON()).find(([, v]) => (v as { name: string }).name === 'Loup')!;
    sheets.set(id, { ...(s as object), hp: 0 });
  });
  // Un document envoyé à Bran.
  await m.getByTestId('onglet-docs').click();
  await m.getByRole('button', { name: 'Envoyer un document' }).click();
  await m.getByLabel('Titre du document').fill('Lettre scellée');
  await m.getByLabel('Texte du document').fill('Le passeur attend au pont.');
  await m.getByRole('button', { name: 'Bran' }).click();
  await m.getByRole('button', { name: 'Envoyer', exact: true }).click();

  // Le journal du MJ a tout noté seul.
  await m.getByTestId('ouvrir-campagne').click();
  await m.getByTestId('campagne-journal').click();
  const journal = m.getByTestId('journal-mj');
  await expect(journal).toContainText('Bran réussit un coup critique (Tirer : Arc long).');
  await expect(journal).toContainText('Loup est vaincu.');
  await expect(journal).toContainText('Document « Lettre scellée » envoyé à Bran.');
  // Deux notes du MJ : une connue, une secrète.
  await m.getByLabel('Nouvelle note').fill('Les héros entrent dans la tour de guet.');
  await m.getByRole('button', { name: 'Noter' }).click();
  await m.getByLabel('Nouvelle note').fill('Corvin est le traître.');
  await m.getByText('Connue des joueurs').click();
  await m.getByRole('button', { name: 'Noter' }).click();
  await expect(journal).toContainText('Corvin est le traître.');
  // Une fiche d'univers connue, une autre secrète.
  await m.getByTestId('campagne-univers').click();
  await m.getByRole('button', { name: /^PNJ/ }).click();
  await m.getByTestId('univers-ajouter').click();
  await m.getByLabel('Nom', { exact: true }).fill('Vesna');
  await m.getByLabel('Texte connu').fill('Marchande d’épices du port.');
  await m.getByLabel('Secret').fill('Espionne de la Guilde.');
  await m.getByTestId('connu-joueurs').check();
  await m.getByRole('button', { name: 'Fermer la campagne' }).click();

  // Le joueur voit le résumé de séance, sans aucune note secrète.
  await p.getByRole('button', { name: 'Ranger dans mes documents' }).click();
  await p.getByTestId('ouvrir-campagne').click();
  const resume = p.getByTestId('resume-seance');
  await expect(resume).toContainText('Séance 1');
  await expect(resume).toContainText('coup critique');
  await expect(resume).toContainText('Loup est vaincu.');
  await expect(resume).toContainText('Les héros entrent dans la tour de guet.');
  await expect(resume).not.toContainText('traître');
  await expect(resume).not.toContainText('Lettre scellée');
  await p.getByTestId('campagne-univers').click();
  await p.getByRole('button', { name: 'Vesna' }).click();
  await expect(p.getByText('Marchande d’épices du port.')).toBeVisible();
  const data = await everything(p);
  expect(data).not.toContain('traître');
  expect(data).not.toContain('Espionne');
  await p.getByRole('button', { name: 'Fermer la campagne' }).click();

  // Souffleur : la touche S l'ouvre et le ferme ; le joueur ne le voit jamais.
  await m.locator('.carte canvas').click({ position: { x: 600, y: 120 } });
  await m.keyboard.press('s');
  await expect(m.getByTestId('souffleur')).toBeVisible();
  await expect(m.getByTestId('souffleur-bandeau')).toContainText('Scène 1 sur 1');
  await m.getByTestId('souffleur').getByRole('button', { name: 'Ajouter' }).click();
  await m.getByLabel('Texte de la note').fill('La pluie tambourine sur les volets de la tour.');
  await m.getByRole('button', { name: 'Enregistrer' }).click();
  await m.getByTestId('souffleur').getByRole('button', { name: 'Ajouter' }).click();
  await m.getByLabel('Texte de la note').fill('Si les joueurs fouillent : la trappe est sous le tapis.');
  await m.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(m.getByTestId('souffleur')).toContainText('2 / 2');
  await m.getByRole('button', { name: 'Note précédente' }).click();
  await m.getByTestId('montrer-aux-joueurs').click();
  await p.getByTestId('onglet-fil').click();
  await expect(p.getByText('La pluie tambourine sur les volets de la tour.')).toBeVisible();
  await m.locator('.carte canvas').click({ position: { x: 600, y: 420 } });
  await m.keyboard.press('s');
  await expect(m.getByTestId('souffleur')).toHaveCount(0);
  await p.locator('.carte canvas').click({ position: { x: 600, y: 120 } });
  await p.keyboard.press('s');
  await p.waitForTimeout(400);
  await expect(p.getByTestId('souffleur')).toHaveCount(0);
  expect(await everything(p)).not.toContain('trappe');

  // Modules d'exemple : ils s'installent, fonctionnent et se désactivent.
  await m.evaluate((id) => {
    const w = window as unknown as W;
    w.__squelette.docs.get(`joueur:${id}`)!.getMap('sheets').set('pj1', { id: 'pj1', name: 'Bran', kind: 'pj', hp: 12, hpMax: 12, level: 1 });
  }, bran.id);
  await m.getByRole('button', { name: 'Modules' }).click();
  await m.getByTestId('installer-rations').click();
  await expect(m.getByTestId('permissions')).toContainText('Écrire dans le fil de la table');
  await m.getByRole('button', { name: 'Installer', exact: true }).click();
  await m.getByTestId('installer-meteo').click();
  await expect(m.getByTestId('permissions')).toContainText('Changer la nuit et la météo');
  await m.getByRole('button', { name: 'Installer', exact: true }).click();
  await m.keyboard.press('Escape');
  await expect(m.getByRole('dialog')).toHaveCount(0);
  // Au clavier : Playwright vise à côté dans un cadre agrandi ou réduit par `zoom` (une vraie souris clique juste).
  const rations = m.frameLocator('[data-testid="dock-rations"] iframe');
  await expect(rations.getByText('Bran')).toBeVisible();
  await rations.getByRole('button', { name: 'Repos long : une ration chacun' }).press('Enter');
  await expect(p.getByText(/Repos long : chacun mange une ration \(Bran : 4\)/)).toBeVisible();
  const meteo = m.frameLocator('[data-testid="dock-meteo"] iframe');
  await meteo.getByRole('button', { name: 'Tirer la météo' }).press('Enter');
  await expect.poll(() => p.evaluate(() => (window as unknown as W).__board.lightInfo().weather)).not.toBe('aucune');
  // Désactivé : il disparaît, ses données restent.
  await m.getByRole('button', { name: 'Modules' }).click();
  await m.getByLabel('Activer Compteur de rations').uncheck();
  await m.keyboard.press('Escape');
  await expect(m.getByTestId('dock-rations')).toHaveCount(0);
  await expect(m.getByTestId('dock-meteo')).toHaveCount(1);
  const stored = await m.evaluate(() => (window as unknown as W).__squelette.docs.get('mj')!.getMap('modules').toJSON().rations as { data: Record<string, number> });
  expect(stored.data.pj1).toBe(4);

  await mj.ctx.close();
  await joueur.ctx.close();
});
