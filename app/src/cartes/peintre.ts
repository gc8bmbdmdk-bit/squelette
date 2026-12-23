import { lightSpot, mapRandom, MAP_CELL, MAP_OBJECTS, type LaidObject, type MapLayout, type MapObjectType, type Side } from '@squelette/shared';

/**
 * Peintre de cartes : dessine un `MapLayout` vu du dessus, sans image ni service extérieur.
 * Chaque pixel a une hauteur et une couleur ; les objets sont des « pochoirs » qui montent sur le sol.
 * L'éclairage (jour rasant, flammes, ombres portées, creux assombris) est calculé à la fin d'après les hauteurs.
 * Fonction pure : elle tourne dans un worker (`peintre.worker.ts`), quelques secondes par carte.
 */

type Rgb = [number, number, number];
const S = MAP_CELL;

const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
/** Passage doux de 0 à 1 entre a et b (b peut être plus petit que a). */
const ramp = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** Couleur affichée → lumière linéaire. */
const hex = (h: string): Rgb => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2)) as Rgb;
/** Distance signée à un rectangle aux coins arrondis (négative dedans). */
const box = (u: number, v: number, w: number, h: number, r: number) => {
  const a = Math.abs(u) - w + r;
  const b = Math.abs(v) - h + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r;
};
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

const K = {
  pierre: hex('#7c7d80'),
  pierreBrune: hex('#77756f'),
  pierreFroide: hex('#6d737c'),
  mur: hex('#7f7d79'),
  murChaud: hex('#7d6f60'),
  roche: hex('#2a2a2e'),
  caverne: hex('#5f574d'),
  bois: hex('#6b4a30'),
  boisSombre: hex('#4a3222'),
  boisMort: hex('#7a6d60'),
  plancher: hex('#6e5139'),
  fer: hex('#3d3f45'),
  acier: hex('#c3c8cf'),
  os: hex('#d0c4a5'),
  rouge: hex('#7d1226'),
  galon: hex('#a89a80'),
  or: hex('#d9a53a'),
  sang: hex('#4a0610'),
  mousse: hex('#4d5a34'),
  terre: hex('#6a5540'),
  herbe: hex('#4c5a30'),
  herbeSeche: hex('#6d7040'),
  eau: hex('#16292e'),
  cire: hex('#cdbfa0'),
  terreCuite: hex('#7d5a45'),
  toile: hex('#8b7d66'),
  drap: hex('#a39c8e'),
  ardoise: hex('#4b4e57'),
  braise: [0.5, 0.16, 0.04] as Rgb,
};
const FEUILLAGES = {
  vert: ['#454f2e', '#384229', '#565d36', '#30392a'].map(hex),
  sombre: ['#3e4c30', '#2f3d2a', '#52603a'].map(hex),
  pourpre: ['#5e1a20', '#6e2325', '#48131b', '#7a3029'].map(hex),
};

