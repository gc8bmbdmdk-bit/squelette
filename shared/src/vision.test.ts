import { describe, expect, it } from 'vitest';
import { blocksMove, blocksSight, clampMove, pathBlocked, pointInPolygon, visibilityPolygon, type Segment } from './vision';

const room: Segment[] = [
  // Pièce fermée de 200×200 en (100,100) avec une porte en bas (segment séparé)
  { a: { x: 100, y: 100 }, b: { x: 300, y: 100 } },
  { a: { x: 300, y: 100 }, b: { x: 300, y: 300 } },
  { a: { x: 100, y: 300 }, b: { x: 180, y: 300 } },
  { a: { x: 220, y: 300 }, b: { x: 300, y: 300 } },
  { a: { x: 100, y: 100 }, b: { x: 100, y: 300 } },
];
const door: Segment = { a: { x: 180, y: 300 }, b: { x: 220, y: 300 } };
const bounds = { x: 0, y: 0, w: 1000, h: 1000 };

describe('types de murs', () => {
  it('plein, fenêtre, rideau, porte', () => {
    expect([blocksSight({ kind: 'plein' }), blocksMove({ kind: 'plein' })]).toEqual([true, true]);
    expect([blocksSight({ kind: 'fenetre' }), blocksMove({ kind: 'fenetre' })]).toEqual([false, true]);
    expect([blocksSight({ kind: 'rideau' }), blocksMove({ kind: 'rideau' })]).toEqual([true, false]);
    expect([blocksSight({ kind: 'porte', open: false }), blocksMove({ kind: 'porte', open: false })]).toEqual([true, true]);
    expect([blocksSight({ kind: 'porte', open: true }), blocksMove({ kind: 'porte', open: true })]).toEqual([false, false]);
  });
});

describe('vision', () => {
  const outside = { x: 200, y: 500 };
  const inside = { x: 200, y: 200 };
  it('porte fermée : on ne voit pas l’intérieur', () => {
    const poly = visibilityPolygon(outside, [...room, door], bounds);
    expect(pointInPolygon(inside, poly)).toBe(false);
    expect(pointInPolygon({ x: 600, y: 600 }, poly)).toBe(true);
  });
  it('porte ouverte : la vue entre dans la pièce, avec des ombres portées', () => {
    const poly = visibilityPolygon(outside, room, bounds);
    expect(pointInPolygon(inside, poly)).toBe(true);
    expect(pointInPolygon({ x: 120, y: 120 }, poly)).toBe(false); // coin caché derrière le mur
  });
  it('distance de vue limitée', () => {
    const poly = visibilityPolygon({ x: 500, y: 500 }, [], bounds, 100);
    expect(pointInPolygon({ x: 580, y: 500 }, poly)).toBe(true);
    expect(pointInPolygon({ x: 620, y: 500 }, poly)).toBe(false);
  });
});

describe('collisions', () => {
  it('un mur arrête le déplacement juste avant', () => {
    const r = clampMove({ x: 200, y: 500 }, { x: 200, y: 200 }, [{ a: { x: 0, y: 300 }, b: { x: 400, y: 300 } }]);
    expect(r.blocked).toBe(true);
    expect(r.point.y).toBeGreaterThan(300);
    expect(r.point.y).toBeLessThan(304);
  });
  it('chemin libre', () => {
    expect(pathBlocked([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], room)).toBe(false);
    expect(pathBlocked([{ x: 200, y: 500 }, { x: 200, y: 200 }], [...room, door])).toBe(true);
  });
});

describe('Zones explorées avec leur taille', () => {
  it('relit à l’identique pour la même taille', async () => {
    const { encodeExplored, decodeExplored, exploredGrid } = await import('./vision');
    const g = exploredGrid(4096, 4096);
    const bits = new Uint8Array(Math.ceil((g.cols * g.rows) / 8));
    bits[10] = 0xff;
    expect(decodeExplored(encodeExplored(bits, 4096, 4096), 4096, 4096)).toEqual(bits);
  });
  it('convertit par position quand la taille change (plus de bandes)', async () => {
    const { encodeExplored, decodeExplored, exploredGrid } = await import('./vision');
    // Monde de 3000 : on explore la case qui contient le point (1000, 1000).
    const a = exploredGrid(3000, 3000);
    const bits = new Uint8Array(Math.ceil((a.cols * a.rows) / 8));
    const i = Math.floor(1000 / a.cell) * a.cols + Math.floor(1000 / a.cell);
    bits[i >> 3] |= 1 << (i & 7);
    const out = decodeExplored(encodeExplored(bits, 3000, 3000), 4096, 4096);
    const b = exploredGrid(4096, 4096);
    const set: number[] = [];
    for (let k = 0; k < b.cols * b.rows; k++) if (out[k >> 3] & (1 << (k & 7))) set.push(k);
    expect(set.length).toBeGreaterThan(0);
    for (const k of set) {
      const x = (k % b.cols) * b.cell;
      const y = Math.floor(k / b.cols) * b.cell;
      expect(Math.abs(x - 1000)).toBeLessThan(2 * a.cell);
      expect(Math.abs(y - 1000)).toBeLessThan(2 * a.cell);
    }
  });
  it('ignore l’ancien format sans taille', async () => {
    const { decodeExplored } = await import('./vision');
    expect(decodeExplored('/////w==', 4096, 4096).every((v) => v === 0)).toBe(true);
  });
});
