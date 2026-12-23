/** Rôle d'un participant à une table. */
export type Role = 'mj' | 'joueur' | 'spectateur';

/** Camp d'un jeton : donne la couleur de l'anneau du médaillon. */
export type TokenKind = 'pj' | 'allie' | 'ennemi' | 'neutre';

/** Catégorie de taille 5e (TP à Gig) : nombre de cases de côté. */
export type SizeCategory = 'TP' | 'P' | 'M' | 'G' | 'TG' | 'Gig';
export const SIZE_CELLS: Record<SizeCategory, number> = { TP: 0.5, P: 1, M: 1, G: 2, TG: 3, Gig: 4 };
export const SIZE_LABELS: Record<SizeCategory, string> = {
  TP: 'Très petite', P: 'Petite', M: 'Moyenne', G: 'Grande', TG: 'Très grande', Gig: 'Gigantesque',
};

export type FormFx = 'fumee' | 'eclat' | 'aucun';

export interface TokenForm {
  id: string;
  name: string;
  /** Fichier image importé (null : initiale du nom). */
  fileId: string | null;
}

export interface Point { x: number; y: number }

/** Jeton tel que stocké dans les documents Yjs (Y.Map de valeurs simples). */
export interface TokenData {
  id: string;
  name: string;
  kind: TokenKind;
  x: number;
  y: number;
  size: SizeCategory;
  rotation: number;
  locked: boolean;
  forms: TokenForm[];
  formId: string;
  /** Effet joué au dernier changement de forme, et compteur pour le déclencher chez tous. */
  formFx: FormFx;
  formSeq: number;
  /** Participants (id) qui contrôlent le jeton, en plus du MJ. */
  owners: string[];
  /** Dernier trajet (positions clés), rejoué en animation chez les autres. */
  path: Point[];
  moveSeq: number;
  /** Auteur du dernier déplacement (pour ne pas rejouer sa propre animation). */
  movedBy: string;
  /** Le jeton donne la vue à ceux qui le contrôlent (brouillard dynamique). */
  sight: boolean;
  /** Distance de vue en mètres (0 = sans limite). */
  sightRange: number;
  /** Fiche liée : identifiant et document (« mj » ou « joueur:<id> »). */
  sheetId: string | null;
  sheetDoc: string | null;
  /** États (empoisonné, à terre…) avec leur durée en rounds. */
  conditions: { id: string; key: string; label: string; rounds: number | null; concentration: boolean }[];
  /** Lumière portée (lanterne, torche…), qui suit le jeton. */
  light: LightSpec | null;
  /** Vision dans le noir, en mètres (0 = aucune). */
  darkvision: number;
}

/** Une source de lumière : rayon de lumière vive et de pénombre en mètres. */
export interface LightSpec {
  bright: number;
  dim: number;
  color: string;
  flicker: boolean;
}

/** Lumière posée sur la carte (document public). */
export interface LightData extends LightSpec {
  sceneId: string;
  name: string;
  x: number;
  y: number;
}

export type Weather = 'aucune' | 'pluie' | 'brume' | 'braises' | 'neige';

export type GridType = 'carree' | 'hex' | 'aucune';

export interface GridSettings {
  type: GridType;
  /** Taille d'une case en pixels de la carte. */
  size: number;
  offsetX: number;
  offsetY: number;
  /** Mètres par case. */
  unit: number;
}

export interface MapData {
  fileId: string;
  width: number;
  height: number;
}

export interface SceneData {
  id: string;
  name: string;
  place: string;
  order: number;
  map: MapData | null;
  grid: GridSettings;
  /** Brouillard : aucun, dynamique (murs et vision) ou manuel (zones peintes par le MJ). */
  fogMode: 'aucun' | 'dynamique' | 'manuel';
  /** Opacité du brouillard chez les joueurs (0,3 = voile léger, 1 = noir total). */
  fogOpacity: number;
  /** Opacité du brouillard pour le MJ (il voit à travers). */
  mjFogOpacity: number;
  /** Part du brouillard qui reste sur les zones déjà vues (0 = dégagées, 1 = comme le reste). */
  fogExplored: number;
  /** Brume animée : le brouillard ondule lentement et ses bords sont doux. */
  fogMist: boolean;
  /** Les joueurs peuvent ouvrir les portes proches de leurs jetons. */
  playersOpenDoors: boolean;
  /** Jour ↔ nuit : 0 = plein jour, 1 = nuit noire. */
  darkness: number;
  weather: Weather;
  /** Ambiance sonore lancée avec la scène (identifiant dans le document MJ). */
  ambianceId: string | null;
}

export const DEFAULT_GRID: GridSettings = { type: 'carree', size: 70, offsetX: 0, offsetY: 0, unit: 1.5 };

export interface Participant {
  id: string;
  pseudo: string;
  color: string;
  role: Role;
  /** Siège jamais réclamé (après import d'une campagne) : le premier qui prend ce pseudo l'obtient. */
  unclaimed?: boolean;
  online?: boolean;
}

export interface TableInfo {
  id: string;
  name: string;
  sessionActive: boolean;
  participants: Participant[];
}

export const MAX_PARTICIPANTS = 8;
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_SOUND_BYTES = 20 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const SOUND_TYPES = ['audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/wave'];

export const PSEUDO_COLORS = ['#d3d6db', '#c8143a', '#7fa7c9', '#c9a35a', '#8fbf7a', '#b07cc6', '#d98a4e', '#5fb7a8'];
