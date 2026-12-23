import { test, expect, type Browser, type Page } from '@playwright/test';
import { createTable, docJson, joinTable, me, newPage, tokenIdByName } from './helpers';

/* Étape 2 : brouillard, murs et vision (cahier, section 8). */

type W = {
  __squelette: { docs: Map<string, unknown> };
  __model: {
    addToken: (doc: unknown, data: Record<string, unknown>) => string;
    newToken: (sceneId: string, p: Record<string, unknown>) => Record<string, unknown>;
    addWalls: (doc: unknown, walls: unknown[]) => void;
    activeSceneId: (doc: unknown) => string;
    updateScene: (doc: unknown, id: string, patch: Record<string, unknown>) => void;
  };
  __board: {
    tokenShown: (id: string) => boolean;
    doorScreen: (id: string) => { x: number; y: number } | null;
    worldToScreen: (p: { x: number; y: number }) => { x: number; y: number };
    fogInfo: () => { visible: boolean; opacity: number | null; mode: string | null; walls: number };
    fogStats: (reset?: boolean) => { n: number; avg: number };
  };
};

interface Wall { x1: number; y1: number; x2: number; y2: number; kind: string; open?: boolean; locked?: boolean }

/** Le MJ pose des murs (données directes : le tracé à la souris a son propre test). */
function addWalls(page: Page, walls: Wall[]) {
  return page.evaluate((ws) => {
    const w = window as unknown as W;
    const pub = w.__squelette.docs.get('public');
    const scene = w.__model.activeSceneId(pub);
    w.__model.addWalls(pub, ws.map((x) => ({ open: false, locked: false, ...x, sceneId: scene })));
  }, walls);
}

/** Le MJ pose un jeton ; owners = identifiants des joueurs qui le contrôlent. */
function addToken(page: Page, name: string, x: number, y: number, owners: string[] = [], extra: Record<string, unknown> = {}) {
  return page.evaluate(
    ([n, px, py, o, e]) => {
      const w = window as unknown as W;
      const pub = w.__squelette.docs.get('public');
      const scene = w.__model.activeSceneId(pub);
      return w.__model.addToken(pub, w.__model.newToken(scene, { name: n, x: px, y: py, owners: o, kind: o.length ? 'pj' : 'ennemi', ...e }));
    },
    [name, x, y, owners, extra] as const,
  );
}

const shown = (page: Page, id: string) => page.evaluate((t) => (window as unknown as W).__board.tokenShown(t), id);
const fogInfo = (page: Page) => page.evaluate(() => (window as unknown as W).__board.fogInfo());

async function screenOf(page: Page, p: { x: number; y: number }) {
  const s = await page.evaluate((q) => (window as unknown as W).__board.worldToScreen(q), p);
  const box = (await page.getByTestId('carte').boundingBox())!;
  return { x: box.x + s.x, y: box.y + s.y };
}

async function doorOf(page: Page, id: string) {
  const h = await page.waitForFunction((d) => (window as unknown as W).__board.doorScreen(d), id);
  const p = (await h.jsonValue()) as { x: number; y: number };
  const box = (await page.getByTestId('carte').boundingBox())!;
  return { x: box.x + p.x, y: box.y + p.y };
}

