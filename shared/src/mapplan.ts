import type { WallData } from './vision';

/**
 * Cartes de scène fabriquées par Squelette. L'IA n'écrit qu'un plan en texte (`MapPlan` : salles,
 * passages, objets « au nord », « au centre »…). Tout ce qui est géométrique est fait ici, sans IA :
 * salles qui se chevauchent écartées, couloirs tracés, objets posés sur des cases libres, murs et
 * portes sur les lignes de la grille. Le dessin est fait ensuite par `app/src/cartes/peintre.ts`.
 */

export const MAP_KINDS = ['donjon', 'grotte', 'interieur', 'exterieur'] as const;
export type MapKind = (typeof MAP_KINDS)[number];
export const SIDES = ['nord', 'sud', 'est', 'ouest'] as const;
export type Side = (typeof SIDES)[number];
export const PLACES = ['centre', ...SIDES, 'coins', 'murs', 'reparti'] as const;
export type ObjectPlace = (typeof PLACES)[number];
export const DOOR_KINDS = ['aucune', 'porte', 'verrouillee', 'secrete'] as const;
export type DoorKind = (typeof DOOR_KINDS)[number];

interface ObjectSpec {
  /** Emprise en cases (largeur, hauteur), avant rotation. */
  w: number;
  h: number;
  /** Toujours contre un mur. */
  wall?: boolean;
  /** Posé au sol : peut être recouvert, ne réserve pas de case. */
  flat?: boolean;
  /** Lumière : portée totale en cases et couleur. */
  light?: { range: number; color: string };
}

const FEU = '#ffb066';
/** Objets que l'appli sait dessiner. */
export const MAP_OBJECTS = {
  pilier: { w: 1, h: 1 },
  statue: { w: 1, h: 1 },
  tombe: { w: 2, h: 1 },
  gisant: { w: 3, h: 2 },
  cercueil: { w: 2, h: 1 },
  autel: { w: 2, h: 1 },
  cercle: { w: 1, h: 1, flat: true },
  sang: { w: 1, h: 1, flat: true },
  tapis: { w: 3, h: 2, flat: true },
  os: { w: 1, h: 1 },
  gravats: { w: 1, h: 1 },
  urne: { w: 1, h: 1 },
  coffre: { w: 1, h: 1 },
  or: { w: 1, h: 1 },
  tonneau: { w: 1, h: 1 },
  caisse: { w: 1, h: 1 },
  table: { w: 2, h: 1 },
  'table-ronde': { w: 1, h: 1 },
  comptoir: { w: 3, h: 1 },
  etagere: { w: 2, h: 1, wall: true },
  lit: { w: 2, h: 1, wall: true },
  trone: { w: 1, h: 1, wall: true },
  cheminee: { w: 2, h: 1, wall: true, light: { range: 6, color: FEU } },
  torche: { w: 1, h: 1, wall: true, light: { range: 5, color: FEU } },
  brasero: { w: 1, h: 1, light: { range: 6, color: FEU } },
  bougies: { w: 1, h: 1, light: { range: 3, color: '#ffd28a' } },
  feu: { w: 1, h: 1, light: { range: 6, color: FEU } },
  puits: { w: 2, h: 2 },
  menhirs: { w: 1, h: 1, flat: true },
  rochers: { w: 1, h: 1 },
  tronc: { w: 3, h: 1 },
  'arbre-mort': { w: 2, h: 2 },
  tente: { w: 2, h: 2 },
  maison: { w: 5, h: 4 },
} satisfies Record<string, ObjectSpec>;
export type MapObjectType = keyof typeof MAP_OBJECTS;
export const MAP_OBJECT_TYPES = Object.keys(MAP_OBJECTS) as MapObjectType[];
const spec = (t: MapObjectType): ObjectSpec => MAP_OBJECTS[t];

export interface PlanObject {
  type: MapObjectType;
  place: ObjectPlace;
  nombre: number;
}
export interface PlanRoom {
  nom: string;
  forme: 'rectangle' | 'ronde';
  /** Case du coin haut gauche, puis taille, en cases. */
  x: number;
  y: number;
  largeur: number;
  hauteur: number;
  objets: PlanObject[];
}
export interface MapPlan {
  lieu: MapKind;
  largeur: number;
  hauteur: number;
  /** Côté par lequel les personnages arrivent. */
  entree: Side | 'aucune';
  sol: 'herbe' | 'pave';
  ruisseau: 'aucun' | 'nord-sud' | 'est-ouest';
  /** Salles, ou zones dégagées en extérieur. */
  salles: PlanRoom[];
  passages: { de: string; vers: string; porte: DoorKind }[];
}

/**
 * Recul des murs de la table derrière le bord du sol, en cases : les joueurs voient ainsi la pierre des murs
 * et pas seulement le sol. Moins d'une demi-case : le passage de case en case est bloqué pareil.
 */
export const WALL_DEPTH = 0.3;
/** Taille d'une case de la carte dessinée, en pixels. */
export const MAP_CELL = 80;
export const MAP_MIN = { w: 16, h: 12 };
export const MAP_MAX = { w: 30, h: 20 };

// ---------- Carte mise en place (unité : la case) ----------