export interface Painting {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

export function paintMap(L: MapLayout): Painting {
  const W = L.cols * S;
  const HH = L.rows * S;
  const N = W * HH;
  const outside = L.kind === 'exterieur';
  const H = new Float32Array(N);
  const R = new Float32Array(N);
  const G = new Float32Array(N);
  const B = new Float32Array(N);
  const shine = new Float32Array(N);
  /** Flammes et braises : lumière émise. */
  const glow = new Float32Array(N);

  const rnd = mapRandom(L.seed);
  const rr = (a: number, b: number) => a + rnd() * (b - a);

  // ---------- Bruits ----------
  const hash = (x: number, y: number, k = 0) => {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul((k + L.seed) | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const noise = (x: number, y: number, k: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    let u = x - i;
    let v = y - j;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const a = hash(i, j, k);
    const b = hash(i + 1, j, k);
    const c = hash(i, j + 1, k);
    const d = hash(i + 1, j + 1, k);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x: number, y: number, k: number, octaves = 4) => {
    let s = 0;
    let a = 0.5;
    let t = 0;
    for (let i = 0; i < octaves; i++) {
      s += a * noise(x, y, k + i);
      t += a;
      a *= 0.5;
      x *= 2.03;
      y *= 2.03;
    }
    return s / t;
  };
  /** Pavage de Voronoï : distance au centre, distance au bord entre deux pierres, numéro de la pierre (0 à 1). */
  const stone = { near: 0, edge: 0, id: 0 };
  const voronoi = (x: number, y: number, k: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    let d1 = 9;
    let d2 = 9;
    for (let a = -1; a < 2; a++)
      for (let b = -1; b < 2; b++) {
        const d = Math.hypot(i + a + 0.15 + 0.7 * hash(i + a, j + b, k) - x, j + b + 0.15 + 0.7 * hash(i + a, j + b, k + 1) - y);
        if (d < d1) {
          d2 = d1;
          d1 = d;
          stone.id = hash(i + a, j + b, k + 2);
        } else if (d < d2) d2 = d;
      }
    stone.near = d1;
    stone.edge = d2 - d1;
  };
  const grain = (i: number, j: number) => 0.72 + 0.56 * fbm(i / 9, j / 9, 50, 3);

  // ---------- Pinceaux ----------
  /** Couleur, éclat et brillance du prochain pixel posé par un pochoir. */
  let ink: Rgb = [0, 0, 0];
  let tone = 1;
  let gloss = 0;
  const put = (q: number, h: number, c: Rgb, m = 1, s = 0) => {
    H[q] = h;
    R[q] = c[0] * m;
    G[q] = c[1] * m;
    B[q] = c[2] * m;
    shine[q] = s;
  };
  /** Pochoir : `fn` donne la hauteur au point local (u, v), ou -1 pour ne rien poser. Le plus haut gagne. */
  const stamp = (x: number, y: number, radius: number, angle: number, fn: (u: number, v: number, i: number, j: number) => number, over = false) => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x1 = Math.min(W - 1, Math.floor(x + radius));
    const y1 = Math.min(HH - 1, Math.floor(y + radius));
    const x0 = Math.max(0, Math.floor(x - radius));
    for (let j = Math.max(0, Math.floor(y - radius)); j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const dx = i - x;
        const dy = j - y;
        gloss = 0;
        const h = fn(dx * c + dy * s, -dx * s + dy * c, i, j);
        const q = j * W + i;
        if (h >= 0 && (over || h > H[q])) put(q, h, ink, tone, gloss);
      }
  };
  /** Tache au sol (sang), sans relief. */
  const stain = (x: number, y: number, r: number, c: Rgb, alpha: number, k: number) => {
    for (let j = Math.max(0, Math.floor(y - r)); j < Math.min(HH, y + r); j++)
      for (let i = Math.max(0, Math.floor(x - r)); i < Math.min(W, x + r); i++) {
        const d = Math.hypot(i - x, j - y) / r + (fbm(i / 14, j / 14, k) - 0.5) * 1.5;
        const a = alpha * ramp(0.75, 0.55, d);
        const q = j * W + i;
        if (a <= 0 || H[q] > 14) continue;
        R[q] = mix(R[q], c[0], a);
        G[q] = mix(G[q], c[1], a);
        B[q] = mix(B[q], c[2], a);
        shine[q] = Math.max(shine[q], a * 0.5);
      }
  };
  const wood = (u: number, v: number, c: Rgb = K.bois, k = 0) => {
    ink = c;
    tone = 0.55 + 0.6 * fbm(u / 40 + k, v / 2.4, 100, 3);
  };
  /** Pastille bombée. */
  const dot = (x: number, y: number, r: number, h: number, c: Rgb, s = 0, m = 1) =>
    stamp(x, y, r + 1, 0, (u, v) => {
      const d = u * u + v * v;
      if (d > r * r) return -1;
      ink = c;
      tone = m;
      gloss = s;
      return h + Math.sqrt(r * r - d) * 0.8;
    });
  /** Bâton arrondi, d'un bout à l'autre (épaisseur et hauteur variables). */
  const stick = (x1: number, y1: number, r1: number, h1: number, x2: number, y2: number, r2: number, h2: number, c: Rgb, bark = true) => {
    const l = Math.hypot(x2 - x1, y2 - y1) || 1;
    stamp((x1 + x2) / 2, (y1 + y2) / 2, l / 2 + Math.max(r1, r2) + 2, Math.atan2(y2 - y1, x2 - x1), (u, v, i, j) => {
      const t = clamp(u / l + 0.5);
      const r = mix(r1, r2, t);
      const d = Math.hypot(u - (t - 0.5) * l, v);
      if (d > r) return -1;
      ink = c;
      tone = bark ? 0.45 + 0.8 * fbm(u / 18 + x1, v / 2.2, 101, 3) : 0.8 + 0.3 * fbm(i / 4, j / 4, 102, 2);
      return mix(h1, h2, t) + Math.sqrt(r * r - d * d) * 0.9;
    });
  };
  const rock = (x: number, y: number, r: number, h: number, c: Rgb = K.pierreBrune, flat = 1) => {
    const k = rnd() * 999;
    stamp(x, y, r * 1.5, rnd() * 6, (u, v, i, j) => {
      v *= flat;
      const a = Math.atan2(v, u);
      const d = Math.hypot(u, v) / (r * (0.78 + 0.4 * noise(Math.cos(a) * 1.6 + k, Math.sin(a) * 1.6 + k, 7)));
      if (d > 1) return -1;
      voronoi((u / r) * 1.3 + k, (v / r) * 1.3, 110);
      ink = blend(c, K.mousse, ramp(0.52, 0.66, fbm(i / 16, j / 16, 113)) * (outside ? 0.75 : 0.25));
      tone = (0.6 + 0.5 * stone.id) * (0.6 + 0.8 * fbm(i / 6, j / 6, 111, 3));
      return h * Math.pow(1 - d * d * d, 0.6) * (0.8 + 0.3 * stone.id) + fbm(i / 5, j / 5, 112, 3) * 3;
    });
  };
  const flame = (x: number, y: number, r: number, h: number) =>
    stamp(x, y, r, 0, (u, v, i, j) => {
      const d = Math.hypot(u, v) / r + (fbm(i / 5, j / 5, 130) - 0.5) * 0.6;
      if (d > 1) return -1;
      voronoi(i / 6, j / 6, 131);
      ink = K.braise;
      tone = 0.6;
      glow[j * W + i] = 3.4 * Math.pow(1 - d, 0.8) * (0.25 + 0.9 * ramp(0.1, 0.5, stone.edge) + 0.5 * fbm(i / 4, j / 4, 132));
      return h;
    });

  // ---------- Sols ----------
  /** Dalle d'une case (ou deux, ou une demie) : les joints dessinent la grille du jeu. */
  function slab(i: number, j: number, q: number, wallDist: number) {
    const cx = Math.floor(i / S);
    const cy = Math.floor(j / S);
    let x = i - cx * S;
    let y = j - cy * S;
    let a = S;
    let b = S;
    let id = cx * 31 + cy * 977;
    const pair = Math.floor(i / S / 2);
    const t = hash(cx, cy, 9);
    if (hash(pair, cy, 12) < 0.2) {
      a = 2 * S;
      x = i - pair * 2 * S;
      id = pair * 77 + cy * 13;
    } else if (t < 0.22) {
      b = S / 2;
      id += y > b ? 5000 : 0;
      y %= b;
    } else if (t < 0.42) {
      a = S / 2;
      id += x > a ? 9000 : 0;
      x %= a;
    }
    const e = Math.min(x, a - x, y, b - y) + (fbm(i / 7, j / 7, 20, 3) - 0.5) * 7;
    const r1 = hash(id, 3, 1);
    const r2 = hash(id, 4, 1);
    const r3 = hash(id, 5, 1);
    let h = 4 * ramp(0, 6, e) + r1 * 2.5 + (x / a - 0.5) * (r2 - 0.5) * 4 + (y / b - 0.5) * (r3 - 0.5) * 4 + fbm(i / 11, j / 11, 30) * 2.6 + fbm(i / 3, j / 3, 31, 2) * 0.9;
    let m = (0.62 + 0.5 * r1) * (0.6 + 0.8 * fbm(i / 38, j / 38, 33)) * (0.8 + 0.4 * fbm(i / 4, j / 4, 34, 2));
    if (r2 > 0.6) {
      voronoi(i / 46 + fbm(i / 20, j / 20, 40) * 0.8, j / 46 + fbm(i / 20, j / 20, 41) * 0.8, 42 + (id & 7));
      const crack = ramp(0.045, 0, stone.edge);
      h -= 3 * crack;
      m *= 1 - 0.6 * crack;
    }
    const joint = ramp(5, 0, e);
    m *= 1 - 0.72 * joint;
    const moss = ramp(0.56, 0.7, fbm(i / 60, j / 60, 60)) * (0.25 + 0.75 * joint) * 0.8;
    const base = r3 > 0.5 ? K.pierreFroide : r3 > 0.2 ? K.pierre : K.pierreBrune;
    put(q, h - joint * 1.5, blend(base, K.mousse, moss * 0.8), m * mix(0.6, 1, ramp(0, 26, wallDist)), 0.12);
  }
  /** Plancher : lames d'un quart de case, posées en quinconce. */
  function planks(i: number, j: number, q: number, wallDist: number) {
    const w = S / 4;
    const row = Math.floor(j / w);
    const len = S * (2 + Math.floor(hash(row, 1, 13) * 2));
    const shift = Math.floor(hash(row, 2, 13) * 4) * S * 0.5;
    const col = Math.floor((i + shift) / len);
    const x = i + shift - col * len;
    const y = j - row * w;
    const tint = hash(row, col, 14);
    const e = Math.min(y, w - y, x, len - x) + (fbm(i / 9, j / 3, 15, 2) - 0.5) * 1.6;
    const joint = ramp(1.8, 0, e);
    const vein = fbm(i / 46 + tint * 40, j / 2.6 + tint * 9, 16, 3);
    let m = (0.6 + 0.55 * tint) * (0.6 + 0.75 * vein) * (0.75 + 0.5 * fbm(i / 60, j / 60, 17));
    if (Math.hypot(Math.min(x, len - x) - 6, y - w / 2) < 1.7) m *= 0.35; // clous
    put(q, 2.5 + tint * 1.6 + vein * 1.2 - joint * 3, K.plancher, m * (1 - 0.75 * joint) * mix(0.6, 1, ramp(0, 24, wallDist)), 0.1);
  }
  /** Sol de caverne : roche usée, terre et cailloux, avec un joint discret sur la grille. */
  function cave(i: number, j: number, q: number, wallDist: number) {
    voronoi(i / 62 + fbm(i / 30, j / 30, 18) * 1.4, j / 62 + fbm(i / 30, j / 30, 19) * 1.4, 21);
    const crack = ramp(0.05, 0, stone.edge);
    const dirt = ramp(0.45, 0.62, fbm(i / 70, j / 70, 22));
    let h = fbm(i / 34, j / 34, 23) * 9 + fbm(i / 7, j / 7, 24, 3) * 3 - crack * 3 * (1 - dirt);
    let m = (0.55 + 0.35 * stone.id * (1 - dirt)) * (0.55 + 0.9 * fbm(i / 13, j / 13, 25)) * (1 - 0.5 * crack * (1 - dirt));
    voronoi(i / 12, j / 12, 26);
    if (stone.id > 0.8 && stone.near < 0.32) {
      h += 4 * ramp(0.32, 0.1, stone.near);
      m *= 1.35;
    }
    const ex = i % S;
    const ey = j % S;
    m *= 1 - 0.3 * ramp(2.5, 0, Math.min(ex, S - ex, ey, S - ey) + (fbm(i / 9, j / 9, 27, 2) - 0.5) * 3);
    put(q, h, blend(K.caverne, K.terre, dirt * 0.7), m * mix(0.55, 1, ramp(0, 34, wallDist)), 0.1);
  }

  function groundInside() {
    const isCave = L.kind === 'grotte';
    // Sol case par case ; seules les salles rondes demandent un test au pixel.
    const cells = new Uint8Array(L.cols * L.rows);
    const fill = (r: { x: number; y: number; w: number; h: number }) => {
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) cells[y * L.cols + x] = 1;
    };
    const rounds = L.rooms.filter((r) => r.round).map((r) => ({ x: (r.x + r.w / 2) * S, y: (r.y + r.h / 2) * S, r: (r.w * S) / 2 }));
    L.rooms.filter((r) => !r.round).forEach(fill);
    L.corridors.forEach(fill);
    const rects = L.rooms.filter((r) => !r.round);
    const segs = L.walls.map((s) => [s.x1 * S, s.y1 * S, s.x2 * S, s.y2 * S] as const);
    for (let cy = 0; cy < L.rows; cy++)
      for (let cx = 0; cx < L.cols; cx++) {
        const near = segs.filter((s) => segDist((cx + 0.5) * S, (cy + 0.5) * S, ...s) < 3 * S);
        const room = isCave ? rects.find((r) => cx >= r.x && cy >= r.y && cx < r.x + r.w && cy < r.y + r.h) : undefined;
        for (let j = cy * S; j < (cy + 1) * S; j++)
          for (let i = cx * S; i < (cx + 1) * S; i++) {
            const q = j * W + i;
            const inside = cells[cy * L.cols + cx] === 1 || rounds.some((r) => Math.hypot(i - r.x, j - r.y) < r.r);
            let dist = 3 * S;
            for (const s of near) dist = Math.min(dist, segDist(i, j, ...s));
            // Caverne : les angles des salles sont arrondis.
            const ca = room ? Math.abs(i - (room.x + room.w / 2) * S) - (room.w * S) / 2 + S * 1.1 : 0;
            const cb = room ? Math.abs(j - (room.y + room.h / 2) * S) - (room.h * S) / 2 + S * 1.1 : 0;
            const d = ca > 0 && cb > 0 ? Math.max(-dist, Math.hypot(ca, cb) - S * 1.1) : inside ? -dist : dist;
            const w = fbm(i / 22, j / 22, 3, 3) - 0.5;
            const rough = isCave ? 34 * (fbm(i / 34, j / 34, 4, 4) - 0.42) : 7 * w;
            if (d + rough < 0) {
              if (isCave) cave(i, j, q, dist);
              else if (L.kind === 'interieur') planks(i, j, q, dist);
              else slab(i, j, q, dist);
            } else if (!isCave && d + w * 8 < S * 0.44) {
              // Murs : moellons.
              voronoi((i / S) * 2.5 + w * 0.5, (j / S) * 2.5, 70);
              put(q, 50 + 7 * ramp(0, 0.22, stone.edge) + stone.id * 6 + fbm(i / 8, j / 8, 71, 3) * 5, L.kind === 'interieur' ? K.murChaud : K.mur, (0.34 + 0.42 * stone.id) * ramp(-0.05, 0.16, stone.edge) * (0.7 + 0.6 * fbm(i / 14, j / 14, 72)) + 0.03);
            } else {
              const r = fbm(i / 40, j / 40, 80, 5);
              const crack = Math.abs(fbm(i / 26, j / 26, 85) - 0.5);
              const seen = ramp(S * (isCave ? 1.5 : 2.2), S * (isCave ? 0.1 : 0.4), d);
              // En grotte, la paroi est la roche elle-même, plus claire au bord du vide.
              const c = isCave ? blend(K.roche, K.caverne, seen * 0.75) : K.roche;
              put(q, 44 + r * 22 - ramp(0.04, 0, crack) * 6, c, (0.25 + 0.9 * r) * (0.06 + 0.94 * seen) * (1 - 0.6 * ramp(0.03, 0, crack)));
            }
          }
      }
  }

  /** Distance (en pixels) au bord des zones dégagées : négative dedans. */
  const openDist = (x: number, y: number) => {
    let d = 1e9;
    for (const r of L.rooms) {
      const u = x - (r.x + r.w / 2) * S;
      const v = y - (r.y + r.h / 2) * S;
      const [a, b] = [(r.w * S) / 2, (r.h * S) / 2];
      d = Math.min(d, r.round ? (Math.hypot(u / a, v / b) - 1) * Math.min(a, b) : box(u, v, a, b, S * 0.8));
    }
    return d;
  };
  const RIVER = S * 0.9;
  const lineField = (lines: [number, number][][], half: number, sign: number) => {
    // Calculé un pixel sur quatre puis lissé : ces distances varient lentement.
    const w = Math.ceil(W / 4) + 2;
    const h = Math.ceil(HH / 4) + 2;
    const g = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const wx = (fbm(x / 11, y / 11, 1) - 0.5) * 50 + (fbm(x / 2.3, y / 2.3, 4, 2) - 0.5) * 9;
        let d = 1e9;
        for (const l of lines) for (let k = 0; k + 1 < l.length; k++) d = Math.min(d, segDist(x * 4 + wx * sign, y * 4 + wx * 0.6, l[k][0] * S, l[k][1] * S, l[k + 1][0] * S, l[k + 1][1] * S));
        g[y * w + x] = d - half;
      }
    return (i: number, j: number) => {
      const x = clamp(i, 0, W - 1) / 4;
      const y = clamp(j, 0, HH - 1) / 4;
      const a = Math.floor(x);
      const b = Math.floor(y);
      const o = b * w + a;
      return mix(mix(g[o], g[o + 1], x - a), mix(g[o + w], g[o + w + 1], x - a), y - b);
    };
  };
  const river = L.river ? lineField([L.river], RIVER, 1) : () => 1e9;
  const path = L.paths.length ? lineField(L.paths, S * 0.55, -1) : () => 1e9;

