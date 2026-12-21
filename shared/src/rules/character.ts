import { ABILITIES, type Ability, type SrdClass, type SrdCore, type SrdMonster, type SrdSpell, type SrdWeapon } from './srd';
import { d20Formula } from './dice';

/* ---------- Caractéristiques ---------- */

export const abilityMod = (score: number) => Math.floor((score - 10) / 2);
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
/** Achat de points (27 points, scores de 8 à 15). */
export const POINT_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUDGET = 27;
export const pointsSpent = (scores: Record<Ability, number>) => ABILITIES.reduce((s, a) => s + (POINT_COST[scores[a]] ?? 99), 0);
/** 4d6 en gardant les trois meilleurs. */
export const best3of4 = (dice: number[]) => [...dice].sort((a, b) => b - a).slice(0, 3).reduce((s, v) => s + v, 0);

export type AbilityMethod = 'standard' | 'points' | 'des';

/* ---------- Fiche (personnage joueur ou créature) ---------- */

export interface Attack {
  id: string;
  name: string;
  /** Bonus au jet d'attaque (null : jet de sauvegarde ou effet). */
  bonus: number | null;
  /** Formule de dégâts, ex. « 1d8+3 ». */
  damage: string;
  damageType: string;
  ranged: boolean;
  /** Portée en mètres (« 45/180 ») ou allonge. */
  range: string;
  save?: { ability: Ability; dc: number } | null;
  note?: string;
  /** Verbe du bouton : Tirer, Frapper, Lancer… */
  verb: string;
}

export interface ArcStep { name: string }
export interface Arc {
  id: string;
  name: string;
  steps: ArcStep[];
  /** Étape en cours (indice). */
  current: number;
  evolution: string;
  /** Grosse évolution prévue / atteinte. */
  evolutionReached: boolean;
}

export interface FormStats {
  hpMax: number;
  hp: number;
  ac: number;
  attacks: Attack[];
}

export interface CharacterData {
  id: string;
  kind: 'pj' | 'creature';
  name: string;
  /** Accord au féminin (« semble blessée »). */
  feminine: boolean;
  portrait: string | null;
  // Personnage joueur
  level: number;
  classId: string;
  subclassId: string | null;
  speciesId: string;
  subspeciesId: string | null;
  backgroundId: string;
  /** Scores finaux (bonus d'historique compris). */
  abilities: Record<Ability, number>;
  skills: string[];
  expertise: string[];
  feats: string[];
  equipment: { id: string; qty: number }[];
  gold: number;
  armorId: string | null;
  shield: boolean;
  weaponIds: string[];
  cantrips: string[];
  prepared: string[];
  slotsUsed: number[];
  // Créature (bibliothèque) : statistiques fixes
  monsterId: string | null;
  cr: string;
  // Commun
  hpMax: number;
  hp: number;
  hpTemp: number;
  /** Surcharges manuelles (null : calculé). */
  acOverride: number | null;
  speedOverride: number | null;
  initOverride: number | null;
  attacks: Attack[];
  /** Capacités à usage limité : nom → utilisées / max. */
  uses: { name: string; used: number; max: number }[];
  /** Ce que les joueurs savent. */
  story: string;
  arcs: Arc[];
  notes: string;
  /** Statistiques par forme (« changer aussi la fiche »). */
  formStats: Record<string, FormStats>;
  universe: { origin: string; faction: string; place: string; relations: string };
}

export function emptyCharacter(id: string, name: string, kind: CharacterData['kind'] = 'pj'): CharacterData {
  return {
    id,
    kind,
    name,
    feminine: false,
    portrait: null,
    level: 1,
    classId: '',
    subclassId: null,
    speciesId: '',
    subspeciesId: null,
    backgroundId: '',
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    skills: [],
    expertise: [],
    feats: [],
    equipment: [],
    gold: 0,
    armorId: null,
    shield: false,
    weaponIds: [],
    cantrips: [],
    prepared: [],
    slotsUsed: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    monsterId: null,
    cr: '',
    hpMax: 1,
    hp: 1,
    hpTemp: 0,
    acOverride: null,
    speedOverride: null,
    initOverride: null,
    attacks: [],
    uses: [],
    story: '',
    arcs: [],
    notes: '',
    formStats: {},
    universe: { origin: '', faction: '', place: '', relations: '' },
  };
}

