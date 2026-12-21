/* Types des données de règles compactes (data/srd/*.json, construites par scripts/build-srd.mjs). */

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export const ABILITIES: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

export interface SrdFeature { id: string; name: string; desc: string }
export interface SrdEquipChoice { items: { id: string; qty: number }[]; gold: number }
export interface SrdEquipOption { label: string; choices: SrdEquipChoice[] }

export interface SrdClassLevel {
  level: number;
  prof: number;
  asi: boolean;
  features: SrdFeature[];
  spell: { cantrips: number; prepared: number; slots: number[] } | null;
  specific: Record<string, unknown>;
}

export interface SrdSubclass {
  id: string;
  name: string;
  summary: string;
  desc: string;
  features: { level: number; name: string; desc: string }[];
}

export interface SrdClass {
  id: string;
  name: string;
  hitDie: number;
  primary: Ability[];
  saves: Ability[];
  skills: { choose: number; from: string[] };
  armor: string[];
  weapons: string[];
  spellcasting: { ability: Ability; level: number } | null;
  equipment: SrdEquipOption[];
  levels: SrdClassLevel[];
  subclasses: SrdSubclass[];
  /** Contenu maison. */
  custom?: boolean;
}

export interface SrdTrait { id: string; name: string; desc: string }
export interface SrdSpecies {
  id: string;
  name: string;
  size: string;
  /** Vitesse en mètres. */
  speed: number;
  /** Vision dans le noir en mètres (0 : aucune). */
  darkvision: number;
  traits: SrdTrait[];
  subspecies: { id: string; name: string; traits: SrdTrait[] }[];
  custom?: boolean;
}

export interface SrdBackground {
  id: string;
  name: string;
  abilities: Ability[];
  feat: { id: string; note: string } | null;
  skills: string[];
  tools: string[];
  equipment: SrdEquipOption[];
  custom?: boolean;
}

export interface SrdWeapon {
  id: string;
  name: string;
  martial: boolean;
  ranged: boolean;
  damage: string;
  damageType: string;
  versatile: string | null;
  props: string[];
  mastery: string | null;
  range: { normal: number | null; long: number | null } | null;
  thrown: { normal: number | null; long: number | null } | null;
  weight: number;
}

export interface SrdArmor {
  id: string;
  name: string;
  kind: 'light' | 'medium' | 'heavy' | 'shield';
  base: number;
  dex: boolean;
  maxDex: number | null;
  strMin: number;
  stealthDis: boolean;
}

export interface SrdCore {
  version: string;
  classes: SrdClass[];
  species: SrdSpecies[];
  backgrounds: SrdBackground[];
  feats: { id: string; name: string; type: string; desc: string }[];
  conditions: { id: string; name: string; desc: string }[];
  skills: { id: string; name: string; ability: Ability }[];
  weapons: SrdWeapon[];
  armors: SrdArmor[];
  gear: { id: string; name: string; cat: string; contents: { id: string; qty: number }[] }[];
  weaponProperties: { id: string; name: string; desc: string }[];
}

export interface SrdAction {
  name: string;
  desc: string;
  attack: number | null;
  ranged: boolean;
  damage: { dice: string; type: string }[];
  save: { ability: Ability; dc: number } | null;
  usage: string | null;
}

export interface SrdMonster {
  id: string;
  name: string;
  /** Nom anglais (SRD), pour la recherche. */
  nameEn?: string;
  size: string;
  type: string;
  alignment: string;
  cr: number;
  crLabel: string;
  xp: number;
  ac: number;
  hp: number;
  hpRoll: string;
  speed: Record<string, number>;
  abilities: Record<Ability, number>;
  prof: number;
  saves: Partial<Record<Ability, number>>;
  skills: Record<string, number>;
  senses: string;
  passive: number;
  languages: string;
  resist: string;
  immune: string;
  vulnerable: string;
  conditionImmune: string[];
  traits: SrdAction[];
  actions: SrdAction[];
  bonus: SrdAction[];
  reactions: SrdAction[];
  legendary: SrdAction[];
  custom?: boolean;
}

export interface SrdSpell {
  id: string;
  name: string;
  level: number;
  school: string;
  classes: string[];
  time: string;
  range: string;
  components: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  attack: 'melee' | 'ranged' | null;
  save: Ability | null;
  damage: { type: string | null; byLevel: Record<string, string> | null; byCharLevel: Record<string, string> | null } | null;
  heal: Record<string, string> | null;
  desc: string;
  higher: string;
  custom?: boolean;
}

export interface SrdItem { id: string; name: string; rarity: string; category: string; desc: string; custom?: boolean }

/** Contenu maison d'une table : mêmes formats que le SRD. */
export interface Homebrew {
  classes?: SrdClass[];
  species?: SrdSpecies[];
  backgrounds?: SrdBackground[];
  spells?: SrdSpell[];
  monsters?: SrdMonster[];
  items?: SrdItem[];
}

