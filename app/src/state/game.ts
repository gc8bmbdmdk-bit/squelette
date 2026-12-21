import * as Y from 'yjs';
import {
  DOC_MJ,
  DOC_PUBLIC,
  healthLabel,
  healthState,
  normalizeCharacter,
  playerDoc,
  randomId,
  type Arc,
  type CharacterData,
  type HealthState,
  type Homebrew,
  type RollResult,
} from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { findToken, tokensMap, updateToken, type TokenView } from './model';

/**
 * Données de la partie (étapes 3 et 4), réparties pour que personne ne reçoive ce qu'il ne doit pas voir :
 *  public      : sheetsPub (état approximatif), revealed (parties révélées), combat, rolls, chat, homebrew
 *  mj          : sheets (fiches des créatures et PNJ), secrets (secret + notes MJ), rolls (jets cachés), combatHidden
 *  joueur:<id> : sheets (ses personnages), rolls (jets privés), chat (messages privés avec le MJ), handouts
 */

// ---------- Fiches ----------

export const sheetsMap = (doc: Y.Doc) => doc.getMap<CharacterData>('sheets');
export const sheetsPubMap = (pub: Y.Doc) => pub.getMap<PublicSheet>('sheetsPub');
export const revealedMap = (pub: Y.Doc) => pub.getMap<Revealed>('revealed');
export const secretsMap = (mj: Y.Doc) => mj.getMap<{ secret: string; notesMj: string }>('secrets');

export interface PublicSheet {
  name: string;
  kind: 'pj' | 'creature';
  feminine: boolean;
  health: HealthState;
  /** Propriétaire (joueur) pour un PJ. */
  owner: string | null;
}
export interface Revealed {
  story?: string;
  arcs?: Arc[];
  combat?: { ac: number; speed: number };
  name?: string;
}

/** Où vit la fiche : document du joueur pour un PJ, document MJ pour une créature. */
export const sheetDocName = (owner: string | null) => (owner ? playerDoc(owner) : DOC_MJ);

export function readSheet(client: SyncClient, docName: string, id: string): CharacterData | null {
  const raw = client.doc(docName) ? sheetsMap(client.doc(docName)!).get(id) : undefined;
  return raw ? normalizeCharacter(raw) : null;
}

/** Toutes les fiches lisibles par ce navigateur (le MJ reçoit tous les documents). */
export function allSheets(client: SyncClient): { doc: string; sheet: CharacterData }[] {
  const out: { doc: string; sheet: CharacterData }[] = [];
  for (const [name, doc] of client.docs) {
    if (name === DOC_PUBLIC) continue;
    sheetsMap(doc).forEach((v) => out.push({ doc: name, sheet: normalizeCharacter(v) }));
  }
  return out;
}

export function writeSheet(client: SyncClient, docName: string, sheet: CharacterData, formId: string | null = null) {
  const doc = client.doc(docName);
  const pub = client.doc(DOC_PUBLIC);
  if (!doc || !pub) return;
  doc.transact(() => sheetsMap(doc).set(sheet.id, sheet));
  const f = formId ? sheet.formStats[formId] : undefined;
  const health = healthState(f ? f.hp : sheet.hp, f ? f.hpMax : sheet.hpMax);
  const owner = docName.startsWith('joueur:') ? docName.slice(7) : null;
  const prev = sheetsPubMap(pub).get(sheet.id);
  const next: PublicSheet = { name: sheet.name, kind: sheet.kind, feminine: sheet.feminine, health, owner };
  if (!prev || JSON.stringify(prev) !== JSON.stringify(next)) sheetsPubMap(pub).set(sheet.id, next);
}

export function deleteSheet(client: SyncClient, docName: string, id: string) {
  const doc = client.doc(docName);
  const pub = client.doc(DOC_PUBLIC);
  doc?.transact(() => sheetsMap(doc).delete(id));
  pub?.transact(() => {
    sheetsPubMap(pub).delete(id);
    revealedMap(pub).delete(id);
  });
  const mj = client.doc(DOC_MJ);
  mj?.transact(() => secretsMap(mj).delete(id));
}

export const publicHealth = (p: PublicSheet | undefined) => (p ? healthLabel(p.health, p.feminine) : null);

/** Relie un jeton à une fiche. */
export function linkToken(pub: Y.Doc, mj: Y.Doc | undefined, tokenId: string, sheetId: string | null, sheetDoc: string | null) {
  updateToken(pub, mj, tokenId, { sheetId, sheetDoc });
}

