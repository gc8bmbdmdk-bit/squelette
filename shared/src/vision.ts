import type { Point } from './types';

/** Types de murs (cahier 6.6). */
export type WallKind = 'plein' | 'fenetre' | 'rideau' | 'porte';

export interface WallData {
  sceneId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: WallKind;
  /** Portes seulement */
  open?: boolean;
  locked?: boolean;
  /** Posé par la détection automatique (pour pouvoir l'annuler d'un coup). */
  auto?: boolean;
}

export interface Segment { a: Point; b: Point }

export const WALL_LABELS: Record<WallKind, string> = {
  plein: 'Mur plein',
  fenetre: 'Fenêtre (bloque le passage, pas la vue)',
  rideau: 'Rideau (bloque la vue, pas le passage)',
  porte: 'Porte',
};

/** Le mur bloque-t-il la vue ? */
export function blocksSight(w: Pick<WallData, 'kind' | 'open'>): boolean {
  if (w.kind === 'porte') return !w.open;
  return w.kind === 'plein' || w.kind === 'rideau';
}

/** Le mur bloque-t-il le passage ? */
export function blocksMove(w: Pick<WallData, 'kind' | 'open'>): boolean {
  if (w.kind === 'porte') return !w.open;
  return w.kind === 'plein' || w.kind === 'fenetre';
}

export const toSegment = (w: WallData): Segment => ({ a: { x: w.x1, y: w.y1 }, b: { x: w.x2, y: w.y2 } });

const EPS = 1e-9;

function cross(ax: number, ay: number, bx: number, by: number) {
  return ax * by - ay * bx;
}

/**
 * Intersection de [p, p2] avec [a, b]. Renvoie t (position le long de p→p2, entre 0 et 1) ou null.
 */
export function segmentHit(p: Point, p2: Point, a: Point, b: Point): number | null {
  const rx = p2.x - p.x;
  const ry = p2.y - p.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const den = cross(rx, ry, sx, sy);
  if (Math.abs(den) < EPS) return null; // parallèles
  const qpx = a.x - p.x;
  const qpy = a.y - p.y;
  const t = cross(qpx, qpy, sx, sy) / den;
  const u = cross(qpx, qpy, rx, ry) / den;
  if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) return t;
  return null;
}

/**
 * Collision d'un déplacement : renvoie le point atteint avant le premier mur bloquant
 * (un peu en retrait), ou `to` si le chemin est libre.
 */
export function clampMove(from: Point, to: Point, walls: Segment[], margin = 2): { point: Point; blocked: boolean } {
  let best = 1;
  for (const w of walls) {
    const t = segmentHit(from, to, w.a, w.b);
    if (t !== null && t < best) best = t;
  }
  if (best >= 1) return { point: to, blocked: false };
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  const back = len > 0 ? Math.max(0, best - margin / len) : 0;
  return { point: { x: from.x + (to.x - from.x) * back, y: from.y + (to.y - from.y) * back }, blocked: true };
}

/** Un trajet complet traverse-t-il un mur ? */
export function pathBlocked(points: Point[], walls: Segment[]): boolean {
  for (let i = 1; i < points.length; i++) if (clampMove(points[i - 1], points[i], walls, 0).blocked) return true;
  return false;
}

