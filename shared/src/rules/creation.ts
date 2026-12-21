import { ABILITIES, type Ability, type SrdClassLevel, type SrdCore, type SrdSpell, type SrdSubclass } from './srd';
import { POINT_BUDGET, POINT_COST, STANDARD_ARRAY, derive, emptyCharacter, pointsSpent, type AbilityMethod, type Arc, type CharacterData } from './character';

/** Brouillon de l'assistant de création (enregistré à chaque changement). */
export interface CreationDraft {
  step: number;
  universe: string;
  name: string;
  feminine: boolean;
  speciesId: string;
  subspeciesId: string | null;
  classId: string;
  subclassId: string | null;
  level: number;
  backgroundId: string;
  /** Bonus d'historique : +2/+1 ou +1/+1/+1 parmi les trois caractéristiques de l'historique. */
  bgMode: '2-1' | '1-1-1';
  bgPlus2: Ability | null;
  bgPlus1: Ability | null;
  method: AbilityMethod;
  /** Scores avant bonus d'historique. Tableau standard et jets : null = pas encore placé. */
  base: Record<Ability, number | null>;
  /** Jets de 4d6 (un tableau de 4 dés par jet). */
  rolls: number[][];
  skills: string[];
  /** Expertises choisies dès le niveau 1 (Roublard). */
  expertise: string[];
  equipClass: number;
  equipBg: number;
  cantrips: string[];
  prepared: string[];
  portrait: string | null;
  story: string;
  origin: string;
  faction: string;
  place: string;
  relations: string;
  arc: { name: string; steps: string[]; evolution: string };
}

export const CREATION_STEPS = ['Univers', 'Espèce', 'Classe', 'Historique', 'Caractéristiques', 'Équipement', 'Histoire et arcs'];

export function emptyDraft(): CreationDraft {
  return {
    step: 1,
    universe: '',
    name: '',
    feminine: false,
    speciesId: '',
    subspeciesId: null,
    classId: '',
    subclassId: null,
    level: 1,
    backgroundId: '',
    bgMode: '2-1',
    bgPlus2: null,
    bgPlus1: null,
    method: 'standard',
    base: { str: null, dex: null, con: null, int: null, wis: null, cha: null },
    rolls: [],
    skills: [],
    expertise: [],
    equipClass: 0,
    equipBg: 0,
    cantrips: [],
    prepared: [],
    portrait: null,
    story: '',
    origin: '',
    faction: '',
    place: '',
    relations: '',
    arc: { name: '', steps: ['', '', '', ''], evolution: '' },
  };
}

/** Bonus d'historique appliqués. */
export function backgroundBonus(d: CreationDraft, srd: SrdCore): Partial<Record<Ability, number>> {
  const bg = srd.backgrounds.find((b) => b.id === d.backgroundId);
  if (!bg) return {};
  if (d.bgMode === '1-1-1') return Object.fromEntries(bg.abilities.map((a) => [a, 1]));
  const out: Partial<Record<Ability, number>> = {};
  if (d.bgPlus2 && bg.abilities.includes(d.bgPlus2)) out[d.bgPlus2] = 2;
  if (d.bgPlus1 && bg.abilities.includes(d.bgPlus1) && d.bgPlus1 !== d.bgPlus2) out[d.bgPlus1] = 1;
  return out;
}

export function finalAbilities(d: CreationDraft, srd: SrdCore): Record<Ability, number> {
  const bonus = backgroundBonus(d, srd);
  return Object.fromEntries(ABILITIES.map((a) => [a, Math.min(20, (d.base[a] ?? 8) + (bonus[a] ?? 0))])) as Record<Ability, number>;
}

/** Valeurs encore à placer (tableau standard ou jets). */
export function availableScores(d: CreationDraft): number[] {
  const pool = d.method === 'standard' ? [...STANDARD_ARRAY] : d.method === 'des' ? d.rolls.map((r) => [...r].sort((a, b) => b - a).slice(0, 3).reduce((s, v) => s + v, 0)) : [];
  for (const a of ABILITIES) {
    const v = d.base[a];
    if (v == null) continue;
    const i = pool.indexOf(v);
    if (i >= 0) pool.splice(i, 1);
  }
  return pool;
}

export function setMethod(d: CreationDraft, method: AbilityMethod): CreationDraft {
  const base = method === 'points' ? { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 } : { str: null, dex: null, con: null, int: null, wis: null, cha: null };
  return { ...d, method, base, rolls: method === 'des' ? d.rolls : [] };
}

