import { DOC_MJ, DOC_PUBLIC, playerDoc } from './protocol';
import type { Participant, Role } from './types';

/** Documents qu'un participant a le droit de recevoir. Le MJ reçoit tout. */
export function allowedDocs(me: Participant, all: Participant[]): string[] {
  if (me.role === 'mj') {
    return [DOC_PUBLIC, DOC_MJ, ...all.filter((p) => p.role !== 'mj' && p.role !== 'spectateur').map((p) => playerDoc(p.id))];
  }
  if (me.role === 'joueur') return [DOC_PUBLIC, playerDoc(me.id)];
  return [DOC_PUBLIC];
}

/** Un participant peut-il écrire dans ce document ? (le spectateur ne peut rien écrire) */
export function canWrite(me: Participant, doc: string): boolean {
  if (me.role === 'spectateur') return false;
  if (me.role === 'mj') return true;
  return doc === DOC_PUBLIC || doc === playerDoc(me.id);
}

export type RoleChangeError = 'session' | 'unknown' | 'last-mj' | 'same';

/**
 * Règles de changement de rôle (cahier 3.3) :
 * verrouillé pendant une séance ; passer quelqu'un en MJ fait de l'ancien MJ un joueur.
 * Renvoie la nouvelle liste, ou une erreur.
 */
export function applyRoleChange(
  participants: Participant[],
  sessionActive: boolean,
  targetId: string,
  role: Role,
): { ok: true; participants: Participant[] } | { ok: false; error: RoleChangeError } {
  if (sessionActive) return { ok: false, error: 'session' };
  const target = participants.find((p) => p.id === targetId);
  if (!target) return { ok: false, error: 'unknown' };
  if (target.role === role) return { ok: false, error: 'same' };
  if (target.role === 'mj') return { ok: false, error: 'last-mj' }; // on transfère le rôle de MJ en nommant quelqu'un d'autre
  const next = participants.map((p) => {
    if (p.id === targetId) return { ...p, role };
    if (role === 'mj' && p.role === 'mj') return { ...p, role: 'joueur' as Role };
    return p;
  });
  return { ok: true, participants: next };
}