/** Glisse un jeton d'un point de la carte à un autre, par petits pas. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const a = await screenOf(page, from);
  const b = await screenOf(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 10, a.y + ((b.y - a.y) * i) / 10);
  await page.mouse.up();
}

const tokenPos = async (page: Page, id: string) => ((await docJson(page, 'public', 'tokens')) as Record<string, { x: number; y: number }>)[id];
const wallsOf = async (page: Page) => (await docJson(page, 'public', 'walls')) as Record<string, Wall>;

test('Murs tracés à la souris, clic après clic, puis porte ouverte et fermée par le MJ', async ({ browser }) => {
  const mj = await newPage(browser);
  await createTable(mj.page);
  await mj.page.keyboard.press('w');
  await expect(mj.page.getByRole('toolbar', { name: 'Type de mur' })).toBeVisible();
  for (const p of [{ x: 700, y: 700 }, { x: 1120, y: 700 }, { x: 1120, y: 1120 }]) {
    const s = await screenOf(mj.page, p);
    await mj.page.mouse.click(s.x, s.y);
  }
  await mj.page.keyboard.press('Escape'); // termine le tracé
  await expect.poll(async () => Object.keys(await wallsOf(mj.page)).length).toBe(2);
  const walls = Object.values(await wallsOf(mj.page));
  // Accroché à la grille (cases de 70 px)
  expect(walls.every((w) => [w.x1, w.y1, w.x2, w.y2].every((v) => v % 70 === 0))).toBe(true);
  // Le premier mur active le brouillard de la scène
  await expect.poll(async () => (await fogInfo(mj.page)).mode).toBe('dynamique');

  // Une porte
  await mj.page.getByRole('button', { name: 'Porte', exact: true }).click();
  for (const p of [{ x: 980, y: 560 }, { x: 1260, y: 560 }]) { // bien dans le cadre, loin des autres murs
    const s = await screenOf(mj.page, p);
    await mj.page.mouse.click(s.x, s.y);
  }
  await mj.page.keyboard.press('Escape');
  await expect.poll(async () => Object.values(await wallsOf(mj.page)).filter((w) => w.kind === 'porte').length).toBe(1);
  const [doorId] = Object.entries(await wallsOf(mj.page)).find(([, w]) => w.kind === 'porte')!;

  // Retour à l'outil Déplacer : un clic sur la porte l'ouvre, un autre la ferme
  await mj.page.keyboard.press('Escape');
  await mj.page.keyboard.press('v');
  const d = await doorOf(mj.page, doorId);
  await mj.page.mouse.click(d.x, d.y);
  await expect.poll(async () => (await wallsOf(mj.page))[doorId].open).toBe(true);
  await mj.page.waitForTimeout(500); // sinon les deux clics comptent comme un double-clic
  await mj.page.mouse.click(d.x, d.y);
  await expect.poll(async () => (await wallsOf(mj.page))[doorId].open).toBe(false);

  // Sélection d'un mur à l'outil Murs, puis suppression avec Suppr
  await mj.page.keyboard.press('w');
  const mid = await screenOf(mj.page, { x: 910, y: 700 });
  await mj.page.mouse.click(mid.x, mid.y);
  await expect(mj.page.getByTestId('fiche-mur')).toBeVisible();
  await mj.page.keyboard.press('Delete');
  await expect.poll(async () => Object.keys(await wallsOf(mj.page)).length).toBe(2);

  // Brouillard à la main : un rectangle révélé, un coup de pinceau caché, puis tout effacé
  await mj.page.keyboard.press('b');
  await mj.page.getByRole('button', { name: 'Rectangle' }).click();
  const r1 = await screenOf(mj.page, { x: 1400, y: 300 });
  const r2 = await screenOf(mj.page, { x: 1900, y: 700 });
  await mj.page.mouse.move(r1.x, r1.y);
  await mj.page.mouse.down();
  await mj.page.mouse.move(r2.x, r2.y, { steps: 8 });
  await mj.page.mouse.up();
  await mj.page.getByRole('button', { name: 'Cacher' }).click();
  await mj.page.getByRole('button', { name: 'Pinceau' }).click();
  await mj.page.mouse.move(r1.x, r1.y);
  await mj.page.mouse.down();
  await mj.page.mouse.move(r2.x, r2.y, { steps: 8 });
  await mj.page.mouse.up();
  const shapes = async () => Object.values(((await docJson(mj.page, 'public', 'fogShapes')) ?? {}) as Record<string, { op: string; shape: string }>);
  await expect.poll(async () => (await shapes()).map((x) => `${x.op}:${x.shape}`).sort()).toEqual(['cacher:pinceau', 'reveler:rect']);
  await mj.page.keyboard.press('Escape');
  await mj.page.getByRole('button', { name: 'Effacer le tracé manuel' }).click();
  await expect.poll(async () => (await shapes()).length).toBe(0);
  await mj.ctx.close();
});

/** Trois navigateurs (MJ, Isaure, Oriane), une pièce fermée à porte, une fenêtre et sept jetons. */
async function visionTable(browser: Browser, at: { brann: number; goule: number } = { brann: 455, goule: 945 }) {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const isaure = await newPage(browser);
  await joinTable(isaure.page, invite, 'Isaure');
  const oriane = await newPage(browser);
  await joinTable(oriane.page, invite, 'Oriane');
  const idI = (await me(isaure.page))!.id;
  const idO = (await me(oriane.page))!.id;
  await mj.page.getByTestId('mode-brouillard').selectOption('dynamique');

  // Pièce fermée de 6 cases ; porte à gauche. Fenêtre et mur plein plus loin.
  await addWalls(mj.page, [
    { x1: 700, y1: 700, x2: 1120, y2: 700, kind: 'plein' },
    { x1: 1120, y1: 700, x2: 1120, y2: 1120, kind: 'plein' },
    { x1: 1120, y1: 1120, x2: 700, y2: 1120, kind: 'plein' },
    { x1: 700, y1: 1120, x2: 700, y2: 980, kind: 'plein' },
    { x1: 700, y1: 840, x2: 700, y2: 700, kind: 'plein' },
    { x1: 700, y1: 840, x2: 700, y2: 980, kind: 'porte' },
    { x1: 1540, y1: 210, x2: 1540, y2: 700, kind: 'fenetre' },
    { x1: 1260, y1: 770, x2: 1820, y2: 770, kind: 'plein' },
  ]);
  const doorId = Object.entries(await wallsOf(mj.page)).find(([, w]) => w.kind === 'porte')![0];
  const sight = { sightRange: 9 }; // 6 cases
  const brann = await addToken(mj.page, 'Brann', at.brann, 945, [idI], sight);
  const wren = await addToken(mj.page, 'Wren', 1365, 455, [idI], sight);
  const kael = await addToken(mj.page, 'Kael', 2485, 2485, [idO], sight);
  const mira = await addToken(mj.page, 'Mira', 2625, 2485, [idO], sight);
  const goule = await addToken(mj.page, 'Goule', at.goule, 945);
  const loup = await addToken(mj.page, 'Loup', 1715, 455);
  const rat = await addToken(mj.page, 'Rat', 2485, 2695);
  await tokenIdByName(isaure.page, 'Rat');
  await tokenIdByName(oriane.page, 'Rat');
  return { mj, isaure, oriane, idI, doorId, brann, wren, kael, mira, goule, loup, rat };
}