  function groundOutside() {
    const paved = L.sol === 'pave';
    const grass = (x: number, y: number) => fbm(x / 50, y / 50, 15);
    const pave = (x: number, y: number) => (paved ? ramp(14, -14, Math.min(openDist(x, y), path(x, y)) + (fbm(x / 24, y / 24, 11, 3) - 0.5) * 60) : 0);
    for (let j = 0; j < HH; j++)
      for (let i = 0; i < W; i++) {
        const q = j * W + i;
        const dr = river(i, j);
        const dp = path(i, j);
        const n = fbm(i / 12, j / 12, 12);
        let h = n * 5 + fbm(i / 150, j / 150, 10) * 10 + fbm(i / 3, j / 3, 13, 2) * 1.5;
        let c = blend([K.terre[0] * 0.8, K.terre[1] * 0.8, K.terre[2] * 0.8], [K.herbe[0] * 0.75, K.herbe[1] * 0.75, K.herbe[2] * 0.75], ramp(0.3, 0.55, grass(i, j)));
        let m = 0.55 + 0.7 * n;
        let s = 0;
        const p = ramp(8, -22, dp + (n - 0.5) * 30);
        if (p > 0) {
          c = blend(c, [K.terre[0] * 1.15, K.terre[1] * 1.15, K.terre[2] * 1.15], p);
          h -= p * 5;
          voronoi(i / 13, j / 13, 17);
          if (stone.id > 0.72 && stone.near < 0.34) {
            h += 4 * ramp(0.34, 0.1, stone.near) * p;
            m *= 1 + 0.7 * p;
          }
        }
        const pv = dr > 20 ? pave(i, j) : 0;
        if (pv > 0) {
          voronoi((i / S) * 3.4, (j / S) * 3.4, 18);
          const e = ramp(0.02, 0.2, stone.edge);
          c = blend(c, stone.id > 0.5 ? K.pierre : K.pierreBrune, pv * (0.35 + 0.65 * e));
          m = mix(m, (0.3 + 0.7 * e) * (0.6 + 0.45 * stone.id) * (0.7 + 0.6 * n), pv);
          h = mix(h, 3 + 4 * e + stone.id * 2, pv);
        }
        if (dr < 26) {
          const b = ramp(26, 0, dr);
          voronoi(i / 19, j / 19, 19);
          const e = ramp(0, 0.25, stone.edge);
          const k = 0.45 + 0.7 * stone.id;
          c = blend(c, [K.pierreBrune[0] * k, K.pierreBrune[1] * k, K.pierreBrune[2] * k], b * 0.95);
          h += b * (6 * e + 5 * stone.id - 4);
          m = mix(m, 0.25 + 0.75 * e, b);
        }
        if (dr < 0) {
          const deep = ramp(0, -S * 0.55, dr);
          const ripple = L.river && Math.abs(L.river[0][0] - L.river[L.river.length - 1][0]) > L.rows ? fbm(i / 9, j / 26 + fbm(i / 40, j / 40, 25) * 2, 22, 3) : fbm(i / 26 + fbm(i / 40, j / 40, 25) * 2, j / 9, 22, 3);
          voronoi(i / 24, j / 24, 23);
          const bed = (1 - deep) * 0.55 * (0.3 + 0.7 * stone.id) * ramp(0, 0.2, stone.edge) * 0.6;
          const foam = ramp(-7, -1, dr) * ramp(0.5, 0.62, fbm(i / 8, j / 8, 26)) * 0.16;
          c = [0, 1, 2].map((k) => K.eau[k] * 1.3 + K.pierreBrune[k] * bed + foam) as Rgb;
          h = -6 - deep * 2 + ripple * 5;
          m = 0.8 + 0.4 * ripple;
          s = 1;
        }
        put(q, h, c, m, s);
      }
    // Brins d'herbe, un par un.
    const blades = Math.round(N * 0.068);
    for (let n = 0; n < blades; n++) {
      const x = rnd() * W;
      const y = rnd() * HH;
      if (river(x, y) < 16) continue;
      if (rnd() > ramp(-26, 14, path(x, y) + rr(-10, 10)) * ramp(0.28, 0.5, grass(x, y) + 0.1) * (1 - 0.96 * pave(x, y))) continue;
      const a = fbm(x / 90, y / 90, 28) * 9 + rr(-0.9, 0.9);
      const len = rr(6, 15);
      const t = rnd();
      const light = rr(0.55, 1.25) * (0.6 + 0.8 * fbm(x / 70, y / 70, 29));
      const c = blend(K.herbe, K.herbeSeche, t * t);
      const base = H[Math.floor(y) * W + Math.floor(x)];
      for (let s = 0; s < len; s++) {
        const px = Math.floor(x + Math.cos(a) * s);
        const py = Math.floor(y + Math.sin(a) * s);
        if (px < 0 || py < 0 || px >= W - 1 || py >= HH) continue;
        const h = base + 2 + s * 0.7;
        for (let o = 0; o <= (s < len * 0.6 ? 1 : 0); o++) if (h > H[py * W + px + o]) put(py * W + px + o, h, c, light * (0.45 + (0.75 * s) / len));
      }
    }
  }

  // ---------- Objets ----------
  /** Angle d'un objet : le dos (-v) contre son mur, sinon dans le sens de son emprise. */
  const facing: Record<Side, number> = { nord: 0, est: Math.PI / 2, sud: Math.PI, ouest: -Math.PI / 2 };
  const angleOf = (o: LaidObject) => (o.side && 'wall' in MAP_OBJECTS[o.type] ? facing[o.side] : o.turned ? Math.PI / 2 : 0);

