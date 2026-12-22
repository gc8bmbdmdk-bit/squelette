import * as Y from 'yjs';
import {
  DEFAULT_BRIEF,
  DOC_MJ,
  DOC_PUBLIC,
  EMPTY_ATELIER,
  randomId,
  type Act,
  type AtelierFields,
  type Brief,
  type EncounterMonster,
  type GenAct,
  type GenArc,
  type GenCreature,
  type GenNpc,
  type GenPlace,
  type GenTargetEncounter,
  type Place,
  type SrdMonster,
} from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { actsMap, campaignMap, currentAct, listUniverse, newUniverseEntry, npcNotesMap, prompterMap, readJournal, readPrompter, saveAct, saveUniverse } from './campaign';
import { addToken, createScene, listScenes, newToken } from './model';

/**
 * Atelier de campagne (étape 7). Tout vit dans le document MJ :
 *   atelier    : par acte, les champs du mentor, le mode et le cadrage (Brief)
 *   encounters : rencontres préparées (créatures de la bibliothèque), reliées à une scène
 *   aiDrafts   : brouillons de l'IA (jamais vus des joueurs)
 */

export type AtelierMode = 'tout' | 'ecris' | 'pouce';
export const ATELIER_MODES: [AtelierMode, string][] = [
  ['tout', 'Génère tout'],
  ['ecris', 'Écris avec moi'],
  ['pouce', 'Coup de pouce'],
];

export interface AtelierData {
  fields: AtelierFields;
  mode: AtelierMode;
  brief: Brief;
}

export interface Encounter {
  id: string;
  name: string;
  actId: string | null;
  sceneId: string | null;
  creatures: { id: string; count: number }[];
  /** « C'est voulu » : le MJ garde une rencontre plus dure que conseillé. */
  accepted: boolean;
}

export interface AiDraft {
  /** acte, pnj, lieu, rencontre, arc */
  kind: string;
  raw: string;
  at: number;
}

export const atelierMap = (mj: Y.Doc) => mj.getMap<AtelierData>('atelier');
export const encountersMap = (mj: Y.Doc) => mj.getMap<Encounter>('encounters');
export const draftsMap = (mj: Y.Doc) => mj.getMap<AiDraft>('aiDrafts');

export function readAtelier(mj: Y.Doc, actId: string | null): AtelierData {
  const a = actId ? atelierMap(mj).get(actId) : undefined;
  return { fields: { ...EMPTY_ATELIER, ...a?.fields }, mode: a?.mode ?? 'ecris', brief: { ...DEFAULT_BRIEF, ...a?.brief } };
}

export function patchAtelier(mj: Y.Doc, actId: string, patch: Partial<AtelierData> & { fieldsPatch?: Partial<AtelierFields> }) {
  const cur = readAtelier(mj, actId);
  const { fieldsPatch, ...rest } = patch;
  atelierMap(mj).set(actId, { ...cur, ...rest, fields: { ...cur.fields, ...rest.fields, ...fieldsPatch } });
}

export function listEncounters(mj: Y.Doc, actId: string | null): Encounter[] {
  return [...encountersMap(mj).values()].filter((e) => !actId || e.actId === actId || e.actId === null);
}

export function saveEncounter(mj: Y.Doc, e: Encounter) {
  encountersMap(mj).set(e.id, e);
}

export function toMonsters(e: Pick<Encounter, 'creatures'>, monsters: SrdMonster[]): EncounterMonster[] {
  return e.creatures
    .map((c) => {
      const m = monsters.find((x) => x.id === c.id);
      return m ? { id: m.id, name: m.name, xp: m.xp, count: c.count } : null;
    })
    .filter((x): x is EncounterMonster => !!x);
}

const knownCreatures = (list: GenCreature[], monsters: SrdMonster[]) =>
  list.filter((c) => monsters.some((m) => m.id === c.id) && c.nombre > 0).map((c) => ({ id: c.id, count: Math.min(20, Math.round(c.nombre)) }));

/** Liste de créatures envoyée à l'IA : celles adaptées au niveau du groupe. */
export function creatureList(monsters: SrdMonster[], level: number): string {
  return monsters
    .filter((m) => m.cr <= level + 3)
    .map((m) => `${m.id} : ${m.name} (FP ${m.crLabel}, ${m.xp} XP)`)
    .join('\n');
}

const short = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);

