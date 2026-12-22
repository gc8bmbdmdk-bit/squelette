import type { LightSpec, Point } from './types';
import { pointInPolygon } from './vision';

/**
 * Ambiance (étape 5) : sons, zones sonores, lumières et nuit.
 * Logique pure, testée sans navigateur.
 */

// ---------- Sons ----------

export type TrackKind = 'musique' | 'ambiance' | 'ponctuel';

/** Référence d'un son : bibliothèque de départ (« int:pluie ») ou fichier importé. */
export interface SoundRef {
  soundId: string;
  fileId: string | null;
  name: string;
}

export interface Track extends SoundRef {
  id: string;
  kind: TrackKind;
  /** 0 à 1. */
  volume: number;
  loop: boolean;
  /** Fondu d'entrée et de sortie, en secondes. */
  fade: number;
  /** Sons ponctuels : intervalle aléatoire en secondes. */
  min: number;
  max: number;
}

export interface Ambiance {
  id: string;
  name: string;
  tracks: Track[];
}

/** Ambiance en cours, copiée dans le document public au lancement (les joueurs ne voient que celle-là). */
export interface AmbiancePlay extends Ambiance {
  seq: number;
  startedAt: number;
}

export type ZoneMode = 'entree' | 'entree-chaque' | 'distance';

export interface SoundZone extends SoundRef {
  sceneId: string;
  x: number;
  y: number;
  /** Rayon en pixels de la carte. */
  radius: number;
  mode: ZoneMode;
  volume: number;
  /** Nombre de déclenchements (zones « à l'entrée »). */
  triggers: number;
}

export const ZONE_MODE_LABELS: Record<ZoneMode, string> = {
  entree: 'Quand un jeton entre (une seule fois)',
  'entree-chaque': 'Quand un jeton entre (à chaque fois)',
  distance: 'Selon la distance au jeton',
};

/** Volume d'une zone « selon la distance » : plein au centre, nul au bord. */
export function zoneGain(zone: Pick<SoundZone, 'x' | 'y' | 'radius' | 'volume'>, listener: Point | null): number {
  if (!listener || zone.radius <= 0) return 0;
  const d = Math.hypot(listener.x - zone.x, listener.y - zone.y);
  const t = Math.max(0, Math.min(1, 1 - d / zone.radius));
  // Courbe douce : on entend nettement plus fort en s'approchant.
  return zone.volume * t * t;
}

const inside = (p: Point, z: Pick<SoundZone, 'x' | 'y' | 'radius'>) => Math.hypot(p.x - z.x, p.y - z.y) <= z.radius;

/** Le trajet entre-t-il dans la zone (départ dehors, un point dedans) ? */
export function pathEnters(path: Point[], z: Pick<SoundZone, 'x' | 'y' | 'radius'>): boolean {
  if (path.length < 2 || inside(path[0], z)) return false;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(len / Math.max(4, z.radius / 4)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      if (inside({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, z)) return true;
    }
  }
  return false;
}

/** Délai aléatoire avant le prochain son ponctuel, en secondes. */
export function nextInterval(min: number, max: number, rnd = Math.random): number {
  const lo = Math.max(1, Math.min(min, max));
  const hi = Math.max(lo, Math.max(min, max));
  return lo + (hi - lo) * rnd();
}

// ---------- Lumières et nuit ----------

export const LIGHT_PRESETS: { id: string; name: string; spec: LightSpec | null }[] = [
  { id: 'aucune', name: 'Aucune', spec: null },
  { id: 'bougie', name: 'Bougie (1,5 m)', spec: { bright: 1.5, dim: 1.5, color: '#ffb35c', flicker: true } },
  { id: 'torche', name: 'Torche (6 m + 6 m)', spec: { bright: 6, dim: 6, color: '#ff9a3c', flicker: true } },
  { id: 'lanterne', name: 'Lanterne (9 m + 9 m)', spec: { bright: 9, dim: 9, color: '#ffc46b', flicker: false } },
  { id: 'lumiere', name: 'Sort de lumière (6 m + 6 m)', spec: { bright: 6, dim: 6, color: '#e8eefc', flicker: false } },
  { id: 'feu', name: 'Feu de camp (6 m + 9 m)', spec: { bright: 6, dim: 9, color: '#ff8a2a', flicker: true } },
];

export function lightPresetId(spec: LightSpec | null): string {
  if (!spec) return 'aucune';
  const p = LIGHT_PRESETS.find((x) => x.spec && x.spec.bright === spec.bright && x.spec.dim === spec.dim && x.spec.color === spec.color);
  return p?.id ?? 'perso';
}

export const DAY_PRESETS: { name: string; value: number }[] = [
  { name: 'Jour', value: 0 },
  { name: 'Aube', value: 0.35 },
  { name: 'Crépuscule', value: 0.6 },
  { name: 'Nuit', value: 0.9 },
];

/** À partir de quand l'obscurité limite la vue des jetons sans vision dans le noir. */
export const NIGHT_THRESHOLD = 0.5;

/** Couleur et opacité du voile de nuit : chaud à l'aube et au crépuscule, bleu-noir la nuit. */
export function darknessTint(d: number): { r: number; g: number; b: number; a: number } {
  const x = Math.max(0, Math.min(1, d));
  const warm = { r: 70, g: 34, b: 40 };
  const dusk = { r: 22, g: 26, b: 62 };
  const night = { r: 4, g: 6, b: 16 };
  const mix = (a: typeof warm, b: typeof warm, t: number) => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t });
  const c = x < 0.5 ? mix(warm, dusk, x * 2) : mix(dusk, night, (x - 0.5) * 2);
  return { r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b), a: Math.min(0.92, x * 0.95) };
}

export interface LitSource {
  x: number;
  y: number;
  /** Rayon total (vive + pénombre) en pixels. */
  radius: number;
  /** Zone que la lumière atteint (ombres portées par les murs). */
  poly: Point[];
}

/** Un point est-il éclairé par une des lumières (dans le rayon et non caché par un mur) ? */
export function isLit(p: Point, lights: LitSource[]): boolean {
  for (const l of lights) {
    if (Math.hypot(p.x - l.x, p.y - l.y) > l.radius) continue;
    if (l.poly.length < 3 || pointInPolygon(p, l.poly)) return true;
  }
  return false;
}

/**
 * Ce qu'un jeton voit la nuit : dans son champ de vision, seulement les zones éclairées
 * ou à portée de sa vision dans le noir.
 */
export function seesAtNight(p: Point, viewer: { x: number; y: number; poly: Point[]; darkvision: number }, lights: LitSource[]): boolean {
  if (viewer.poly.length > 2 && !pointInPolygon(p, viewer.poly)) return false;
  if (viewer.darkvision > 0 && Math.hypot(p.x - viewer.x, p.y - viewer.y) <= viewer.darkvision) return true;
  return isLit(p, lights);
}