export const tokenSheetRef = (t: TokenView) => (t.sheetId && t.sheetDoc ? { id: t.sheetId, doc: t.sheetDoc } : null);

// ---------- États (conditions) ----------

export interface TokenCondition {
  id: string;
  /** Identifiant SRD (poisoned…) ou « libre ». */
  key: string;
  label: string;
  /** Rounds restants (null : sans durée). */
  rounds: number | null;
  concentration: boolean;
}

export const tokenConditions = (t: TokenView) => t.conditions as TokenCondition[];

export function setConditions(pub: Y.Doc, mj: Y.Doc | undefined, tokenId: string, list: TokenCondition[]) {
  updateToken(pub, mj, tokenId, { conditions: list });
}

// ---------- Jets de dés ----------

export type RollVisibility = 'public' | 'cache' | 'prive';

export interface RollPart {
  label: string;
  formula: string;
  result: RollResult;
}

export interface RollRecord {
  id: string;
  at: number;
  by: string;
  byName: string;
  color: string;
  label: string;
  visibility: RollVisibility;
  parts: RollPart[];
}

export const rollsArray = (doc: Y.Doc) => doc.getArray<RollRecord>('rolls');
const MAX_ROLLS = 150;

export function pushRoll(client: SyncClient, rec: Omit<RollRecord, 'id' | 'at' | 'by' | 'byName' | 'color'>) {
  const me = client.snapshot.me;
  if (!me) return null;
  // Jet privé du MJ = jet caché ; jet privé d'un joueur = son document (lui et le MJ).
  const docName = rec.visibility === 'public' ? DOC_PUBLIC : rec.visibility === 'cache' || me.role === 'mj' ? DOC_MJ : playerDoc(me.id);
  const doc = client.doc(docName);
  if (!doc) return null;
  const full: RollRecord = { ...rec, id: randomId(10), at: Date.now(), by: me.id, byName: me.pseudo, color: me.color };
  doc.transact(() => {
    const a = rollsArray(doc);
    a.push([full]);
    if (a.length > MAX_ROLLS) a.delete(0, a.length - MAX_ROLLS);
  });
  return full;
}

// ---------- Chat ----------

export interface ChatMessage {
  id: string;
  at: number;
  from: string;
  fromName: string;
  color: string;
  text: string;
  /** Texte du MJ mis en forme (narration). */
  narrator?: boolean;
  /** Message de l'appli (fin d'un état, nouveau round…). */
  system?: boolean;
  /** Message privé : destinataire (joueur) — vit dans le document de ce joueur. */
  to?: string;
}

export const chatArray = (doc: Y.Doc) => doc.getArray<ChatMessage>('chat');
const MAX_CHAT = 300;

export function pushChat(client: SyncClient, msg: Pick<ChatMessage, 'text' | 'narrator' | 'system' | 'to'>) {
  const me = client.snapshot.me;
  if (!me) return;
  const text = msg.text.trim().slice(0, 2000);
  if (!text) return;
  // Privé : dans le document du joueur concerné (lui et le MJ seulement).
  const docName = msg.to ? playerDoc(msg.to) : DOC_PUBLIC;
  const doc = client.doc(docName);
  if (!doc) return;
  doc.transact(() => {
    const a = chatArray(doc);
    a.push([{ ...msg, text, id: randomId(10), at: Date.now(), from: msg.system ? '' : me.id, fromName: msg.system ? '' : me.pseudo, color: me.color }]);
    if (a.length > MAX_CHAT) a.delete(0, a.length - MAX_CHAT);
  });
}

// ---------- Handouts ----------

export interface Handout {
  id: string;
  at: number;
  title: string;
  text: string;
  fileId: string | null;
  seen: boolean;
}

export const handoutsArray = (doc: Y.Doc) => doc.getArray<Handout>('handouts');

export function sendHandout(client: SyncClient, to: string[], h: Omit<Handout, 'id' | 'at' | 'seen'>) {
  const id = randomId(10);
  for (const pid of to) {
    const doc = client.doc(playerDoc(pid));
    doc?.transact(() => handoutsArray(doc).push([{ ...h, id, at: Date.now(), seen: false }]));
  }
  return id;
}

export function markHandoutSeen(doc: Y.Doc, id: string) {
  const a = handoutsArray(doc);
  const i = a.toArray().findIndex((h) => h.id === id);
  if (i < 0 || a.get(i).seen) return;
  doc.transact(() => {
    const h = a.get(i);
    a.delete(i, 1);
    a.insert(i, [{ ...h, seen: true }]);
  });
}