/** Contexte résumé envoyé à l'IA : univers, acte, atelier, journal récent. */
export function buildContext(client: SyncClient, opts: { sceneId?: string | null; tokenName?: string } = {}): string {
  const pub = client.doc(DOC_PUBLIC)!;
  const mj = client.doc(DOC_MJ)!;
  const out: string[] = [];
  const uni = listUniverse(mj);
  if (uni.length) {
    out.push('Univers :');
    for (const e of uni.slice(0, 60)) out.push(`- [${e.kind}] ${e.name} : ${short(e.text, 240)}${e.secret ? ` (secret : ${short(e.secret, 160)})` : ''}`);
  }
  const act = currentAct(mj);
  const scenes = listScenes(pub);
  if (act) {
    const at = readAtelier(mj, act.id).fields;
    out.push(`Acte en cours : ${act.name}`);
    if (at.accroche) out.push(`Accroche : ${short(at.accroche, 400)}`);
    if (at.enjeu) out.push(`Enjeu : ${short(at.enjeu, 400)}`);
    if (at.antagonisteNom) out.push(`Antagoniste : ${at.antagonisteNom}${at.antagonisteMotivation ? `, motivation : ${short(at.antagonisteMotivation, 300)}` : ''}`);
    if (at.recompenses) out.push(`Récompenses : ${short(at.recompenses, 300)}`);
    if (at.fin) out.push(`Fin : ${short(at.fin, 300)}`);
    for (const p of act.places) {
      const names = p.scenes.map((id) => scenes.find((s) => s.id === id)?.name).filter(Boolean);
      out.push(`- Lieu « ${p.name} » (${p.type}) : scènes ${names.join(', ') || 'aucune'}`);
    }
  }
  if (opts.sceneId) {
    const s = scenes.find((x) => x.id === opts.sceneId);
    const notes = readPrompter(mj, opts.sceneId);
    if (s) out.push(`Scène en cours : ${s.name}`);
    if (notes.lire.length) out.push(`Notes « à lire » déjà prêtes : ${notes.lire.map((n) => short(n, 300)).join(' | ')}`);
    if (notes.si.length) out.push(`Réactions prévues : ${notes.si.map((n) => short(n, 300)).join(' | ')}`);
  }
  if (opts.tokenName) out.push(`PNJ ciblé : ${opts.tokenName}`);
  const journal = readJournal(mj).slice(-12);
  if (journal.length) {
    out.push('Derniers événements du journal :');
    for (const j of journal) out.push(`- ${short(j.text, 200)}`);
  }
  return out.join('\n');
}

// ---------- « Ajouter à la campagne » : les brouillons deviennent de vrais objets ----------

const CARD_W = 190;
const CARD_H = 120;

function placePos(n: number) {
  return { x: 30 + (n % 4) * (CARD_W + 50), y: 30 + Math.floor(n / 4) * (CARD_H + 70) };
}

/** Crée les scènes d'un lieu (et leurs notes de souffleur, leurs rencontres). Renvoie l'objet Lieu. */
function materializePlace(client: SyncClient, actId: string, gp: GenPlace, n: number, monsters: SrdMonster[]): Place {
  const pub = client.doc(DOC_PUBLIC)!;
  const mj = client.doc(DOC_MJ)!;
  const sceneIds: string[] = [];
  for (const gs of gp.scenes) {
    const id = createScene(pub, gs.nom.slice(0, 80) || 'Scène', gp.nom.slice(0, 60));
    sceneIds.push(id);
    const lire = gs.aLire.trim() ? [gs.aLire.trim()] : [];
    const si = gs.siLesJoueurs.trim() ? [gs.siLesJoueurs.trim()] : [];
    prompterMap(mj).set(id, { lire, si });
    const creatures = knownCreatures(gs.rencontre?.creatures ?? [], monsters);
    if (creatures.length) saveEncounter(mj, { id: randomId(8), name: gs.rencontre.nom || gs.nom, actId, sceneId: id, creatures, accepted: false });
  }
  const types = ['ville', 'voyage', 'quartier', 'ruine', 'donjon', 'nature'];
  return {
    id: randomId(8),
    name: gp.nom.slice(0, 60) || `Lieu ${n + 1}`,
    type: (types.includes(gp.type) ? gp.type : 'ville') as Place['type'],
    ...placePos(n),
    scenes: sceneIds,
    notes: gp.description,
    npcs: [],
  };
}

/** PNJ : fiche d'univers (secrète tant qu'elle n'est pas révélée) + jeton caché + « ce qu'il sait » pour le souffleur. */
function materializeNpc(client: SyncClient, npc: GenNpc, sceneId: string | null) {
  const pub = client.doc(DOC_PUBLIC)!;
  const mj = client.doc(DOC_MJ)!;
  const e = newUniverseEntry('pnj', npc.nom.slice(0, 60) || 'PNJ', listUniverse(mj).length);
  e.text = [npc.role, npc.apparence].filter(Boolean).join('. ');
  e.secret = [npc.motivation && `Motivation : ${npc.motivation}`, npc.secret && `Secret : ${npc.secret}`, npc.sait && `Sait : ${npc.sait}`].filter(Boolean).join('\n');
  e.known = false;
  saveUniverse(pub, mj, e);
  if (sceneId) {
    const t = newToken(sceneId, { name: e.name, kind: 'neutre', x: 200 + Math.random() * 300, y: 200 + Math.random() * 200 });
    const tokenId = addToken(mj, t); // caché : seulement dans le document MJ
    if (npc.sait) npcNotesMap(mj).set(tokenId, [npc.sait]);
  }
}

