import * as Y from 'yjs';
import { roll, type RollResult } from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { animateRoll } from '../dice/Dice3D';
import { pushRoll, rollsArray, type RollPart, type RollRecord, type RollVisibility } from './game';

export interface RollRequest {
  label: string;
  parts: { label: string; formula: string }[];
  /** Coup critique : formule des dégâts (dés doublés). */
  critDamage?: (formula: string) => string;
  visibility?: RollVisibility;
}

/** Tire les dés, enregistre le jet là où il doit être vu, et lance l'animation chez soi. */
export function performRoll(client: SyncClient, req: RollRequest, visibility: RollVisibility): RollRecord | null {
  let crit = false;
  const parts: RollPart[] = [];
  for (const p of req.parts) {
    const isDamage = /^Dégâts|^Soins/.test(p.label);
    const formula = crit && isDamage && req.critDamage ? req.critDamage(p.formula) : p.formula;
    const result = roll(formula);
    if (!result) continue;
    if (!isDamage && result.natural != null && result.crit) crit = true;
    parts.push({ label: crit && isDamage ? `${p.label} (critique)` : p.label, formula, result });
  }
  if (!parts.length) return null;
  const rec = pushRoll(client, { label: req.label.slice(0, 120), visibility: req.visibility ?? visibility, parts });
  if (rec) animateRoll(parts.map((p) => p.result));
  return rec;
}

/** Total lisible d'une partie de jet : « 17 (14 + 3) ». */
export function partText(r: RollResult): string {
  const dice = r.terms
    .map((t, i) => {
      const sign = i === 0 ? (t.sign < 0 ? '−' : '') : t.sign < 0 ? ' − ' : ' + ';
      if (!t.sides) return `${sign}${t.value}`;
      const vals = t.results.map((v, k) => (t.kept[k] ? String(v) : `(${v})`)).join(', ');
      return `${sign}[${vals}]`;
    })
    .join('');
  return dice;
}

/**
 * Anime les jets des autres quand ils arrivent (mêmes faces que chez celui qui a lancé).
 * Les jets déjà présents au chargement ne sont pas rejoués.
 */
export function watchRemoteRolls(client: SyncClient, docs: Y.Doc[], onNew?: (r: RollRecord) => void): () => void {
  const since = Date.now();
  const offs: (() => void)[] = [];
  for (const doc of docs) {
    const arr = rollsArray(doc);
    const fn = (e: Y.YArrayEvent<RollRecord>) => {
      if (e.transaction.local) return;
      for (const item of e.changes.added) {
        for (const r of item.content.getContent() as RollRecord[]) {
          if (!r || r.by === client.snapshot.me?.id || r.at < since - 3000) continue;
          animateRoll(r.parts.map((p) => p.result));
          onNew?.(r);
        }
      }
    };
    arr.observe(fn);
    offs.push(() => arr.unobserve(fn));
  }
  return () => offs.forEach((f) => f());
}