  /** Bloc de pierre taillée. */
  const block = (x: number, y: number, w: number, h: number, a: number, height: number, c: Rgb = K.pierre, m = 0.85, extra?: (u: number, v: number, d: number) => number) =>
    stamp(x, y, Math.hypot(w, h) + 4, a, (u, v, i, j) => {
      const d = box(u, v, w, h, 4) + (fbm(i / 5, j / 5, 122) - 0.5) * 3;
      if (d > 0) return -1;
      ink = c;
      tone = m * grain(i, j);
      return height + 4 * ramp(0, -5, d) + (extra?.(u, v, d) ?? 0);
    });
  /** Plateau de bois en planches, avec un bord. */
  const board = (x: number, y: number, w: number, h: number, a: number, height: number, plank: number, c: Rgb = K.bois) =>
    stamp(x, y, Math.hypot(w, h) + 2, a, (u, v) => {
      const d = box(u, v, w, h, 2);
      if (d > 0) return -1;
      wood(u, v, c, x);
      const gap = Math.abs(((v + h) % plank) - plank / 2) > plank / 2 - 0.9;
      if (gap) tone *= 0.45;
      if (d > -3) tone *= 0.8;
      return height + 2 * ramp(0, -3, d) - (gap ? 1 : 0);
    });
  const stool = (x: number, y: number) =>
    stamp(x, y, 14, 0, (u, v) => {
      const d = Math.hypot(u, v);
      if (d > 12) return -1;
      wood(u, v, K.boisSombre, x);
      return 15 + Math.min(2, 12 - d);
    });
  const skull = (x: number, y: number, a: number, s = 1) =>
    stamp(x, y, 12 * s, a, (u, v) => {
      u /= s;
      v /= s;
      const d = Math.hypot(u, v) / 7;
      if (d > 1 && Math.max(Math.abs(u - 7) / 4.5, Math.abs(v) / 4) > 1) return -1;
      ink = K.os;
      tone = 1;
      if (Math.min(Math.hypot(u - 3.6, v - 2.9), Math.hypot(u - 3.6, v + 2.9)) < 2.1) {
        tone = 0.08;
        return 12;
      }
      return 9 + (d < 1 ? Math.sqrt(1 - d * d) * 8 : 2);
    });
  function tomb(x: number, y: number, a: number, big: boolean) {
    const w = (big ? 0.95 : 0.78) * S;
    const h = (big ? 0.52 : 0.4) * S;
    if (big) block(x, y, w + 20, h + 20, a, 9, K.pierre, 0.75);
    block(x, y, w, h, a, 25);
    stamp(x, y, w * 1.4, a, (u, v, i, j) => {
      const d = box(u, v, w - 6, h - 6, 8) + (fbm(i / 6, j / 6, 123) - 0.5) * 2;
      if (d > 0) return -1;
      ink = K.mur;
      tone = (big ? 1.05 : 0.85) * grain(i, j);
      let z = 34 + 4 * ramp(0, -6, d) - 3 * ramp(3, 0, Math.abs(d + 11));
      if (!big) return Math.abs(v) < 4 && Math.abs(u) < w * 0.62 ? z + 5 : Math.abs(u + w * 0.25) < 4 && Math.abs(v) < h * 0.5 ? z + 5 : z;
      // Gisant sculpté : tête, épaules, corps, épée.
      const f = u / w;
      const head = Math.hypot(u + w * 0.62, v) - 11;
      const body = Math.abs(v) - mix(21, 11, clamp((f + 0.42) / 1.1));
      if (head < 0) z += Math.sqrt(-head) * 4.4;
      else if (f > -0.44 && f < 0.66 && body < 0) z += Math.min(12, Math.sqrt(-body) * 3.2) + (f > 0.05 ? Math.sin(u / 5) * 0.9 : 0);
      if ((Math.abs(v) < 2.6 && f > -0.28 && f < 0.55) || (Math.abs(u + w * 0.16) < 2.6 && Math.abs(v) < 13)) {
        z += 5;
        ink = K.fer;
        tone = 1.9;
        gloss = 0.7;
      }
      return z;
    });
  }
  function bones(x: number, y: number) {
    for (let n = 0; n < 10; n++) {
      const r = Math.sqrt(rnd()) * 34;
      const t = rr(0, 6.3);
      const px = x + Math.cos(t) * r;
      const py = y + Math.sin(t) * r;
      const a = rr(0, 6.3);
      if (n % 5 === 0) {
        skull(px, py, a, rr(0.95, 1.2));
        continue;
      }
      const l = rr(7, 14);
      const z = rr(5, 10);
      const c = Math.cos(a) * l;
      const s = Math.sin(a) * l;
      stick(px - c, py - s, 1.9, z, px + c, py + s, 1.9, z, K.os, false);
      for (const e of [-1, 1]) for (const f of [-1, 1]) dot(px + e * c - ((f * s) / l) * 2, py + e * s + ((f * c) / l) * 2, 2.6, z + 1, K.os);
    }
  }
  function deadTree(x: number, y: number) {
    const branch = (px: number, py: number, a: number, l: number, r: number, h: number, n: number) => {
      for (let k = 0; k < 4; k++) {
        a += rr(-0.32, 0.32);
        const nx = px + (Math.cos(a) * l) / 4;
        const ny = py + (Math.sin(a) * l) / 4;
        stick(px, py, r, h, nx, ny, r * 0.84, h + 6, K.boisMort);
        px = nx;
        py = ny;
        r *= 0.84;
        h += 6;
        if (n > 0 && k > 0 && rnd() < 0.75) branch(px, py, a + rr(0.5, 1) * (rnd() < 0.5 ? -1 : 1), l * 0.62, r * 0.62, h - 3, n - 1);
      }
      if (n > 0) branch(px, py, a + rr(-0.4, 0.4), l * 0.6, r * 0.75, h, n - 1);
    };
    for (let k = 0; k < 6; k++) branch(x, y, (k / 6) * 6.28 + rr(-0.3, 0.3), S * 0.62, 11, 34, 2);
    dot(x, y, 15, 44, K.boisMort);
  }