// ---------- Combat ----------

export interface Combatant {
  /** Jeton. */
  id: string;
  init: number;
  /** Bonus d'initiative (pour départager). */
  dex: number;
}

export interface TurnState {
  /** Mètres déjà parcourus ce tour. */
  move: number;
  action: boolean;
  bonus: boolean;
  reaction: boolean;
}

export interface CombatState {
  active: boolean;
  round: number;
  /** Jeton dont c'est le tour ('' : un combattant caché joue). */
  current: string;
  order: Combatant[];
  turn: TurnState;
  /** Un joueur a fini son tour : le MJ fait avancer. */
  endRequest: string;
  sceneId: string;
}

export const combatMap = (pub: Y.Doc) => pub.getMap<unknown>('combat');
export const combatHiddenMap = (mj: Y.Doc) => mj.getMap<unknown>('combatHidden');
export const EMPTY_TURN: TurnState = { move: 0, action: false, bonus: false, reaction: false };

export function readCombat(pub: Y.Doc): CombatState {
  const m = combatMap(pub);
  return {
    active: !!m.get('active'),
    round: (m.get('round') as number) ?? 1,
    current: (m.get('current') as string) ?? '',
    order: (m.get('order') as Combatant[]) ?? [],
    turn: { ...EMPTY_TURN, ...((m.get('turn') as TurnState) ?? {}) },
    endRequest: (m.get('endRequest') as string) ?? '',
    sceneId: (m.get('sceneId') as string) ?? '',
  };
}

export function readHiddenCombat(mj: Y.Doc | undefined): { order: Combatant[]; current: string } {
  if (!mj) return { order: [], current: '' };
  const m = combatHiddenMap(mj);
  return { order: (m.get('order') as Combatant[]) ?? [], current: (m.get('current') as string) ?? '' };
}

export function writeCombat(pub: Y.Doc, patch: Partial<CombatState>) {
  pub.transact(() => {
    for (const [k, v] of Object.entries(patch)) combatMap(pub).set(k, v);
  });
}

export const sortOrder = (list: Combatant[]) => [...list].sort((a, b) => b.init - a.init || b.dex - a.dex || a.id.localeCompare(b.id));

/** Ordre complet vu par le MJ (jetons visibles et cachés). */
export function fullOrder(pub: Y.Doc, mj: Y.Doc | undefined): Combatant[] {
  return sortOrder([...readCombat(pub).order, ...readHiddenCombat(mj).order]);
}

/** Le jeton est-il dans le document mj (caché) ? */
export const isHiddenToken = (mj: Y.Doc | undefined, id: string) => !!mj && tokensMap(mj).has(id);

/** Décompte des états à la fin du tour d'un jeton ; renvoie les états terminés. */
export function tickConditions(pub: Y.Doc, mj: Y.Doc | undefined, tokenId: string): string[] {
  const t = findToken(pub, mj, tokenId);
  if (!t) return [];
  const list = ((t.map.get('conditions') as TokenCondition[]) ?? []).map((c) => (c.rounds != null ? { ...c, rounds: c.rounds - 1 } : c));
  const ended = list.filter((c) => c.rounds != null && c.rounds <= 0);
  if (!list.length) return [];
  t.map.set('conditions', list.filter((c) => !(c.rounds != null && c.rounds <= 0)));
  return ended.map((c) => c.label);
}

// ---------- Contenu maison ----------

export const homebrewMap = (doc: Y.Doc) => doc.getMap<unknown[]>('homebrew');

export function readHomebrew(pub: Y.Doc | undefined, mj: Y.Doc | undefined): Homebrew {
  const out: Homebrew = {};
  for (const d of [pub, mj]) {
    if (!d) continue;
    homebrewMap(d).forEach((v, k) => {
      (out as Record<string, unknown[]>)[k] = [...((out as Record<string, unknown[]>)[k] ?? []), ...v];
    });
  }
  return out;
}

export function addHomebrew(doc: Y.Doc, kind: keyof Homebrew, value: { id: string }) {
  const m = homebrewMap(doc);
  const list = ((m.get(kind) as { id: string }[]) ?? []).filter((x) => x.id !== value.id);
  m.set(kind, [...list, value]);
}

export function removeHomebrew(doc: Y.Doc, kind: keyof Homebrew, id: string) {
  const m = homebrewMap(doc);
  m.set(kind, ((m.get(kind) as { id: string }[]) ?? []).filter((x) => x.id !== id));
}
