import * as Y from 'yjs';
import { DEFAULT_GRID, randomId, type FogShape, type LightData, type SceneData, type SoundZone, type TokenData, type TokenKind, type SizeCategory, type WallData, type Weather } from '@squelette/shared';

/**
 * Modèle de données d'une table dans les documents Yjs.
 *  public : table (scène active), scenes (id → Y.Map), tokens (id → Y.Map, jetons visibles)
 *  mj     : tokens (jetons cachés : n'existent QUE dans ce document, jamais envoyé aux joueurs)
 *  joueur:<id> : fiche et notes du joueur (étapes suivantes)
 */

export type YMap = Y.Map<unknown>;

export const tableMap = (pub: Y.Doc) => pub.getMap<unknown>('table');
export const scenesMap = (pub: Y.Doc) => pub.getMap<YMap>('scenes');
export const tokensMap = (doc: Y.Doc) => doc.getMap<YMap>('tokens');

export function readScene(m: YMap, id: string): SceneData {
  return {
    id,
    name: (m.get('name') as string) ?? 'Scène',
    place: (m.get('place') as string) ?? '',
    order: (m.get('order') as number) ?? 0,
    map: (m.get('map') as SceneData['map']) ?? null,
    grid: { ...DEFAULT_GRID, ...((m.get('grid') as SceneData['grid']) ?? {}) },
    fogMode: (m.get('fogMode') as SceneData['fogMode']) ?? 'aucun',
    fogOpacity: (m.get('fogOpacity') as number) ?? 1,
    mjFogOpacity: (m.get('mjFogOpacity') as number) ?? 0.35,
    fogExplored: (m.get('fogExplored') as number) ?? 0.5,
    fogMist: (m.get('fogMist') as boolean) ?? true,
    playersOpenDoors: (m.get('playersOpenDoors') as boolean) ?? true,
    darkness: (m.get('darkness') as number) ?? 0,
    weather: (m.get('weather') as Weather) ?? 'aucune',
    ambianceId: (m.get('ambianceId') as string | null) ?? null,
  };
}