export interface LaidRoom {
  nom: string;
  round: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface LaidObject {
  type: MapObjectType;
  /** Centre de l'emprise. */
  x: number;
  y: number;
  /** Quart de tour : l'emprise est verticale. */
  turned: boolean;
  /** Mur contre lequel l'objet est posé. */
  side: Side | null;
  /** Taille de la salle qui le contient (pour les cercles et tapis). */
  room: { w: number; h: number };
}
export interface LaidDoor {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: Exclude<DoorKind, 'aucune'>;
  /** Côté du couloir, où la porte est dessinée (vecteur unitaire). */
  out: [number, number];
  de: string;
  vers: string;
}
export interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface MapLayout {
  kind: MapKind;
  sol: 'herbe' | 'pave';
  cols: number;
  rows: number;
  seed: number;
  rooms: LaidRoom[];
  /** Couloirs, en rectangles de cases (vides en extérieur). */
  corridors: { x: number; y: number; w: number; h: number }[];
  /** Bords du sol, sur les lignes de la grille (sauf salles rondes). Les portes n'y sont pas. */
  walls: Seg[];
  /** Les mêmes, reculés dans l'épaisseur du mur (`WALL_DEPTH`) : ce sont eux qui arrêtent la vue. */
  sight: Seg[];
  doors: LaidDoor[];
  objects: LaidObject[];
  stairs: { x: number; y: number; side: Side } | null;
  paths: [number, number][][];
  river: [number, number][] | null;
  bridges: { x: number; y: number; angle: number }[];
}

const clampInt = (v: unknown, lo: number, hi: number, def: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def;
};
const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);

/** Générateur pseudo-aléatoire : la même carte est toujours dessinée pareil. */
export function mapRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashText(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Remet d'aplomb un plan écrit par l'IA (valeurs hors limites, types inconnus). Null si inutilisable. */
export function cleanMapPlan(raw: unknown): MapPlan | null {
  const r = raw as Partial<MapPlan> | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.salles)) return null;
  const salles: PlanRoom[] = [];
  for (const s of r.salles.slice(0, 12)) {
    if (!s || typeof s !== 'object') continue;
    const objets = (Array.isArray(s.objets) ? s.objets : [])
      .filter((o) => o && MAP_OBJECT_TYPES.includes(o.type))
      .slice(0, 14)
      .map((o) => ({ type: o.type, place: oneOf(o.place, PLACES, 'reparti'), nombre: clampInt(o.nombre, 1, 12, 1) }));
    let nom = String(s.nom ?? '').trim().slice(0, 60) || `Salle ${salles.length + 1}`;
    while (salles.some((x) => x.nom === nom)) nom += ' bis';
    salles.push({ nom, forme: oneOf(s.forme, ['rectangle', 'ronde'] as const, 'rectangle'), x: clampInt(s.x, 0, 99, 1), y: clampInt(s.y, 0, 99, 1), largeur: clampInt(s.largeur, 3, 24, 5), hauteur: clampInt(s.hauteur, 3, 16, 5), objets });
  }
  if (!salles.length) return null;
  const passages = (Array.isArray(r.passages) ? r.passages : [])
    .filter((p) => p && typeof p === 'object')
    .slice(0, 24)
    .map((p) => ({ de: String(p.de ?? '').trim(), vers: String(p.vers ?? '').trim(), porte: oneOf(p.porte, DOOR_KINDS, 'aucune') }));
  return {
    lieu: oneOf(r.lieu, MAP_KINDS, 'donjon'),
    largeur: clampInt(r.largeur, MAP_MIN.w, MAP_MAX.w, 26),
    hauteur: clampInt(r.hauteur, MAP_MIN.h, MAP_MAX.h, 18),
    entree: oneOf(r.entree, [...SIDES, 'aucune'] as const, 'aucune'),
    sol: oneOf(r.sol, ['herbe', 'pave'] as const, 'herbe'),
    ruisseau: oneOf(r.ruisseau, ['aucun', 'nord-sud', 'est-ouest'] as const, 'aucun'),
    salles,
    passages,
  };
}

/** Le point est-il dans la salle ? */
export function inRoom(r: LaidRoom, x: number, y: number): boolean {
  if (r.round) return Math.hypot((x - r.x - r.w / 2) / r.w, (y - r.y - r.h / 2) / r.h) < 0.5;
  return x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
}

/** Place les salles sans qu'elles se touchent : celle qui gêne est décalée au plus près, puis réduite. */
function placeRooms(plan: MapPlan, outside: boolean): LaidRoom[] {
  // En donjon, une case de roche au bord ; entre deux salles, une case pour les murs et la porte.
  const edge = 1;
  const out: LaidRoom[] = [];
  for (const s of plan.salles) {
    let w = Math.min(s.largeur, plan.largeur - 2 * edge);
    let h = Math.min(s.hauteur, plan.hauteur - 2 * edge);
    if (s.forme === 'ronde' && !outside) {
      // Diamètre impair : l'axe tombe au milieu d'une case, les portes aussi.
      w = h = Math.max(5, Math.min(w, h) - ((Math.min(w, h) + 1) % 2));
    }
    for (;;) {
      let best: LaidRoom | null = null;
      let bestD = Infinity;
      for (let y = edge; y + h <= plan.hauteur - edge; y++) {
        for (let x = edge; x + w <= plan.largeur - edge; x++) {
          const d = Math.hypot(x - s.x, y - s.y);
          if (d < bestD && !out.some((o) => x < o.x + o.w + 1 && o.x < x + w + 1 && y < o.y + o.h + 1 && o.y < y + h + 1)) {
            bestD = d;
            best = { nom: s.nom, round: s.forme === 'ronde', x, y, w, h };
          }
        }
      }
      if (best) {
        out.push(best);
        break;
      }
      const step = s.forme === 'ronde' && !outside ? 2 : 1;
      const min = s.forme === 'ronde' && !outside ? 5 : 3;
      if (w - step < min && h - step < min) break; // plus de place : salle abandonnée
      w = Math.max(min, w - step);
      h = Math.max(min, h - step);
    }
  }
  return out;
}