/** Ce qui manque pour passer l'étape (vide : on peut continuer). */
export function stepProblems(d: CreationDraft, srd: SrdCore, step = d.step): string[] {
  const p: string[] = [];
  const cls = srd.classes.find((c) => c.id === d.classId);
  const species = srd.species.find((s) => s.id === d.speciesId);
  if (step === 2) {
    if (!species) p.push('Choisis une espèce.');
    else if (species.subspecies.length && !d.subspeciesId) p.push('Choisis une lignée ou une ascendance.');
  }
  if (step === 3) {
    if (!cls) p.push('Choisis une classe.');
    else {
      if (d.skills.filter((s) => cls.skills.from.includes(s)).length !== cls.skills.choose) p.push(`Choisis ${cls.skills.choose} compétences de classe.`);
      if (d.level >= 3 && cls.subclasses.length && !d.subclassId) p.push('Choisis une sous-classe.');
      const exp = creationExpertise(d, srd);
      if (exp && d.expertise.length !== exp) p.push(`Choisis ${exp} compétences où tu as l’expertise.`);
    }
  }
  if (step === 4) {
    const bg = srd.backgrounds.find((b) => b.id === d.backgroundId);
    if (!bg) p.push('Choisis un historique.');
    else if (d.bgMode === '2-1' && (!d.bgPlus2 || !d.bgPlus1 || d.bgPlus1 === d.bgPlus2)) p.push('Répartis +2 et +1 sur deux caractéristiques différentes.');
  }
  if (step === 5) {
    if (ABILITIES.some((a) => d.base[a] == null)) p.push('Place une valeur dans chaque caractéristique.');
    if (d.method === 'points') {
      if (ABILITIES.some((a) => POINT_COST[d.base[a] ?? 0] == null)) p.push('Les scores vont de 8 à 15.');
      else if (pointsSpent(d.base as Record<Ability, number>) > POINT_BUDGET) p.push(`Tu dépasses les ${POINT_BUDGET} points.`);
    }
    if (d.method === 'des' && d.rolls.length < 6) p.push('Lance les six jets de 4d6.');
  }
  if (step === 7 && !d.name.trim()) p.push('Donne un nom à ton personnage.');
  return p;
}

/** Nombre d'expertises à choisir à la création (aptitudes de niveau 1 de la classe). */
export function creationExpertise(d: CreationDraft, srd: SrdCore): number {
  const cls = srd.classes.find((c) => c.id === d.classId);
  return (cls?.levels.filter((l) => l.level <= d.level) ?? []).flatMap((l) => l.features).reduce((n, f) => n + (EXPERTISE[f.id] ?? 0), 0);
}

/** Sorts accessibles à la création (tours de magie et sorts de niveau 1 de la classe). */
export function creationSpellChoices(d: CreationDraft, srd: SrdCore, spells: SrdSpell[]) {
  const cls = srd.classes.find((c) => c.id === d.classId);
  const lv = cls?.levels.find((l) => l.level === d.level)?.spell;
  if (!cls?.spellcasting || !lv) return null;
  const maxLevel = lv.slots.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  return {
    cantrips: lv.cantrips,
    prepared: lv.prepared,
    cantripList: spells.filter((s) => s.level === 0 && s.classes.includes(cls.id)),
    spellList: spells.filter((s) => s.level >= 1 && s.level <= maxLevel && s.classes.includes(cls.id)),
  };
}

export function buildCharacter(id: string, d: CreationDraft, srd: SrdCore, spells: SrdSpell[] = []): CharacterData {
  const cls = srd.classes.find((c) => c.id === d.classId);
  const bg = srd.backgrounds.find((b) => b.id === d.backgroundId);
  const c = emptyCharacter(id, d.name.trim() || 'Sans nom', 'pj');
  const items = new Map<string, number>();
  let gold = 0;
  const take = (choice: { items: { id: string; qty: number }[]; gold: number } | undefined) => {
    if (!choice) return;
    gold += choice.gold;
    for (const it of choice.items) items.set(it.id, (items.get(it.id) ?? 0) + it.qty);
  };
  take(cls?.equipment[0]?.choices[d.equipClass] ?? cls?.equipment[0]?.choices[0]);
  take(bg?.equipment[0]?.choices[d.equipBg] ?? bg?.equipment[0]?.choices[0]);
  const equipment = [...items].map(([id, qty]) => ({ id, qty }));
  const armors = equipment.map((e) => srd.armors.find((a) => a.id === e.id)).filter((a) => !!a);
  const body = armors.filter((a) => a!.kind !== 'shield').sort((a, b) => b!.base - a!.base)[0];
  const skills = [...new Set([...(bg?.skills ?? []), ...d.skills])];
  const arc: Arc | null = d.arc.name.trim()
    ? { id: 'arc-1', name: d.arc.name.trim(), steps: d.arc.steps.filter((s) => s.trim()).map((name) => ({ name })), current: 0, evolution: d.arc.evolution, evolutionReached: false }
    : null;
  const ch: CharacterData = {
    ...c,
    feminine: d.feminine,
    portrait: d.portrait,
    level: d.level,
    classId: d.classId,
    subclassId: d.level >= 3 ? d.subclassId : null,
    speciesId: d.speciesId,
    subspeciesId: d.subspeciesId,
    backgroundId: d.backgroundId,
    abilities: finalAbilities(d, srd),
    skills,
    expertise: d.expertise.filter((x) => skills.includes(x)),
    feats: bg?.feat ? [bg.feat.id] : [],
    equipment,
    gold,
    armorId: body?.id ?? null,
    shield: armors.some((a) => a!.kind === 'shield'),
    weaponIds: equipment.filter((e) => srd.weapons.some((w) => w.id === e.id)).map((e) => e.id),
    cantrips: d.cantrips,
    prepared: d.prepared,
    story: d.story,
    arcs: arc ? [arc] : [],
    universe: { origin: d.origin, faction: d.faction, place: d.place, relations: d.relations },
  };
  const der = derive(ch, srd, spells);
  return { ...ch, hpMax: der.hpMax, hp: der.hpMax };
}