/** Complète une fiche lue (anciennes versions, champs manquants). */
export function normalizeCharacter(raw: Partial<CharacterData> & { id: string }): CharacterData {
  const base = emptyCharacter(raw.id, raw.name ?? 'Sans nom', raw.kind ?? 'pj');
  return { ...base, ...raw, abilities: { ...base.abilities, ...(raw.abilities ?? {}) }, universe: { ...base.universe, ...(raw.universe ?? {}) } };
}

/* ---------- Calculs ---------- */

export const profBonus = (level: number) => 2 + Math.floor((Math.max(1, Math.min(20, level)) - 1) / 4);

export interface Derived {
  mods: Record<Ability, number>;
  prof: number;
  saves: Record<Ability, { bonus: number; proficient: boolean }>;
  skills: { id: string; name: string; ability: Ability; bonus: number; proficient: boolean; expertise: boolean }[];
  ac: number;
  initiative: number;
  /** Vitesse en mètres. */
  speed: number;
  hpMax: number;
  passivePerception: number;
  spell: { ability: Ability; dc: number; attack: number; cantrips: number; prepared: number; slots: number[] } | null;
  attacks: Attack[];
  hitDie: number;
}

function weaponProficient(cls: SrdClass | undefined, w: SrdWeapon): boolean {
  if (!cls) return false;
  if (cls.weapons.includes(w.martial ? 'martial-weapons' : 'simple-weapons')) return true;
  if (cls.weapons.includes(w.id) || cls.weapons.includes(`${w.id}s`)) return true;
  // Règles 2024 : Roublard (armes de guerre Finesse ou Légère), Moine (armes de guerre Légère).
  if (w.martial && cls.id === 'rogue' && (w.props.includes('finesse') || w.props.includes('light'))) return true;
  if (w.martial && cls.id === 'monk' && w.props.includes('light')) return true;
  return false;
}

const fmtM = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));

export function weaponAttack(w: SrdWeapon, mods: Record<Ability, number>, prof: number, proficient: boolean, extra = 0): Attack {
  const finesse = w.props.includes('finesse');
  const ability: Ability = w.ranged ? 'dex' : finesse ? (mods.dex > mods.str ? 'dex' : 'str') : 'str';
  const mod = mods[ability];
  const bonus = mod + (proficient ? prof : 0) + extra;
  const dmgMod = mod;
  return {
    id: `arme:${w.id}`,
    name: w.name,
    bonus,
    damage: `${w.damage}${dmgMod ? (dmgMod > 0 ? `+${dmgMod}` : `-${Math.abs(dmgMod)}`) : ''}`,
    damageType: w.damageType,
    ranged: w.ranged,
    range: w.ranged && w.range ? `${fmtM(w.range.normal)}/${fmtM(w.range.long)} m` : w.thrown ? `allonge 1,5 m ou lancer ${fmtM(w.thrown.normal)}/${fmtM(w.thrown.long)} m` : w.props.includes('reach') ? 'allonge 3 m' : 'allonge 1,5 m',
    verb: w.ranged ? 'Tirer' : 'Frapper',
  };
}

/** Dégâts d'un tour de magie selon le niveau du personnage. */
export function cantripDamage(sp: SrdSpell, level: number): string | null {
  const t = sp.damage?.byCharLevel ?? sp.damage?.byLevel;
  if (!t) return null;
  let best: string | null = null;
  for (const [lv, dice] of Object.entries(t).sort((a, b) => Number(a[0]) - Number(b[0]))) if (Number(lv) <= level) best = dice;
  return best ?? Object.values(t)[0] ?? null;
}