test('Vision : pièce fermée, porte, fenêtre, collisions, zones explorées, deux joueurs', async ({ browser }) => {
  const { mj, isaure, oriane, idI, doorId, brann, wren, kael, mira, goule, loup, rat } = await visionTable(browser);

  // Pièce fermée : Brann, dehors, ne voit pas la goule
  await expect.poll(() => shown(isaure.page, brann)).toBe(true);
  await expect.poll(() => shown(isaure.page, goule)).toBe(false);
  // Fenêtre : Wren voit le loup derrière
  await expect.poll(() => shown(isaure.page, loup)).toBe(true);
  // Chacun son brouillard : Isaure ne voit pas le rat, Oriane le voit ; chacun voit ses deux jetons
  await expect.poll(() => shown(oriane.page, rat)).toBe(true);
  expect(await shown(isaure.page, rat)).toBe(false);
  expect(await shown(oriane.page, kael)).toBe(true);
  expect(await shown(oriane.page, mira)).toBe(true);
  expect(await shown(oriane.page, goule)).toBe(false);
  expect(await shown(oriane.page, loup)).toBe(false);
  expect(await shown(isaure.page, wren)).toBe(true);
  // Le MJ voit tout
  expect(await shown(mj.page, goule)).toBe(true);
  expect(await shown(mj.page, rat)).toBe(true);

  // Porte trop loin pour Isaure : elle ne s'ouvre pas
  const dI = await doorOf(isaure.page, doorId);
  await isaure.page.mouse.click(dI.x, dI.y);
  await expect(isaure.page.locator('.notif', { hasText: 'Approche' })).toBeVisible();
  expect((await wallsOf(mj.page))[doorId].open).toBe(false);

  // Brann s'approche et ouvre : la vue s'étend aussitôt
  await drag(isaure.page, { x: 455, y: 945 }, { x: 665, y: 945 });
  await expect.poll(async () => (await tokenPos(mj.page, brann)).x).toBe(665);
  const dI2 = await doorOf(isaure.page, doorId);
  const t0 = Date.now();
  await isaure.page.mouse.click(dI2.x, dI2.y);
  await expect.poll(() => shown(isaure.page, goule), { intervals: [20] }).toBe(true);
  console.log(`Porte ouverte : la goule apparaît chez Isaure en ${Date.now() - t0} ms`);

  // Le MJ referme : la pièce reste grise (explorée) mais la goule n'y est plus montrée
  const dM = await doorOf(mj.page, doorId);
  await mj.page.mouse.click(dM.x, dM.y);
  await expect.poll(() => shown(isaure.page, goule)).toBe(false);
  await expect
    .poll(async () => Object.keys(((await docJson(mj.page, 'public', 'explored')) ?? {}) as Record<string, string>).some((k) => k.endsWith(`|${idI}`)), { timeout: 5000 })
    .toBe(true);

  // Collisions : porte fermée, mur plein, fenêtre
  await drag(isaure.page, { x: 665, y: 945 }, { x: 945, y: 945 });
  await isaure.page.waitForTimeout(400);
  expect((await tokenPos(mj.page, brann)).x).toBeLessThan(700);
  await drag(isaure.page, { x: 1365, y: 455 }, { x: 1785, y: 455 });
  await isaure.page.waitForTimeout(400);
  expect((await tokenPos(mj.page, wren)).x).toBeLessThan(1540);
  const wx = (await tokenPos(mj.page, wren)).x;
  await drag(isaure.page, { x: wx, y: 455 }, { x: wx, y: 1015 });
  await isaure.page.waitForTimeout(400);
  expect((await tokenPos(mj.page, wren)).y).toBeLessThan(770);

  // Le MJ, lui, traverse les murs
  await drag(mj.page, { x: 945, y: 945 }, { x: 385, y: 945 });
  await expect.poll(async () => (await tokenPos(mj.page, goule)).x).toBeLessThan(700);

  await Promise.all([mj.ctx.close(), isaure.ctx.close(), oriane.ctx.close()]);
});

