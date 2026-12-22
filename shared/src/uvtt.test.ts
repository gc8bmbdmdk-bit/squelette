import { describe, expect, it } from 'vitest';
import { base64ToBytes, parseUvtt, sniffImage, uvttColor, isUvttName } from './uvtt';

// PNG 1×1 transparent
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const sample = {
  format: 0.3,
  resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 8 }, pixels_per_grid: 50 },
  line_of_sight: [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }], [{ x: 2, y: 2 }, { x: 2, y: 2 }]],
  objects_line_of_sight: [[{ x: 4, y: 4 }, { x: 5, y: 4 }]],
  portals: [{ position: { x: 3, y: 0 }, bounds: [{ x: 2.5, y: 0 }, { x: 3.5, y: 0 }], closed: true }],
  lights: [{ position: { x: 5, y: 5 }, range: 4, intensity: 1, color: 'ffff8800' }, { position: { x: 1, y: 1 }, range: 0 }],
  image: PNG,
};

describe('Universal VTT', () => {
  it('reconnaît les extensions', () => {
    expect(isUvttName('donjon.dd2vtt')).toBe(true);
    expect(isUvttName('x.UVTT')).toBe(true);
    expect(isUvttName('x.png')).toBe(false);
  });
  it('décode le base64 et reconnaît le PNG', () => {
    const b = base64ToBytes('data:image/png;base64,' + PNG);
    expect(sniffImage(b)).toBe('image/png');
    expect(b.length).toBe(Math.floor((PNG.replace(/=/g, '').length * 3) / 4));
  });
  it('convertit cases → pixels, murs, portes, lumières', () => {
    const m = parseUvtt(JSON.stringify(sample));
    expect(m.width).toBe(500);
    expect(m.height).toBe(400);
    expect(m.gridSize).toBe(50);
    const plein = m.walls.filter((w) => w.kind === 'plein');
    expect(plein).toHaveLength(3); // 2 segments + 1 objet ; le segment de longueur nulle est ignoré
    expect(plein[1]).toMatchObject({ x1: 500, y1: 0, x2: 500, y2: 400 });
    const portes = m.walls.filter((w) => w.kind === 'porte');
    expect(portes).toEqual([{ x1: 125, y1: 0, x2: 175, y2: 0, kind: 'porte', open: false, locked: false }]);
    expect(m.lights).toEqual([{ x: 250, y: 250, range: 4, color: '#ff8800' }]);
  });
  it('tient compte de l’origine', () => {
    const m = parseUvtt(JSON.stringify({ ...sample, resolution: { ...sample.resolution, map_origin: { x: 1, y: 1 } } }));
    expect(m.lights[0]).toMatchObject({ x: 200, y: 200 });
  });
  it('refuse un fichier sans image ou illisible', () => {
    expect(() => parseUvtt('pas du json')).toThrow();
    expect(() => parseUvtt(JSON.stringify({ ...sample, image: '' }))).toThrow(/image/);
  });
  it('couleurs', () => {
    expect(uvttColor('ff112233')).toBe('#112233');
    expect(uvttColor('abcdef')).toBe('#abcdef');
    expect(uvttColor(undefined)).toBe('#ffd9a0');
  });
});
