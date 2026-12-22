import { test, expect, type Page } from '@playwright/test';
import { createTable, docJson, joinTable, me, newPage } from './helpers';

/* Étape 5 : ambiance — sons, musique, lumières, jour et nuit (cahier, section 8). */

type W = {
  __squelette: { docs: Map<string, unknown> };
  __model: {
    addToken: (doc: unknown, data: Record<string, unknown>) => string;
    newToken: (sceneId: string, p: Record<string, unknown>) => Record<string, unknown>;
    addWalls: (doc: unknown, walls: unknown[]) => void;
    activeSceneId: (doc: unknown) => string;
    updateScene: (doc: unknown, id: string, patch: Record<string, unknown>) => void;
    updateToken: (pub: unknown, mj: unknown, id: string, patch: Record<string, unknown>) => void;
  };
  __board: {
    worldToScreen: (p: { x: number; y: number }) => { x: number; y: number };
    lightInfo: () => { darkness: number; target: number; weather: string; sources: { key: string; x: number; y: number; radius: number; poly: number }[] };
    seesPoint: (x: number, y: number) => boolean;
    displayedPosition: (id: string) => { x: number; y: number } | null;
  };
  __audio: {
    debug: () => {
      unlocked: boolean;
      personal: number;
      ambiance: string | null;
      tracks: { name: string; kind: string; target: number; gain: number; started: boolean }[];
      sfx: { name: string; at: number }[];
      zones: { id: string; name: string; target: number; gain: number }[];
    };
  };
};

const audioState = (page: Page) => page.evaluate(() => (window as unknown as W).__audio.debug());
const lightInfo = (page: Page) => page.evaluate(() => (window as unknown as W).__board.lightInfo());
const sees = (page: Page, x: number, y: number) => page.evaluate(([a, b]) => (window as unknown as W).__board.seesPoint(a, b), [x, y] as const);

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

function sceneSet(page: Page, patch: Record<string, unknown>) {
  return page.evaluate((p) => {
    const w = window as unknown as W;
    const pub = w.__squelette.docs.get('public');
    w.__model.updateScene(pub, w.__model.activeSceneId(pub), p);
  }, patch);
}