/** Le SRD complété par le contenu maison (le contenu maison remplace un élément de même identifiant). */
export function withHomebrew(core: SrdCore, hb: Homebrew): SrdCore {
  const merge = <T extends { id: string }>(base: T[], extra: T[] | undefined): T[] => {
    if (!extra?.length) return base;
    const ids = new Set(extra.map((x) => x.id));
    return [...base.filter((x) => !ids.has(x.id)), ...extra.map((x) => ({ ...x, custom: true }))];
  };
  return {
    ...core,
    classes: merge(core.classes, hb.classes),
    species: merge(core.species, hb.species),
    backgrounds: merge(core.backgrounds, hb.backgrounds),
  };
}

/** Valide grossièrement une entrée maison avant de l'accepter (le reste est complété par défaut). */
export function normalizeHomebrew(kind: keyof Homebrew, raw: unknown): { ok: true; value: { id: string } } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Ce n’est pas un objet JSON.' };
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim() : '';
  if (!name) return { ok: false, error: 'Il manque le nom (« name »).' };
  const id = typeof r.id === 'string' && r.id ? r.id : `maison-${name.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  if (kind === 'species') {
    const speed = Number(r.speed ?? 9);
    return {
      ok: true,
      value: {
        id,
        name,
        size: typeof r.size === 'string' ? r.size : 'Medium',
        speed: Number.isFinite(speed) ? speed : 9,
        darkvision: Number(r.darkvision ?? 0) || 0,
        traits: Array.isArray(r.traits) ? (r.traits as SrdTrait[]).filter((t) => t && t.name).map((t, i) => ({ id: t.id ?? `${id}-${i}`, name: String(t.name), desc: String(t.desc ?? '') })) : [],
        subspecies: [],
      } as SrdSpecies,
    };
  }
  if (kind === 'backgrounds') {
    const abilities = (Array.isArray(r.abilities) ? r.abilities : []).filter((a): a is Ability => ABILITIES.includes(a as Ability));
    return {
      ok: true,
      value: {
        id,
        name,
        abilities: abilities.length === 3 ? abilities : ['str', 'dex', 'con'],
        feat: null,
        skills: Array.isArray(r.skills) ? (r.skills as string[]).slice(0, 2) : [],
        tools: [],
        equipment: [],
      } as SrdBackground,
    };
  }
  if (kind === 'monsters') {
    const abilities = (r.abilities ?? {}) as Record<string, number>;
    return {
      ok: true,
      value: {
        id,
        name,
        size: String(r.size ?? 'Medium'),
        type: String(r.type ?? 'humanoid'),
        alignment: String(r.alignment ?? ''),
        cr: Number(r.cr ?? 0),
        crLabel: String(r.crLabel ?? r.cr ?? '0'),
        xp: Number(r.xp ?? 0),
        ac: Number(r.ac ?? 10),
        hp: Number(r.hp ?? 1),
        hpRoll: String(r.hpRoll ?? ''),
        speed: (r.speed as Record<string, number>) ?? { walk: 9 },
        abilities: Object.fromEntries(ABILITIES.map((a) => [a, Number(abilities[a] ?? 10)])) as Record<Ability, number>,
        prof: Number(r.prof ?? 2),
        saves: {},
        skills: {},
        senses: String(r.senses ?? ''),
        passive: Number(r.passive ?? 10),
        languages: String(r.languages ?? ''),
        resist: '',
        immune: '',
        vulnerable: '',
        conditionImmune: [],
        traits: Array.isArray(r.traits) ? (r.traits as SrdAction[]) : [],
        actions: Array.isArray(r.actions) ? (r.actions as SrdAction[]) : [],
        bonus: [],
        reactions: [],
        legendary: [],
      } as SrdMonster,
    };
  }
  if (kind === 'spells') {
    const str = (k: string, d = '') => (typeof r[k] === 'string' ? (r[k] as string) : d);
    return {
      ok: true,
      value: {
        id,
        name,
        level: Math.max(0, Math.min(9, Number(r.level ?? 1) || 0)),
        school: str('school', 'evocation'),
        classes: Array.isArray(r.classes) ? (r.classes as string[]).map(String) : [],
        time: str('time', 'Action'),
        range: str('range'),
        components: str('components'),
        duration: str('duration'),
        concentration: !!r.concentration,
        ritual: !!r.ritual,
        attack: r.attack === 'melee' || r.attack === 'ranged' ? r.attack : null,
        save: ABILITIES.includes(r.save as Ability) ? (r.save as Ability) : null,
        damage: null,
        heal: null,
        desc: str('desc'),
        higher: str('higher'),
      } as SrdSpell,
    };
  }
  if (kind === 'items') {
    return { ok: true, value: { id, name, rarity: String(r.rarity ?? ''), category: String(r.category ?? 'Wondrous Items'), desc: String(r.desc ?? '') } as SrdItem };
  }
  return { ok: false, error: 'Ce type d’ajout n’est pas encore pris en charge.' };
}
