import { describe, expect, it } from 'vitest';
import { cellLuminance, detectWalls, otsu } from './walldetect';

/** Carte de cols × rows cellules : sombre partout sauf un rectangle clair (une pièce). */
function room(cols: number, rows: number, x0: number, y0: number, x1: number, y1: number, speck = false) {
  const lum = new Uint8Array(cols * rows).fill(20);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) lum[y * cols + x] = 220;
  if (speck) lum[(y0 + 2) * cols + x0 + 2] = 10; // une tache sombre isolée (meuble)
  return lum;
}

describe('Détection des murs', () => {
  it('seuil d’Otsu entre deux groupes', () => {
    const h = new Array(256).fill(0);
    h[20] = 100;
    h[220] = 100;
    const t = otsu(h);
    expect(t).toBeGreaterThanOrEqual(20);
    expect(t).toBeLessThan(220);
  });
  it('une pièce rectangulaire donne 4 murs fusionnés', () => {
    const r = detectWalls(room(20, 16, 4, 3, 14, 11, true), 20, 16, { cell: 35 });
    expect(r.tooMany).toBe(false);
    expect(r.walls).toHaveLength(4);
    expect(r.walls).toContainEqual({ x1: 140, y1: 105, x2: 140, y2: 385 });
    expect(r.walls).toContainEqual({ x1: 140, y1: 105, x2: 490, y2: 105 });
  });
  it('image uniforme : aucun mur', () => {
    expect(detectWalls(new Uint8Array(100).fill(200), 10, 10, { cell: 10 }).walls).toEqual([]);
  });
  it('trop de murs : abandon signalé', () => {
    const lum = new Uint8Array(40 * 40);
    for (let k = 0; k < lum.length; k++) lum[k] = (Math.floor(k / 40) % 4 < 2) !== (k % 4 < 2) ? 255 : 0;
    const r = detectWalls(lum, 40, 40, { cell: 5, maxWalls: 10 });
    expect(r.tooMany).toBe(true);
    expect(r.walls).toEqual([]);
  });
  it('luminance moyenne par cellule', () => {
    const rgba = new Uint8Array(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      const v = i % 4 < 2 ? 0 : 255;
      rgba.set([v, v, v, 255], i * 4);
    }
    expect(Array.from(cellLuminance(rgba, 4, 4, 2, 2))).toEqual([0, 255, 0, 255]);
  });
});
