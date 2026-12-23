import type { TrackKind } from '@squelette/shared';
import packJson from '../../../data/sounds/pack.json';

/** Bibliothèque de sons livrée avec le site (voir scripts/build-sounds.mjs). Tout est libre de droits. */
export interface SoundCredit {
  by: string;
  url: string;
  title: string;
  license: string;
}

export interface PackSound {
  /** « lib:… » ; les « int:… » sont ceux de la première version, gardés pour les tables existantes. */
  id: string;
  file: string;
  name: string;
  cat: string;
  kind: TrackKind;
  duration: number;
  credit: SoundCredit;
}

export const PACK = packJson as PackSound[];

export const SOUND_CATS: Record<string, string> = {
  meteo: 'Météo',
  feu: 'Feu',
  nature: 'Nature',
  eau: 'Eau et mer',
  souterrain: 'Donjons et grottes',
  lieux: 'Lieux et foules',
  combat: 'Combat',
  magie: 'Magie',
  creatures: 'Monstres',
  animaux: 'Animaux',
  objets: 'Portes et objets',
  pas: 'Pas',
  voix: 'Voix et corps',
  'm-taverne': 'Musique : taverne et village',
  'm-voyage': 'Musique : voyage',
  'm-donjon': 'Musique : donjon',
  'm-tension': 'Musique : tension et horreur',
  'm-combat': 'Musique : combat',
  'm-emotion': 'Musique : émotion',
};

const byId = new Map(PACK.map((s) => [s.id, s]));
export const packSound = (id: string) => byId.get(id) ?? null;
export const packUrl = (s: PackSound) => `${import.meta.env.BASE_URL}sons/${s.file}`;
