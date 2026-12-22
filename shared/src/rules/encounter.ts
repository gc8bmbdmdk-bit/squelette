/**
 * Difficulté des rencontres (règles 2024) : budget d'XP par personnage selon son niveau,
 * pour une difficulté faible, modérée ou élevée. Au-delà de « élevée », la rencontre est mortelle.
 */

export type Danger = 'faible' | 'modere' | 'eleve' | 'mortel';
export const DANGER_LABELS: Record<Danger, string> = { faible: 'Faible', modere: 'Modéré', eleve: 'Élevé', mortel: 'Mortel' };

/** [faible, modérée, élevée] par niveau (1 à 20). */
const XP_BUDGET: [number, number, number][] = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 8600],
  [4500, 7200, 9900],
  [5000, 8700, 11700],
  [5500, 10700, 13900],
  [6400, 13200, 16800],
];

export interface Party {
  players: number;
  level: number;
}

export function partyBudget(p: Party): { faible: number; modere: number; eleve: number } {
  const row = XP_BUDGET[Math.min(20, Math.max(1, Math.round(p.level))) - 1];
  const n = Math.max(1, Math.round(p.players));
  return { faible: row[0] * n, modere: row[1] * n, eleve: row[2] * n };
}

export interface EncounterMonster {
  id: string;
  name: string;
  xp: number;
  count: number;
}

export const encounterXp = (list: EncounterMonster[]) => list.reduce((s, m) => s + m.xp * Math.max(0, m.count), 0);

/** Niveau de danger : le plus haut budget atteint. Sous « faible », la rencontre reste « faible ». */
export function encounterDanger(list: EncounterMonster[], p: Party): Danger {
  const xp = encounterXp(list);
  const b = partyBudget(p);
  if (xp > b.eleve) return 'mortel';
  if (xp > b.modere) return 'eleve';
  if (xp > b.faible) return 'modere';
  return 'faible';
}

/**
 * « Équilibrer » : retire des créatures, en commençant par les plus fortes quand elles sont plusieurs,
 * jusqu'à rentrer dans le budget visé (élevé par défaut). Garde toujours au moins une créature.
 */
export function balanceEncounter(list: EncounterMonster[], p: Party, target: Exclude<Danger, 'mortel'> = 'eleve'): EncounterMonster[] {
  const budget = partyBudget(p)[target];
  const out = list.map((m) => ({ ...m }));
  const total = () => out.reduce((s, m) => s + m.count, 0);
  let guard = 200;
  while (encounterXp(out) > budget && total() > 1 && guard-- > 0) {
    // Retirer d'abord une créature du groupe le plus nombreux parmi les plus fortes.
    const candidates = out.filter((m) => m.count > 0).sort((a, b) => b.xp * b.count - a.xp * a.count);
    const pick = candidates.find((m) => m.count > 1) ?? candidates[0];
    pick.count -= 1;
  }
  // Toujours trop fort avec une seule créature : on la remplace par rien de mieux, le MJ choisira.
  return out.filter((m) => m.count > 0);
}