export function applyAct(client: SyncClient, g: GenAct, monsters: SrdMonster[], brief: Brief): Act {
  const mj = client.doc(DOC_MJ)!;
  const act: Act = { id: randomId(8), name: g.titre.slice(0, 50) || 'Acte', places: [], links: [] };
  saveAct(mj, act); // l'acte existe avant ses rencontres
  g.lieux.forEach((gp, i) => act.places.push(materializePlace(client, act.id, gp, i, monsters)));
  const byName = (n: string) => act.places.find((p) => p.name.toLowerCase() === n.trim().toLowerCase());
  for (const l of g.liens) {
    const a = byName(l.de);
    const b = byName(l.vers);
    if (a && b && a.id !== b.id && !act.links.some((x) => x.from === a.id && x.to === b.id)) act.links.push({ id: randomId(8), from: a.id, to: b.id, label: l.condition.slice(0, 80) });
  }
  mj.transact(() => {
    saveAct(mj, act);
    campaignMap(mj).set('currentAct', act.id);
    atelierMap(mj).set(act.id, {
      mode: 'ecris',
      brief,
      fields: {
        accroche: g.accroche,
        enjeu: g.enjeu,
        antagonisteNom: g.antagoniste.nom,
        antagonisteMotivation: g.antagoniste.motivation,
        antagonisteSecret: [g.antagoniste.description, g.antagoniste.secret].filter(Boolean).join('\n'),
        recompenses: g.recompenses,
        fin: g.fin,
      },
    });
  });
  for (const npc of g.pnj) {
    const place = byName(npc.lieu);
    materializeNpc(client, npc, place?.scenes[0] ?? null);
  }
  return act;
}

export function applyTarget(client: SyncClient, kind: string, data: unknown, monsters: SrdMonster[], sceneId: string | null): string {
  const pub = client.doc(DOC_PUBLIC)!;
  const mj = client.doc(DOC_MJ)!;
  let act = currentAct(mj);
  if (kind === 'pnj') {
    const npc = data as GenNpc;
    const place = act?.places.find((p) => p.name.toLowerCase() === npc.lieu.trim().toLowerCase());
    materializeNpc(client, npc, place?.scenes[0] ?? sceneId);
    return `${npc.nom} est ajouté à l’univers (secret) avec un jeton caché.`;
  }
  if (kind === 'lieu') {
    if (!act) {
      act = { id: randomId(8), name: 'Acte I', places: [], links: [] };
      saveAct(mj, act);
      campaignMap(mj).set('currentAct', act.id);
    }
    const p = materializePlace(client, act.id, data as GenPlace, act.places.length, monsters);
    saveAct(mj, { ...act, places: [...act.places, p] });
    return `Le lieu « ${p.name} » est ajouté au déroulé avec ${p.scenes.length} scène(s).`;
  }
  if (kind === 'rencontre') {
    const r = data as GenTargetEncounter;
    saveEncounter(mj, { id: randomId(8), name: r.nom || 'Rencontre', actId: act?.id ?? null, sceneId, creatures: knownCreatures(r.creatures, monsters), accepted: false });
    return `La rencontre « ${r.nom} » est prête dans l’atelier.`;
  }
  const arc = data as GenArc;
  const e = newUniverseEntry('arc', arc.nom.slice(0, 60) || 'Arc', listUniverse(mj).length);
  e.text = [arc.resume, ...arc.etapes.map((s, i) => `${i + 1}. ${s.titre} : ${s.texte}`)].join('\n');
  e.secret = arc.secret;
  saveUniverse(pub, mj, e);
  return `L’arc « ${e.name} » est ajouté à l’univers (secret).`;
}

/** Pose les créatures d'une rencontre, cachées, sur la scène voulue. */
export function placeEncounter(
  e: Encounter,
  monsters: SrdMonster[],
  spawn: (m: SrdMonster, at: { x: number; y: number }, sceneId: string) => void,
  sceneId: string,
  center: { x: number; y: number },
) {
  let i = 0;
  for (const c of e.creatures) {
    const m = monsters.find((x) => x.id === c.id);
    if (!m) continue;
    for (let k = 0; k < c.count; k++, i++) spawn(m, { x: center.x + (i % 5) * 70 - 140, y: center.y + Math.floor(i / 5) * 70 }, sceneId);
  }
}

export function actScenes(mj: Y.Doc, actId: string | null): string[] {
  const a = actId ? actsMap(mj).get(actId) : null;
  return a ? a.places.flatMap((p) => p.scenes) : [];
}
