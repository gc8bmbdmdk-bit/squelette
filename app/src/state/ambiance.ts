import * as Y from 'yjs';
import { pathEnters, randomId, type Ambiance, type AmbiancePlay, type Point, type SoundRef, type Track, type TrackKind } from '@squelette/shared';
import { PACK, packSound, type SoundCredit } from '../audio/pack';
import { PRESETS } from '../audio/presets';
import { soundZonesMap, type ZoneView } from './model';

/**
 * Sons (étape 5), répartis ainsi :
 *  mj     : ambiances (préparées), sounds (sons importés), audioMeta
 *  public : audio (ambiance en cours, volume général, bruitages 1 à 9), soundZones (zones sonores)
 */

export const ambiancesMap = (mj: Y.Doc) => mj.getMap<Ambiance>('ambiances');
export const soundsMap = (mj: Y.Doc) => mj.getMap<ImportedSound>('sounds');
export const audioMap = (pub: Y.Doc) => pub.getMap<unknown>('audio');

export interface ImportedSound {
  id: string;
  name: string;
  fileId: string;
  kind: TrackKind;
  /** Auteur et licence, pour les sons pris dans le catalogue en ligne. */
  credit?: SoundCredit;
}

export interface AudioState {
  current: AmbiancePlay | null;
  master: number;
  board: (SoundRef | null)[];
}

export function readAudio(pub: Y.Doc): AudioState {
  const m = audioMap(pub);
  const board = (m.get('board') as (SoundRef | null)[] | undefined) ?? [];
  return {
    current: (m.get('current') as AmbiancePlay | null) ?? null,
    master: (m.get('master') as number) ?? 1,
    board: Array.from({ length: 9 }, (_, i) => board[i] ?? null),
  };
}

export function launchAmbiance(pub: Y.Doc, amb: Ambiance | null) {
  const prev = readAudio(pub).current;
  if (!amb) {
    audioMap(pub).set('current', null);
    return;
  }
  const play: AmbiancePlay = { ...amb, tracks: amb.tracks.map((t) => ({ ...t })), seq: (prev?.seq ?? 0) + 1, startedAt: Date.now() };
  audioMap(pub).set('current', play);
}

export function setBoardSlot(pub: Y.Doc, i: number, ref: SoundRef | null) {
  const board = readAudio(pub).board;
  board[i] = ref;
  audioMap(pub).set('board', board);
}

export interface LibrarySound extends SoundRef {
  kind: TrackKind;
  /** Catégorie de la bibliothèque livrée ; null pour un son importé. */
  cat: string | null;
  credit: SoundCredit | null;
}

const PACK_SOUNDS: LibrarySound[] = PACK.map((s) => ({ soundId: s.id, fileId: null, name: s.name, kind: s.kind, cat: s.cat, credit: s.credit }));

/** Tous les sons utilisables : sons importés, puis bibliothèque livrée avec l'appli. */
export function allSounds(mj: Y.Doc | undefined): LibrarySound[] {
  const mine: LibrarySound[] = [];
  if (mj) soundsMap(mj).forEach((s) => mine.push({ soundId: s.id, fileId: s.fileId, name: s.name, kind: s.kind, cat: null, credit: s.credit ?? null }));
  return [...mine.sort((a, b) => a.name.localeCompare(b.name)), ...PACK_SOUNDS];
}

const ref = (id: string, name: string): SoundRef => ({ soundId: id, fileId: null, name });

export function newTrack(r: SoundRef, kind: TrackKind): Track {
  return {
    id: randomId(6),
    ...r,
    kind,
    volume: kind === 'musique' ? 0.5 : kind === 'ambiance' ? 0.6 : 0.8,
    loop: kind !== 'ponctuel',
    fade: kind === 'ponctuel' ? 0.1 : 3,
    min: 30,
    max: 90,
  };
}

/** Ambiances prêtes à jouer : ajoutées une seule fois, aussi aux tables créées avant la grande bibliothèque. */
function seedPresets(mj: Y.Doc, meta: Y.Map<unknown>) {
  if (meta.get('presets')) return;
  mj.transact(() => {
    const names = new Set([...ambiancesMap(mj).values()].map((a) => a.name));
    for (const p of PRESETS) {
      if (names.has(p.name)) continue;
      const tracks = p.tracks.flatMap(([id, volume, min, max]) => {
        const s = packSound(id);
        return s ? [{ ...newTrack(ref(id, s.name), s.kind), volume, ...(min && max ? { min, max } : {}) }] : [];
      });
      const id = randomId(8);
      ambiancesMap(mj).set(id, { id, name: p.name, tracks });
    }
    meta.set('presets', 1);
  });
}

/** Ambiances et bruitages d'exemple, créés à la première ouverture de la table par le MJ. */
export function seedAudio(pub: Y.Doc, mj: Y.Doc) {
  const meta = mj.getMap<unknown>('audioMeta');
  seedPresets(mj, meta);
  if (meta.get('seeded')) return;
  const tour: Ambiance = {
    id: randomId(8),
    name: 'La tour de guet',
    tracks: [
      newTrack(ref('int:musique-veille', 'La veille (musique)'), 'musique'),
      newTrack(ref('int:pluie', 'Pluie'), 'ambiance'),
      { ...newTrack(ref('int:tonnerre', 'Tonnerre'), 'ponctuel'), min: 25, max: 60 },
    ],
  };
  const taverne: Ambiance = {
    id: randomId(8),
    name: 'Taverne',
    tracks: [newTrack(ref('int:musique-taverne', 'Taverne (musique)'), 'musique'), { ...newTrack(ref('int:feu', 'Feu de camp'), 'ambiance'), volume: 0.4 }],
  };
  const foret: Ambiance = {
    id: randomId(8),
    name: 'Forêt la nuit',
    tracks: [newTrack(ref('int:vent', 'Vent'), 'ambiance'), { ...newTrack(ref('int:hurlement', 'Hurlement'), 'ponctuel'), min: 40, max: 90, volume: 0.5 }],
  };
  mj.transact(() => {
    for (const a of [tour, taverne, foret]) ambiancesMap(mj).set(a.id, a);
    meta.set('seeded', true);
  });
  if (!readAudio(pub).board.some(Boolean)) {
    audioMap(pub).set('board', [
      ref('int:hurlement', 'Hurlement'),
      ref('int:tonnerre', 'Tonnerre'),
      ref('int:porte', 'Porte qui grince'),
      ref('int:cloche', 'Cloche'),
      ref('int:epees', 'Choc d’épées'),
      ref('lib:rugissement', 'Rugissement profond'),
      ref('lib:boule-feu', 'Boule de feu'),
      ref('lib:rire-malefique', 'Rire maléfique'),
      ref('lib:explosion', 'Explosion'),
    ]);
  }
}

/**
 * Un jeton vient de bouger : les zones « à l'entrée » qu'il traverse se déclenchent.
 * Le compteur est augmenté dans la même modification que le déplacement : chaque navigateur
 * voit le compteur monter et joue le son, une seule fois.
 */
export function triggerZones(pub: Y.Doc, zones: ZoneView[], path: Point[]) {
  for (const z of zones) {
    if (z.mode === 'distance') continue;
    if (z.mode === 'entree' && z.triggers > 0) continue;
    if (!pathEnters(path, z)) continue;
    const cur = soundZonesMap(pub).get(z.id);
    if (cur) soundZonesMap(pub).set(z.id, { ...cur, triggers: cur.triggers + 1 });
  }
}
