import { describe, expect, it } from 'vitest';
import { cleanMapPlan, inRoom, layoutLights, layoutMap, layoutWalls, MAP_CELL, MAP_OBJECT_TYPES, mapRandom, onFloor, PLACES, type MapLayout, type MapPlan } from './mapplan';
import { segmentHit } from './vision';

const room = (nom: string, x: number, y: number, largeur: number, hauteur: number, extra: Partial<MapPlan['salles'][0]> = {}) => ({ nom, forme: 'rectangle' as const, x, y, largeur, hauteur, objets: [], ...extra });
const plan = (p: Partial<MapPlan>): MapPlan => ({ lieu: 'donjon', largeur: 26, hauteur: 18, entree: 'aucune', sol: 'pave', ruisseau: 'aucun', salles: [], passages: [], ...p });

/** Salles atteintes de case en case depuis la première, sans traverser un mur (les portes s'ouvrent, un passage secret aussi). */
function reachable(L: MapLayout): Set<string> {
  const walls = L.sight.map((w) => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }] as const);
  const start = { x: Math.floor(L.rooms[0].x + L.rooms[0].w / 2) + 0.5, y: Math.floor(L.rooms[0].y + L.rooms[0].h / 2) + 0.5 };
  const seen = new Set([`${start.x},${start.y}`]);
  const queue = [start];
  while (queue.length) {
    const p = queue.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const q = { x: p.x + dx, y: p.y + dy };
      const k = `${q.x},${q.y}`;
      if (q.x < 0 || q.y < 0 || q.x > L.cols || q.y > L.rows || seen.has(k)) continue;
      if (walls.some(([a, b]) => segmentHit(p, q, a, b) !== null)) continue;
      seen.add(k);
      queue.push(q);
    }
  }
  // Et on ne sort jamais du sol (au bord d'une salle ronde, le centre d'une case peut mordre sur le mur).
  if (L.kind !== 'exterieur')
    for (const k of seen) {
      const [x, y] = k.split(',').map(Number);
      expect([0, 0.3, -0.3].some((a) => [0, 0.3, -0.3].some((b) => onFloor(L, x + a, y + b, 1))), k).toBe(true);
    }
  return new Set(L.rooms.filter((r) => [...seen].some((k) => inRoom(r, Number(k.split(',')[0]), Number(k.split(',')[1])))).map((r) => r.nom));
}