/** Passages demandés, complétés pour que toutes les salles soient reliées. */
function completePassages(plan: MapPlan, rooms: LaidRoom[]) {
  const find = (n: string) => rooms.findIndex((r) => r.nom.toLowerCase() === n.toLowerCase());
  const links: { a: number; b: number; porte: DoorKind }[] = [];
  const group = rooms.map((_, i) => i);
  const join = (a: number, b: number) => {
    const [from, to] = [group[b], group[a]];
    group.forEach((g, i) => g === from && (group[i] = to));
  };
  for (const p of plan.passages) {
    const a = find(p.de);
    const b = find(p.vers);
    if (a < 0 || b < 0 || a === b || links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) continue;
    links.push({ a, b, porte: p.porte });
    join(a, b);
  }
  const mid = (r: LaidRoom) => [r.x + r.w / 2, r.y + r.h / 2];
  while (group.some((g) => g !== group[0])) {
    let best: [number, number, number] = [Infinity, 0, 0];
    rooms.forEach((ra, a) =>
      rooms.forEach((rb, b) => {
        if (group[a] !== group[0] || group[b] === group[0]) return;
        const d = Math.hypot(mid(ra)[0] - mid(rb)[0], mid(ra)[1] - mid(rb)[1]);
        if (d < best[0]) best = [d, a, b];
      }),
    );
    links.push({ a: best[1], b: best[2], porte: 'aucune' });
    join(best[1], best[2]);
  }
  return links;
}

const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Trace un couloir d'une case de large entre deux salles, en évitant de frôler les autres. */
function routeCorridor(cols: number, rows: number, owner: Int16Array, rooms: LaidRoom[], a: number, b: number): { cells: [number, number][]; dirA: number; dirB: number } | null {
  const own = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? -9 : owner[y * cols + x]);
  /** La salle `r` s'ouvre-t-elle sur la case (x, y), en venant de la direction d ? Jamais par un coin. */
  const opens = (r: number, x: number, y: number, d: number) => {
    const rm = rooms[r];
    const nx = x + DIRS[d][0];
    const ny = y + DIRS[d][1];
    const mx = rm.x + rm.w / 2;
    const my = rm.y + rm.h / 2;
    if (nx < rm.x || ny < rm.y || nx >= rm.x + rm.w || ny >= rm.y + rm.h) return false;
    const off = DIRS[d][0] ? Math.abs(ny + 0.5 - my) : Math.abs(nx + 0.5 - mx);
    return rm.round ? off < 0.1 : off <= Math.max(0.5, (DIRS[d][0] ? rm.h : rm.w) / 2 - 1);
  };
  const cost = (x: number, y: number) => {
    let c = 1;
    if (x < 1 || y < 1 || x >= cols - 1 || y >= rows - 1) c += 6;
    for (let j = -1; j < 2; j++)
      for (let i = -1; i < 2; i++) {
        const o = own(x + i, y + j);
        if (o === -2) c += 4;
        else if (o >= 0) c += o === a || o === b ? 0.6 : 12;
      }
    return c;
  };
  // Dijkstra sur (case, direction) ; les virages coûtent un peu.
  const n = cols * rows;
  const dist = new Float64Array(n * 4).fill(Infinity);
  const prev = new Int32Array(n * 4).fill(-1);
  const done = new Uint8Array(n * 4);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (own(x, y) !== -1) continue;
      for (let d = 0; d < 4; d++) {
        if (opens(a, x, y, (d + 2) % 4)) {
          const rm = rooms[a];
          const off = DIRS[d][0] ? Math.abs(y + 0.5 - rm.y - rm.h / 2) : Math.abs(x + 0.5 - rm.x - rm.w / 2);
          dist[(y * cols + x) * 4 + d] = cost(x, y) + off * 0.3;
        }
      }
    }
  for (;;) {
    let k = -1;
    let best = Infinity;
    for (let i = 0; i < n * 4; i++) if (!done[i] && dist[i] < best) (best = dist[i]), (k = i);
    if (k < 0) return null;
    done[k] = 1;
    const d = k % 4;
    const x = (k >> 2) % cols;
    const y = Math.floor((k >> 2) / cols);
    if (opens(b, x, y, d)) {
      const cells: [number, number][] = [];
      let first = k;
      for (let i = k; i >= 0; i = prev[i]) {
        cells.push([(i >> 2) % cols, Math.floor((i >> 2) / cols)]);
        first = i;
      }
      return { cells: cells.reverse(), dirA: first % 4, dirB: d };
    }
    for (let e = 0; e < 4; e++) {
      if (e === (d + 2) % 4) continue;
      const nx = x + DIRS[e][0];
      const ny = y + DIRS[e][1];
      if (own(nx, ny) !== -1) continue;
      const m = (ny * cols + nx) * 4 + e;
      const c = dist[k] + cost(nx, ny) + (e === d ? 0 : 2.5);
      if (c < dist[m]) {
        dist[m] = c;
        prev[m] = k;
      }
    }
  }
}