/** Premier indice dont la valeur atteint `v` dans une liste triée. */
function firstAtLeast(sorted: number[], v: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Polygone de visibilité depuis `origin` : on lance des rayons vers chaque extrémité de mur
 * (et un peu à côté), arrêtés par le mur le plus proche. Le résultat est limité par `radius`
 * (distance de vue) et par le rectangle `bounds` (la carte).
 */
export function visibilityPolygon(
  origin: Point,
  segments: Segment[],
  bounds: { x: number; y: number; w: number; h: number },
  radius = Infinity,
): Point[] {
  const segs: Segment[] = [];
  const { x, y, w, h } = bounds;
  const corners = [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
  for (let i = 0; i < 4; i++) segs.push({ a: corners[i], b: corners[(i + 1) % 4] });
  const limited = Number.isFinite(radius);
  // On ne garde que les murs proches (gain de temps avec beaucoup de murs).
  const r2 = limited ? (radius + 2) ** 2 : Infinity;
  for (const s of segments) {
    if (limited && distSqToSegment(origin, s.a, s.b) > r2) continue;
    segs.push(s);
  }

  // Rayons vers chaque extrémité (une seule fois par point), de part et d'autre.
  const angles: number[] = [];
  const seen = new Set<string>();
  for (const s of segs) {
    for (const p of [s.a, s.b]) {
      const k = `${p.x},${p.y}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const dx = p.x - origin.x;
      const dy = p.y - origin.y;
      if (limited && dx * dx + dy * dy > r2) continue; // au-delà de la portée : le cercle suffit
      const a = Math.atan2(dy, dx);
      angles.push(a - 1e-4, a, a + 1e-4);
    }
  }
  // Limite de portée : 64 rayons réguliers dessinent le cercle.
  const N = 64;
  if (limited) for (let i = 0; i < N; i++) angles.push(-Math.PI + (i / N) * Math.PI * 2);
  angles.sort((a, b) => a - b);

  const far = limited ? radius * 2 + 10 : (w + h) * 2;
  const tCircle = limited ? radius / far : Infinity;
  const rays: number[] = [];
  for (const a of angles) if (!rays.length || Math.abs(a - rays[rays.length - 1]) >= 1e-7) rays.push(a);
  const dirs = rays.map((a) => ({ x: origin.x + Math.cos(a) * far, y: origin.y + Math.sin(a) * far }));
  const best = new Float64Array(rays.length).fill(tCircle);
  const test = (s: Segment, from: number, to: number) => {
    for (let i = firstAtLeast(rays, from); i < rays.length && rays[i] <= to; i++) {
      const t = segmentHit(origin, dirs[i], s.a, s.b);
      if (t !== null && t < best[i] && t > 1e-7) best[i] = t;
    }
  };
  // Un mur n'arrête que les rayons compris entre ses deux extrémités : inutile de tester les autres.
  const MARGIN = 1e-6;
  for (const s of segs) {
    const a = Math.atan2(s.a.y - origin.y, s.a.x - origin.x);
    const b = Math.atan2(s.b.y - origin.y, s.b.x - origin.x);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    if (distSqToSegment(origin, s.a, s.b) < 1) test(s, -Infinity, Infinity); // œil collé au mur : angles peu sûrs
    else if (hi - lo <= Math.PI) {
      test(s, lo - MARGIN, hi + MARGIN);
      // Extrémité pile à la coupure -π / π : les rayons de l'autre côté comptent aussi.
      if (lo - MARGIN < -Math.PI) test(s, lo - MARGIN + 2 * Math.PI, Infinity);
      if (hi + MARGIN > Math.PI) test(s, -Infinity, hi + MARGIN - 2 * Math.PI);
    } else {
      test(s, hi - MARGIN, Infinity);
      test(s, -Infinity, lo + MARGIN);
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < rays.length; i++) {
    if (best[i] === Infinity) continue;
    out.push({ x: origin.x + (dirs[i].x - origin.x) * best[i], y: origin.y + (dirs[i].y - origin.y) * best[i] });
  }
  return out;
}

export function distSqToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const x = a.x + t * dx - p.x;
  const y = a.y + t * dy - p.y;
  return x * x + y * y;
}

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Zones de brouillard manuel (cahier 6.6) : révéler ou cacher une forme. */
export interface FogShape {
  id: string;
  sceneId: string;
  op: 'reveler' | 'cacher';
  shape: 'pinceau' | 'rect' | 'poly';
  points: Point[];
  /** Rayon du pinceau, en pixels de carte */
  radius?: number;
}

export type FogMode = 'aucun' | 'dynamique' | 'manuel';

/** Carte des zones explorées : grille de bits, encodée en base64. */
export function exploredGrid(width: number, height: number) {
  const cell = Math.max(8, Math.ceil(Math.max(width, height) / 256));
  return { cell, cols: Math.ceil(width / cell), rows: Math.ceil(height / cell) };
}

export function bitsToBase64(bits: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bits.length; i += 0x8000) s += String.fromCharCode(...bits.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBits(b64: string, size: number): Uint8Array {
  const out = new Uint8Array(size);
  try {
    const bin = atob(b64);
    for (let i = 0; i < Math.min(bin.length, size); i++) out[i] = bin.charCodeAt(i);
  } catch {
    /* donnée abîmée : on repart de zéro */
  }
  return out;
}

/**
 * Zones explorées enregistrées avec la taille du monde (« 3000x3000:base64 »).
 * Sans cette taille, une grille relue alors que la carte n'était pas encore chargée
 * (autre taille, donc autre nombre de colonnes) se décalait en bandes diagonales et
 * révélait la carte au joueur après un rechargement.
 */
export function encodeExplored(bits: Uint8Array, width: number, height: number): string {
  return `${Math.round(width)}x${Math.round(height)}:${bitsToBase64(bits)}`;
}

/** Relit des zones explorées pour un monde de width × height. Grille d'une autre taille : convertie par position. */
export function decodeExplored(data: string, width: number, height: number): Uint8Array {
  const target = exploredGrid(width, height);
  const size = Math.ceil((target.cols * target.rows) / 8);
  const m = /^(\d+)x(\d+):(.*)$/s.exec(data);
  // Ancien format sans taille : illisible sans risque, on l'ignore.
  if (!m) return new Uint8Array(size);
  const sw = Number(m[1]);
  const sh = Number(m[2]);
  if (sw === Math.round(width) && sh === Math.round(height)) return base64ToBits(m[3], size);
  if (!sw || !sh) return new Uint8Array(size);
  const src = exploredGrid(sw, sh);
  const sbits = base64ToBits(m[3], Math.ceil((src.cols * src.rows) / 8));
  const out = new Uint8Array(size);
  for (let r = 0; r < target.rows; r++) {
    const y = (r + 0.5) * target.cell;
    const sr = Math.floor(y / src.cell);
    if (sr >= src.rows) break;
    for (let c = 0; c < target.cols; c++) {
      const x = (c + 0.5) * target.cell;
      const sc = Math.floor(x / src.cell);
      if (sc >= src.cols) break;
      const si = sr * src.cols + sc;
      if (sbits[si >> 3] & (1 << (si & 7))) {
        const i = r * target.cols + c;
        out[i >> 3] |= 1 << (i & 7);
      }
    }
  }
  return out;
}