export function listScenes(pub: Y.Doc): SceneData[] {
  const out: SceneData[] = [];
  scenesMap(pub).forEach((m, id) => out.push(readScene(m, id)));
  return out.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

export function activeSceneId(pub: Y.Doc): string | null {
  return (tableMap(pub).get('activeSceneId') as string) ?? null;
}

export function createScene(pub: Y.Doc, name: string, place = ''): string {
  const id = randomId(10);
  const order = listScenes(pub).reduce((m, s) => Math.max(m, s.order), 0) + 1;
  pub.transact(() => {
    const m = new Y.Map<unknown>();
    m.set('name', name);
    m.set('place', place);
    m.set('order', order);
    m.set('map', null);
    m.set('grid', { ...DEFAULT_GRID });
    scenesMap(pub).set(id, m);
    if (!activeSceneId(pub)) tableMap(pub).set('activeSceneId', id);
  });
  return id;
}

export function updateScene(pub: Y.Doc, id: string, patch: Partial<Omit<SceneData, 'id'>>) {
  const m = scenesMap(pub).get(id);
  if (!m) return;
  pub.transact(() => {
    for (const [k, v] of Object.entries(patch)) m.set(k, v);
  });
}

export function deleteScene(pub: Y.Doc, mj: Y.Doc | undefined, id: string) {
  pub.transact(() => {
    scenesMap(pub).delete(id);
    tokensMap(pub).forEach((t, tid) => t.get('sceneId') === id && tokensMap(pub).delete(tid));
    wallsMap(pub).forEach((w, wid) => w.sceneId === id && wallsMap(pub).delete(wid));
    lightsMap(pub).forEach((l, lid) => l.sceneId === id && lightsMap(pub).delete(lid));
    soundZonesMap(pub).forEach((z, zid) => z.sceneId === id && soundZonesMap(pub).delete(zid));
    fogShapesMap(pub).forEach((f, fid) => f.sceneId === id && fogShapesMap(pub).delete(fid));
    resetExplored(pub, id);
    if (activeSceneId(pub) === id) tableMap(pub).set('activeSceneId', listScenes(pub)[0]?.id ?? null);
  });
  mj?.transact(() => tokensMap(mj).forEach((t, tid) => t.get('sceneId') === id && tokensMap(mj).delete(tid)));
}

export function setActiveScene(pub: Y.Doc, id: string) {
  tableMap(pub).set('activeSceneId', id);
}

export interface TokenView extends TokenData {
  sceneId: string;
  hidden: boolean;
}

export function readToken(m: YMap, id: string, hidden: boolean): TokenView {
  const forms = (m.get('forms') as TokenData['forms']) ?? [{ id: 'normale', name: 'Normale', fileId: null }];
  return {
    id,
    sceneId: (m.get('sceneId') as string) ?? '',
    name: (m.get('name') as string) ?? 'Jeton',
    kind: (m.get('kind') as TokenKind) ?? 'neutre',
    x: (m.get('x') as number) ?? 0,
    y: (m.get('y') as number) ?? 0,
    size: (m.get('size') as SizeCategory) ?? 'M',
    rotation: (m.get('rotation') as number) ?? 0,
    locked: !!m.get('locked'),
    forms,
    formId: (m.get('formId') as string) ?? forms[0]?.id ?? 'normale',
    formFx: (m.get('formFx') as TokenData['formFx']) ?? 'fumee',
    formSeq: (m.get('formSeq') as number) ?? 0,
    owners: (m.get('owners') as string[]) ?? [],
    path: (m.get('path') as TokenData['path']) ?? [],
    moveSeq: (m.get('moveSeq') as number) ?? 0,
    movedBy: (m.get('movedBy') as string) ?? '',
    sight: (m.get('sight') as boolean) ?? true,
    sightRange: (m.get('sightRange') as number) ?? 0,
    sheetId: (m.get('sheetId') as string | null) ?? null,
    sheetDoc: (m.get('sheetDoc') as string | null) ?? null,
    conditions: (m.get('conditions') as TokenData['conditions']) ?? [],
    light: (m.get('light') as TokenData['light']) ?? null,
    darkvision: (m.get('darkvision') as number) ?? 0,
    hidden,
  };
}

/** Tous les jetons d'une scène : visibles (public) et, pour le MJ, cachés (mj). */
export function listTokens(pub: Y.Doc, mj: Y.Doc | undefined, sceneId: string): TokenView[] {
  const out: TokenView[] = [];
  tokensMap(pub).forEach((m, id) => m.get('sceneId') === sceneId && out.push(readToken(m, id, false)));
  if (mj) tokensMap(mj).forEach((m, id) => m.get('sceneId') === sceneId && out.push(readToken(m, id, true)));
  return out;
}

export function findToken(pub: Y.Doc, mj: Y.Doc | undefined, id: string): { doc: Y.Doc; map: YMap; hidden: boolean } | null {
  const p = tokensMap(pub).get(id);
  if (p) return { doc: pub, map: p, hidden: false };
  const h = mj ? tokensMap(mj).get(id) : undefined;
  if (h && mj) return { doc: mj, map: h, hidden: true };
  return null;
}

export function newToken(sceneId: string, partial: Partial<TokenData> & { name: string; x: number; y: number }): Record<string, unknown> {
  const forms = partial.forms ?? [{ id: 'normale', name: 'Normale', fileId: null }];
  return {
    sceneId,
    kind: 'neutre',
    size: 'M',
    rotation: 0,
    locked: false,
    formId: forms[0].id,
    formFx: 'fumee',
    formSeq: 0,
    owners: [],
    path: [],
    moveSeq: 0,
    movedBy: '',
    ...partial,
    forms,
  };
}

export function addToken(doc: Y.Doc, data: Record<string, unknown>, id = randomId(12)): string {
  const m = new Y.Map<unknown>();
  doc.transact(() => {
    for (const [k, v] of Object.entries(data)) if (k !== 'id' && k !== 'hidden') m.set(k, v);
    tokensMap(doc).set(id, m);
  });
  return id;
}

export function updateToken(pub: Y.Doc, mj: Y.Doc | undefined, id: string, patch: Record<string, unknown>) {
  const t = findToken(pub, mj, id);
  if (!t) return;
  t.doc.transact(() => {
    for (const [k, v] of Object.entries(patch)) t.map.set(k, v);
  });
}

export function deleteToken(pub: Y.Doc, mj: Y.Doc | undefined, id: string) {
  const t = findToken(pub, mj, id);
  if (t) tokensMap(t.doc).delete(id);
}

/** Cacher / révéler : le jeton change de document. Caché, il n'existe plus du tout dans « public ». */
export function setHidden(pub: Y.Doc, mj: Y.Doc, id: string, hidden: boolean) {
  const t = findToken(pub, mj, id);
  if (!t || t.hidden === hidden) return;
  const data = t.map.toJSON();
  const to = hidden ? mj : pub;
  tokensMap(t.doc).delete(id);
  addToken(to, data, id);
}

/** Tous les fichiers utilisés par la table (pour l'export). */
export function referencedFiles(docs: Y.Doc[]): string[] {
  const ids = new Set<string>();
  for (const d of docs) {
    scenesMap(d).forEach((m) => {
      const map = m.get('map') as SceneData['map'];
      if (map?.fileId) ids.add(map.fileId);
    });
    tokensMap(d).forEach((m) => {
      for (const f of (m.get('forms') as TokenData['forms']) ?? []) if (f.fileId) ids.add(f.fileId);
    });
    // Sons, images de l'univers, documents… : tout champ « fileId » ou « image » des autres données.
    for (const name of ['sounds', 'ambiances', 'soundZones', 'audio', 'univers', 'universPub']) {
      collectFileIds(d.getMap(name).toJSON(), ids);
    }
    collectFileIds(d.getMap('sheets').toJSON(), ids);
    collectFileIds(d.getArray('handouts').toJSON(), ids);
  }
  return [...ids];
}

function collectFileIds(v: unknown, out: Set<string>) {
  if (!v || typeof v !== 'object') return;
  if (Array.isArray(v)) return v.forEach((x) => collectFileIds(x, out));
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if ((k === 'fileId' || k === 'image' || k === 'portrait') && typeof x === 'string' && x) out.add(x);
    else collectFileIds(x, out);
  }
}