/** Regroupe des segments bout à bout sur la même ligne. */
function mergeSegs(segs: Seg[]): Seg[] {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  // Au millième de case : sans cela, 18.3 et 18.299999 seraient deux lignes différentes.
  const round = (v: number) => Math.round(v * 1000) / 1000;
  segs = segs.map((s) => ({ x1: round(s.x1), y1: round(s.y1), x2: round(s.x2), y2: round(s.y2) }));
  const straight = segs.filter((s) => near(s.x1, s.x2) || near(s.y1, s.y2)).map((s) => (s.x1 > s.x2 || s.y1 > s.y2 ? { x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 } : { ...s }));
  const rest = segs.filter((s) => !near(s.x1, s.x2) && !near(s.y1, s.y2));
  straight.sort((a, b) => Number(near(a.x1, a.x2)) - Number(near(b.x1, b.x2)) || (near(a.x1, a.x2) ? a.x1 - b.x1 || a.y1 - b.y1 : a.y1 - b.y1 || a.x1 - b.x1));
  const out: Seg[] = [];
  for (const s of straight) {
    const p = out[out.length - 1];
    const vertical = near(s.x1, s.x2);
    if (p && vertical && near(p.x1, p.x2) && near(p.x1, s.x1) && s.y1 <= p.y2 + 1e-3) p.y2 = Math.max(p.y2, s.y2);
    else if (p && !vertical && near(p.y1, p.y2) && near(p.y1, s.y1) && s.x1 <= p.x2 + 1e-3) p.x2 = Math.max(p.x2, s.x2);
    else out.push(s);
  }
  return [...out, ...rest];
}

