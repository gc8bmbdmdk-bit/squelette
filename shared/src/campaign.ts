/**
 * Déroulé de campagne (étape 6) : actes, lieux reliés (avec branches), scènes, journal, univers.
 * Tout ceci vit dans le document MJ ; seules les parties « connues des joueurs » sont copiées dans « public ».
 */

export type PlaceType = 'ville' | 'voyage' | 'quartier' | 'ruine' | 'donjon' | 'nature';
export const PLACE_TYPES: Record<PlaceType, string> = {
  ville: 'Ville',
  voyage: 'Voyage',
  quartier: 'Quartier',
  ruine: 'Ruine',
  donjon: 'Donjon',
  nature: 'Nature',
};

export interface Place {
  id: string;
  name: string;
  type: PlaceType;
  /** Position de la carte du lieu sur la carte de l'acte. */
  x: number;
  y: number;
  /** Scènes du lieu, dans l'ordre. */
  scenes: string[];
  notes: string;
  /** PNJ prévus (noms libres). */
  npcs: string[];
}

export interface PlaceLink {
  id: string;
  from: string;
  to: string;
  /** Condition de la branche (« si Corvin est livré »). Vide : chemin direct. */
  label: string;
}

export interface Act {
  id: string;
  name: string;
  places: Place[];
  links: PlaceLink[];
}

export type PlayState = 'joue' | 'en-cours' | 'a-venir';
export const PLAY_STATE_LABELS: Record<PlayState, string> = { joue: 'Joué', 'en-cours': 'En cours', 'a-venir': 'À venir' };

export interface Progress {
  activeSceneId: string | null;
  /** Scènes déjà jouées. */
  played: string[];
  /** Liens (branches) déjà empruntés. */
  taken: string[];
}

export function sceneState(sceneId: string, p: Progress): PlayState {
  if (sceneId === p.activeSceneId) return 'en-cours';
  return p.played.includes(sceneId) ? 'joue' : 'a-venir';
}

export function placeOfScene(act: Act, sceneId: string | null): Place | null {
  if (!sceneId) return null;
  return act.places.find((pl) => pl.scenes.includes(sceneId)) ?? null;
}

export function placeState(place: Place, p: Progress): PlayState {
  if (p.activeSceneId && place.scenes.includes(p.activeSceneId)) return 'en-cours';
  if (place.scenes.length && place.scenes.every((s) => p.played.includes(s))) return 'joue';
  if (place.scenes.some((s) => p.played.includes(s))) return 'joue';
  return 'a-venir';
}

export type NextStep =
  | { kind: 'scene'; sceneId: string; placeId: string; linkId: string | null }
  | { kind: 'branches'; options: { linkId: string; label: string; placeId: string; placeName: string; sceneId: string | null }[] }
  | { kind: 'fin' };

/**
 * Où mène « Passer à la scène suivante » :
 *  - la scène suivante du même lieu ;
 *  - sinon le lieu suivant (un seul chemin) ;
 *  - sinon un choix entre les branches.
 */
export function nextStep(act: Act, p: Progress): NextStep {
  const place = placeOfScene(act, p.activeSceneId);
  if (!place) {
    // Aucune scène de l'acte en cours : on commence par le premier lieu qui a une scène.
    const start = act.places.find((pl) => pl.scenes.length && !act.links.some((l) => l.to === pl.id)) ?? act.places.find((pl) => pl.scenes.length);
    return start ? { kind: 'scene', sceneId: start.scenes[0], placeId: start.id, linkId: null } : { kind: 'fin' };
  }
  const i = place.scenes.indexOf(p.activeSceneId!);
  if (i >= 0 && i < place.scenes.length - 1) return { kind: 'scene', sceneId: place.scenes[i + 1], placeId: place.id, linkId: null };
  const out = act.links.filter((l) => l.from === place.id);
  const options = out
    .map((l) => {
      const to = act.places.find((pl) => pl.id === l.to);
      return to ? { linkId: l.id, label: l.label, placeId: to.id, placeName: to.name, sceneId: to.scenes[0] ?? null } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x);
  if (!options.length) return { kind: 'fin' };
  if (options.length === 1 && options[0].sceneId) {
    const o = options[0];
    return { kind: 'scene', sceneId: o.sceneId!, placeId: o.placeId, linkId: o.linkId };
  }
  return { kind: 'branches', options };
}

/** Lien emprunté pour aller d'un lieu à l'autre (pour le mettre en valeur). */
export function linkBetween(act: Act, fromPlace: string, toPlace: string): PlaceLink | null {
  return act.links.find((l) => l.from === fromPlace && l.to === toPlace) ?? null;
}

/** « Scène 2 sur 4 » dans le lieu de la scène. */
export function scenePosition(act: Act | null, sceneId: string | null): { index: number; total: number; place: Place | null } | null {
  if (!act || !sceneId) return null;
  const place = placeOfScene(act, sceneId);
  if (!place) return null;
  return { index: place.scenes.indexOf(sceneId) + 1, total: place.scenes.length, place };
}

// ---------- Journal ----------

export type JournalKind = 'note' | 'jet' | 'vaincu' | 'document' | 'butin' | 'arc' | 'scene';
export const JOURNAL_KIND_LABELS: Record<JournalKind, string> = {
  note: 'Note',
  jet: 'Jet',
  vaincu: 'Combat',
  document: 'Document',
  butin: 'Butin',
  arc: 'Arc',
  scene: 'Scène',
};

export interface JournalEntry {
  id: string;
  at: number;
  /** Numéro de séance (0 : hors séance). */
  session: number;
  kind: JournalKind;
  text: string;
  /** Connu des joueurs : copié dans le résumé public. */
  known: boolean;
  /** Événement d'origine (pour ne pas l'ajouter deux fois). */
  ref?: string;
}

/** Ce que voient les joueurs d'une entrée connue. */
export type PublicJournalEntry = Pick<JournalEntry, 'id' | 'at' | 'session' | 'kind' | 'text'>;

export interface SessionInfo {
  n: number;
  title: string;
  startedAt: number;
  endedAt: number | null;
}

/** Durée lisible : « 1 h 05 », « 12 min ». */
export function formatDuration(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60000));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

// ---------- Univers ----------

export type UniverseKind = 'lieu' | 'faction' | 'pnj' | 'objet' | 'handout' | 'arc' | 'evenement';
export const UNIVERSE_KINDS: Record<UniverseKind, string> = {
  lieu: 'Lieux',
  faction: 'Factions',
  pnj: 'PNJ',
  objet: 'Objets et reliques',
  handout: 'Documents',
  arc: 'Arcs',
  evenement: 'Chronologie',
};

export interface UniverseEntry {
  id: string;
  kind: UniverseKind;
  name: string;
  /** Ce que les joueurs peuvent savoir. */
  text: string;
  /** Réservé au MJ. */
  secret: string;
  image: string | null;
  links: string[];
  known: boolean;
  /** Ordre (chronologie). */
  order: number;
}

/** Partie d'une entrée copiée chez les joueurs quand elle est connue : jamais le secret. */
export type PublicUniverseEntry = Pick<UniverseEntry, 'id' | 'kind' | 'name' | 'text' | 'image' | 'order'> & { links: string[] };

export function publicPart(e: UniverseEntry, knownIds: Set<string>): PublicUniverseEntry {
  return { id: e.id, kind: e.kind, name: e.name, text: e.text, image: e.image, order: e.order, links: e.links.filter((l) => knownIds.has(l)) };
}
