import { describe, expect, it } from 'vitest';
import coreJson from '../../../data/srd/core.json';
import spellsJson from '../../../data/srd/spells.json';
import monstersJson from '../../../data/srd/monsters.json';
import type { Ability, SrdCore, SrdMonster, SrdSpell } from './srd';
import { normalizeHomebrew, withHomebrew } from './srd';
import { applyDamage, characterFromMonster, derive, healthLabel, healthState, pointsSpent } from './character';
import { applyLevelUp, availableScores, buildCharacter, emptyDraft, levelUpOptions, stepProblems, type CreationDraft } from './creation';
import { critFormula, diceNotation, parseFormula, roll } from './dice';

const srd = coreJson as unknown as SrdCore;
const spells = spellsJson as unknown as SrdSpell[];
const monsters = monstersJson as unknown as SrdMonster[];

type Base = Record<Ability, number>;
function make(p: {
  classId: string;
  speciesId: string;
  subspeciesId?: string;
  backgroundId: string;
  base: Base;
  plus2?: Ability;
  plus1?: Ability;
  mode?: '2-1' | '1-1-1';
  skills: string[];
  expertise?: string[];
  equipClass?: number;
  cantrips?: string[];
}) {
  const d: CreationDraft = {
    ...emptyDraft(),
    name: 'Test',
    classId: p.classId,
    speciesId: p.speciesId,
    subspeciesId: p.subspeciesId ?? null,
    backgroundId: p.backgroundId,
    bgMode: p.mode ?? '2-1',
    bgPlus2: p.plus2 ?? null,
    bgPlus1: p.plus1 ?? null,
    base: p.base,
    skills: p.skills,
    expertise: p.expertise ?? [],
    equipClass: p.equipClass ?? 0,
    cantrips: p.cantrips ?? [],
  };
  for (const step of [2, 3, 4, 5, 7]) expect(stepProblems(d, srd, step), `étape ${step}`).toEqual([]);
  const c = buildCharacter('c1', d, srd, spells);
  return { c, d: derive(c, srd, spells) };
}
const skill = (d: ReturnType<typeof derive>, id: string) => d.skills.find((s) => s.id === id)!.bonus;
const atk = (d: ReturnType<typeof derive>, name: string) => d.attacks.find((a) => a.name === name)!;