/** Pose les objets d'une salle sur des cases libres. `free` : cases utilisables (modifié). */
function placeObjects(room: LaidRoom, wanted: PlanObject[], free: (x: number, y: number) => boolean, take: (x: number, y: number) => void, outside: boolean, rnd: () => number): LaidObject[] {
  const out: LaidObject[] = [];
  const size = { w: room.w, h: room.h };
  const cx = room.x + room.w / 2;
  const cy = room.y + room.h / 2;
  let area = 0;
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (free(x, y)) area++;
  let used = 0;
  // Les grands objets d'abord, sinon ils ne trouvent plus de place.
  const order = [...wanted].sort((a, b) => spec(b.type).w * spec(b.type).h - spec(a.type).w * spec(a.type).h);
  for (const o of order) {
    const sp = spec(o.type);
    if (sp.flat) {
      if (o.type === 'cercle' || o.type === 'tapis' || o.type === 'menhirs') out.push({ type: o.type, x: cx, y: cy, turned: room.h > room.w, side: null, room: size });
      else
        for (let k = 0; k < Math.min(4, o.nombre); k++) {
          const x = o.place === 'centre' ? cx : room.x + 1 + rnd() * Math.max(0, room.w - 2);
          const y = o.place === 'centre' ? cy + 0.8 : room.y + 1 + rnd() * Math.max(0, room.h - 2);
          out.push({ type: o.type, x, y, turned: false, side: null, room: size });
        }
      continue;
    }
    const wallBound = !!sp.wall && !outside;
    const place: ObjectPlace = wallBound && (o.place === 'centre' || o.place === 'reparti') ? 'murs' : o.place;
    const same: LaidObject[] = [];
    for (let k = 0; k < o.nombre; k++) {
      if (used + sp.w * sp.h > area * 0.55) break;
      let best: LaidObject | null = null;
      let bestScore = Infinity;
      for (const turned of sp.w === sp.h ? [false] : [false, true]) {
        const w = turned ? sp.h : sp.w;
        const h = turned ? sp.w : sp.h;
        for (let y = room.y; y + h <= room.y + room.h; y++)
          for (let x = room.x; x + w <= room.x + room.w; x++) {
            let ok = true;
            for (let j = 0; ok && j < h; j++) for (let i = 0; ok && i < w; i++) ok = free(x + i, y + j);
            if (!ok) continue;
            const mx = x + w / 2;
            const my = y + h / 2;
            const dist: Record<Side, number> = { nord: y - room.y, sud: room.y + room.h - y - h, ouest: x - room.x, est: room.x + room.w - x - w };
            // En salle ronde, « contre le mur » veut dire près du cercle.
            const rim = room.round ? Math.max(0, 1 - 2 * Math.hypot((mx - cx) / room.w, (my - cy) / room.h)) * 4 : 0;
            const near = room.round ? rim : Math.min(...SIDES.map((s) => dist[s]));
            const center = Math.hypot(mx - cx, my - cy);
            const apart = same.length ? Math.min(...same.map((s) => Math.hypot(s.x - mx, s.y - my))) : 0;
            let score = rnd() * 0.4 + (outside && place !== 'centre' && center < 2 ? 8 : 0);
            if (place === 'centre') score += center;
            else if (place === 'coins') score += Math.min(dist.nord, dist.sud) + Math.min(dist.est, dist.ouest) + (same.length ? -apart * 0.05 : 0);
            else if (place === 'murs') score += near * 6 - Math.min(apart, 6) * 0.7;
            else if (place === 'reparti') {
              if (o.type === 'pilier' && !outside) {
                // Colonnades : deux rangées symétriques, à une case des murs.
                const long = room.w >= room.h;
                const [side1, side2] = long ? [dist.nord, dist.sud] : [dist.ouest, dist.est];
                const along = long ? x - room.x : y - room.y;
                const mirror = same.some((s) => (long ? Math.abs(s.x - mx) < 0.1 : Math.abs(s.y - my) < 0.1));
                score += Math.abs(Math.min(side1, side2) - 1) * 8 + (along % 2 === 1 ? 0 : 5) + (mirror ? -4 : 0) + (apart && apart < 1.9 ? 9 : 0) + center * 0.1 - rnd() * 0.3;
              } else score += (near === 0 ? 1.5 : 0) - Math.min(apart, 6) - (same.length ? 0 : rnd() * 3);
            } else {
              if (sp.w > sp.h && turned !== (place === 'est' || place === 'ouest')) score += 4;
              score += dist[place] * 5 + (place === 'nord' || place === 'sud' ? Math.abs(mx - cx) : Math.abs(my - cy)) * (o.nombre > 1 ? 0.15 : 1);
              if (apart && apart < Math.max(w, h) + 0.6) score += 1.5;
            }
            // Le long côté contre le mur (lit, comptoir, étagère…).
            let side: Side | null = null;
            for (const s of SIDES) if (dist[s] === 0 && (!sp.wall || (s === 'nord' || s === 'sud' ? !turned : turned) || sp.w === sp.h)) side ??= s;
            if (wallBound && !side && !room.round) continue;
            if (!sp.wall && sp.w > sp.h && place !== 'centre' && near === 0 && !side) score += 1;
            if (place === 'centre' && turned) score += 0.6;
            if (score < bestScore) {
              bestScore = score;
              if (room.round && sp.wall) {
                const ax = mx - cx;
                const ay = my - cy;
                side = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'est' : 'ouest') : ay > 0 ? 'sud' : 'nord';
              }
              best = { type: o.type, x: mx, y: my, turned, side, room: size };
            }
          }
      }
      if (!best) break;
      out.push(best);
      same.push(best);
      used += sp.w * sp.h;
      const w = best.turned ? sp.h : sp.w;
      const h = best.turned ? sp.w : sp.h;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) take(best.x - w / 2 + i, best.y - h / 2 + j);
    }
  }
  // Tapis et cercle suivent l'objet central (un gisant de deux cases de haut n'est pas au milieu exact).
  const main = out.find((o) => !spec(o.type).flat && Math.hypot(o.x - cx, o.y - cy) < 0.8);
  if (main) for (const o of out) if (o.type === 'tapis' || o.type === 'cercle') Object.assign(o, { x: main.x, y: main.y });
  return out;
}

/** Transforme le plan en carte prête à dessiner, tout calé sur les cases. */
export function layoutMap(plan: MapPlan, variant = 0): MapLayout {
  const cols = plan.largeur;
  const rows = plan.hauteur;
  const seed = (hashText(JSON.stringify(plan)) + variant * 7919) >>> 0;
  const rnd = mapRandom(seed);
  const outside = plan.lieu === 'exterieur';
  const rooms = placeRooms(plan, outside);
  const layout: MapLayout = { kind: plan.lieu, sol: plan.sol, cols, rows, seed, rooms, corridors: [], walls: [], sight: [], doors: [], objects: [], stairs: null, paths: [], river: null, bridges: [] };
  const wanted = (r: LaidRoom) => plan.salles.find((s) => s.nom === r.nom)?.objets ?? [];
  const links = completePassages(plan, rooms);
  const taken = new Uint8Array(cols * rows);
  const take = (x: number, y: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    if (i >= 0 && j >= 0 && i < cols && j < rows) taken[j * cols + i] = 1;
  };
  if (outside) layoutOutside(plan, layout, links, take, rnd);
  else layoutInside(plan, layout, links, take);
  for (const r of rooms) {
    const free = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= cols || y >= rows || taken[y * cols + x]) return false;
      return !r.round || [0.1, 0.9].every((i) => [0.1, 0.9].every((j) => inRoom(r, x + i, y + j)));
    };
    layout.objects.push(...placeObjects(r, wanted(r), free, take, outside, rnd));
  }
  // Une maison bloque la vue et le passage.
  for (const o of layout.objects) {
    if (o.type !== 'maison') continue;
    const w = o.turned ? spec('maison').h : spec('maison').w;
    const h = o.turned ? spec('maison').w : spec('maison').h;
    const [x1, y1, x2, y2] = [o.x - w / 2, o.y - h / 2, o.x + w / 2, o.y + h / 2];
    layout.sight.push({ x1, y1, x2, y2: y1 }, { x1: x2, y1, x2, y2 }, { x1, y1: y2, x2, y2 }, { x1, y1, x2: x1, y2 });
  }
  return layout;
}

