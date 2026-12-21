import { useEffect, useState } from 'react';
import { withHomebrew, type Homebrew, type SrdCore, type SrdItem, type SrdMonster, type SrdSpell } from '@squelette/shared';
import frJson from '../../../data/srd/fr.json';

/** Données de règles chargées à la demande (pas dans le premier chargement du site). */
export interface Srd {
  core: SrdCore;
  spells: SrdSpell[];
  monsters: SrdMonster[];
  items: SrdItem[];
}

let cache: Promise<Srd> | null = null;

export function loadSrd(): Promise<Srd> {
  if (!cache) {
    cache = Promise.all([
      import('../../../data/srd/core.json'),
      import('../../../data/srd/spells.json'),
      import('../../../data/srd/monsters.json'),
      import('../../../data/srd/items.json'),
    ]).then(([c, s, m, i]) => ({
      core: c.default as unknown as SrdCore,
      spells: s.default as unknown as SrdSpell[],
      monsters: m.default as unknown as SrdMonster[],
      items: i.default as unknown as SrdItem[],
    }));
  }
  return cache;
}

export function useSrd(homebrew?: Homebrew): Srd | null {
  const [srd, setSrd] = useState<Srd | null>(null);
  useEffect(() => {
    let alive = true;
    void loadSrd().then((s) => alive && setSrd(s));
    return () => {
      alive = false;
    };
  }, []);
  if (!srd) return null;
  if (!homebrew) return srd;
  const mark = <T extends { id: string }>(base: T[], extra: T[] | undefined): T[] => {
    if (!extra?.length) return base;
    const ids = new Set(extra.map((x) => x.id));
    return [...base.filter((x) => !ids.has(x.id)), ...extra.map((x) => ({ ...x, custom: true }))];
  };
  return {
    core: withHomebrew(srd.core, homebrew),
    spells: mark(srd.spells, homebrew.spells),
    monsters: mark(srd.monsters, homebrew.monsters),
    items: mark(srd.items, homebrew.items),
  };
}

/** Noms français des éléments de règles. */
export const T = frJson as unknown as {
  abilities: Record<string, string>;
  abilitiesShort: Record<string, string>;
  skills: Record<string, string>;
  conditions: Record<string, string>;
  conditionsFeminine: Record<string, string>;
  damageTypes: Record<string, string>;
  schools: Record<string, string>;
  sizes: Record<string, string>;
  creatureTypes: Record<string, string>;
  equipment: Record<string, string>;
  weaponProperties: Record<string, string>;
};

const EXTRA_ITEMS: Record<string, string> = {
  'holy-symbols': 'Symbole sacré',
  'choix:gaming-sets': 'Jeu (au choix)',
  'choix:outil': 'Outil ou instrument (au choix)',
  'choix:musical-instruments': 'Instrument de musique (au choix)',
  'choix:artisans-tools': 'Outils d’artisan (au choix)',
};
export const itemName = (id: string) => T.equipment[id] ?? EXTRA_ITEMS[id] ?? id.replace(/^choix:/, '').replace(/-/g, ' ');
export const damageName = (id: string) => T.damageTypes[id] ?? id;
export const crText = (cr: number | string) => `FP ${cr}`;
export const meters = (n: number) => `${String(Math.round(n * 10) / 10).replace('.', ',')} m`;