describe('Création de personnage niveau 1 : une combinaison par classe', () => {
  it('Barbare goliath soldat', () => {
    const { c, d } = make({ classId: 'barbarian', speciesId: 'goliath', subspeciesId: 'giant-ancestry-stones-endurance', backgroundId: 'soldier', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 }, plus2: 'str', plus1: 'con', skills: ['perception', 'survival'] });
    expect(c.abilities).toEqual({ str: 17, dex: 13, con: 15, int: 8, wis: 12, cha: 10 });
    expect(c.hpMax).toBe(14);
    expect(d.ac).toBe(13); // sans armure : 10 + DEX + CON
    expect(d.speed).toBe(10.5);
    expect(d.saves.str.bonus).toBe(5);
    expect(d.saves.dex.bonus).toBe(1);
    expect(skill(d, 'athletics')).toBe(5);
    expect(skill(d, 'perception')).toBe(3);
    expect(atk(d, 'Hache à deux mains')).toMatchObject({ bonus: 5, damage: '1d12+3' });
  });

  it('Barde halfelin criminel', () => {
    const { c, d } = make({ classId: 'bard', speciesId: 'halfling', backgroundId: 'criminal', base: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 }, plus2: 'dex', plus1: 'con', skills: ['performance', 'persuasion', 'deception'] });
    expect(c.hpMax).toBe(10);
    expect(d.ac).toBe(14); // armure de cuir 11 + DEX 3
    expect(d.spell).toMatchObject({ ability: 'cha', dc: 12, attack: 4, cantrips: 2, prepared: 4 });
    expect(d.initiative).toBe(5); // Vigilant : + maîtrise
    expect(skill(d, 'stealth')).toBe(5);
    expect(skill(d, 'persuasion')).toBe(4);
    expect(skill(d, 'athletics')).toBe(-1);
  });

  it('Clerc nain acolyte', () => {
    const { c, d } = make({ classId: 'cleric', speciesId: 'dwarf', backgroundId: 'acolyte', base: { str: 14, dex: 10, con: 13, int: 8, wis: 15, cha: 12 }, plus2: 'wis', plus1: 'cha', skills: ['medicine', 'persuasion'] });
    expect(c.hpMax).toBe(10); // 8 + CON 1 + robustesse naine 1
    expect(d.ac).toBe(15); // chemise de mailles 13 + bouclier
    expect(d.spell!.dc).toBe(13);
    expect(skill(d, 'insight')).toBe(5);
    expect(skill(d, 'religion')).toBe(1);
    expect(atk(d, 'Masse d\'armes')).toMatchObject({ bonus: 4, damage: '1d6+2' });
  });

  it('Druide elfe sylvestre sage', () => {
    const { c, d } = make({ classId: 'druid', speciesId: 'elf', subspeciesId: 'elven-lineage-wood-elf', backgroundId: 'sage', base: { str: 8, dex: 13, con: 14, int: 12, wis: 15, cha: 10 }, plus2: 'wis', plus1: 'con', skills: ['nature', 'perception'] });
    expect(c.hpMax).toBe(10);
    expect(d.ac).toBe(14);
    expect(d.speed).toBe(10.5);
    expect(d.spell!.dc).toBe(13);
    expect(skill(d, 'arcana')).toBe(3);
    expect(skill(d, 'perception')).toBe(5);
    expect(d.passivePerception).toBe(15);
  });

  it('Guerrier humain soldat', () => {
    const { c, d } = make({ classId: 'fighter', speciesId: 'human', backgroundId: 'soldier', base: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 }, plus2: 'str', plus1: 'con', skills: ['perception', 'survival'] });
    expect(c.abilities.str).toBe(17);
    expect(c.hpMax).toBe(12);
    expect(d.ac).toBe(16); // cotte de mailles
    expect(d.saves.con.bonus).toBe(4);
    expect(atk(d, 'Épée à deux mains')).toMatchObject({ bonus: 5, damage: '2d6+3', verb: 'Frapper' });
    expect(atk(d, 'Javeline').bonus).toBe(5);
  });

  it('Moine humain criminel', () => {
    const { c, d } = make({ classId: 'monk', speciesId: 'human', backgroundId: 'criminal', base: { str: 12, dex: 15, con: 13, int: 10, wis: 14, cha: 8 }, plus2: 'dex', plus1: 'con', skills: ['acrobatics', 'insight'] });
    expect(c.hpMax).toBe(10);
    expect(d.ac).toBe(15); // 10 + DEX + SAG
    expect(atk(d, 'Lance')).toMatchObject({ bonus: 5, damage: '1d6+3' });
    expect(atk(d, 'Dague')).toMatchObject({ bonus: 5, damage: '1d6+3' }); // dé d'arts martiaux
    expect(skill(d, 'acrobatics')).toBe(5);
  });

  it('Paladin drakéide soldat', () => {
    const { c, d } = make({ classId: 'paladin', speciesId: 'dragonborn', subspeciesId: 'draconic-ancestor-red', backgroundId: 'soldier', base: { str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 }, plus2: 'str', plus1: 'con', skills: ['persuasion', 'religion'] });
    expect(c.hpMax).toBe(12);
    expect(d.ac).toBe(18);
    expect(d.spell!.dc).toBe(12);
    expect(atk(d, 'Épée longue')).toMatchObject({ bonus: 5, damage: '1d8+3' });
  });

  it('Rôdeur haut-elfe sage, l’arc long', () => {
    const { c, d } = make({ classId: 'ranger', speciesId: 'elf', subspeciesId: 'elven-lineage-high-elf', backgroundId: 'sage', base: { str: 12, dex: 15, con: 13, int: 10, wis: 14, cha: 8 }, plus2: 'wis', plus1: 'con', skills: ['stealth', 'survival', 'nature'] });
    expect(c.hpMax).toBe(12);
    expect(d.ac).toBe(14); // cuir clouté 12 + DEX 2
    expect(d.spell!.dc).toBe(13);
    expect(atk(d, 'Arc long')).toMatchObject({ bonus: 4, damage: '1d8+2', verb: 'Tirer', range: '45/180 m' });
  });

  it('Roublard halfelin criminel, avec expertise', () => {
    const { c, d } = make({ classId: 'rogue', speciesId: 'halfling', backgroundId: 'criminal', base: { str: 8, dex: 15, con: 14, int: 13, wis: 12, cha: 10 }, plus2: 'dex', plus1: 'int', skills: ['acrobatics', 'perception', 'deception', 'investigation'], expertise: ['stealth', 'perception'] });
    expect(c.hpMax).toBe(10);
    expect(d.ac).toBe(14);
    expect(atk(d, 'Épée courte')).toMatchObject({ bonus: 5, damage: '1d6+3' }); // arme de guerre Finesse : maîtrisée
    expect(skill(d, 'stealth')).toBe(7);
    expect(skill(d, 'perception')).toBe(5);
    expect(skill(d, 'investigation')).toBe(4);
    expect(d.saves.int.bonus).toBe(4);
  });

  it('Ensorceleur tieffelin sage (+1/+1/+1)', () => {
    const { c, d } = make({ classId: 'sorcerer', speciesId: 'tiefling', subspeciesId: 'fiendish-legacy-infernal', backgroundId: 'sage', mode: '1-1-1', base: { str: 8, dex: 13, con: 14, int: 10, wis: 12, cha: 15 }, skills: ['arcana', 'persuasion'], equipClass: 1 });
    expect(c.abilities).toEqual({ str: 8, dex: 13, con: 15, int: 11, wis: 13, cha: 15 });
    expect(c.hpMax).toBe(8);
    expect(d.ac).toBe(11);
    expect(d.spell).toMatchObject({ dc: 12, attack: 4, cantrips: 4, prepared: 2 });
    expect(c.gold).toBe(58); // 50 (classe, option B) + 8 (historique, option A)
  });

  it('Occultiste orc acolyte', () => {
    const { c, d } = make({ classId: 'warlock', speciesId: 'orc', backgroundId: 'acolyte', base: { str: 10, dex: 13, con: 14, int: 8, wis: 12, cha: 15 }, plus2: 'cha', plus1: 'wis', skills: ['arcana', 'deception'] });
    expect(c.hpMax).toBe(10);
    expect(d.ac).toBe(12);
    expect(d.spell).toMatchObject({ dc: 13, attack: 5, slots: [1, 0, 0, 0, 0, 0, 0, 0, 0] });
  });

  it('Magicien gnome sage, Trait de feu', () => {
    const { c, d } = make({ classId: 'wizard', speciesId: 'gnome', subspeciesId: 'gnomish-lineage-rock-gnome', backgroundId: 'sage', base: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 }, plus2: 'int', plus1: 'con', skills: ['investigation', 'medicine'], cantrips: ['fire-bolt'] });
    expect(c.hpMax).toBe(8);
    expect(d.ac).toBe(11);
    expect(d.spell).toMatchObject({ dc: 13, attack: 5, cantrips: 3, prepared: 4, slots: [2, 0, 0, 0, 0, 0, 0, 0, 0] });
    expect(d.attacks.find((a) => a.id === 'sort:fire-bolt')).toMatchObject({ bonus: 5, damage: '1d10', verb: 'Lancer' });
    expect(atk(d, 'Dague')).toMatchObject({ bonus: 3, damage: '1d4+1' });
    expect(skill(d, 'arcana')).toBe(5);
  });
});

