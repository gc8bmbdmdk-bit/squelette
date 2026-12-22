import * as Y from 'yjs';
import { DOC_MJ, type Arc, type CharacterData } from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { addJournal } from './campaign';
import { rollsArray, sheetsMap, type RollRecord } from './game';

/**
 * Journal automatique (navigateur du MJ) : il note seul les jets critiques, les créatures vaincues
 * et les arcs qui avancent. Les documents envoyés sont notés au moment de l'envoi (Docs.tsx).
 */
export function watchJournal(client: SyncClient, docs: Y.Doc[]): () => void {
  const since = Date.now();
  const offs: (() => void)[] = [];
  const mj = client.doc(DOC_MJ);
  if (!mj) return () => {};

  for (const doc of docs) {
    // Jets critiques
    const arr = rollsArray(doc);
    const onRoll = (e: Y.YArrayEvent<RollRecord>) => {
      for (const item of e.changes.added) {
        for (const r of item.content.getContent() as RollRecord[]) {
          if (!r || r.at < since - 3000) continue;
          const crit = r.parts.find((p) => p.result.crit);
          if (!crit) continue;
          addJournal(client, {
            kind: 'jet',
            text: `${r.byName} réussit un coup critique (${r.label}).`,
            known: r.visibility === 'public',
            ref: `jet:${r.id}`,
          });
        }
      }
    };
    arr.observe(onRoll);
    offs.push(() => arr.unobserve(onRoll));

    // Fiches : créatures vaincues (document MJ), arcs qui avancent (tous)
    const sheets = sheetsMap(doc);
    const arcSeen = new Map<string, number>();
    const snapshot = (id: string, s: CharacterData | undefined) => {
      for (const a of (s?.arcs ?? []) as Arc[]) arcSeen.set(`${id}:${a.id}`, a.current);
    };
    sheets.forEach((s, id) => snapshot(id, s));
    const onSheets = (e: Y.YMapEvent<CharacterData>) => {
      for (const id of e.keysChanged) {
        const s = sheets.get(id);
        if (!s) continue;
        if (doc === mj && s.kind === 'creature' && (s.hp ?? 1) <= 0) {
          addJournal(client, { kind: 'vaincu', text: `${s.name} est vaincu${s.feminine ? 'e' : ''}.`, known: true, ref: `vaincu:${id}` });
        }
        for (const a of (s.arcs ?? []) as Arc[]) {
          const k = `${id}:${a.id}`;
          const before = arcSeen.get(k);
          arcSeen.set(k, a.current);
          if (before !== undefined && a.current > before) {
            const step = a.steps[a.current]?.name ?? `étape ${a.current + 1}`;
            addJournal(client, { kind: 'arc', text: `Arc « ${a.name} » de ${s.name} : ${step}.`, known: false, ref: `arc:${k}:${a.current}` });
          }
        }
      }
    };
    sheets.observe(onSheets);
    offs.push(() => sheets.unobserve(onSheets));
  }
  return () => offs.forEach((f) => f());
}
