import * as Y from 'yjs';
import { DEFAULT_GRID, randomId, type SceneData, type TokenData, type TokenKind, type SizeCategory } from '@squelette/shared';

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
  }
  return [...ids];
}