test('Opacité du brouillard et vue joueurs du MJ, deux joueurs', async ({ browser }) => {
  // Brann devant la porte, la goule sortie de la pièce : comme après la visite du test précédent.
  const { mj, isaure, oriane, brann, wren, kael, mira, goule, loup, rat } = await visionTable(browser, { brann: 665, goule: 385 });
  await expect.poll(() => shown(isaure.page, goule)).toBe(true);

  // Opacité : celle des joueurs et celle du MJ sont séparées
  await mj.page.keyboard.press('Escape');
  expect((await fogInfo(mj.page)).opacity).toBeCloseTo(0.35);
  expect((await fogInfo(isaure.page)).opacity).toBeCloseTo(1);
  await mj.page.getByLabel('Opacité du brouillard pour les joueurs').fill('0.6');
  await expect.poll(async () => (await fogInfo(isaure.page)).opacity).toBeCloseTo(0.6);
  expect((await fogInfo(mj.page)).opacity).toBeCloseTo(0.35);
  await mj.page.getByLabel('Opacité du brouillard pour le MJ').fill('0.7');
  await expect.poll(async () => (await fogInfo(mj.page)).opacity).toBeCloseTo(0.7);
  expect((await fogInfo(isaure.page)).opacity).toBeCloseTo(0.6);

  // Vue joueurs : le MJ voit exactement ce que voit Isaure, puis Oriane
  const espion = await mj.page.evaluate(() => {
    const w = window as unknown as W;
    const scene = w.__model.activeSceneId(w.__squelette.docs.get('public'));
    return w.__model.addToken(w.__squelette.docs.get('mj'), w.__model.newToken(scene, { name: 'Espion', x: 665, y: 1015 }));
  }); // près de Brann mais caché aux joueurs
  await expect.poll(() => shown(mj.page, espion)).toBe(true);
  const all = [brann, wren, kael, mira, goule, loup, rat, espion];
  for (const [who, page] of [['Isaure', isaure.page], ['Oriane', oriane.page]] as const) {
    await mj.page.getByTestId('vue-joueurs').selectOption({ label: `Vue de ${who}` });
    await expect(mj.page.getByTestId('bandeau-vue')).toContainText(who);
    await mj.page.waitForTimeout(300);
    for (const id of all) expect(await shown(mj.page, id), `${who} / ${id}`).toBe(await shown(page, id));
    expect((await fogInfo(mj.page)).opacity).toBeCloseTo(0.6);
  }
  await mj.page.getByRole('button', { name: 'Revenir à ma vue' }).click();
  await expect(mj.page.getByTestId('bandeau-vue')).toHaveCount(0);

  await Promise.all([mj.ctx.close(), isaure.ctx.close(), oriane.ctx.close()]);
});