  const draw: Record<MapObjectType, (x: number, y: number, a: number, o: LaidObject) => void> = {
    pilier(x, y) {
      block(x, y, 29, 29, 0, 13, K.pierre, 0.8);
      stamp(x, y, 26, 0, (u, v, i, j) => {
        const r = Math.hypot(u, v);
        const e = 23 + 1.8 * Math.cos(Math.atan2(v, u) * 12);
        if (r > e) return -1;
        ink = K.mur;
        tone = 0.95 * grain(i, j);
        return 54 + Math.min(9, (e - r) * 1.1) - 3 * ramp(2, 0, Math.abs(r - 13));
      });
    },
    statue(x, y, a) {
      block(x, y, 27, 27, 0, 18, K.pierre, 0.8);
      // Silhouette en cape, mains sur une épée.
      stamp(x, y, 28, a, (u, v, i, j) => {
        const head = Math.hypot(u, v + 3) - 7;
        const body = Math.hypot(u / 19, (v + 1) / 11) - 1;
        if (body > 0 && head > 0) return -1;
        ink = K.mur;
        tone = 1.05 * grain(i, j);
        return head < 0 ? 58 + Math.sqrt(-head) * 4 : 40 + Math.sqrt(-body) * 14 + Math.sin(u / 2.2) * 0.8;
      });
      const [c, s] = [Math.cos(a), Math.sin(a)];
      stick(x - s * 8, y + c * 8, 2.2, 52, x - s * 25, y + c * 25, 1.4, 34, K.acier, false);
    },
    tombe: (x, y, a) => tomb(x, y, a, false),
    gisant: (x, y, a) => tomb(x, y, a, true),
    cercueil(x, y, a) {
      stamp(x, y, 78, a + rr(-0.05, 0.05), (u, v) => {
        const half = u < -32 ? mix(17, 27, (u + 72) / 40) : mix(27, 15, (u + 32) / 104);
        const d = Math.max(Math.abs(u) - 72, Math.abs(v) - half);
        if (d > 0) return -1;
        wood(u, v, K.bois, x);
        const gap = Math.abs(((v + 40) % 13) - 6.5) > 5.6;
        if (gap) tone *= 0.4;
        let z = 22 + 3 * ramp(0, -4, d) - (gap ? 1.5 : 0);
        if (Math.abs(u + 44) < 3 || Math.abs(u - 44) < 3) {
          ink = K.fer;
          tone = 1.2;
          gloss = 0.5;
          z += 2;
        }
        if (d > -4) tone *= 0.75;
        return z;
      });
    },
    autel(x, y, a) {
      block(x, y, 62, 36, a, 13, K.pierre, 0.7);
      stamp(x, y, 60, a, (u, v, i, j) => {
        const d = box(u, v, 51, 26, 3) + (fbm(i / 5, j / 5, 161) - 0.5) * 3;
        if (d > 0) return -1;
        const blood = ramp(0.52, 0.64, fbm(i / 13, j / 13, 162));
        ink = blend(K.mur, K.sang, blood * 0.95);
        tone = grain(i, j);
        gloss = blood * 0.8;
        return 34 + 4 * ramp(0, -5, d) - 3 * ramp(3, 0, Math.abs(d + 8));
      });
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const at = (u: number, v: number) => [x + u * c - v * s, y + u * s + v * c] as const;
      const [k, m, p] = [at(-26, 6), at(-6, 1), at(17, -5)];
      skull(...at(30, -8), 1.2, 1.3);
      stick(...k, 2.2, 41, ...m, 2.2, 41, K.boisSombre);
      stick(...m, 2.6, 40, ...p, 0.7, 40, K.acier, false);
    },
    cercle(x, y, _a, o) {
      const r = clamp(Math.min(o.room.w, o.room.h) * 0.33, 1.2, 2.6) * S;
      const pts = [0, 1, 2, 3, 4, 0].map((k) => {
        const a = -Math.PI / 2 + k * Math.PI * 0.8;
        return [x + Math.cos(a) * r * 0.93, y + Math.sin(a) * r * 0.93];
      });
      for (let j = Math.floor(y - r - 8); j < y + r + 8; j++)
        for (let i = Math.floor(x - r - 8); i < x + r + 8; i++) {
          if (i < 0 || j < 0 || i >= W || j >= HH) continue;
          const d = Math.hypot(i - x, j - y);
          const a = Math.atan2(j - y, i - x) * 9;
          let l = Math.min(Math.abs(d - r), Math.abs(d - r * 0.86) + 0.6);
          for (let k = 0; k < 5; k++) l = Math.min(l, segDist(i, j, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]));
          const f = a - Math.floor(a);
          // Runes entre les deux cercles.
          if (d > r * 0.885 && d < r * 0.975 && f > 0.25 && f < 0.75 && hash(Math.floor(a), Math.floor((d - r * 0.885) / 4), 7) > 0.5) l = 0;
          const al = ramp(4, 1.6, l + (fbm(i / 6, j / 6, 150) - 0.5) * 4) * 0.9;
          const q = j * W + i;
          if (al <= 0 || H[q] > 14) continue;
          R[q] = mix(R[q], 0.34, al);
          G[q] = mix(G[q], 0.012, al);
          B[q] = mix(B[q], 0.03, al);
          shine[q] = 0.3;
        }
    },
    sang(x, y) {
      const k = Math.floor(x);
      stain(x, y, 52, K.sang, 0.92, 170 + k);
      for (let n = 0; n < 9; n++) stain(x + rr(-70, 70), y + rr(-55, 55), rr(5, 11), K.sang, 0.9, 180 + n);
    },
    tapis(x, y, a, o) {
      const half = Math.max(o.room.w, o.room.h) * S * 0.36;
      const wide = clamp(Math.min(o.room.w, o.room.h) * 0.13, 0.5, 0.8) * S;
      stamp(
        x,
        y,
        Math.hypot(half, wide),
        a,
        (u, v, i, j) => {
          const e = Math.min(1 - Math.abs(v) / wide, (half - Math.abs(u)) / wide) + (fbm(i / 9, j / 9, 91) - 0.5) * 0.08;
          const wear = fbm(i / 30, j / 30, 90);
          const h = H[j * W + i];
          if (e < 0.03 || h > 16 || (wear > 0.68 && fbm(i / 6, j / 6, 92) > 0.42)) return -1;
          const lozenge = Math.abs((((u / S) * 2) % 1) + (u < 0 ? 0.5 : -0.5)) + Math.abs(v / wide) * 0.9;
          const trim = (e > 0.13 && e < 0.2) || (lozenge > 0.3 && lozenge < 0.42 && e > 0.25);
          ink = trim ? K.galon : K.rouge;
          tone = (0.8 + 0.2 * Math.sin(i * 1.6) * Math.sin(j * 1.6)) * (0.45 + 0.75 * wear) * (trim ? 0.7 : 1);
          return Math.max(0, h * 0.6 + 3.5);
        },
        true,
      );
    },
    os: (x, y) => bones(x, y),
    gravats(x, y) {
      for (let k = 0; k < 26; k++) {
        const r = rnd() * 38;
        const t = rr(0, 6.3);
        rock(x + Math.cos(t) * r, y + Math.sin(t) * r, rr(2.5, r < 20 ? 13 : 6), rr(8, 17), L.kind === 'grotte' ? K.caverne : K.pierre);
      }
    },
    urne(x, y) {
      for (const [dx, dy, k] of [[-12, 6, 1], [14, -8, 0.8]]) {
        stamp(x + dx, y + dy, 18 * k, 0, (u, v, i, j) => {
          const d = Math.hypot(u, v) / k;
          if (d > 16) return -1;
          ink = K.terreCuite;
          tone = 0.9 * grain(i, j);
          if (d < 5) {
            tone = 0.06;
            return 24;
          }
          return d < 8 ? 31 : 12 + Math.sqrt(256 - d * d) * 1.05;
        });
      }
    },
    coffre(x, y, a) {
      stamp(x, y, 42, a, (u, v) => {
        const d = box(u, v, 32, 21, 2);
        if (d > 0) return -1;
        wood(u, v, K.bois, 3);
        let z = 22 + Math.sqrt(Math.max(0, 1 - (v / 23) ** 2)) * 9;
        if (d > -3.5 || Math.abs(Math.abs(u) - 17) < 3) {
          ink = K.fer;
          tone = 1.5;
          gloss = 0.6;
          z += 2;
        }
        if (Math.hypot(u, v - 18) < 5) {
          ink = K.or;
          tone = 1;
          gloss = 1;
          z += 4;
        }
        return z;
      });
    },
    or(x, y) {
      for (let k = 0; k < 110; k++) {
        const r = Math.sqrt(rnd()) * 24 * rnd() + rnd() * 8;
        const t = rr(0, 6.3);
        dot(x + Math.cos(t) * r * 1.2, y + Math.sin(t) * r, 3.1, 8 + (30 - r) * 0.35 + rnd() * 2, K.or, 0.8);
      }
    },
    tonneau(x, y) {
      const ang = rr(0, 3);
      stamp(x, y, 30, ang, (u, v) => {
        const d = Math.hypot(u, v);
        if (d > 27) return -1;
        wood(u, v, K.bois, x);
        if (d > 21) {
          if (d > 23.5) {
            ink = K.fer;
            tone = 1.2;
            gloss = 0.5;
          }
          return 40;
        }
        if (Math.abs(((v + 60) % 10) - 5) > 4.2) tone *= 0.45;
        return Math.hypot(u - 9, v) < 3 ? 38 : 35;
      });
    },
    caisse(x, y) {
      const a = rr(-0.12, 0.12);
      board(x, y, 28, 28, a, 28, 11);
      stamp(x, y, 42, a, (u, v) => {
        if (Math.abs(u) > 28 || Math.abs(v) > 28 || (Math.abs(Math.abs(u) - 25) > 3 && Math.abs(Math.abs(v) - 25) > 3 && Math.abs(u - v) > 5)) return -1;
        wood(u, v, K.boisSombre, 2);
        tone *= 1.3;
        return 33;
      });
    },
    table(x, y, a) {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      for (const [u, v] of [[-34, -33], [32, -33], [-32, 33], [34, 33]]) stool(x + u * c - v * s, y + u * s + v * c);
      board(x, y, 66, 25, a, 28, 12);
      const [ux, uy] = [x + 24 * c, y + 24 * s];
      dot(x - 30 * c, y - 30 * s, 6, 31, K.terreCuite);
      stamp(ux, uy, 10, 0, (u, v) => {
        const d = Math.hypot(u, v);
        if (d > 9) return -1;
        ink = K.acier;
        tone = d > 6 ? 0.55 : 0.4;
        return d > 6 ? 33 : 31.5;
      });
    },
    'table-ronde'(x, y) {
      for (let k = 0; k < 4; k++) stool(x + Math.cos(k * 1.57 + 0.78) * 34, y + Math.sin(k * 1.57 + 0.78) * 34);
      stamp(x, y, 30, 0.4, (u, v) => {
        const d = Math.hypot(u, v);
        if (d > 28) return -1;
        wood(u, v, K.bois, x);
        if (Math.abs(((v + 60) % 12) - 6) > 5.2) tone *= 0.45;
        if (d > 25) tone *= 0.75;
        return 28 + Math.min(2, 28 - d);
      });
      dot(x + 8, y - 5, 5, 31, K.terreCuite);
    },
    comptoir(x, y, a) {
      board(x, y, 114, 24, a, 34, 16);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      for (const u of [-80, -20, 14, 70]) dot(x + u * c - rr(-8, 8) * s, y + u * s + rr(-8, 8) * c, 5.5, 37, u === 14 ? K.acier : K.terreCuite, 0.3);
    },
    etagere(x, y, a) {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const at = (u: number, v: number) => [x + u * c - v * s, y + u * s + v * c] as const;
      board(...at(0, -22), 72, 15, a, 36, 30, K.boisSombre);
      // Livres et fioles, vus du dessus.
      for (let u = -64; u < 62; ) {
        const w = rr(3, 7);
        const col = [K.rouge, K.mousse, K.toile, K.ardoise, K.bois][Math.floor(rnd() * 5)];
        const z = rr(40, 44);
        if (rnd() < 0.85)
          stamp(...at(u + w, -21), 16, a, (du, dv) => {
            if (Math.abs(du) > w - 0.6 || Math.abs(dv) > 9) return -1;
            ink = Math.abs(dv) > 7.5 || Math.abs(du) > w - 1.8 ? col : K.drap;
            tone = 0.85;
            return z;
          });
        u += w * 2;
      }
    },
    lit(x, y, a) {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const at = (u: number, v: number) => [x + u * c - v * s, y + u * s + v * c] as const;
      board(...at(0, -4), 72, 32, a, 14, 20, K.boisSombre);
      stamp(...at(0, -4), 78, a, (u, v, i, j) => {
        const d = box(u, v, 67, 27, 6);
        if (d > 0) return -1;
        const cover = u > -26 + (fbm(i / 12, j / 12, 141) - 0.5) * 14;
        ink = cover ? K.rouge : K.drap;
        tone = (cover ? 0.8 : 0.95) * (0.7 + 0.5 * fbm(i / 10, j / 10, 142));
        return 20 + 4 * ramp(0, -9, d) + fbm(i / 14, j / 14, 143) * 5 + (cover ? 3 : 0);
      });
      stamp(...at(-48, -4), 26, a, (u, v, i, j) => {
        const d = box(u, v, 13, 20, 8);
        if (d > 0) return -1;
        ink = K.drap;
        tone = 1.15 * (0.8 + 0.3 * fbm(i / 8, j / 8, 144));
        return 28 + 7 * ramp(0, -10, d);
      });
    },
    trone(x, y, a) {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      block(x, y, 36, 34, a, 9, K.pierre, 0.75);
      block(x, y, 25, 24, a, 24, K.pierreFroide, 0.8);
      stamp(x, y, 26, a, (u, v) => {
        if (box(u, v - 3, 15, 15, 4) > 0) return -1;
        ink = K.rouge;
        tone = 0.85;
        return 31;
      });
      block(x + 22 * s, y - 22 * c, 28, 7, a, 58, K.pierreFroide, 0.95);
      for (const u of [-22, 22]) block(x + u * c - 2 * s, y + u * s + 2 * c, 5, 20, a, 38, K.pierreFroide, 0.9);
    },
    cheminee(x, y, a) {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const at = (u: number, v: number) => [x + u * c - v * s, y + u * s + v * c] as const;
      block(...at(0, 6), 62, 30, a, 7, K.pierreBrune, 0.7);
      block(...at(0, -26), 70, 13, a, 56, K.mur, 0.8);
      for (const u of [-54, 54]) block(...at(u, -10), 15, 24, a, 52, K.mur, 0.8);
      stick(...at(-20, -10), 5, 10, ...at(20, -6), 5, 10, K.boisSombre);
      stick(...at(-16, -2), 4.5, 12, ...at(18, -14), 4.5, 12, K.boisSombre);
      flame(...at(0, -9), 21, 20);
    },
    torche(x, y, _a, o) {
      const p = lightSpot({ ...o, x: x / S, y: y / S });
      const [dx, dy] = o.side ? { nord: [0, -1], sud: [0, 1], est: [1, 0], ouest: [-1, 0] }[o.side] : [0, 0];
      stick(p.x * S + dx * 14, p.y * S + dy * 14, 3.2, 28, p.x * S, p.y * S, 4.5, 32, K.boisSombre);
      flame(p.x * S - dx * 2, p.y * S - dy * 2, 11, 36);
    },
    brasero(x, y) {
      stamp(x, y, 25, 0, (u, v) => {
        const r = Math.hypot(u, v);
        if (r > 22) return -1;
        ink = K.fer;
        tone = 1.3;
        gloss = 0.6;
        return r > 17 ? 36 : 20;
      });
      flame(x, y, 17, 30);
    },
    bougies(x, y) {
      for (let k = 0; k < 6; k++) {
        const cx = x + Math.cos(k * 2.4) * k * 3.6;
        const cy = y + Math.sin(k * 2.4) * k * 3.6;
        stamp(cx, cy, 9, 0, (u, v, i, j) => {
          const r = Math.hypot(u, v);
          if (r > 8) return -1;
          ink = K.cire;
          tone = r > 5 ? 0.55 : 1;
          if (r < 3.2) glow[j * W + i] = 5 * (1 - r / 3.2);
          return r > 5 ? 6 : 16 + k;
        });
      }
    },
    feu(x, y) {
      for (let k = 0; k < 11; k++) rock(x + Math.cos((k / 11) * 6.283) * 31, y + Math.sin((k / 11) * 6.283) * 31, rr(8, 11), 17, K.pierre);
      for (let k = 0; k < 5; k++) stick(x - Math.cos(k * 1.3) * 22, y - Math.sin(k * 1.3) * 22, 4.5, 11, x + Math.cos(k * 1.3) * 18, y + Math.sin(k * 1.3) * 18, 4, 18, K.boisSombre);
      flame(x, y, 20, 26);
    },
    puits(x, y) {
      stamp(x, y, 72, 0, (u, v, i, j) => {
        const r = Math.hypot(u, v);
        if (r > 66) return -1;
        if (r < 42) {
          ink = K.eau;
          tone = 0.5 + 0.5 * fbm(i / 18, j / 18, 151);
          gloss = 0.7;
          return 0;
        }
        const n = 14;
        const a = (Math.atan2(v, u) / (2 * Math.PI) + 1) * n;
        const f = Math.abs((a % 1) - 0.5) * 2;
        const e = Math.min((1 - f) * 12, r - 42, 66 - r);
        ink = K.mur;
        tone = (0.7 + 0.4 * hash(Math.floor(a) % n, 5, 152)) * grain(i, j) * ramp(-1, 3, e);
        return 30 + 5 * ramp(0, 4, e);
      }, true);
      stick(x - 70, y, 5, 44, x + 70, y, 5, 44, K.bois);
      stick(x, y - 6, 9, 42, x, y + 6, 9, 42, K.toile);
    },
    menhirs(x, y, _a, o) {
      const r = clamp(Math.min(o.room.w, o.room.h) / 2 - 1, 1.8, 3.3) * S;
      const n = r > 2.4 * S ? 9 : 6;
      const start = rr(0, 6);
      const fallen = [Math.floor(rnd() * n), Math.floor(rnd() * n)];
      for (let k = 0; k < n; k++) {
        const a = start + (k / n) * 6.283;
        // Chaque pierre au milieu d'une case.
        const px = (Math.floor((x + Math.cos(a) * r) / S) + 0.5) * S;
        const py = (Math.floor((y + Math.sin(a) * r) / S) + 0.5) * S;
        const down = fallen.includes(k);
        const l = down ? 58 : 32;
        for (let g = 0; g < 9; g++) rock(px + rr(-l, l) * 0.9, py + rr(-24, 24), rr(3, 8), rr(8, 13));
        stamp(px, py, l * 1.4, down ? a + 0.5 : a + Math.PI / 2, (u, v, i, j) => {
          const d = box(u, v, l, 19 * (1 - (0.18 * u) / l), 9) + (fbm(i / 12, j / 12, 190) - 0.5) * 11;
          if (d > 0) return -1;
          ink = blend(K.mur, K.mousse, ramp(0.5, 0.64, fbm(i / 20, j / 20, 191)) * 0.8);
          voronoi(i / 26, j / 26, 193);
          const crack = ramp(0.05, 0, stone.edge);
          tone = 0.85 * grain(i, j) * (1 - 0.5 * crack);
          return (down ? 20 : 62) + Math.min(9, -d * 0.8) + fbm(i / 6, j / 6, 192, 3) * 5 - crack * 3;
        });
      }
    },
    rochers(x, y) {
      const c = L.kind === 'grotte' ? K.caverne : K.pierre;
      for (let k = 0; k < 11; k++) {
        const r = k ? rr(14, 38) : 0;
        const t = rr(0, 6.3);
        rock(x + Math.cos(t) * r, y + Math.sin(t) * r, k < 3 ? rr(17, 28) : rr(4, 10), k < 3 ? rr(26, 40) : rr(9, 15), c, rr(1, 1.35));
      }
    },
    tronc(x, y, a0) {
      const a = a0 + rr(-0.12, 0.12);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const l = S * 1.3;
      for (const [f, g, b] of [[0.3, 1, 34], [-0.35, -1, 36], [0.65, -1, 28]]) stick(x + c * l * f, y + s * l * f, 7, 16, x + c * (l * f + b * 0.6) - s * g * b, y + s * (l * f + b * 0.6) + c * g * b, 2, 14, K.boisSombre);
      stick(x - c * l, y - s * l, 24, 8, x + c * l, y + s * l, 15, 8, K.bois);
      for (let k = 0; k < 600; k++) {
        const t = rr(-1, 1);
        const v = rr(-13, 13);
        if (fbm(t * 5 + 9, v / 20, 200) > 0.5) dot(x + c * l * t - s * v, y + s * l * t + c * v, rr(1.5, 3.2), 29 + rnd() * 4, K.mousse, 0, rr(0.7, 1.5));
      }
    },
    'arbre-mort': (x, y) => deadTree(x, y),
    tente(x, y, a) {
      stamp(x, y, 110, a, (u, v, i, j) => {
        const w = 72 - Math.abs(Math.sin((v / 74) * 3)) * 5;
        if (Math.abs(u) > w || Math.abs(v) > 72) return -1;
        const front = v > 62 && Math.abs(u) < 26;
        ink = Math.abs(((u + 200) % 36) - 18) < 5 ? K.rouge : K.toile;
        tone = front ? 0.12 : 0.75 + 0.35 * fbm(u / 9, v / 60, 201, 3);
        return front ? 14 : 14 + (1 - Math.abs(u) / 74) * 62 + fbm(i / 16, j / 16, 202) * 6 - Math.abs(Math.sin(v / 24)) * 3;
      });
      const [c, s] = [Math.cos(a), Math.sin(a)];
      stick(x + 74 * s, y - 74 * c, 4, 76, x - 74 * s, y + 74 * c, 4, 76, K.bois);
    },
    maison(x, y, a, o) {
      const w = MAP_OBJECTS.maison.w * S * 0.5 - 3;
      const h = MAP_OBJECTS.maison.h * S * 0.5 - 3;
      const roof = o.x % 2 < 1 ? K.ardoise : K.terreCuite;
      stamp(x, y, Math.hypot(w, h), a, (u, v, i, j) => {
        if (Math.abs(u) > w || Math.abs(v) > h) return -1;
        // Toit à deux pans : rangs de tuiles décalés.
        const row = Math.floor((h - Math.abs(v)) / 15);
        const fy = ((h - Math.abs(v)) % 15) / 15;
        const px = u + (row % 2) * 9 + 1000;
        const id = hash(Math.floor(px / 18), row + (v > 0 ? 50 : 0), 210);
        const fx = Math.abs(((px % 18) / 18) * 2 - 1);
        ink = blend(roof, K.mousse, ramp(0.56, 0.72, fbm(i / 40, j / 40, 211)) * 0.6);
        tone = (0.5 + 0.55 * id) * (1 - 0.55 * ramp(0.8, 1, fx)) * (1 - 0.5 * ramp(0.12, 0, fy)) * (0.75 + 0.5 * fbm(i / 7, j / 7, 212, 2));
        let z = 78 + (1 - Math.abs(v) / h) * 62 + (1 - fy) * 4 + id * 3;
        if (Math.abs(v) < 7) {
          z = 146;
          tone = (0.7 + 0.3 * hash(Math.floor((u + 1000) / 22), 3, 213)) * (Math.abs(((u + 1000) % 22) - 11) > 9.6 ? 0.5 : 1);
        }
        return z;
      });
      // Souche de cheminée.
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const [cx, cy] = [x + w * 0.55 * c + h * 0.35 * s, y + w * 0.55 * s - h * 0.35 * c];
      block(cx, cy, 21, 21, a, 158, K.mur, 0.85);
      stamp(cx, cy, 14, a, (u, v) => {
        if (box(u, v, 11, 11, 1) > 0) return -1;
        ink = K.roche;
        tone = 0.15;
        return 163;
      });
    },
  };

  function doors() {
    for (const d of L.doors) {
      const [ox, oy] = d.out;
      // La porte est dans l'épaisseur du mur, juste derrière la ligne de la grille.
      const x = ((d.x1 + d.x2) / 2 + ox * 0.14) * S;
      const y = ((d.y1 + d.y2) / 2 + oy * 0.14) * S;
      const w = S / 2 + 4;
      const secret = d.kind === 'secrete';
      stamp(
        x,
        y,
        w * 1.3,
        ox ? Math.PI / 2 : 0,
        (u, v, i, j) => {
          if (Math.abs(u) > w || Math.abs(v) > (secret ? 26 : 9)) return -1;
          if (secret && L.kind === 'grotte') {
            // Éboulis au contour irrégulier, de la même roche que la paroi.
            if (Math.abs(v) > 6 + 26 * fbm(i / 16, j / 16, 220)) return -1;
            const r = fbm(i / 40, j / 40, 80, 5);
            const crack = ramp(0.03, 0, Math.abs(fbm(i / 26, j / 26, 85) - 0.5));
            ink = blend(K.roche, K.caverne, 0.7);
            tone = (0.25 + 0.9 * r) * (1 - 0.6 * crack);
            return 44 + r * 22 - crack * 5;
          }
          if (secret) {
            if (Math.abs(v) > 19) return -1;
            // Même appareil de pierre que les murs : rien ne la trahit sur l'image.
            voronoi((i / S) * 2.5, (j / S) * 2.5, 70);
            ink = L.kind === 'interieur' ? K.murChaud : K.mur;
            tone = (0.34 + 0.42 * stone.id) * ramp(-0.05, 0.16, stone.edge) * (0.7 + 0.6 * fbm(i / 14, j / 14, 72));
            return 50 + 7 * ramp(0, 0.22, stone.edge) + stone.id * 6;
          }
          wood(u, v, K.bois, x);
          if (Math.abs(((u + 200) % 13) - 6.5) > 5.7) tone *= 0.4;
          if (Math.abs(Math.abs(u) - w * 0.6) > 3.5 && !(d.kind === 'verrouillee' && Math.abs(u) < 6 && Math.abs(v) < 7)) return 42;
          ink = K.fer;
          tone = 1.6;
          gloss = 0.6;
          return 45;
        },
        true,
      );
    }
  }
  function stairs() {
    if (!L.stairs) return;
    const { x, y, side } = L.stairs;
    // Les marches descendent depuis le bord de la carte : la plus sombre est la plus loin.
    stamp(
      x * S,
      y * S,
      S * 1.45,
      facing[side],
      (u, v, i, j) => {
        if (Math.abs(u) > S - 4 || Math.abs(v) > S - 2) return -1;
        ink = K.pierre;
        if (Math.abs(u) > S - 14) {
          tone = 0.8 * grain(i, j);
          return 24;
        }
        const n = Math.floor((v + S) / 20);
        const f = (v + S) % 20;
        tone = (0.14 + 0.105 * n) * grain(i, j) * (f > 17 ? 0.45 : 1.05);
        return 1 + n * 0.5 + f * 0.16;
      },
      true,
    );
  }
  function bridges() {
    for (const b of L.bridges) {
      const w = S * 1.45;
      const h = S * 0.72;
      const [x, y] = [b.x * S, b.y * S];
      stamp(x, y, Math.hypot(w, h) + 8, b.angle, (u, v) => {
        const n = Math.floor((u + w) / 17);
        const f = (u + w) % 17;
        if (Math.abs(u) > w || Math.abs(v - (hash(n, 1, 5) - 0.5) * 12) > h || f < 1.6 || hash(n, 2, 5) < 0.06) return -1;
        ink = K.bois;
        tone = (0.7 + 0.6 * hash(n, 3, 5)) * (0.55 + 0.7 * fbm(v / 40 + n * 9, u / 2.2, 210, 3));
        return 17 + hash(n, 4, 5) * 3 + Math.min(f, 17 - f) * 0.25;
      });
      const [c, s] = [Math.cos(b.angle), Math.sin(b.angle)];
      for (const e of [-1, 1]) stick(x - c * w * 0.96 - s * h * 0.9 * e, y - s * w * 0.96 + c * h * 0.9 * e, 5, 21, x + c * w * 0.96 - s * h * 0.9 * e, y + s * w * 0.96 + c * h * 0.9 * e, 5, 21, K.boisSombre);
    }
  }

  // ---------- Arbres (autour des zones dégagées) ----------
  function tree(x: number, y: number, r: number, leaves: Rgb[]) {
    stick(x, y, 16, 20, x + 3, y + 3, 12, 60, K.boisSombre);
    const n = Math.round(20 * (r / S) ** 1.5) + 8;
    for (let k = 0; k < n; k++) {
      const d = Math.sqrt((k + 0.5) / n) * r * 0.8;
      const a = k * 2.39996 + rr(-0.3, 0.3);
      const bx = x + Math.cos(a) * d;
      const by = y + Math.sin(a) * d;
      const br = r * rr(0.24, 0.36);
      const bh = 62 + 52 * (1 - (d / r) ** 2) + rr(-9, 9);
      const light = rr(0.7, 1.2);
      for (let q = 0; q < br * br * 0.42; q++) {
        const e = Math.sqrt(rnd()) * br * 1.12;
        const t = rnd() * 6.283;
        const z = bh + Math.sqrt(Math.max(0, 1 - (e / br / 1.13) ** 2)) * br * 0.75 + rr(-4, 3);
        leaf(bx + Math.cos(t) * e, by + Math.sin(t) * e, rr(4.5, 8), 0.46, t + rr(-0.8, 0.8), z, leaves[Math.floor(rnd() * leaves.length)], light * rr(0.6, 1.35));
      }
    }
  }
  const leaf = (x: number, y: number, l: number, ratio: number, a: number, h: number, c: Rgb, m: number) =>
    stamp(x, y, l, a, (u, v) => {
      if ((u / l) ** 2 + (v / l / ratio) ** 2 > 1) return -1;
      ink = c;
      tone = m * (Math.abs(v) < 0.6 ? 0.75 : 1);
      return h - u * 0.45 - Math.abs(v) * 0.5;
    });
  function forest() {
    const trees: [number, number, number][] = [];
    for (let k = 0; k < 9000 && trees.length < 170; k++) {
      const x = rr(-0.5, L.cols + 0.5) * S;
      const y = rr(-0.5, L.rows + 0.5) * S;
      const r = rr(0.75, 1.75) * S;
      if (openDist(x, y) + (noise(x / 160, y / 160, 5) - 0.5) * 60 < r * 0.72) continue;
      if (path(x, y) < r * 0.62 || river(x, y) < r * 0.7) continue;
      if (trees.some((t) => Math.hypot(t[0] - x, t[1] - y) < (t[2] + r) * 0.72)) continue;
      trees.push([x, y, r]);
    }
    const free = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < HH && path(x, y) > 12 && river(x, y) > 10;
    for (let k = 0; trees.length && k < 70; k++) {
      // Buissons au pied des arbres.
      const [tx, ty, r] = trees[Math.floor(rnd() * trees.length)];
      const a = rr(0, 6.3);
      const x = tx + Math.cos(a) * (r + 8);
      const y = ty + Math.sin(a) * (r + 8);
      if (!free(x, y) || H[Math.floor(y) * W + Math.floor(x)] > 24) continue;
      for (let n = 0; n < 150; n++) {
        const d = Math.sqrt(rnd()) * 26;
        const b = rr(0, 6.3);
        leaf(x + Math.cos(b) * d, y + Math.sin(b) * d, rr(5, 9), 0.35, b, 10 + (26 - d) * 0.7, FEUILLAGES.vert[n % 4], 1);
      }
    }
    for (const [x, y, r] of trees) {
      const red = hash(x, y, 3) < 0.09;
      tree(x, y, r, red ? FEUILLAGES.pourpre : hash(x, y, 4) < 0.55 ? FEUILLAGES.vert : FEUILLAGES.sombre);
      for (let n = 0; red && n < 260; n++) {
        const d = r * rr(0.6, 1.8);
        const a = rr(0, 6.3);
        const px = x + Math.cos(a) * d;
        const py = y + Math.sin(a) * d;
        if (px < 0 || py < 0 || px >= W || py >= HH) continue;
        const h = H[Math.floor(py) * W + Math.floor(px)];
        if (h < 28) leaf(px, py, rr(3, 5.5), 0.5, a * 3, h + 3, FEUILLAGES.pourpre[n % 4], 1.1);
      }
    }
  }

  // ---------- Construction ----------
  if (outside) groundOutside();
  else groundInside();
  stairs();
  bridges();
  const flat = (o: LaidObject) => (o.type === 'cercle' || o.type === 'tapis' || o.type === 'sang' ? 0 : 1);
  for (const o of [...L.objects].sort((a, b) => flat(a) - flat(b))) draw[o.type](o.x * S, o.y * S, angleOf(o), o);
  doors();
  if (outside) forest();

  // ---------- Éclairage ----------
  /** Flou par moyennes glissantes. */
  const blur = (src: Float32Array, r: number, w = W, h = HH) => {
    const tmp = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    const k = 1 / (2 * r + 1);
    for (let j = 0; j < h; j++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += src[j * w + clamp(i, 0, w - 1)];
      for (let i = 0; i < w; i++) {
        tmp[j * w + i] = s * k;
        s += src[j * w + Math.min(w - 1, i + r + 1)] - src[j * w + Math.max(0, i - r)];
      }
    }
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += tmp[clamp(j, 0, h - 1) * w + i];
      for (let j = 0; j < h; j++) {
        out[j * w + i] = s * k;
        s += tmp[Math.min(h - 1, j + r + 1) * w + i] - tmp[Math.max(0, j - r) * w + i];
      }
    }
    return out;
  };
  const near = blur(blur(H, 4), 4);
  const wide = blur(blur(H, 18), 18);
  const slopeX = (q: number, i: number) => clamp((H[q + (i < W - 1 ? 1 : 0)] - H[q - (i ? 1 : 0)]) * 0.55, -2.5, 2.5);
  const slopeY = (q: number, j: number) => clamp((H[q + (j < HH - 1 ? W : 0)] - H[q - (j ? W : 0)]) * 0.55, -2.5, 2.5);

  // Lumière du ciel, rasante, avec ses ombres portées.
  const raw = [-0.62, -0.55, outside ? 0.8 : 0.9];
  const len = Math.hypot(...raw);
  const [Dx, Dy, Dz] = raw.map((v) => v / len);
  const flatLen = Math.hypot(Dx, Dy);
  const [ux, uy, rise] = [Dx / flatLen, Dy / flatLen, Dz / flatLen];
  let sky = new Float32Array(N);
  for (let j = 0; j < HH; j++)
    for (let i = 0; i < W; i++) {
      const h = H[j * W + i];
      let o = 0;
      for (let s = 2; s < 150 && o < 8; s += s < 20 ? 2 : 4) {
        const x = Math.floor(i + ux * s);
        const y = Math.floor(j + uy * s);
        if (x < 0 || y < 0 || x >= W || y >= HH) break;
        o = Math.max(o, H[y * W + x] - h - s * rise);
      }
      sky[j * W + i] = 1 - clamp(o / 8);
    }
  sky = blur(sky, 2);

  // Flammes : toutes ont la même teinte, une seule carte de lumière suffit.
  const POWER: Partial<Record<MapObjectType, [height: number, reach: number, power: number]>> = {
    bougies: [62, 3.1, 1.15],
    torche: [74, 4.6, 1.9],
    brasero: [80, 5.6, 2.3],
    cheminee: [70, 5.6, 2.3],
    feu: [85, 5.6, 2.6],
  };
  const fire = new Float32Array(N);
  for (const o of L.objects) {
    const p = POWER[o.type];
    if (!p) continue;
    const at = lightSpot(o);
    const [lx, ly, lz, reach, power] = [at.x * S, at.y * S, p[0], p[1] * S, p[2]];
    const x0 = Math.max(0, Math.floor(lx - reach));
    const y0 = Math.max(0, Math.floor(ly - reach));
    const w = Math.min(W, Math.ceil(lx + reach)) - x0;
    const h = Math.min(HH, Math.ceil(ly + reach)) - y0;
    if (w < 1 || h < 1) continue;
    const lit = new Float32Array(w * h);
    for (let b = 0; b < h; b++)
      for (let a = 0; a < w; a++) {
        const dx = lx - x0 - a;
        const dy = ly - y0 - b;
        const d = Math.hypot(dx, dy);
        if (d >= reach) continue;
        const h0 = H[(y0 + b) * W + x0 + a] + 1;
        const steps = Math.min(42, Math.floor(d / 5));
        let o2 = 0;
        for (let k = 1; k < steps && o2 < 9; k++) {
          const t = k / steps;
          if (d * (1 - t) < 27) break;
          o2 = Math.max(o2, H[Math.floor(y0 + b + dy * t) * W + Math.floor(x0 + a + dx * t)] - (h0 + (lz - h0) * t));
        }
        lit[b * w + a] = 1 - clamp(o2 / 9);
      }
    const soft = blur(lit, 3, w, h);
    for (let b = 0; b < h; b++)
      for (let a = 0; a < w; a++) {
        const [i, j] = [x0 + a, y0 + b];
        const q = j * W + i;
        const dx = lx - i;
        const dy = ly - j;
        const d2 = dx * dx + dy * dy;
        const d = Math.sqrt(d2);
        if (d >= reach) continue;
        const dz = Math.max(18, lz - H[q]);
        const gx = -slopeX(q, i);
        const gy = -slopeY(q, j);
        const facingLight = Math.max(0, (gx * dx + gy * dy + dz) / Math.hypot(gx, gy, 1) / Math.hypot(d, dz));
        fire[q] += (((1 - d / reach) ** 2 / (1 + d2 / (S * S * 2.2))) * power * (facingLight * 0.75 + 0.35)) * soft[b * w + a];
      }
  }
  const halo = blur(blur(glow, 9), 9);

  const FLAME: Rgb = [1, 0.45, 0.14];
  const EMBER: Rgb = [1, 0.4, 0.1];
  const ambient: Rgb = outside ? [0.27, 0.35, 0.46] : [0.17, 0.2, 0.26];
  const direct: Rgb = outside ? [0.8, 0.8, 0.78] : [0.2, 0.23, 0.29];
  const data = new Uint8ClampedArray(N * 4);
  const exposure = outside ? 1.05 : 1.5;
  const saturation = outside ? 0.74 : 0.85;
  const fireGain = outside ? 2.2 : 2.1;
  const mirror = Math.sqrt(2 + 2 * Dz);
  for (let j = 0; j < HH; j++)
    for (let i = 0; i < W; i++) {
      const q = j * W + i;
      const gx = -slopeX(q, i);
      const gy = -slopeY(q, j);
      const nl = Math.hypot(gx, gy, 1);
      const sun = Math.max(0, (gx * Dx + gy * Dy + Dz) / nl) * sky[q];
      // Creux et pieds de murs plus sombres.
      const ao = clamp(1 - (near[q] - H[q]) * 0.045, 0.3, 1.12) * clamp(1 - (wide[q] - H[q]) * 0.016, 0.35, 1.1);
      const spec = shine[q] ? shine[q] * Math.pow(Math.max(0, (gx * Dx + gy * Dy + Dz + 1) / nl / mirror), 40) * sky[q] * (outside ? 0.3 : 0.12) : 0;
      const vignette = 1 - 0.38 * Math.pow(Math.hypot((i / W - 0.5) * 1.05, j / HH - 0.5) * 1.42, 3);
      const f = fire[q] * fireGain * Math.sqrt(ao);
      const grey = R[q] * 0.35 + G[q] * 0.5 + B[q] * 0.15;
      const dither = (hash(i, j, 99) - 0.5) * 3;
      for (let k = 0; k < 3; k++) {
        const c0 = mix(grey, k === 0 ? R[q] : k === 1 ? G[q] : B[q], saturation);
        const c = (c0 * (ambient[k] * ao + direct[k] * sun + FLAME[k] * f) + spec + EMBER[k] * (glow[q] * 0.8 + halo[q] * 0.5)) * vignette * exposure;
        // Courbe « pellicule » : les flammes ne brûlent pas l'image.
        data[q * 4 + k] = 255 * Math.pow(clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14)), 1 / 2.2) + dither;
      }
      data[q * 4 + 3] = 255;
    }
  return { width: W, height: HH, data };
}
