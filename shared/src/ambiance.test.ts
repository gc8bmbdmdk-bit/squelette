import { describe, expect, it } from 'vitest';
import { darknessTint, isLit, nextInterval, pathEnters, seesAtNight, zoneGain } from './ambiance';
import { nextStep, placeState, publicPart, sceneState, type Act, type UniverseEntry } from './campaign';
import { visibilityPolygon } from './vision';

describe('zones sonores', () => {
  const z = { x: 100, y: 100, radius: 50, volume: 1 };
  it('le volume monte en s’approchant du centre', () => {
    expect(zoneGain(z, { x: 200, y: 100 })).toBe(0);
    const far = zoneGain(z, { x: 140, y: 100 });
    const near = zoneGain(z, { x: 110, y: 100 });
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(far);
    expect(zoneGain(z, { x: 100, y: 100 })).toBe(1);
    expect(zoneGain(z, null)).toBe(0);
  });
  it('un trajet qui entre dans la zone la déclenche, pas un trajet qui en part', () => {
    expect(pathEnters([{ x: 0, y: 100 }, { x: 100, y: 100 }], z)).toBe(true);
    // Traverse sans s'arrêter dedans
    expect(pathEnters([{ x: 0, y: 100 }, { x: 300, y: 100 }], z)).toBe(true);
    expect(pathEnters([{ x: 100, y: 100 }, { x: 300, y: 100 }], z)).toBe(false);
    expect(pathEnters([{ x: 0, y: 0 }, { x: 300, y: 0 }], z)).toBe(false);
  });
  it('intervalle aléatoire borné', () => {
    expect(nextInterval(40, 90, () => 0)).toBe(40);
    expect(nextInterval(40, 90, () => 1)).toBe(90);
    expect(nextInterval(90, 40, () => 0.5)).toBe(65);
  });
});

describe('lumières et nuit', () => {
  const wall = [{ a: { x: 200, y: 0 }, b: { x: 200, y: 400 } }];
  const bounds = { x: 0, y: 0, w: 1000, h: 1000 };
  const lantern = { x: 100, y: 200, radius: 300, poly: visibilityPolygon({ x: 100, y: 200 }, wall, bounds, 300) };
  it('une lumière éclaire dans son rayon, pas derrière un mur', () => {
    expect(isLit({ x: 150, y: 200 }, [lantern])).toBe(true);
    expect(isLit({ x: 250, y: 200 }, [lantern])).toBe(false);
    expect(isLit({ x: 100, y: 600 }, [lantern])).toBe(false);
  });
  it('de nuit : on voit ce qui est éclairé, ou à portée de vision dans le noir', () => {
    const viewer = { x: 100, y: 800, poly: visibilityPolygon({ x: 100, y: 800 }, wall, bounds), darkvision: 0 };
    expect(seesAtNight({ x: 100, y: 300 }, viewer, [lantern])).toBe(true);
    expect(seesAtNight({ x: 600, y: 800 }, viewer, [lantern])).toBe(false);
    expect(seesAtNight({ x: 300, y: 800 }, { ...viewer, darkvision: 250 }, [lantern])).toBe(true);
  });
  it('voile de nuit progressif', () => {
    expect(darknessTint(0).a).toBe(0);
    expect(darknessTint(0.5).a).toBeLessThan(darknessTint(0.9).a);
  });
});