function layoutInside(plan: MapPlan, L: MapLayout, links: ReturnType<typeof completePassages>, take: (x: number, y: number) => void) {
  const { cols, rows, rooms } = L;
  // -1 : roche ; -2 : couloir ; sinon numéro de la salle.
  const owner = new Int16Array(cols * rows).fill(-1);
  rooms.forEach((r, i) => {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) owner[y * cols + x] = i;
  });
  for (const l of links) {
    const path = routeCorridor(cols, rows, owner, rooms, l.a, l.b);
    if (!path) continue;
    for (const [x, y] of path.cells) {
      owner[y * cols + x] = -2;
      L.corridors.push({ x, y, w: 1, h: 1 });
    }
    // Le couloir s'enfonce d'une case dans les salles rondes, dont le bord ne suit pas la grille.
    const [ax, ay] = path.cells[0];
    const [bx, by] = path.cells[path.cells.length - 1];
    const [dax, day] = DIRS[path.dirA];
    const [dbx, dby] = DIRS[path.dirB];
    if (rooms[l.a].round) L.corridors.push({ x: ax - dax, y: ay - day, w: 1, h: 1 });
    if (rooms[l.b].round) L.corridors.push({ x: bx + dbx, y: by + dby, w: 1, h: 1 });
    // Rien devant les ouvertures.
    take(ax - dax, ay - day);
    take(bx + dbx, by + dby);
    if (rooms[l.a].round) take(ax - 2 * dax, ay - 2 * day);
    if (rooms[l.b].round) take(bx + 2 * dbx, by + 2 * dby);
    if (l.porte !== 'aucune') {
      // Porte sur la ligne de grille entre la salle « de » et le couloir.
      const x = ax + (dax < 0 ? 1 : 0);
      const y = ay + (day < 0 ? 1 : 0);
      L.doors.push({ x1: x, y1: y, x2: dax ? x : x + 1, y2: dax ? y + 1 : y, kind: l.porte, out: [dax, day], de: rooms[l.a].nom, vers: rooms[l.b].nom });
    }
  }
  L.walls = mergeSegs(floorEdges(L));
  L.sight = mergeSegs(floorEdges(L, WALL_DEPTH));

  // Escalier d'arrivée, contre le mur de la salle la plus proche du côté choisi.
  if (plan.entree !== 'aucune') {
    const s = plan.entree;
    const reach = (r: LaidRoom) => ({ nord: r.y, sud: rows - r.y - r.h, ouest: r.x, est: cols - r.x - r.w })[s];
    const r = [...rooms].filter((q) => !q.round).sort((a, b) => reach(a) - reach(b))[0];
    if (r) {
      const horizontal = s === 'nord' || s === 'sud';
      const spots: [number, number][] = [];
      for (let k = 0; k + 2 <= (horizontal ? r.w : r.h); k++) spots.push(horizontal ? [r.x + k, s === 'nord' ? r.y : r.y + r.h - 2] : [s === 'ouest' ? r.x : r.x + r.w - 2, r.y + k]);
      const mid = (horizontal ? r.w : r.h) / 2 - 1;
      spots.sort((a, b) => Math.abs((horizontal ? a[0] - r.x : a[1] - r.y) - mid) - Math.abs((horizontal ? b[0] - r.x : b[1] - r.y) - mid));
      const isOpen = (x: number, y: number) => L.corridors.some((c) => Math.abs(c.x + 0.5 - x) + Math.abs(c.y + 0.5 - y) < 1.2);
      const spot = spots.find(([x, y]) => ![[0.5, 0.5], [1.5, 0.5], [0.5, 1.5], [1.5, 1.5]].some(([i, j]) => isOpen(x + i, y + j)));
      if (spot) {
        L.stairs = { x: spot[0] + 1, y: spot[1] + 1, side: s };
        for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) take(spot[0] + i, spot[1] + j);
      }
    }
  }
}