async function screenOf(page: Page, p: { x: number; y: number }) {
  const s = await page.evaluate((q) => (window as unknown as W).__board.worldToScreen(q), p);
  const box = (await page.getByTestId('carte').boundingBox())!;
  return { x: box.x + s.x, y: box.y + s.y };
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 25) {
  const a = await screenOf(page, from);
  const b = await screenOf(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
  await page.mouse.up();
}

const tokenPos = async (page: Page, id: string) => ((await docJson(page, 'public', 'tokens')) as Record<string, { x: number; y: number }>)[id];

test('Sons : ambiance en fondu, bruitage touche 1, zones sonores, volume de chacun', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const joueur = await newPage(browser);
  await joinTable(joueur.page, invite, 'Bran');
  const bran = (await me(joueur.page))!;
  await joueur.page.mouse.click(5, 5); // un geste : le son est permis

  // 1. Le MJ lance « La tour de guet » : le joueur entend musique et pluie, avec un fondu.
  await mj.page.getByTestId('onglet-sons').click();
  await expect(mj.page.getByTestId('lancer-La tour de guet')).toBeVisible();
  await mj.page.getByTestId('lancer-La tour de guet').click();
  await expect.poll(async () => (await audioState(joueur.page)).ambiance).toBe('La tour de guet');
  await expect.poll(async () => (await audioState(joueur.page)).tracks.filter((t) => t.started).length, { timeout: 15_000 }).toBe(3);
  const early = await audioState(joueur.page);
  const music = early.tracks.find((t) => t.kind === 'musique')!;
  const rain = early.tracks.find((t) => t.name === 'Pluie')!;
  expect(music).toBeTruthy();
  expect(rain).toBeTruthy();
  // Fondu : le volume monte progressivement jusqu'à sa valeur.
  expect(rain.gain).toBeLessThan(rain.target);
  await expect.poll(async () => (await audioState(joueur.page)).tracks.find((t) => t.name === 'Pluie')!.gain, { timeout: 8000 }).toBeGreaterThan(0.59);
  const mid = (await audioState(joueur.page)).tracks.find((t) => t.kind === 'musique')!;
  expect(mid.gain).toBeGreaterThan(0.45);

  // 2. La touche 1 joue « Hurlement » chez tous en moins d'une demi-seconde.
  await mj.page.locator('.carte canvas').click({ position: { x: 600, y: 120 } });
  const before = (await audioState(joueur.page)).sfx.length;
  const t0 = await mj.page.evaluate(() => Date.now());
  await mj.page.keyboard.press('1');
  await expect.poll(async () => (await audioState(joueur.page)).sfx.length, { timeout: 2000 }).toBe(before + 1);
  const s = (await audioState(joueur.page)).sfx.at(-1)!;
  expect(s.name).toBe('Hurlement');
  expect(s.at - t0).toBeLessThan(500);

  // 3. Zone « porte qui grince » : un jeton qui entre déclenche le son une seule fois.
  const tok = await addToken(mj.page, 'Bran', 245, 245, [bran.id]);
  await mj.page.keyboard.press('z');
  await drag(mj.page, { x: 805, y: 245 }, { x: 1105, y: 245 }, 10);
  await expect(mj.page.getByTestId('zone-choisie')).toBeVisible();
  await expect.poll(async () => Object.keys((await docJson(joueur.page, 'public', 'soundZones')) ?? {}).length).toBe(1);
  await mj.page.keyboard.press('v');
  const sfxBefore = (await audioState(joueur.page)).sfx.filter((x) => x.name === 'Porte qui grince').length;
  await joueur.page.waitForFunction((id) => (window as unknown as W).__board.displayedPosition(id), tok);
  await drag(joueur.page, { x: 245, y: 245 }, { x: 805, y: 245 });
  await expect.poll(async () => (await tokenPos(mj.page, tok)).x).toBeGreaterThan(700);
  await expect.poll(async () => (await audioState(joueur.page)).sfx.filter((x) => x.name === 'Porte qui grince').length).toBe(sfxBefore + 1);
  await expect.poll(async () => (await audioState(mj.page)).sfx.filter((x) => x.name === 'Porte qui grince').length).toBe(1);
  // On sort et on rentre : plus rien.
  await joueur.page.waitForTimeout(1200);
  await drag(joueur.page, { x: 805, y: 245 }, { x: 245, y: 245 });
  await joueur.page.waitForTimeout(1200);
  await drag(joueur.page, { x: 245, y: 245 }, { x: 805, y: 245 });
  await joueur.page.waitForTimeout(1500);
  expect((await audioState(joueur.page)).sfx.filter((x) => x.name === 'Porte qui grince').length).toBe(sfxBefore + 1);

  // 4. Zone « selon la distance » : le son monte quand le jeton du joueur s'approche.
  await mj.page.getByLabel('Déclenchement').selectOption('distance');
  await mj.page.getByLabel('Son de la zone').selectOption({ label: 'Feu de camp' });
  await joueur.page.waitForTimeout(1200);
  await drag(joueur.page, { x: 805, y: 245 }, { x: 245, y: 245 });
  await expect.poll(async () => (await audioState(joueur.page)).zones.length).toBe(1);
  await joueur.page.waitForTimeout(1500);
  const far = (await audioState(joueur.page)).zones[0].target;
  expect(far).toBeLessThan(0.01);
  await drag(joueur.page, { x: 245, y: 245 }, { x: 595, y: 245 });
  await expect.poll(async () => (await audioState(joueur.page)).zones[0].target, { timeout: 5000 }).toBeGreaterThan(Math.max(0.03, far * 5));
  const near = (await audioState(joueur.page)).zones[0].target;
  await joueur.page.waitForTimeout(1200);
  await drag(joueur.page, { x: 595, y: 245 }, { x: 805, y: 245 });
  await expect.poll(async () => (await audioState(joueur.page)).zones[0].target, { timeout: 5000 }).toBeGreaterThan(near + 0.5);

  // 5. Chacun règle son volume sans changer celui des autres.
  const mjVol = (await audioState(mj.page)).personal;
  await joueur.page.getByTestId('mon-volume').click();
  await joueur.page.getByTestId('curseur-volume').fill('0.2');
  expect((await audioState(joueur.page)).personal).toBeCloseTo(0.2);
  await mj.page.waitForTimeout(500);
  expect((await audioState(mj.page)).personal).toBe(mjVol);

  await mj.ctx.close();
  await joueur.ctx.close();
});

