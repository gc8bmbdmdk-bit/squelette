import * as Y from 'yjs';
import {
  DOC_MJ,
  DOC_PUBLIC,
  publicPart,
  randomId,
  type Act,
  type JournalEntry,
  type Progress,
  type PublicJournalEntry,
  type PublicUniverseEntry,
  type SessionInfo,
  type UniverseEntry,
} from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { listScenes, tableMap } from './model';

/**
 * Campagne (étape 6), répartie ainsi :
 *  mj     : acts (actes, lieux, liens), campaign (acte courant, progression, séances), journal, univers, prompter (souffleur), npcNotes
 *  public : journalPub (notes connues des joueurs), universPub (fiches connues, sans secret), table.session (séance en cours)
 */

export const actsMap = (mj: Y.Doc) => mj.getMap<Act>('acts');
export const campaignMap = (mj: Y.Doc) => mj.getMap<unknown>('campaign');
export const journalArray = (mj: Y.Doc) => mj.getArray<JournalEntry>('journal');
export const journalPubArray = (pub: Y.Doc) => pub.getArray<PublicJournalEntry>('journalPub');
export const universMap = (mj: Y.Doc) => mj.getMap<UniverseEntry>('univers');
export const universPubMap = (pub: Y.Doc) => pub.getMap<PublicUniverseEntry>('universPub');

// ---------- Actes et progression ----------

export function listActs(mj: Y.Doc): Act[] {
  return [...actsMap(mj).values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function currentAct(mj: Y.Doc): Act | null {
  const id = campaignMap(mj).get('currentAct') as string | undefined;
  return (id && actsMap(mj).get(id)) || listActs(mj)[0] || null;
}

export function saveAct(mj: Y.Doc, act: Act) {
  actsMap(mj).set(act.id, act);
}

export function newAct(mj: Y.Doc, name: string): Act {
  const act: Act = { id: randomId(8), name, places: [], links: [] };
  mj.transact(() => {
    actsMap(mj).set(act.id, act);
    campaignMap(mj).set('currentAct', act.id);
  });
  return act;
}

export function readProgress(pub: Y.Doc, mj: Y.Doc): Progress {
  return {
    activeSceneId: (tableMap(pub).get('activeSceneId') as string) ?? null,
    played: (campaignMap(mj).get('played') as string[]) ?? [],
    taken: (campaignMap(mj).get('taken') as string[]) ?? [],
  };
}

/**
 * Montre une scène à tout le monde. La scène quittée est marquée jouée, la branche empruntée est retenue,
 * et le journal note le changement. Carte, brouillard, lumières et jetons suivent (ils appartiennent à la scène) ;
 * la musique suit dans le navigateur du MJ (ambiance de la scène).
 */
export function goToScene(client: SyncClient, sceneId: string, linkId: string | null = null) {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub || !mj) return;
  const prev = (tableMap(pub).get('activeSceneId') as string) ?? null;
  if (prev === sceneId) return;
  mj.transact(() => {
    const c = campaignMap(mj);
    const played = (c.get('played') as string[]) ?? [];
    if (prev && !played.includes(prev)) c.set('played', [...played, prev]);
    if (linkId) {
      const taken = (c.get('taken') as string[]) ?? [];
      if (!taken.includes(linkId)) c.set('taken', [...taken, linkId]);
    }
  });
  pub.transact(() => tableMap(pub).set('activeSceneId', sceneId));
  const scene = listScenes(pub).find((s) => s.id === sceneId);
  if (scene) addJournal(client, { kind: 'scene', text: `Scène : ${scene.name}${scene.place ? ` (${scene.place})` : ''}.`, known: true });
}

// ---------- Séances ----------

export function sessions(mj: Y.Doc): SessionInfo[] {
  return (campaignMap(mj).get('sessions') as SessionInfo[]) ?? [];
}

export function currentSession(pub: Y.Doc): SessionInfo | null {
  return (tableMap(pub).get('session') as SessionInfo | null) ?? null;
}

export function startSession(pub: Y.Doc, mj: Y.Doc) {
  const list = sessions(mj);
  const n = (list[list.length - 1]?.n ?? 0) + 1;
  const s: SessionInfo = { n, title: `Séance ${n}`, startedAt: Date.now(), endedAt: null };
  campaignMap(mj).set('sessions', [...list, s]);
  tableMap(pub).set('session', s);
}

export function endSession(pub: Y.Doc, mj: Y.Doc) {
  const cur = currentSession(pub);
  if (!cur) return;
  const done = { ...cur, endedAt: Date.now() };
  campaignMap(mj).set('sessions', sessions(mj).map((s) => (s.n === cur.n ? done : s)));
  tableMap(pub).set('session', done);
}

export function renameSession(pub: Y.Doc, mj: Y.Doc, n: number, title: string) {
  campaignMap(mj).set('sessions', sessions(mj).map((s) => (s.n === n ? { ...s, title } : s)));
  const cur = currentSession(pub);
  if (cur?.n === n) tableMap(pub).set('session', { ...cur, title });
}

// ---------- Journal ----------

export function readJournal(mj: Y.Doc): JournalEntry[] {
  return journalArray(mj).toArray();
}

/** Ajoute une entrée (navigateur du MJ). Les entrées connues sont copiées pour les joueurs. */
export function addJournal(client: SyncClient, e: Pick<JournalEntry, 'kind' | 'text' | 'known'> & { ref?: string }): JournalEntry | null {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub || !mj) return null;
  if (e.ref && journalArray(mj).toArray().some((x) => x.ref === e.ref)) return null;
  const session = currentSession(pub);
  const entry: JournalEntry = { id: randomId(10), at: Date.now(), session: session && !session.endedAt ? session.n : 0, kind: e.kind, text: e.text.slice(0, 2000), known: e.known, ...(e.ref ? { ref: e.ref } : {}) };
  journalArray(mj).push([entry]);
  if (entry.known) journalPubArray(pub).push([publicJournal(entry)]);
  return entry;
}