/** Temps moyen (ms) d'un travail fixe, sans rapport avec l'appli : dessin 2D et calcul. Il mesure la vitesse de la machine. */
const machineTime = (page: Page) =>
  page.evaluate(async () => {
    const mk = () => Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
    const [a, b] = [mk(), mk()];
    const [ga, gb] = [a.getContext('2d')!, b.getContext('2d')!];
    ga.fillStyle = '#123';
    ga.fillRect(0, 0, 512, 512);
    const times: number[] = [];
    let sink = 0;
    for (let k = 0; k < 15; k++) {
      await new Promise((ok) => requestAnimationFrame(ok));
      const t0 = performance.now();
      for (let i = 0; i < 4; i++) gb.drawImage(a, 0, 0);
      sink += gb.getImageData(k, k, 1, 1).data[3];
      for (let i = 1; i < 100_000; i++) sink += Math.atan2(i, k + 1);
      times.push(performance.now() - t0);
    }
    return sink ? times.reduce((x, y) => x + y, 0) / times.length : 0;
  });

test('Performances : 200 segments de murs et 50 jetons', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const pl = await newPage(browser);
  await joinTable(pl.page, invite, 'Isaure');
  const idI = (await me(pl.page))!.id;
  await mj.page.getByTestId('mode-brouillard').selectOption('dynamique');

  // 200 segments : un labyrinthe de petites pièces
  const walls: Wall[] = [];
  for (let i = 0; walls.length < 200; i++) {
    const cx = 140 + (i % 10) * 280;
    const cy = 140 + Math.floor(i / 10) * 280;
    walls.push({ x1: cx, y1: cy, x2: cx + 210, y2: cy, kind: 'plein' });
    walls.push({ x1: cx, y1: cy, x2: cx, y2: cy + 140, kind: i % 3 ? 'plein' : 'fenetre' });
  }
  await addWalls(mj.page, walls);
  const ids: string[] = [];
  for (let i = 0; i < 50; i++) ids.push(await addToken(mj.page, `J${i}`, 245 + (i % 10) * 280, 245 + Math.floor(i / 10) * 280, i < 10 ? [idI] : []));
  await tokenIdByName(pl.page, 'J49');
  await expect.poll(async () => (await fogInfo(pl.page)).walls).toBe(200);

  // Le joueur fait glisser un de ses jetons pendant 2 s ; on compte les images affichées
  const fps = pl.page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let n = 0;
        const t0 = performance.now();
        const step = () => {
          n++;
          if (performance.now() - t0 < 2000) requestAnimationFrame(step);
          else resolve((n * 1000) / (performance.now() - t0));
        };
        requestAnimationFrame(step);
      }),
  );
  await pl.page.waitForTimeout(500);
  await pl.page.evaluate(() => (window as unknown as W).__board.fogStats(true));
  const a = await screenOf(pl.page, { x: 245, y: 245 });
  await pl.page.mouse.move(a.x, a.y);
  await pl.page.mouse.down();
  const until = Date.now() + 2000;
  let k = 0;
  while (Date.now() < until) {
    k++;
    await pl.page.mouse.move(a.x + 20 * Math.sin(k / 6), a.y + 20 * Math.cos(k / 6));
  }
  await pl.page.mouse.up();
  const f = await fps;
  const st = await pl.page.evaluate(() => (window as unknown as W).__board.fogStats());
  console.log(`200 murs, 50 jetons : brouillard recalculé ${st.n} fois, ${st.avg.toFixed(1)} ms en moyenne ; ${f.toFixed(1)} images/s dans le navigateur de test (sans carte graphique)`);
  const ref = await machineTime(pl.page);
  // Les machines de GitHub vont du simple au triple : la limite de 8 ms vaut pour une machine où ce travail prend REF_MS.
  const REF_MS = 4.1;
  const adjusted = st.avg / Math.max(1, ref / REF_MS);
  console.log(`Travail témoin : ${ref.toFixed(1)} ms ; brouillard ramené à une machine normale : ${adjusted.toFixed(1)} ms`);
  // Une image à 60 i/s dure 16,7 ms : le brouillard doit en prendre moins de la moitié.
  expect(st.n).toBeGreaterThan(5);
  expect(adjusted).toBeLessThan(8);
  await Promise.all([mj.ctx.close(), pl.ctx.close()]);
});