describe('déroulé de campagne', () => {
  const act: Act = {
    id: 'a',
    name: 'Acte I',
    places: [
      { id: 'p1', name: 'Corne-Noire', type: 'ville', x: 0, y: 0, scenes: ['s1', 's2'], notes: '', npcs: [] },
      { id: 'p2', name: 'La route', type: 'voyage', x: 0, y: 0, scenes: ['s3'], notes: '', npcs: [] },
      { id: 'p3', name: 'Le marché', type: 'quartier', x: 0, y: 0, scenes: ['s4'], notes: '', npcs: [] },
      { id: 'p4', name: 'Les docks', type: 'quartier', x: 0, y: 0, scenes: ['s5'], notes: '', npcs: [] },
    ],
    links: [
      { id: 'l1', from: 'p1', to: 'p2', label: '' },
      { id: 'l2', from: 'p2', to: 'p3', label: 'si Corvin est livré' },
      { id: 'l3', from: 'p2', to: 'p4', label: 'si Corvin est protégé' },
    ],
  };
  it('scène suivante : dans le lieu, puis le lieu suivant, puis les branches', () => {
    expect(nextStep(act, { activeSceneId: null, played: [], taken: [] })).toMatchObject({ kind: 'scene', sceneId: 's1' });
    expect(nextStep(act, { activeSceneId: 's1', played: [], taken: [] })).toMatchObject({ kind: 'scene', sceneId: 's2' });
    expect(nextStep(act, { activeSceneId: 's2', played: ['s1'], taken: [] })).toMatchObject({ kind: 'scene', sceneId: 's3', linkId: 'l1' });
    const b = nextStep(act, { activeSceneId: 's3', played: ['s1', 's2'], taken: ['l1'] });
    expect(b.kind).toBe('branches');
    if (b.kind === 'branches') expect(b.options.map((o) => o.label)).toEqual(['si Corvin est livré', 'si Corvin est protégé']);
    expect(nextStep(act, { activeSceneId: 's4', played: [], taken: [] }).kind).toBe('fin');
  });
  it('états joué / en cours / à venir', () => {
    const p = { activeSceneId: 's3', played: ['s1', 's2'], taken: ['l1'] };
    expect(placeState(act.places[0], p)).toBe('joue');
    expect(placeState(act.places[1], p)).toBe('en-cours');
    expect(placeState(act.places[2], p)).toBe('a-venir');
    expect(sceneState('s1', p)).toBe('joue');
    expect(sceneState('s5', p)).toBe('a-venir');
  });
  it('la partie publique d’une fiche d’univers n’a jamais le secret', () => {
    const e: UniverseEntry = { id: 'v', kind: 'pnj', name: 'Vesna', text: 'Marchande', secret: 'Espionne', image: null, links: ['x', 'y'], known: true, order: 0 };
    const pub = publicPart(e, new Set(['v', 'x']));
    expect(JSON.stringify(pub)).not.toContain('Espionne');
    expect(pub.links).toEqual(['x']);
  });
});

import { balanceEncounter, encounterDanger, mentorChecklist, readyCount, parsePartialJson, EMPTY_ATELIER } from './index';

describe('IA : mentor, difficulté, JSON partiel', () => {
  it('la jauge passe de 5 à 6 quand l’antagoniste a une motivation', () => {
    const fields = { ...EMPTY_ATELIER, accroche: 'Un enfant disparaît', enjeu: 'La ville brûlera', antagonisteNom: 'Ossian', recompenses: '300 po', fin: '' };
    const base = { fields, places: 3, scenes: 4, encounters: 0 };
    expect(readyCount(mentorChecklist(base))).toBe(5);
    expect(readyCount(mentorChecklist({ ...base, fields: { ...fields, antagonisteMotivation: 'Venger sa sœur' } }))).toBe(6);
  });
  it('difficulté 2024 : 4 personnages de niveau 5', () => {
    const party = { players: 4, level: 5 };
    // budget : faible 2000, modéré 3000, élevé 4400
    expect(encounterDanger([{ id: 'a', name: 'Loup', xp: 50, count: 4 }], party)).toBe('faible');
    expect(encounterDanger([{ id: 'o', name: 'Ogre', xp: 450, count: 6 }], party)).toBe('modere');
    const trop = [{ id: 'g', name: 'Géant', xp: 1800, count: 4 }];
    expect(encounterDanger(trop, party)).toBe('mortel');
    const fixed = balanceEncounter(trop, party);
    expect(encounterDanger(fixed, party)).not.toBe('mortel');
    expect(fixed[0].count).toBe(2);
  });
  it('JSON partiel lisible au fil de l’eau', () => {
    expect(parsePartialJson('{"titre": "La tour')).toEqual({ titre: 'La tour' });
    expect(parsePartialJson('{"lieux": [{"nom": "A"}, {"nom"')).toEqual({ lieux: [{ nom: 'A' }, {}] });
    expect(parsePartialJson('{"a": 1,')).toEqual({ a: 1 });
    expect(parsePartialJson('')).toBeUndefined();
  });
});