/* ---------- Montée de niveau ---------- */

/** Aptitudes qui demandent un choix d'expertise (règles 2024). */
const EXPERTISE: Record<string, number> = { 'wizard-scholar': 1, 'rogue-expertise': 2, 'bard-expertise': 2, 'ranger-deft-explorer': 1 };

export interface LevelUpOptions {
  newLevel: number;
  hitDie: number;
  /** PV gagnés en prenant la moyenne (sans la Constitution). */
  hpAverage: number;
  conMod: number;
  features: { name: string; desc: string }[];
  subclassChoice: SrdSubclass[] | null;
  asi: boolean;
  spells: { cantrips: number; prepared: number; slotsBefore: number[]; slotsAfter: number[] } | null;
  expertise: number;
}

export function levelUpOptions(c: CharacterData, srd: SrdCore): LevelUpOptions | null {
  const cls = srd.classes.find((x) => x.id === c.classId);
  if (!cls || c.level >= 20) return null;
  const next = c.level + 1;
  const lv: SrdClassLevel | undefined = cls.levels.find((l) => l.level === next);
  const prev = cls.levels.find((l) => l.level === c.level);
  const sub = cls.subclasses.find((s) => s.id === c.subclassId);
  const features = (lv?.features ?? [])
    .filter((f) => !/-subclass$|ability-score-improvement/.test(f.id))
    .map((f) => ({ name: f.name, desc: f.desc }));
  if (sub) features.push(...sub.features.filter((f) => f.level === next).map((f) => ({ name: `${f.name} (${sub.name})`, desc: f.desc })));
  const subclassChoice = (lv?.features ?? []).some((f) => /-subclass$/.test(f.id)) && !c.subclassId ? cls.subclasses : null;
  return {
    newLevel: next,
    hitDie: cls.hitDie,
    hpAverage: cls.hitDie / 2 + 1,
    conMod: Math.floor((c.abilities.con - 10) / 2),
    features,
    subclassChoice,
    asi: !!lv?.asi,
    spells: lv?.spell
      ? {
          cantrips: lv.spell.cantrips - (prev?.spell?.cantrips ?? 0),
          prepared: lv.spell.prepared - (prev?.spell?.prepared ?? 0),
          slotsBefore: prev?.spell?.slots ?? [0, 0, 0, 0, 0, 0, 0, 0, 0],
          slotsAfter: lv.spell.slots,
        }
      : null,
    expertise: (lv?.features ?? []).reduce((n, f) => n + (EXPERTISE[f.id] ?? 0), 0),
  };
}

export interface LevelUpChoices {
  /** « moyenne » ou résultat du dé de vie. */
  hp: 'moyenne' | number;
  subclassId?: string | null;
  /** Amélioration de caractéristique : +2 à une, ou +1 à deux. */
  asi?: Partial<Record<Ability, number>>;
  cantrips?: string[];
  prepared?: string[];
  expertise?: string[];
}

export function applyLevelUp(c: CharacterData, srd: SrdCore, ch: LevelUpChoices): CharacterData {
  const o = levelUpOptions(c, srd);
  if (!o) return c;
  const abilities = { ...c.abilities };
  if (o.asi && ch.asi) for (const a of ABILITIES) abilities[a] = Math.min(20, abilities[a] + (ch.asi[a] ?? 0));
  const conMod = Math.floor((abilities.con - 10) / 2);
  const oldConMod = Math.floor((c.abilities.con - 10) / 2);
  const gain = Math.max(1, (ch.hp === 'moyenne' ? o.hpAverage : ch.hp) + conMod) + (c.speciesId === 'dwarf' ? 1 : 0);
  // Une hausse de Constitution augmente aussi les PV des niveaux précédents.
  const conBack = (conMod - oldConMod) * c.level;
  return {
    ...c,
    level: o.newLevel,
    abilities,
    subclassId: o.subclassChoice ? (ch.subclassId ?? c.subclassId) : c.subclassId,
    hpMax: c.hpMax + gain + conBack,
    hp: c.hp + gain + conBack,
    cantrips: [...c.cantrips, ...(ch.cantrips ?? [])],
    prepared: [...c.prepared, ...(ch.prepared ?? [])],
    expertise: [...new Set([...c.expertise, ...(ch.expertise ?? [])])],
  };
}