test('Lumières : lanterne qui suit le jeton avec ombres, nuit sans vision dans le noir, jour ↔ nuit chez tous', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const joueur = await newPage(browser);
  await joinTable(joueur.page, invite, 'Bran');
  const bran = (await me(joueur.page))!;

  // Brouillard dynamique ; un mur vertical près de la lanterne.
  await sceneSet(mj.page, { fogMode: 'dynamique' });
  await mj.page.evaluate(() => {
    const w = window as unknown as W;
    const pub = w.__squelette.docs.get('public');
    w.__model.addWalls(pub, [{ sceneId: w.__model.activeSceneId(pub), x1: 1520, y1: 200, x2: 1520, y2: 1000, kind: 'plein', open: false, locked: false }]);
  });
  // Bran (sans vision dans le noir, sans lumière) et sa lanterne (portée par un second jeton).
  const sans = await addToken(mj.page, 'Bran', 315, 315, [bran.id]);
  const porteur = await addToken(mj.page, 'Lanterne de Bran', 1225, 595, [bran.id], { light: { bright: 9, dim: 9, color: '#ffc46b', flicker: false } });

  // Le curseur jour ↔ nuit assombrit la carte progressivement chez tous.
  await expect.poll(async () => (await lightInfo(joueur.page)).sources.length).toBe(1);
  await mj.page.getByTestId('onglet-scene').click();
  await mj.page.getByRole('button', { name: 'Nuit', exact: true }).click();
  await expect.poll(async () => (await lightInfo(joueur.page)).target).toBe(0.9);
  const d1 = (await lightInfo(joueur.page)).darkness;
  expect(d1).toBeLessThan(0.9);
  await expect.poll(async () => (await lightInfo(joueur.page)).darkness, { timeout: 5000 }).toBeCloseTo(0.9, 2);
  await expect.poll(async () => (await lightInfo(mj.page)).darkness, { timeout: 5000 }).toBeCloseTo(0.9, 2);

  // La lanterne éclaire avec ombres portées : devant le mur oui, derrière non.
  await expect.poll(() => sees(joueur.page, 900, 595)).toBe(true);
  expect(await sees(joueur.page, 1650, 595)).toBe(false);
  // De nuit, le jeton sans vision dans le noir ne voit que ce qui est éclairé.
  expect(await sees(joueur.page, 315, 900)).toBe(false);
  // Une torche posée par le MJ éclaire un coin : il le voit.
  await mj.page.evaluate(() => {
    const w = window as unknown as W & { __squelette: { docs: Map<string, { getMap: (n: string) => { set: (k: string, v: unknown) => void } }> } };
    const pub = w.__squelette.docs.get('public')!;
    pub.getMap('lights').set('torche1', { sceneId: w.__model.activeSceneId(pub), name: 'Torche', x: 315, y: 1100, bright: 3, dim: 3, color: '#ff9a3c', flicker: true });
  });
  await expect.poll(() => sees(joueur.page, 315, 900)).toBe(true);
  expect(await sees(joueur.page, 100, 700)).toBe(false);
  // Avec la vision dans le noir (18 m), il voit autour de lui.
  await mj.page.evaluate((id) => {
    const w = window as unknown as W;
    w.__model.updateToken(w.__squelette.docs.get('public'), w.__squelette.docs.get('mj'), id, { darkvision: 18 });
  }, sans);
  await expect.poll(() => sees(joueur.page, 100, 700)).toBe(true);

  // La lanterne suit le jeton : le joueur le déplace, la lumière part avec lui.
  await drag(joueur.page, { x: 1225, y: 595 }, { x: 1225, y: 175 });
  await expect.poll(async () => (await lightInfo(mj.page)).sources.find((s) => s.key === `t:${porteur}`)?.y, { timeout: 6000 }).toBe(175);
  await expect.poll(() => sees(joueur.page, 900, 595)).toBe(true);
  expect(await sees(joueur.page, 1225, 1200)).toBe(false);

  // Le jour revient : tout ce qui est en vue redevient visible.
  await mj.page.getByRole('button', { name: 'Jour', exact: true }).click();
  await expect.poll(async () => (await lightInfo(joueur.page)).darkness, { timeout: 5000 }).toBeCloseTo(0, 2);
  await expect.poll(() => sees(joueur.page, 1650, 175)).toBe(true);

  await mj.ctx.close();
  await joueur.ctx.close();
});
