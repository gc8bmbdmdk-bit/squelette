import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const FIX = 'tests/fixtures';

type Win = {
  __squelette: {
    tableId: string;
    keyValue: string;
    snapshot: { me: { id: string; role: string; pseudo: string } | null; participants: { id: string; pseudo: string; role: string }[]; conn: string; synced: string[] };
    docs: Map<string, { getMap: (n: string) => { toJSON: () => Record<string, unknown> } }>;
    simulateOffline: (ms: number) => void;
  };
  __board: {
    screenPosition: (id: string) => { x: number; y: number } | null;
    displayedPosition: (id: string) => { x: number; y: number } | null;
    shownForm: (id: string) => string | null;
  };
};

export async function newPage(browser: Browser, opts: Parameters<Browser['newContext']>[0] = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[erreur page] ${e.message}`));
  return { ctx, page };
}

/** Le MJ crée une table, confirme la sauvegarde du lien MJ et passe la salle d'attente. */
export async function createTable(page: Page, name = 'Les Marches de Velmire') {
  await page.goto('./'); // relatif : marche aussi sur le site en ligne (…/squelette/)
  await page.mouse.click(10, 10); // passe l'écran d'entrée
  await page.getByRole('button', { name: 'Créer une table' }).click();
  await page.getByPlaceholder('Les Marches de Velmire').fill(name);
  await page.getByPlaceholder('Adam').fill('Adam');
  await page.getByRole('button', { name: 'Créer et entrer' }).click();
  const mjLink = await page.getByTestId('lien-mj').inputValue();
  const invite = await page.getByTestId('lien-invitation').inputValue();
  await expect(page.getByRole('button', { name: 'Continuer' })).toBeDisabled();
  await page.getByTestId('confirme-lien').check();
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Préparer le plateau' }).click();
  await waitSynced(page);
  return { mjLink, invite };
}

export async function joinTable(page: Page, invite: string, pseudo: string) {
  await page.goto(invite);
  await page.getByTestId('pseudo').fill(pseudo);
  await page.getByRole('button', { name: 'Entrer' }).click();
  await page.getByRole('button', { name: 'Voir le plateau' }).click();
  await waitSynced(page);
}

export async function waitSynced(page: Page) {
  await page.waitForFunction(() => {
    const w = window as unknown as Win;
    return w.__squelette?.snapshot.conn === 'en-ligne' && w.__squelette.snapshot.synced.includes('public');
  });
}

export const me = (page: Page) => page.evaluate(() => (window as unknown as Win).__squelette.snapshot.me);

export function docJson(page: Page, doc: string, map: string) {
  return page.evaluate(([d, m]) => (window as unknown as Win).__squelette.docs.get(d)?.getMap(m).toJSON() ?? null, [doc, map] as const);
}

export async function tokenIdByName(page: Page, name: string, doc = 'public'): Promise<string> {
  const handle = await page.waitForFunction(
    ([n, d]) => {
      const t = (window as unknown as Win).__squelette.docs.get(d)?.getMap('tokens').toJSON() as Record<string, { name: string }> | undefined;
      if (!t) return null;
      return Object.entries(t).find(([, v]) => v.name === n)?.[0] ?? null;
    },
    [name, doc] as const,
  );
  return (await handle.jsonValue()) as string;
}

export async function tokenScreen(page: Page, id: string) {
  const handle = await page.waitForFunction((tid) => (window as unknown as Win).__board?.screenPosition(tid), id);
  const p = (await handle.jsonValue()) as { x: number; y: number };
  const box = (await page.getByTestId('carte').boundingBox())!;
  return { x: box.x + p.x, y: box.y + p.y };
}

export const displayed = (page: Page, id: string) => page.evaluate((tid) => (window as unknown as Win).__board.displayedPosition(tid), id);
export const shownForm = (page: Page, id: string) => page.evaluate((tid) => (window as unknown as Win).__board.shownForm(tid), id);

export async function addTokenWithImage(page: Page, name: string, image: string, hidden = false) {
  await page.getByRole('button', { name: 'Ajouter un jeton' }).click();
  await page.getByTestId('image-jeton').setInputFiles(image);
  await page.getByTestId('nom-jeton').fill(name);
  if (hidden) await page.getByText('Caché aux joueurs').click();
  await page.getByRole('button', { name: 'Poser sur la carte' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Le joueur crée une rôdeuse elfe niveau 1 avec l'assistant (tableau standard). */
export async function createRanger(page: Page, name = 'Isaure') {
  await page.getByTestId('onglet-perso').click();
  await page.getByTestId('creer-personnage').click();
  await page.locator('.etapes button').first().click(); // un brouillon peut reprendre plus loin
  await page.getByLabel('Nom du personnage').fill(name);
  await page.getByText('Accorder au féminin').click();
  await page.getByRole('button', { name: 'Espèce →' }).click();
  await page.getByTestId('espece-elf').click();
  await page.getByLabel('Lignée').selectOption({ label: 'Lignée elfique : elfe sylvestre' });
  await page.getByRole('button', { name: 'Classe →' }).click();
  await page.getByTestId('classe-ranger').click();
  for (const s of ['perception', 'stealth', 'survival']) await page.getByTestId(`competence-${s}`).click();
  await page.getByRole('button', { name: 'Historique →' }).click();
  await page.getByTestId('historique-soldier').click();
  await page.getByLabel('Caractéristique à +2').selectOption({ label: 'Dextérité' });
  await page.getByLabel('Caractéristique à +1').selectOption({ label: 'Constitution' });
  await page.getByRole('button', { name: 'Caractéristiques →' }).click();
  const place: [string, string][] = [['Dextérité', '15'], ['Constitution', '14'], ['Sagesse', '13'], ['Force', '12'], ['Intelligence', '10'], ['Charisme', '8']];
  for (const [a, v] of place) await page.getByLabel(`Valeur de ${a}`).selectOption(v);
  await page.getByRole('button', { name: 'Équipement →' }).click();
  await page.getByRole('button', { name: 'Histoire et arcs →' }).click();
  await page.getByRole('button', { name: 'Créer le personnage' }).click();
  await expect(page.getByTestId('fiche-perso')).toBeVisible();
}

/** Tous les documents reçus par ce navigateur, en texte (pour vérifier qu'un secret n'y est pas). */
export function allData(page: Page) {
  return page.evaluate(() => {
    type D = { getMap: (n: string) => { toJSON: () => unknown }; getArray: (n: string) => { toJSON: () => unknown } };
    const w = window as unknown as { __squelette: { docs: Map<string, D> } };
    const maps = ['table', 'scenes', 'tokens', 'sheets', 'sheetsPub', 'revealed', 'secrets', 'combat', 'combatHidden', 'homebrew', 'walls'];
    const arrays = ['rolls', 'chat', 'handouts'];
    const out: Record<string, unknown> = {};
    for (const [n, d] of w.__squelette.docs) {
      const o: Record<string, unknown> = {};
      for (const m of maps) o[m] = d.getMap(m).toJSON();
      for (const a of arrays) o[a] = d.getArray(a).toJSON();
      out[n] = o;
    }
    return JSON.stringify(out);
  });
}
