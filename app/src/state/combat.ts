import * as Y from 'yjs';
import { DOC_MJ, DOC_PUBLIC, derive, monsterDerived, randomDie, type CharacterData } from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { listTokens, type TokenView } from './model';
import type { Srd } from './srd';
import {
  EMPTY_TURN,
  combatHiddenMap,
  fullOrder,
  pushChat,
  readCombat,
  readHiddenCombat,
  readSheet,
  sortOrder,
  tickConditions,
  writeCombat,
  type Combatant,
} from './game';

/** Initiative et vitesse d'un jeton, lues dans sa fiche si elle existe. */
export function tokenStats(client: SyncClient, srd: Srd | null, t: TokenView): { init: number; dex: number; speed: number; sheet: CharacterData | null } {
  const sheet = t.sheetId && t.sheetDoc ? readSheet(client, t.sheetDoc, t.sheetId) : null;
  if (!sheet || !srd) return { init: 0, dex: 0, speed: 9, sheet };
  const d = sheet.kind === 'creature' ? monsterDerived(sheet, srd.monsters.find((m) => m.id === sheet.monsterId), srd.core) : derive(sheet, srd.core, srd.spells);
  return { init: d.initiative, dex: d.mods.dex, speed: d.speed, sheet };
}

const sys = (client: SyncClient, text: string) => pushChat(client, { text, system: true });

/** Le MJ lance l'initiative de tous les jetons de la scène (les cachés restent dans le document MJ). */
export function startCombat(client: SyncClient, srd: Srd | null, sceneId: string) {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub || !mj) return;
  const tokens = listTokens(pub, mj, sceneId);
  const visible: Combatant[] = [];
  const hidden: Combatant[] = [];
  const lines: string[] = [];
  for (const t of tokens) {
    const s = tokenStats(client, srd, t);
    const die = randomDie(20);
    const c: Combatant = { id: t.id, init: die + s.init, dex: s.dex };
    (t.hidden ? hidden : visible).push(c);
    if (!t.hidden) lines.push(`${t.name} ${c.init}`);
  }
  const order = sortOrder([...visible, ...hidden]);
  const first = order[0]?.id ?? '';
  const firstHidden = hidden.some((h) => h.id === first);
  writeCombat(pub, {
    active: true,
    round: 1,
    order: sortOrder(visible),
    current: firstHidden ? '' : first,
    turn: { ...EMPTY_TURN },
    endRequest: '',
    sceneId,
  });
  mj.transact(() => {
    combatHiddenMap(mj).set('order', sortOrder(hidden));
    combatHiddenMap(mj).set('current', firstHidden ? first : '');
  });
  sys(client, `Initiative : ${sortOrder(visible).map((c) => `${tokens.find((t) => t.id === c.id)?.name} ${c.init}`).join(', ')}.`);
}

/** Tour suivant (MJ) : décompte des états du jeton qui finit son tour, puis passage au suivant. */
export function nextTurn(client: SyncClient) {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub || !mj) return;
  const c = readCombat(pub);
  if (!c.active) return;
  const order = fullOrder(pub, mj);
  if (!order.length) return;
  const hidden = readHiddenCombat(mj);
  const cur = c.current || hidden.current;
  const ended = cur ? tickConditions(pub, mj, cur) : [];
  const curToken = cur ? listTokens(pub, mj, c.sceneId).find((t) => t.id === cur) : undefined;
  if (ended.length && curToken && !curToken.hidden) sys(client, `${curToken.name} : ${ended.join(', ')} ${ended.length > 1 ? 'prennent' : 'prend'} fin.`);
  let i = order.findIndex((o) => o.id === cur);
  let round = c.round;
  i += 1;
  if (i >= order.length) {
    i = 0;
    round += 1;
    sys(client, `Round ${round}.`);
  }
  const next = order[i].id;
  const nextHidden = hidden.order.some((h) => h.id === next);
  writeCombat(pub, { current: nextHidden ? '' : next, round, turn: { ...EMPTY_TURN }, endRequest: '' });
  mj.transact(() => combatHiddenMap(mj).set('current', nextHidden ? next : ''));
}

export function endCombat(client: SyncClient) {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub) return;
  writeCombat(pub, { active: false, order: [], current: '', endRequest: '', turn: { ...EMPTY_TURN }, round: 1 });
  mj?.transact(() => {
    combatHiddenMap(mj).set('order', []);
    combatHiddenMap(mj).set('current', '');
  });
  sys(client, 'Fin du combat.');
}

/** Ajoute un jeton au combat en cours (initiative tirée). */
export function joinCombat(client: SyncClient, srd: Srd | null, t: TokenView) {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub || !mj) return;
  const s = tokenStats(client, srd, t);
  const c: Combatant = { id: t.id, init: randomDie(20) + s.init, dex: s.dex };
  if (t.hidden) {
    const h = readHiddenCombat(mj);
    combatHiddenMap(mj).set('order', sortOrder([...h.order.filter((x) => x.id !== t.id), c]));
  } else {
    const cs = readCombat(pub);
    writeCombat(pub, { order: sortOrder([...cs.order.filter((x) => x.id !== t.id), c]) });
    sys(client, `${t.name} rejoint le combat (initiative ${c.init}).`);
  }
}

export function leaveCombat(client: SyncClient, id: string) {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub) return;
  const cs = readCombat(pub);
  if (cs.current === id) nextTurn(client);
  writeCombat(pub, { order: readCombat(pub).order.filter((x) => x.id !== id) });
  if (mj) combatHiddenMap(mj).set('order', readHiddenCombat(mj).order.filter((x) => x.id !== id));
}

/** Le joueur a fini son tour : il le signale, le navigateur du MJ fait avancer. */
export function requestEndTurn(pub: Y.Doc, tokenId: string) {
  writeCombat(pub, { endRequest: tokenId });
}

/** Mouvement utilisé pendant le tour en cours. */
export function addMovement(pub: Y.Doc, meters: number) {
  const c = readCombat(pub);
  writeCombat(pub, { turn: { ...c.turn, move: Math.round((c.turn.move + meters) * 10) / 10 } });
}