/** Bords du sol : un morceau de contour est un mur si, juste derrière, il n'y a plus de sol. */
export function floorEdges(plain: Pick<MapLayout, 'rooms' | 'corridors'>, grow = 0): Seg[] {
  const bigger = <T extends { x: number; y: number; w: number; h: number }>(r: T): T => ({ ...r, x: r.x - grow, y: r.y - grow, w: r.w + 2 * grow, h: r.h + 2 * grow });
  const L = { rooms: plain.rooms.map(bigger), corridors: plain.corridors.map(bigger) };
  const eps = 0.02;
  const floor = (x: number, y: number) => L.rooms.some((r) => inRoom(r, x, y)) || L.corridors.some((c) => x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h);
  const out: Seg[] = [];
  /** Ajoute la partie du segment qui borde la roche, coupée au point exact. */
  const add = (x1: number, y1: number, x2: number, y2: number, nx: number, ny: number) => {
    const wall = (t: number) => !floor(x1 + (x2 - x1) * t + nx * eps, y1 + (y2 - y1) * t + ny * eps);
    const cut = (t0: number, t1: number) => {
      const w0 = wall(t0);
      for (let i = 0; i < 12; i++) {
        const m = (t0 + t1) / 2;
        if (wall(m) === w0) t0 = m;
        else t1 = m;
      }
      return (t0 + t1) / 2;
    };
    const push = (t0: number, t1: number) => out.push({ x1: x1 + (x2 - x1) * t0, y1: y1 + (y2 - y1) * t0, x2: x1 + (x2 - x1) * t1, y2: y1 + (y2 - y1) * t1 });
    // Le mur peut commencer et finir au milieu du morceau : on avance par petits pas.
    const steps = 8;
    const at = (k: number) => (k / steps) * 0.998 + 0.001;
    let from = wall(at(0)) ? 0 : -1;
    for (let k = 1; k <= steps; k++) {
      const w = wall(at(k));
      if (w && from < 0) from = cut(at(k - 1), at(k));
      else if (!w && from >= 0) {
        push(from, cut(at(k - 1), at(k)));
        from = -1;
      }
    }
    if (from >= 0) push(from, 1);
  };
  const rect = (x: number, y: number, w: number, h: number) => {
    const nw = Math.ceil(w * 2);
    const nh = Math.ceil(h * 2);
    for (let i = 0; i < nw; i++) {
      const [a, b] = [x + (i * w) / nw, x + ((i + 1) * w) / nw];
      add(a, y, b, y, 0, -1);
      add(a, y + h, b, y + h, 0, 1);
    }
    for (let i = 0; i < nh; i++) {
      const [a, b] = [y + (i * h) / nh, y + ((i + 1) * h) / nh];
      add(x, a, x, b, -1, 0);
      add(x + w, a, x + w, b, 1, 0);
    }
  };
  for (const r of L.rooms) {
    if (!r.round) {
      rect(r.x, r.y, r.w, r.h);
      continue;
    }
    const n = 40;
    const at = (k: number): [number, number] => [r.x + r.w / 2 + (Math.cos((k / n) * 2 * Math.PI) * r.w) / 2, r.y + r.h / 2 + (Math.sin((k / n) * 2 * Math.PI) * r.h) / 2];
    for (let k = 0; k < n; k++) {
      const m = ((k + 0.5) / n) * 2 * Math.PI;
      add(...at(k), ...at(k + 1), Math.cos(m) * 2, Math.sin(m) * 2);
    }
  }
  for (const c of L.corridors) rect(c.x, c.y, c.w, c.h);
  return out;
}

const cross = (a: [number, number], b: [number, number], c: [number, number], d: [number, number]): [number, number] | null => {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + rx * t, a[1] + ry * t] : null;
};

/** Arrondit une ligne brisée. */
function smoothLine(p: [number, number][]): [number, number][] {
  for (let n = 0; n < 3; n++) {
    const q: [number, number][] = [p[0]];
    for (let i = 0; i + 1 < p.length; i++) {
      const [a, b] = [p[i], p[i + 1]];
      q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}

function layoutOutside(plan: MapPlan, L: MapLayout, links: ReturnType<typeof completePassages>, take: (x: number, y: number) => void, rnd: () => number) {
  const { cols, rows, rooms } = L;
  const mid = (r: LaidRoom): [number, number] => [r.x + r.w / 2, r.y + r.h / 2];
  const wobble = (a: [number, number], b: [number, number]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const k = (rnd() - 0.5) * Math.min(3, l * 0.3);
    return smoothLine([a, [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / l) * k, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / l) * k], b]);
  };
  for (const l of links) L.paths.push(wobble(mid(rooms[l.a]), mid(rooms[l.b])));
  if (plan.entree !== 'aucune') {
    const s = plan.entree;
    const reach = (r: LaidRoom) => ({ nord: r.y, sud: rows - r.y - r.h, ouest: r.x, est: cols - r.x - r.w })[s];
    const r = [...rooms].sort((a, b) => reach(a) - reach(b))[0];
    const [x, y] = mid(r);
    const from: Record<Side, [number, number]> = { nord: [x + 1, -1], sud: [x - 1, rows + 1], ouest: [-1, y + 1], est: [cols + 1, y - 1] };
    L.paths.push(wobble(from[s], [x, y]));
  }
  if (plan.ruisseau !== 'aucun') {
    const ns = plan.ruisseau === 'nord-sud';
    const [len, across] = ns ? [rows, cols] : [cols, rows];
    let best: [number, number][] = [];
    let bestScore = Infinity;
    // Le tracé qui mord le moins sur les zones de jeu.
    for (let k = 0; k < 40; k++) {
      const base = across * (0.12 + 0.76 * rnd());
      const pts: [number, number][] = [];
      for (let t = -1; t <= len + 4; t += 4) {
        const v = base + (rnd() - 0.5) * 3;
        pts.push(ns ? [v, t] : [t, v]);
      }
      const line = smoothLine(pts);
      const score = line.filter(([x, y]) => rooms.some((r) => x > r.x - 1 && x < r.x + r.w + 1 && y > r.y - 1 && y < r.y + r.h + 1)).length + Math.abs(base / across - 0.5) * 6;
      if (score < bestScore) {
        bestScore = score;
        best = line;
      }
    }
    L.river = best;
    for (const p of L.paths)
      for (let i = 0; i + 1 < p.length; i++)
        for (let j = 0; j + 1 < best.length; j++) {
          const at = cross(p[i], p[i + 1], best[j], best[j + 1]);
          if (at && !L.bridges.some((b) => Math.hypot(b.x - at[0], b.y - at[1]) < 2)) L.bridges.push({ x: at[0], y: at[1], angle: Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]) });
        }
  }
  // Rien sur l'eau ni sur les chemins, sauf au bout du chemin (le centre d'une zone reste libre).
  const along = (line: [number, number][], half: number, skip: (x: number, y: number) => boolean) => {
    for (let i = 0; i + 1 < line.length; i++)
      for (let t = 0; t < 1; t += 0.2) {
        const x = line[i][0] + (line[i + 1][0] - line[i][0]) * t;
        const y = line[i][1] + (line[i + 1][1] - line[i][1]) * t;
        if (!skip(x, y)) for (const [a, b] of [[-half, 0], [half, 0], [0, -half], [0, half]]) take(x + a, y + b);
      }
  };
  if (L.river) along(L.river, 0.9, () => false);
  for (const p of L.paths) along(p, 0.3, (x, y) => rooms.some((r) => Math.hypot(x - mid(r)[0], y - mid(r)[1]) < 2));
}