describe('Caractéristiques', () => {
  it('tableau standard : les valeurs placées sortent de la réserve', () => {
    const d = { ...emptyDraft(), base: { str: 15, dex: 14, con: null, int: null, wis: null, cha: null } };
    expect(availableScores(d)).toEqual([13, 12, 10, 8]);
  });
  it('achat de points : 27 points', () => {
    expect(pointsSpent({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 })).toBe(27);
    const d = { ...emptyDraft(), method: 'points' as const, base: { str: 15, dex: 15, con: 15, int: 9, wis: 8, cha: 8 } };
    expect(stepProblems(d, srd, 5)).toContain('Tu dépasses les 27 points.');
  });
  it('jets 4d6 : on garde les trois meilleurs', () => {
    const d = { ...emptyDraft(), method: 'des' as const, rolls: [[6, 1, 4, 5], [3, 3, 3, 3], [6, 6, 6, 6], [1, 1, 1, 2], [2, 5, 4, 1], [6, 5, 1, 1]] };
    expect(availableScores(d)).toEqual([15, 9, 18, 4, 11, 12]);
  });
});

describe('Montée de niveau', () => {
  const fighter = make({ classId: 'fighter', speciesId: 'human', backgroundId: 'soldier', base: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 }, plus2: 'str', plus1: 'con', skills: ['perception', 'survival'] }).c;
  const wizard = make({ classId: 'wizard', speciesId: 'gnome', subspeciesId: 'gnomish-lineage-rock-gnome', backgroundId: 'sage', base: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 }, plus2: 'int', plus1: 'con', skills: ['investigation', 'medicine'] }).c;

  it('Guerrier niveau 2 : Fougue et Esprit tactique, PV moyens', () => {
    const o = levelUpOptions(fighter, srd)!;
    expect(o.newLevel).toBe(2);
    expect(o.features.map((f) => f.name)).toEqual(['Action Surge', 'Tactical Mind']);
    expect(o.subclassChoice).toBeNull();
    expect(o.asi).toBe(false);
    expect(o.spells).toBeNull();
    const up = applyLevelUp(fighter, srd, { hp: 'moyenne' });
    expect(up.hpMax).toBe(12 + 6 + 2);
    expect(up.level).toBe(2);
  });

  it('Magicien niveau 2 : Érudit (une expertise), un sort préparé et un emplacement de plus', () => {
    const o = levelUpOptions(wizard, srd)!;
    expect(o.features.map((f) => f.name)).toEqual(['Scholar']);
    expect(o.expertise).toBe(1);
    expect(o.spells).toMatchObject({ cantrips: 0, prepared: 1, slotsBefore: [2, 0, 0, 0, 0, 0, 0, 0, 0], slotsAfter: [3, 0, 0, 0, 0, 0, 0, 0, 0] });
    const up = applyLevelUp(wizard, srd, { hp: 3, expertise: ['investigation'] });
    expect(up.hpMax).toBe(8 + 3 + 2);
    expect(derive(up, srd).skills.find((s) => s.id === 'investigation')!.bonus).toBe(3 + 4);
  });

  it('niveau 3 : choix de la sous-classe ; niveau 4 : amélioration de caractéristique', () => {
    const l2 = applyLevelUp(fighter, srd, { hp: 'moyenne' });
    const o3 = levelUpOptions(l2, srd)!;
    expect(o3.subclassChoice?.map((s) => s.id)).toEqual(['champion']);
    const l3 = applyLevelUp(l2, srd, { hp: 'moyenne', subclassId: 'champion' });
    expect(l3.subclassId).toBe('champion');
    const o4 = levelUpOptions(l3, srd)!;
    expect(o4.asi).toBe(true);
    const l4 = applyLevelUp(l3, srd, { hp: 'moyenne', asi: { con: 2 } });
    expect(l4.abilities.con).toBe(16);
    expect(l4.hpMax).toBe(12 + 8 + 8 + 9 + 3); // +1 PV par niveau précédent pour la CON
  });
});

