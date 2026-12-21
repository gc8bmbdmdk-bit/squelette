import type { GridSettings, Point } from './types';

const SQRT3 = Math.sqrt(3);

/** Centre de la case la plus proche (grille carrée ou hexagonale à sommet pointu). */
export function snapToGrid(p: Point, g: GridSettings, cells = 1): Point {
  if (g.type === 'aucune') return p;
  if (g.type === 'carree') {
    // Les jetons de 2×2 cases se placent sur une intersection, ceux d'une case au centre.
    const even = Math.round(cells) % 2 === 0;
    const shift = even ? 0 : g.size / 2;
    return {
      x: Math.round((p.x - g.offsetX - shift) / g.size) * g.size + g.offsetX + shift,
      y: Math.round((p.y - g.offsetY - shift) / g.size) * g.size + g.offsetY + shift,
    };
  }
  const c = hexRound(pixelToHex(p, g));
  return hexToPixel(c, g);
}

/** Rayon de l'hexagone (centre → sommet) pour une case de « largeur » size. */
export function hexRadius(g: GridSettings): number {
  return g.size / SQRT3;
}

export function pixelToHex(p: Point, g: GridSettings): { q: number; r: number } {
  const R = hexRadius(g);
  const x = p.x - g.offsetX;
  const y = p.y - g.offsetY;
  return { q: ((SQRT3 / 3) * x - (1 / 3) * y) / R, r: ((2 / 3) * y) / R };
}

export function hexToPixel(h: { q: number; r: number }, g: GridSettings): Point {
  const R = hexRadius(g);
  return { x: R * SQRT3 * (h.q + h.r / 2) + g.offsetX, y: R * 1.5 * h.r + g.offsetY };
}

export function hexRound(h: { q: number; r: number }): { q: number; r: number } {
  const s = -h.q - h.r;
  let q = Math.round(h.q);
  let r = Math.round(h.r);
  const rs = Math.round(s);
  const dq = Math.abs(q - h.q);
  const dr = Math.abs(r - h.r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) q = -r - rs;
  else if (dr > ds) r = -q - rs;
  return { q, r };
}

/**
 * Distance en cases entre deux points. Règles 2024 : une diagonale compte une case
 * (distance de Tchebychev) sur grille carrée ; distance hexagonale sur grille hex.
 */
export function cellDistance(a: Point, b: Point, g: GridSettings): number {
  if (g.type === 'hex') {
    const ha = hexRound(pixelToHex(a, g));
    const hb = hexRound(pixelToHex(b, g));
    const dq = ha.q - hb.q;
    const dr = ha.r - hb.r;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }
  const dx = Math.abs(b.x - a.x) / g.size;
  const dy = Math.abs(b.y - a.y) / g.size;
  if (g.type === 'aucune') return Math.hypot(dx, dy);
  return Math.max(Math.round(dx), Math.round(dy));
}

/** Longueur d'un chemin en mètres. */
export function pathMeters(points: Point[], g: GridSettings): number {
  let cells = 0;
  for (let i = 1; i < points.length; i++) cells += cellDistance(points[i - 1], points[i], g);
  return cells * g.unit;
}

export function formatMeters(m: number): string {
  const rounded = Math.round(m * 10) / 10;
  return `${rounded.toLocaleString('fr-FR')} m`;
}

/**
 * Alignement de la grille « en deux clics » : le MJ clique deux coins opposés d'une case
 * de la carte. On en déduit la taille de case et le décalage.
 */
export function gridFromTwoClicks(a: Point, b: Point, previous: GridSettings): GridSettings {
  const size = Math.max(8, (Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) / 2);
  const left = Math.min(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const mod = (v: number) => ((v % size) + size) % size;
  return { ...previous, size: Math.round(size * 100) / 100, offsetX: mod(left), offsetY: mod(top) };
}