// ---------- Vers les données de la scène ----------

/** Murs et portes en pixels, prêts pour le document de la table. Un passage secret est un mur plein. */
export function layoutWalls(L: MapLayout, cell = MAP_CELL): Omit<WallData, 'sceneId'>[] {
  const px = (v: number) => Math.round(v * cell);
  const seg = (s: Seg) => ({ x1: px(s.x1), y1: px(s.y1), x2: px(s.x2), y2: px(s.y2) });
  // La porte ferme le couloir d'un mur à l'autre, à la même profondeur qu'eux.
  const door = (d: LaidDoor): Seg => {
    const [ox, oy] = [d.out[0] * WALL_DEPTH, d.out[1] * WALL_DEPTH];
    const [ex, ey] = d.out[0] ? [0, WALL_DEPTH] : [WALL_DEPTH, 0];
    return { x1: d.x1 + ox - ex, y1: d.y1 + oy - ey, x2: d.x2 + ox + ex, y2: d.y2 + oy + ey };
  };
  return [
    ...L.sight.map((s) => ({ ...seg(s), kind: 'plein' as const, open: false, locked: false, auto: true })),
    ...L.doors.map((d) => ({ ...seg(door(d)), kind: d.kind === 'secrete' ? ('plein' as const) : ('porte' as const), open: false, locked: d.kind === 'verrouillee', auto: true })),
  ].filter((w) => w.x1 !== w.x2 || w.y1 !== w.y2);
}

/** Position exacte de la flamme d'un objet lumineux (une torche est collée à son mur). */
export function lightSpot(o: LaidObject): { x: number; y: number } {
  const push = o.type === 'torche' ? 0.36 : o.type === 'cheminee' ? 0.15 : 0;
  if (!push || !o.side) return { x: o.x, y: o.y };
  const [dx, dy] = { nord: [0, -1], sud: [0, 1], est: [1, 0], ouest: [-1, 0] }[o.side];
  return { x: o.x + dx * push, y: o.y + dy * push };
}

export function layoutLights(L: MapLayout, cell = MAP_CELL) {
  return L.objects.flatMap((o) => {
    const l = spec(o.type).light;
    if (!l) return [];
    const p = lightSpot(o);
    return [{ type: o.type, x: Math.round(p.x * cell), y: Math.round(p.y * cell), range: l.range, color: l.color }];
  });
}

/** Centres des cases libres des salles, de la plus proche de l'arrivée à la plus lointaine. */
export function freeSpots(L: MapLayout, cell = MAP_CELL): { x: number; y: number }[] {
  if (!L.rooms.length) return [];
  const blocked = L.objects.filter((o) => !spec(o.type).flat);
  const from = L.stairs ?? { x: L.rooms[0].x + L.rooms[0].w / 2, y: L.rooms[0].y + L.rooms[0].h / 2 };
  const out: { x: number; y: number; d: number }[] = [];
  for (const r of L.rooms)
    for (let y = r.y + 0.5; y < r.y + r.h; y++)
      for (let x = r.x + 0.5; x < r.x + r.w; x++) {
        if (!inRoom(r, x, y)) continue;
        const under = blocked.some((o) => {
          const s = spec(o.type);
          return Math.abs(o.x - x) < (o.turned ? s.h : s.w) / 2 && Math.abs(o.y - y) < (o.turned ? s.w : s.h) / 2;
        });
        if (!under) out.push({ x: x * cell, y: y * cell, d: Math.hypot(x - from.x, y - from.y) });
      }
  return out.sort((a, b) => a.d - b.d).map(({ x, y }) => ({ x, y }));
}

/** Le point (en pixels) est-il sur le sol de la carte ? En extérieur, on peut aller partout. */
export function onFloor(L: MapLayout, x: number, y: number, cell = MAP_CELL): boolean {
  const px = x / cell;
  const py = y / cell;
  if (px < 0 || py < 0 || px > L.cols || py > L.rows) return false;
  if (L.kind === 'exterieur') return true;
  return L.rooms.some((r) => inRoom(r, px, py)) || L.corridors.some((c) => px > c.x && px < c.x + c.w && py > c.y && py < c.y + c.h);
}