export function derive(c: CharacterData, srd: SrdCore, spells: SrdSpell[] = []): Derived {
  const mods = Object.fromEntries(ABILITIES.map((a) => [a, abilityMod(c.abilities[a])])) as Record<Ability, number>;
  const cls = srd.classes.find((x) => x.id === c.classId);
  const species = srd.species.find((x) => x.id === c.speciesId);
  const prof = profBonus(c.level);
  const saves = Object.fromEntries(
    ABILITIES.map((a) => {
      const p = !!cls?.saves.includes(a);
      return [a, { bonus: mods[a] + (p ? prof : 0), proficient: p }];
    }),
  ) as Derived['saves'];
  const skills = srd.skills.map((s) => {
    const proficient = c.skills.includes(s.id);
    const expertise = c.expertise.includes(s.id);
    return { id: s.id, name: s.name, ability: s.ability, bonus: mods[s.ability] + (expertise ? prof * 2 : proficient ? prof : 0), proficient, expertise };
  });

  // Classe d'armure
  const armor = srd.armors.find((a) => a.id === c.armorId && a.kind !== 'shield');
  let ac: number;
  if (armor) ac = armor.base + (armor.dex ? (armor.maxDex == null ? mods.dex : Math.min(mods.dex, armor.maxDex)) : 0);
  else if (c.classId === 'barbarian') ac = 10 + mods.dex + mods.con;
  else if (c.classId === 'monk' && !c.shield) ac = 10 + mods.dex + mods.wis;
  else ac = 10 + mods.dex;
  if (c.shield) ac += 2;
  if (c.feats.includes('defense') && armor) ac += 1;
  if (c.acOverride != null) ac = c.acOverride;

  // Vitesse
  let speed = species?.speed ?? 9;
  if (c.subspeciesId === 'elven-lineage-wood-elf') speed += 1.5;
  if (c.classId === 'monk' && c.level >= 2 && !armor && !c.shield) speed += [0, 0, 3, 3, 3, 3, 4.5, 4.5, 4.5, 4.5, 6, 6, 6, 6, 7.5, 7.5, 7.5, 7.5, 9, 9, 9][c.level];
  if (c.classId === 'barbarian' && c.level >= 5 && armor?.kind !== 'heavy') speed += 3;
  if (c.speedOverride != null) speed = c.speedOverride;

  // Points de vie attendus (moyenne fixe au-delà du niveau 1)
  const hd = cls?.hitDie ?? 8;
  let hpMax = hd + mods.con + (c.level - 1) * (hd / 2 + 1 + mods.con);
  if (c.speciesId === 'dwarf') hpMax += c.level;

  // Sorts
  let spell: Derived['spell'] = null;
  if (cls?.spellcasting) {
    const lv = cls.levels.find((l) => l.level === c.level)?.spell;
    const a = cls.spellcasting.ability;
    spell = { ability: a, dc: 8 + prof + mods[a], attack: prof + mods[a], cantrips: lv?.cantrips ?? 0, prepared: lv?.prepared ?? 0, slots: lv?.slots ?? [0, 0, 0, 0, 0, 0, 0, 0, 0] };
  }

  // Attaques : armes possédées, tours de magie offensifs, attaques ajoutées à la main
  const attacks: Attack[] = [];
  const archery = c.feats.includes('archery') ? 2 : 0;
  for (const id of c.weaponIds) {
    const w = srd.weapons.find((x) => x.id === id);
    if (!w) continue;
    const proficient = weaponProficient(cls, w);
    // Moine, Arts martiaux : Dextérité possible et dé d'arts martiaux pour les armes de moine.
    const monkWeapon = c.classId === 'monk' && !w.ranged && (!w.martial || w.props.includes('light'));
    if (monkWeapon) {
      const die = c.level >= 17 ? 12 : c.level >= 11 ? 10 : c.level >= 5 ? 8 : 6;
      const own = Number(w.damage.split('d')[1] ?? 0);
      const ww = { ...w, props: [...w.props, 'finesse'], damage: own >= die ? w.damage : `1d${die}` };
      attacks.push(weaponAttack(ww, mods, prof, proficient));
    } else attacks.push(weaponAttack(w, mods, prof, proficient, w.ranged ? archery : 0));
  }
  if (spell) {
    for (const id of c.cantrips) {
      const sp = spells.find((s) => s.id === id);
      if (!sp || (!sp.attack && !sp.save) || !sp.damage) continue;
      const dmg = cantripDamage(sp, c.level);
      if (!dmg) continue;
      attacks.push({
        id: `sort:${sp.id}`,
        name: sp.name,
        bonus: sp.attack ? spell.attack : null,
        damage: dmg.replace(/\s/g, ''),
        damageType: sp.damage.type ?? '',
        ranged: sp.attack !== 'melee',
        range: sp.range,
        save: sp.save ? { ability: sp.save, dc: spell.dc } : null,
        verb: 'Lancer',
      });
    }
  }
  attacks.push(...c.attacks);

  const perception = skills.find((s) => s.id === 'perception');
  return {
    mods,
    prof,
    saves,
    skills,
    ac,
    initiative: c.initOverride ?? mods.dex + (c.feats.includes('alert') ? prof : 0),
    speed,
    hpMax,
    passivePerception: 10 + (perception?.bonus ?? mods.wis),
    spell,
    attacks,
    hitDie: hd,
  };
}

/* ---------- Créatures de la bibliothèque ---------- */

