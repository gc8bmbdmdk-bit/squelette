import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { test, expect } from '@playwright/test';
import { createTable, docJson, FIX, joinTable, newPage } from './helpers';

/* Options secondaires (cahier 6.19) : import Universal VTT, détection des murs. */

/** PNG en niveaux de gris : sombre partout, sauf un rectangle clair (une pièce). */
function roomPng(w: number, h: number, room: [number, number, number, number]): Buffer {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const inside = x >= room[0] && x < room[2] && y >= room[1] && y < room[3];
      // Un peu de « texture » pour ressembler à un dessin.
      raw[y * (w + 1) + 1 + x] = inside ? 200 + ((x * 7 + y * 3) % 40) : 15 + ((x + y) % 20);
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8 bits
  ihdr[9] = 0; // niveaux de gris
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('Import d’une carte Universal VTT : image, grille, murs, portes et lumières', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page, 'Import UVTT');
  const pl = await newPage(browser);
  await joinTable(pl.page, invite, 'Brann');

  const uvtt = {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 12, y: 8 }, pixels_per_grid: 64 },
    line_of_sight: [[{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 8 }, { x: 0, y: 8 }, { x: 0, y: 0 }]],
    objects_line_of_sight: [],
    portals: [{ position: { x: 6, y: 4 }, bounds: [{ x: 6, y: 3.5 }, { x: 6, y: 4.5 }], rotation: 0, closed: true, freestanding: false }],
    lights: [{ position: { x: 3, y: 3 }, range: 4, intensity: 1, color: 'ffffaa55', shadows: true }],
    image: readFileSync(`${FIX}/ours.png`).toString('base64'),
  };
  await mj.page.getByTestId('import-carte').setInputFiles({ name: 'crypte.dd2vtt', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(uvtt)) });
  await expect(mj.page.getByText('Carte importée : 4 murs, 1 portes, 1 lumières.')).toBeVisible({ timeout: 15_000 });

  const scenes = (await docJson(mj.page, 'public', 'scenes')) as Record<string, { map: { width: number; height: number } | null; grid: { size: number }; fogMode: string }>;
  const sc = Object.values(scenes).find((s) => s.map);
  expect(sc).toBeTruthy();
  expect(sc!.map).toMatchObject({ width: 768, height: 512 });
  expect(sc!.grid.size).toBe(64);
  expect(sc!.fogMode).toBe('dynamique');
  const walls = Object.values((await docJson(mj.page, 'public', 'walls')) as Record<string, { kind: string; x1: number; y1: number; x2: number; y2: number }>);
  expect(walls.filter((w) => w.kind === 'plein')).toHaveLength(4);
  expect(walls.find((w) => w.kind === 'porte')).toMatchObject({ x1: 384, y1: 224, x2: 384, y2: 288 });
  const lights = Object.values((await docJson(mj.page, 'public', 'lights')) as Record<string, { x: number; y: number; bright: number; dim: number; color: string }>);
  expect(lights).toEqual([expect.objectContaining({ x: 192, y: 192, bright: 3, dim: 3, color: '#ffaa55' })]);

  // La scène vide a été remplie : c'est la scène active, le joueur voit la carte.
  await expect(pl.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee', { timeout: 10_000 });

  // Fichier abîmé : message clair, rien n'est créé.
  await mj.page.getByTestId('import-carte').setInputFiles({ name: 'abime.uvtt', mimeType: 'application/json', buffer: Buffer.from('{"resolution":{}}') });
  await expect(mj.page.getByText('Le fichier ne donne pas la taille de la carte.')).toBeVisible();
  expect(Object.keys((await docJson(mj.page, 'public', 'scenes')) as object)).toHaveLength(Object.keys(scenes).length);
});

test('Détection automatique des murs sur une carte', async ({ browser }) => {
  const mj = await newPage(browser);
  await createTable(mj.page, 'Détection');
  const m = mj.page;
  // Carte 700 × 560, grille de 70 px par défaut : la pièce va de (140, 105) à (490, 385).
  await m.getByTestId('import-carte').setInputFiles({ name: 'salle.png', mimeType: 'image/png', buffer: roomPng(700, 560, [140, 105, 490, 385]) });
  await expect(m.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee', { timeout: 10_000 });
  await m.getByRole('button', { name: 'Murs et portes (W)' }).click();
  await m.getByTestId('detecter-murs').click();
  await expect(m.getByText('4 murs détectés. Vérifie-les et ajoute les portes à la main.')).toBeVisible();
  const walls = async () => Object.values((await docJson(m, 'public', 'walls')) as Record<string, { x1: number; y1: number; x2: number; y2: number; auto?: boolean }>);
  const w = await walls();
  expect(w).toHaveLength(4);
  expect(w.every((x) => x.auto)).toBe(true);
  expect(w).toContainEqual(expect.objectContaining({ x1: 140, y1: 105, x2: 490, y2: 105 }));
  expect(w).toContainEqual(expect.objectContaining({ x1: 490, y1: 105, x2: 490, y2: 385 }));
  const scenes = (await docJson(m, 'public', 'scenes')) as Record<string, { fogMode: string }>;
  expect(Object.values(scenes)[0].fogMode).toBe('dynamique');

  // Relancer remplace la détection précédente (pas de doublons) ; « Effacer » les enlève toutes.
  await m.getByTestId('detecter-murs').click();
  await expect.poll(async () => (await walls()).length).toBe(4);
  await m.getByTestId('annuler-detection').click();
  await expect.poll(async () => (await walls()).length).toBe(0);
});

test('Brouillard : niveaux prêts à l’emploi et brume naturelle', async ({ browser }) => {
  const mj = await newPage(browser);
  await createTable(mj.page, 'Brume');
  const m = mj.page;
  await m.getByTestId('mode-brouillard').selectOption('dynamique');
  const scene = async () => Object.values((await docJson(m, 'public', 'scenes')) as Record<string, { fogOpacity?: number; fogExplored?: number; fogMist?: boolean }>)[0];
  await m.getByRole('group', { name: 'Épaisseur du brouillard' }).getByRole('button', { name: 'Brume', exact: true }).click();
  await expect.poll(async () => [(await scene()).fogOpacity, (await scene()).fogExplored]).toEqual([0.78, 0.4]);
  await expect(m.getByRole('button', { name: 'Brume', exact: true, pressed: true })).toBeVisible();
  await m.getByRole('button', { name: 'Noir', exact: true }).click();
  await expect.poll(async () => (await scene()).fogOpacity).toBe(1);
  // Brume animée active par défaut, on peut la couper.
  await expect(m.getByTestId('brume-animee')).toBeChecked();
  await m.getByTestId('brume-animee').uncheck();
  await expect.poll(async () => (await scene()).fogMist).toBe(false);
});