const publicJournal = (e: JournalEntry): PublicJournalEntry => ({ id: e.id, at: e.at, session: e.session, kind: e.kind, text: e.text });

export function updateJournal(pub: Y.Doc, mj: Y.Doc, id: string, patch: Partial<Pick<JournalEntry, 'text' | 'known'>>) {
  const arr = journalArray(mj);
  const i = arr.toArray().findIndex((x) => x.id === id);
  if (i < 0) return;
  const next = { ...arr.get(i), ...patch };
  mj.transact(() => {
    arr.delete(i, 1);
    arr.insert(i, [next]);
  });
  const pa = journalPubArray(pub);
  const j = pa.toArray().findIndex((x) => x.id === id);
  pub.transact(() => {
    if (j >= 0) pa.delete(j, 1);
    if (next.known) {
      // Remis à sa place chronologique.
      const k = pa.toArray().findIndex((x) => x.at > next.at);
      pa.insert(k < 0 ? pa.length : k, [publicJournal(next)]);
    }
  });
}

export function deleteJournal(pub: Y.Doc, mj: Y.Doc, id: string) {
  const arr = journalArray(mj);
  const i = arr.toArray().findIndex((x) => x.id === id);
  if (i >= 0) arr.delete(i, 1);
  const pa = journalPubArray(pub);
  const j = pa.toArray().findIndex((x) => x.id === id);
  if (j >= 0) pa.delete(j, 1);
}

// ---------- Univers ----------

export function listUniverse(mj: Y.Doc): UniverseEntry[] {
  return [...universMap(mj).values()];
}

/** Enregistre une fiche d'univers ; la partie connue (jamais le secret) est copiée pour les joueurs. */
export function saveUniverse(pub: Y.Doc, mj: Y.Doc, e: UniverseEntry) {
  universMap(mj).set(e.id, e);
  syncUniversePub(pub, mj);
}

export function deleteUniverse(pub: Y.Doc, mj: Y.Doc, id: string) {
  mj.transact(() => {
    universMap(mj).delete(id);
    universMap(mj).forEach((x, k) => x.links.includes(id) && universMap(mj).set(k, { ...x, links: x.links.filter((l) => l !== id) }));
  });
  syncUniversePub(pub, mj);
}

export function syncUniversePub(pub: Y.Doc, mj: Y.Doc) {
  const all = listUniverse(mj);
  const known = new Set(all.filter((e) => e.known).map((e) => e.id));
  const pm = universPubMap(pub);
  pub.transact(() => {
    pm.forEach((_v, k) => !known.has(k) && pm.delete(k));
    for (const e of all) {
      if (!e.known) continue;
      const next = publicPart(e, known);
      if (JSON.stringify(pm.get(e.id)) !== JSON.stringify(next)) pm.set(e.id, next);
    }
  });
}

export function newUniverseEntry(kind: UniverseEntry['kind'], name: string, order = 0): UniverseEntry {
  return { id: randomId(10), kind, name, text: '', secret: '', image: null, links: [], known: false, order };
}

// ---------- Souffleur ----------

export interface PrompterNotes {
  lire: string[];
  si: string[];
}
export const prompterMap = (mj: Y.Doc) => mj.getMap<PrompterNotes>('prompter');
/** Ce que sait un PNJ (par jeton). */
export const npcNotesMap = (mj: Y.Doc) => mj.getMap<string[]>('npcNotes');

export function readPrompter(mj: Y.Doc, sceneId: string | null): PrompterNotes {
  const p = sceneId ? prompterMap(mj).get(sceneId) : undefined;
  return { lire: p?.lire ?? [], si: p?.si ?? [] };
}
