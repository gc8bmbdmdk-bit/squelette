import type { WallData } from './vision';

/**
 * Import des cartes « Universal VTT » (.uvtt, .dd2vtt, .df2vtt) : un fichier JSON
 * qui contient l'image (base64), la taille d'une case, les murs, les portes et les lumières.
 * Les coordonnées du fichier sont en cases ; on les convertit en pixels de la carte.
 */

interface UPoint { x: number; y: number }

export interface UvttLight {
  x: number;
  y: number;
  /** Portée en cases. */
  range: number;
  /** Couleur #rrggbb. */
  color: string;
}

export interface UvttMap {
  /** Image décodée (PNG, JPG ou WebP). */
  image: Uint8Array;
  imageType: string;
  width: number;
  height: number;
  /** Taille d'une case, en pixels de l'image. */
  gridSize: number;
  walls: Omit<WallData, 'sceneId'>[];
  lights: UvttLight[];
}

export class UvttError extends Error {}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pt = (v: unknown): UPoint | null => {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const x = num(o.x);
  const y = num(o.y);
  return x === null || y === null ? null : { x, y };
};

/** Décode du base64 (avec ou sans en-tête « data: »), sans dépendre du navigateur. */
export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/^data:[^,]*,/, '').replace(/[^A-Za-z0-9+/]/g, '');
  const table = new Int16Array(128).fill(-1);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < 64; i++) table[alphabet.charCodeAt(i)] = i;
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  let buf = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    buf = (buf << 6) | table[clean.charCodeAt(i)];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

/** Type d'image d'après ses premiers octets. */
export function sniffImage(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return null;
}

/** Couleur du fichier (« ffRRGGBB » ARGB ou « RRGGBB ») vers « #rrggbb ». */
export function uvttColor(c: unknown, fallback = '#ffd9a0'): string {
  if (typeof c !== 'string') return fallback;
  const h = c.replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{8}$/.test(h)) return '#' + h.slice(2);
  if (/^[0-9a-f]{6}$/.test(h)) return '#' + h;
  return fallback;
}

export const isUvttName = (name: string) => /\.(uvtt|dd2vtt|df2vtt)$/i.test(name);

/** Lit le texte JSON d'un fichier Universal VTT. Lève UvttError si le fichier n'est pas utilisable. */
export function parseUvtt(text: string): UvttMap {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UvttError('Ce fichier n’est pas un fichier Universal VTT lisible.');
  }
  if (!data || typeof data !== 'object') throw new UvttError('Fichier Universal VTT vide.');
  const res = (data.resolution ?? {}) as Record<string, unknown>;
  const ppg = num(res.pixels_per_grid);
  const size = pt(res.map_size);
  const origin = pt(res.map_origin) ?? { x: 0, y: 0 };
  if (!ppg || ppg <= 0 || !size) throw new UvttError('Le fichier ne donne pas la taille de la carte.');
  if (typeof data.image !== 'string' || !data.image) throw new UvttError('Le fichier ne contient pas d’image.');
  const image = base64ToBytes(data.image);
  const imageType = sniffImage(image);
  if (!imageType) throw new UvttError('L’image du fichier n’est ni en PNG, ni en JPG, ni en WebP.');

  const toPx = (p: UPoint) => ({ x: Math.round((p.x - origin.x) * ppg), y: Math.round((p.y - origin.y) * ppg) });
  const walls: UvttMap['walls'] = [];
  const addLines = (lines: unknown) => {
    if (!Array.isArray(lines)) return;
    for (const line of lines) {
      if (!Array.isArray(line)) continue;
      const pts = line.map(pt).filter((p): p is UPoint => !!p).map(toPx);
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (a.x === b.x && a.y === b.y) continue;
        walls.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, kind: 'plein' });
      }
    }
  };
  addLines(data.line_of_sight);
  addLines(data.objects_line_of_sight);
  if (Array.isArray(data.portals)) {
    for (const p of data.portals as Record<string, unknown>[]) {
      const bounds = Array.isArray(p?.bounds) ? p.bounds.map(pt).filter((x): x is UPoint => !!x) : [];
      if (bounds.length < 2) continue;
      const a = toPx(bounds[0]);
      const b = toPx(bounds[bounds.length - 1]);
      if (a.x === b.x && a.y === b.y) continue;
      walls.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, kind: 'porte', open: p.closed === false, locked: false });
    }
  }
  const lights: UvttLight[] = [];
  if (Array.isArray(data.lights)) {
    for (const l of data.lights as Record<string, unknown>[]) {
      const pos = pt(l?.position);
      const range = num(l?.range);
      if (!pos || !range || range <= 0) continue;
      const p = toPx(pos);
      lights.push({ x: p.x, y: p.y, range, color: uvttColor(l.color) });
    }
  }
  return {
    image,
    imageType,
    width: Math.round(size.x * ppg),
    height: Math.round(size.y * ppg),
    gridSize: Math.round(ppg),
    walls,
    lights,
  };
}
