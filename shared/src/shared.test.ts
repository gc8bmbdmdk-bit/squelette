import { describe, expect, it } from 'vitest';
import { applyRoleChange, allowedDocs, canWrite } from './permissions';
import { cellDistance, gridFromTwoClicks, snapToGrid, pathMeters } from './grid';
import { simplifyPath, pointAlong, pathLength } from './path';
import { DEFAULT_GRID, type Participant } from './types';
import { isTableId, randomId, TABLE_ID_LENGTH } from './ids';

const mj: Participant = { id: 'm', pseudo: 'Adam', color: '#fff', role: 'mj' };
const j1: Participant = { id: 'a', pseudo: 'Isaure', color: '#fff', role: 'joueur' };
const j2: Participant = { id: 'b', pseudo: 'Brann', color: '#fff', role: 'joueur' };
const sp: Participant = { id: 's', pseudo: 'Curieux', color: '#fff', role: 'spectateur' };
const all = [mj, j1, j2, sp];

describe('documents autorisés', () => {
  it('le MJ reçoit tout, le joueur seulement public et le sien', () => {
    expect(allowedDocs(mj, all)).toEqual(['public', 'mj', 'joueur:a', 'joueur:b']);
    expect(allowedDocs(j1, all)).toEqual(['public', 'joueur:a']);
    expect(allowedDocs(sp, all)).toEqual(['public']);
  });
  it('le joueur ne reçoit jamais le document mj ni celui des autres', () => {
    expect(allowedDocs(j1, all)).not.toContain('mj');
    expect(allowedDocs(j1, all)).not.toContain('joueur:b');
  });
  it('droits d’écriture', () => {
    expect(canWrite(j1, 'public')).toBe(true);
    expect(canWrite(j1, 'joueur:b')).toBe(false);
    expect(canWrite(j1, 'mj')).toBe(false);
    expect(canWrite(sp, 'public')).toBe(false);
    expect(canWrite(mj, 'joueur:b')).toBe(true);
  });
});

describe('changement de rôle', () => {
  it('refusé pendant la séance', () => {
    expect(applyRoleChange(all, true, 'a', 'mj')).toEqual({ ok: false, error: 'session' });
  });
  it('nommer un nouveau MJ fait de l’ancien un joueur', () => {
    const r = applyRoleChange(all, false, 'a', 'mj');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.participants.find((p) => p.id === 'a')!.role).toBe('mj');
      expect(r.participants.find((p) => p.id === 'm')!.role).toBe('joueur');
      expect(r.participants.filter((p) => p.role === 'mj')).toHaveLength(1);
    }
  });
  it('on ne retire pas le rôle de MJ directement', () => {
    expect(applyRoleChange(all, false, 'm', 'joueur')).toEqual({ ok: false, error: 'last-mj' });
  });
  it('joueur en spectateur', () => {
    const r = applyRoleChange(all, false, 'b', 'spectateur');
    expect(r.ok && r.participants.find((p) => p.id === 'b')!.role).toBe('spectateur');
  });
});

describe('grille', () => {
  const g = { ...DEFAULT_GRID, size: 70, offsetX: 0, offsetY: 0 };
  it('aimante au centre de la case (taille moyenne) ou à l’intersection (grande)', () => {
    expect(snapToGrid({ x: 80, y: 130 }, g)).toEqual({ x: 105, y: 105 });
    expect(snapToGrid({ x: 80, y: 130 }, g, 2)).toEqual({ x: 70, y: 140 });
  });
  it('règles 2024 : une diagonale compte une case', () => {
    expect(cellDistance({ x: 35, y: 35 }, { x: 35 + 70 * 4, y: 35 + 70 * 4 }, g)).toBe(4);
    expect(pathMeters([{ x: 35, y: 35 }, { x: 35 + 70 * 4, y: 35 }], g)).toBe(6);
  });
  it('distance hexagonale', () => {
    const h = { ...g, type: 'hex' as const };
    const a = snapToGrid({ x: 200, y: 200 }, h);
    const b = { x: a.x + 70 * 3, y: a.y };
    expect(cellDistance(a, b, h)).toBe(3);
  });
  it('alignement en deux clics', () => {
    const r = gridFromTwoClicks({ x: 112, y: 48 }, { x: 162, y: 98 }, g);
    expect(r.size).toBe(50);
    expect(r.offsetX).toBe(12);
    expect(r.offsetY).toBe(48);
  });
});

describe('trajets', () => {
  it('ne garde que les positions clés', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i * 4, y: 0 })).concat(Array.from({ length: 50 }, (_, i) => ({ x: 196, y: i * 4 })));
    const s = simplifyPath(pts, 3);
    expect(s.length).toBe(3);
    expect(pathLength(s)).toBeCloseTo(196 + 196, 0);
  });
  it('position le long du trajet', () => {
    expect(pointAlong([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 15)).toEqual({ x: 10, y: 5 });
  });
});

describe('identifiants', () => {
  it('identifiant de table long et valide', () => {
    const id = randomId(TABLE_ID_LENGTH);
    expect(isTableId(id)).toBe(true);
    expect(isTableId('abc')).toBe(false);
  });
});