// ---------- Murs, portes, brouillard (étape 2) ----------

/** Murs et portes : valeurs simples (remplacées en entier à chaque modification). */
export const wallsMap = (pub: Y.Doc) => pub.getMap<WallData>('walls');
/** Zones de brouillard manuel. */
export const fogShapesMap = (pub: Y.Doc) => pub.getMap<FogShape>('fogShapes');
/** Zones explorées : clé « scène|participant » → grille de bits en base64. */
export const exploredMap = (pub: Y.Doc) => pub.getMap<string>('explored');

export interface WallView extends WallData { id: string }

export function listWalls(pub: Y.Doc, sceneId: string): WallView[] {
  const out: WallView[] = [];
  wallsMap(pub).forEach((w, id) => w.sceneId === sceneId && out.push({ ...w, id }));
  return out;
}

export function addWalls(pub: Y.Doc, walls: WallData[]) {
  pub.transact(() => {
    for (const w of walls) wallsMap(pub).set(randomId(10), w);
  });
}

export function updateWall(pub: Y.Doc, id: string, patch: Partial<WallData>) {
  const w = wallsMap(pub).get(id);
  if (w) wallsMap(pub).set(id, { ...w, ...patch });
}

export function deleteWall(pub: Y.Doc, id: string) {
  wallsMap(pub).delete(id);
}

export function listFogShapes(pub: Y.Doc, sceneId: string): FogShape[] {
  const out: FogShape[] = [];
  fogShapesMap(pub).forEach((f) => f.sceneId === sceneId && out.push(f));
  // Ordre de création : l'identifiant commence par un horodatage.
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function addFogShape(pub: Y.Doc, shape: Omit<FogShape, 'id'>) {
  const id = `${Date.now().toString(36).padStart(9, '0')}${randomId(4)}`;
  fogShapesMap(pub).set(id, { ...shape, id });
}

export function clearFogShapes(pub: Y.Doc, sceneId: string) {
  pub.transact(() => fogShapesMap(pub).forEach((f, id) => f.sceneId === sceneId && fogShapesMap(pub).delete(id)));
}

export const exploredKey = (sceneId: string, participantId: string) => `${sceneId}|${participantId}`;

export function resetExplored(pub: Y.Doc, sceneId: string) {
  pub.transact(() => exploredMap(pub).forEach((_v, k) => k.startsWith(`${sceneId}|`) && exploredMap(pub).delete(k)));
}

export function exploredFor(pub: Y.Doc, sceneId: string, participantIds: string[]): string[] {
  return participantIds.map((p) => exploredMap(pub).get(exploredKey(sceneId, p))).filter((x): x is string => !!x);
}

// ---------- Lumières et zones sonores (étape 5) ----------

export const lightsMap = (pub: Y.Doc) => pub.getMap<LightData>('lights');
export const soundZonesMap = (pub: Y.Doc) => pub.getMap<SoundZone>('soundZones');

export interface LightView extends LightData { id: string }
export interface ZoneView extends SoundZone { id: string }

export function listLights(pub: Y.Doc, sceneId: string): LightView[] {
  const out: LightView[] = [];
  lightsMap(pub).forEach((l, id) => l.sceneId === sceneId && out.push({ ...l, id }));
  return out;
}

export function listZones(pub: Y.Doc, sceneId: string): ZoneView[] {
  const out: ZoneView[] = [];
  soundZonesMap(pub).forEach((z, id) => z.sceneId === sceneId && out.push({ ...z, id }));
  return out;
}

export function patchMapValue<T extends object>(map: Y.Map<T>, id: string, patch: Partial<T>) {
  const cur = map.get(id);
  if (cur) map.set(id, { ...cur, ...patch });
}