describe('Créatures et contenu maison', () => {
  it('le loup de la bibliothèque donne une fiche complète', () => {
    const wolf = monsters.find((m) => m.id === 'wolf')!;
    const c = characterFromMonster('w', wolf);
    expect(c.hpMax).toBe(11);
    expect(c.acOverride).toBe(12);
    expect(c.speedOverride).toBe(12);
    expect(c.attacks[0]).toMatchObject({ name: 'Bite', bonus: 4, damage: '1d6+2', damageType: 'piercing' });
  });
  it('une espèce maison ajoutée en JSON rejoint la liste', () => {
    const n = normalizeHomebrew('species', { name: 'Corneille-Garou', speed: 10.5, traits: [{ name: 'Vol plané', desc: '…' }] });
    expect(n.ok).toBe(true);
    const all = withHomebrew(srd, { species: [n.ok ? (n.value as never) : (null as never)] });
    expect(all.species.find((s) => s.name === 'Corneille-Garou')).toMatchObject({ speed: 10.5, custom: true });
  });
  it('dégâts sur les PV temporaires d’abord, état approximatif', () => {
    expect(applyDamage(10, 3, 5)).toEqual({ hp: 8, temp: 0 });
    expect(healthLabel(healthState(6, 11), true)).toBe('Semble blessée');
    expect(healthLabel(healthState(0, 11), false)).toBe('À terre');
  });
});

describe('Dés', () => {
  const seq = (values: number[]) => {
    let i = 0;
    return () => values[i++ % values.length];
  };
  it('formules', () => {
    expect(parseFormula('2d6+3')).toHaveLength(2);
    expect(parseFormula('d20')).toEqual([{ count: 1, sides: 20, sign: 1 }]);
    expect(parseFormula('2d7')).toBeNull();
    expect(parseFormula('rm -rf')).toBeNull();
    expect(roll('2d6+3', seq([4, 5]))!.total).toBe(12);
    expect(roll('1d10+1d6-1', seq([7, 2]))!.total).toBe(8);
  });
  it('avantage, désavantage, 4d6kh3, critiques', () => {
    const adv = roll('2d20kh1+5', seq([3, 20]))!;
    expect(adv.total).toBe(25);
    expect(adv.crit).toBe(true);
    expect(roll('2d20kl1', seq([3, 20]))!.natural).toBe(3);
    expect(roll('4d6kh3', seq([1, 6, 5, 4]))!.total).toBe(15);
    expect(critFormula('1d8+3')).toBe('2d8+3');
  });
  it('notation des dés 3D : mêmes faces chez tout le monde', () => {
    expect(diceNotation(roll('1d20+4', seq([17]))!)).toBe('1d20@17');
    expect(diceNotation(roll('2d6+1d4', seq([2, 5, 3]))!)).toBe('2d6+1d4@2,5,3');
  });
});