describe('plan de carte', () => {
  it('refuse un plan vide et remet d’aplomb les valeurs folles', () => {
    expect(cleanMapPlan(null)).toBeNull();
    expect(cleanMapPlan({ salles: [] })).toBeNull();
    const p = cleanMapPlan({ lieu: 'lune', largeur: 900, hauteur: -3, salles: [{ nom: 'A', x: -5, y: 'z', largeur: 99, hauteur: 1, objets: [{ type: 'dragon' }, { type: 'os', place: 'plafond', nombre: 900 }] }, { nom: 'A' }] });
    expect(p).toMatchObject({ lieu: 'donjon', largeur: 30, hauteur: 12, entree: 'aucune' });
    expect(p!.salles.map((s) => s.nom)).toEqual(['A', 'A bis']);
    expect(p!.salles[0].objets).toEqual([{ type: 'os', place: 'reparti', nombre: 12 }]);
  });

  it('cale murs et portes sur la grille, et relie les salles', () => {
    const L = layoutMap(plan({ salles: [room('A', 2, 2, 6, 5), room('B', 12, 3, 6, 6), room('C', 4, 11, 8, 5)], passages: [{ de: 'A', vers: 'B', porte: 'porte' }, { de: 'B', vers: 'C', porte: 'verrouillee' }] }));
    for (const s of [...L.walls, ...L.doors]) for (const v of [s.x1, s.y1, s.x2, s.y2]) expect(v).toBe(Math.round(v));
    const w = layoutWalls(L);
    const doors = w.filter((x) => x.kind === 'porte');
    expect(doors.map((d) => d.locked)).toEqual([false, true]);
    for (const d of doors) expect(Math.abs(d.x2 - d.x1) + Math.abs(d.y2 - d.y1)).toBe(MAP_CELL * 1.6);
    expect(reachable(L)).toEqual(new Set(['A', 'B', 'C']));
  });

  it('un passage secret est un mur, pas une porte visible', () => {
    const w = layoutWalls(layoutMap(plan({ salles: [room('A', 2, 2, 6, 5), room('B', 12, 3, 6, 6)], passages: [{ de: 'A', vers: 'B', porte: 'secrete' }] })));
    expect(w.some((x) => x.kind === 'porte')).toBe(false);
  });

  it('ouvre une salle ronde sur son couloir, sans fente ailleurs', () => {
    const L = layoutMap(plan({ salles: [room('A', 2, 5, 6, 6), room('R', 14, 4, 8, 8, { forme: 'ronde' })], passages: [{ de: 'A', vers: 'R', porte: 'porte' }] }));
    expect(L.rooms[1].w % 2).toBe(1);
    expect(reachable(L)).toEqual(new Set(['A', 'R']));
    // Contour fermé : chaque bout de mur touche un autre bout, ou un bout de porte.
    const doors = layoutWalls(L, 1000).filter((w) => w.kind === 'porte').map((w) => ({ x1: w.x1 / 1000, y1: w.y1 / 1000, x2: w.x2 / 1000, y2: w.y2 / 1000 }));
    expect(doors).toHaveLength(1);
    const ends = [...L.sight, ...doors].flatMap((s) => [[s.x1, s.y1], [s.x2, s.y2]]);
    for (const [x, y] of L.sight.flatMap((s) => [[s.x1, s.y1], [s.x2, s.y2]])) {
      const onWall = L.sight.filter((s) => segmentDistance(x, y, s) < 0.06).length;
      expect(onWall + ends.filter(([a, b]) => Math.hypot(a - x, b - y) < 0.06).length).toBeGreaterThan(2);
    }
  });

  it('tient debout avec des plans au hasard : salles séparées et accessibles, objets sur des cases libres', () => {
    for (let n = 0; n < 60; n++) {
      const r = mapRandom(n + 1);
      const i = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
      const salles = Array.from({ length: i(1, 8) }, (_, k) =>
        room(`S${k}`, i(0, 28), i(0, 18), i(3, 12), i(3, 9), {
          forme: r() < 0.3 ? 'ronde' : 'rectangle',
          objets: Array.from({ length: i(0, 6) }, () => ({ type: MAP_OBJECT_TYPES[i(0, MAP_OBJECT_TYPES.length - 1)], place: PLACES[i(0, PLACES.length - 1)], nombre: i(1, 6) })),
        }),
      );
      const lieu = (['donjon', 'grotte', 'interieur', 'exterieur'] as const)[n % 4];
      const L = layoutMap(cleanMapPlan(plan({ lieu, salles, entree: 'ouest', ruisseau: 'nord-sud', largeur: i(16, 30), hauteur: i(12, 20) }))!);
      for (const a of L.rooms) {
        expect(a.x >= 1 && a.y >= 1 && a.x + a.w <= L.cols - 1 && a.y + a.h <= L.rows - 1).toBe(true);
        for (const b of L.rooms) if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
      }
      if (lieu !== 'exterieur') expect(reachable(L).size, `plan ${n}`).toBe(L.rooms.length);
      const solid = L.objects.filter((o) => !['cercle', 'sang', 'tapis', 'menhirs'].includes(o.type)).map((o) => `${o.x},${o.y}`);
      expect(new Set(solid).size).toBe(solid.length);
      for (const l of layoutLights(L)) expect(l.x >= 0 && l.y >= 0 && l.x <= L.cols * MAP_CELL && l.y <= L.rows * MAP_CELL).toBe(true);
    }
  });
});

function segmentDistance(x: number, y: number, s: { x1: number; y1: number; x2: number; y2: number }) {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (y - s.y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - s.x1 - t * dx, y - s.y1 - t * dy);
}