export function characterFromMonster(id: string, m: SrdMonster): CharacterData {
  const c = emptyCharacter(id, m.name, 'creature');
  const attacks: Attack[] = [];
  for (const a of m.actions) {
    if (a.attack == null && !a.save) continue;
    if (!a.damage.length) continue;
    const range = (a.desc.match(/(?:reach|range) ([\d,/]+ m)/) ?? [])[1] ?? '';
    attacks.push({
      id: `action:${a.name}`,
      name: a.name,
      bonus: a.attack,
      damage: a.damage.map((d) => d.dice).join('+'),
      damageType: a.damage[0]?.type ?? '',
      ranged: a.ranged,
      range,
      save: a.save,
      note: a.usage ?? undefined,
      verb: a.attack == null ? 'Utiliser' : a.ranged ? 'Tirer' : 'Frapper',
    });
  }
  return {
    ...c,
    monsterId: m.id,
    cr: m.crLabel,
    abilities: { ...m.abilities },
    hpMax: m.hp,
    hp: m.hp,
    acOverride: m.ac,
    speedOverride: m.speed.walk ?? 9,
    initOverride: abilityMod(m.abilities.dex),
    attacks,
    skills: Object.keys(m.skills),
    uses: [...m.traits, ...m.actions].filter((a) => a.usage && /\/jour/.test(a.usage)).map((a) => ({ name: a.name, used: 0, max: Number(a.usage!.split('/')[0]) || 1 })),
  };
}

/** Bonus de compétence d'une créature : valeur du bloc de stats si elle existe. */
export function monsterDerived(c: CharacterData, m: SrdMonster | undefined, srd: SrdCore): Derived {
  const d = derive({ ...c, level: 1 }, srd);
  const prof = m?.prof ?? 2;
  return {
    ...d,
    prof,
    saves: Object.fromEntries(ABILITIES.map((a) => [a, { bonus: m?.saves[a] ?? d.mods[a], proficient: m?.saves[a] != null }])) as Derived['saves'],
    skills: d.skills.map((s) => (m?.skills[s.id] != null ? { ...s, bonus: m.skills[s.id], proficient: true } : { ...s, bonus: d.mods[s.ability], proficient: false })),
    hpMax: c.hpMax,
    passivePerception: m?.passive ?? d.passivePerception,
    attacks: c.attacks,
  };
}

/* ---------- Forme active (« changer aussi la fiche ») ---------- */

export interface Effective {
  hp: number;
  hpMax: number;
  ac: number;
  attacks: Attack[];
  /** Forme dont la fiche est utilisée (null : fiche normale). */
  form: string | null;
}

export function effectiveStats(c: CharacterData, d: Derived, formId: string | null): Effective {
  const f = formId ? c.formStats[formId] : undefined;
  if (f) return { hp: f.hp, hpMax: f.hpMax, ac: f.ac, attacks: f.attacks, form: formId };
  return { hp: c.hp, hpMax: c.hpMax, ac: d.ac, attacks: d.attacks, form: null };
}

/** État approximatif montré aux joueurs pour les créatures des autres. */
export type HealthState = 'indemne' | 'egratigne' | 'blesse' | 'gravement' | 'agonie' | 'terre';
export function healthState(hp: number, hpMax: number): HealthState {
  if (hp <= 0) return 'terre';
  const r = hp / Math.max(1, hpMax);
  if (r >= 1) return 'indemne';
  if (r > 0.75) return 'egratigne';
  if (r > 0.5) return 'blesse';
  if (r > 0.25) return 'gravement';
  return 'agonie';
}
export function healthLabel(s: HealthState, feminine: boolean): string {
  const e = feminine ? 'e' : '';
  return {
    indemne: `Semble indemne`,
    egratigne: `Semble égratigné${e}`,
    blesse: `Semble blessé${e}`,
    gravement: `Semble gravement blessé${e}`,
    agonie: `Au bord de la mort`,
    terre: `À terre`,
  }[s];
}

/** Dégâts : les PV temporaires d'abord. Soin : jusqu'au maximum. */
export function applyDamage(hp: number, temp: number, amount: number): { hp: number; temp: number } {
  const fromTemp = Math.min(temp, amount);
  return { temp: temp - fromTemp, hp: Math.max(0, hp - (amount - fromTemp)) };
}
export const applyHeal = (hp: number, hpMax: number, amount: number) => Math.min(hpMax, hp + amount);

/* ---------- Jets depuis la fiche ---------- */

export const attackFormula = (a: Attack, mode: Parameters<typeof d20Formula>[1] = 'normal') => (a.bonus == null ? null : d20Formula(a.bonus, mode));
