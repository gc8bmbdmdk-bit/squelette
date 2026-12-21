// Construit les données de règles compactes de l'appli à partir du SRD 5.2.1 (règles 2024)
// au format 5e-database (MIT ; contenu SRD sous CC-BY-4.0), déposé dans data/srd/source/.
// Usage : node scripts/build-srd.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (n) => JSON.parse(readFileSync(join(root, 'data/srd/source', `en-5e-SRD-${n}.json`), 'utf8'));
const fr = JSON.parse(readFileSync(join(root, 'data/srd/fr.json'), 'utf8'));
/** Noms français des créatures (traduction de travail, à remplacer par le SRD officiel en français). */
const frMonsters = JSON.parse(readFileSync(join(root, 'data/srd/fr-monsters.json'), 'utf8'));
const out = (n, data) => {
  writeFileSync(join(root, 'data/srd', n), JSON.stringify(data));
  console.log(`${n} : ${(JSON.stringify(data).length / 1024).toFixed(0)} Ko`);
};

const ft = (s) => {
  if (s == null) return null;
  const n = typeof s === 'number' ? s : parseFloat(String(s));
  return Number.isFinite(n) ? Math.round((n / 5) * 1.5 * 10) / 10 : null;
};
const metric = (s) =>
  String(s ?? '')
    .replace(/(\d[\d,]*)[- ](feet|foot|ft\.?)/gi, (_, n) => `${String(ft(Number(n.replace(/,/g, '')))).replace('.', ',')} m`)
    .replace(/(\d+)\/(\d+) ft\.?/g, (_, a, b) => `${String(ft(+a)).replace('.', ',')}/${String(ft(+b)).replace('.', ',')} m`)
    .replace(/(\d+) miles?/gi, (_, n) => `${String(Math.round(+n * 1.5 * 10) / 10).replace('.', ',')} km`);
const skillId = (profIndex) => profIndex.replace(/^skill-/, '');
const ab = (i) => i; // str, dex…
const nameFr = (table, id, en) => fr[table]?.[id] ?? en;

// ---------- Équipement ----------
const equipment = src('Equipment');
const eqName = (id, en) => nameFr('equipment', id, en);
const cats = (e) => (e.equipment_categories ?? []).map((c) => c.index);
const weapons = [];
const armors = [];
const gear = [];
for (const e of equipment) {
  const c = cats(e);
  if (e.damage && (c.includes('simple-weapons') || c.includes('martial-weapons') || c.some((x) => x.includes('weapons')) || e.index === 'quarterstaff')) {
    weapons.push({
      id: e.index,
      name: eqName(e.index, e.name),
      martial: c.includes('martial-weapons') || c.some((x) => x.startsWith('martial')),
      ranged: c.some((x) => x.includes('ranged')),
      damage: e.damage.damage_dice,
      damageType: e.damage.damage_type.index,
      versatile: e.two_handed_damage?.damage_dice ?? null,
      props: (e.properties ?? []).map((p) => p.index),
      mastery: e.mastery?.index ?? null,
      range: e.range ? { normal: ft(e.range.normal), long: ft(e.range.long) } : null,
      thrown: e.throw_range ? { normal: ft(e.throw_range.normal), long: ft(e.throw_range.long) } : null,
      weight: e.weight ?? 0,
    });
  } else if (e.armor_class) {
    armors.push({
      id: e.index,
      name: eqName(e.index, e.name),
      kind: c.includes('shields') ? 'shield' : c.includes('heavy-armor') ? 'heavy' : c.includes('medium-armor') ? 'medium' : 'light',
      base: e.armor_class.base,
      dex: !!e.armor_class.dex_bonus,
      maxDex: e.armor_class.max_bonus ?? null,
      strMin: e.str_minimum ?? 0,
      stealthDis: !!e.stealth_disadvantage,
    });
  } else {
    gear.push({ id: e.index, name: eqName(e.index, e.name), cat: c[0] ?? 'adventuring-gear', contents: (e.contents ?? []).map((x) => ({ id: x.item.index, qty: x.quantity })) });
  }
}

// Options d'équipement (« (a) … ; (b) … ») → listes d'objets et d'or.
function equipOptions(list) {
  return (list ?? []).map((o) => ({
    label: o.desc,
    choices: (o.from?.options ?? []).map((opt) => {
      const items = opt.option_type === 'multiple' ? opt.items : [opt];
      const res = { items: [], gold: 0 };
      for (const it of items) {
        if (it.option_type === 'money') res.gold += it.unit === 'gp' ? it.count : it.unit === 'sp' ? it.count / 10 : it.count / 100;
        else if (it.option_type === 'counted_reference') res.items.push({ id: it.of.index, qty: it.count });
        else if (it.option_type === 'choice') res.items.push({ id: `choix:${it.choice?.from?.equipment_category?.index ?? 'outil'}`, qty: 1 });
      }
      return res;
    }),
  }));
}

// ---------- Classes, niveaux, aptitudes ----------
const features = src('Features');
const featureDesc = new Map(features.map((f) => [f.index, f.description ?? '']));
const levels = src('Levels');
const subclassesRaw = src('Subclasses');
const classes = src('Classes').map((c) => {
  const lv = levels
    .filter((l) => l.class?.index === c.index && !l.subclass)
    .sort((a, b) => a.level - b.level)
    .map((l) => ({
      level: l.level,
      prof: l.prof_bonus,
      asi: !!l.ability_score_bonuses || (l.features ?? []).some((f) => /ability-score-improvement/.test(f.index)),
      features: (l.features ?? []).map((f) => ({ id: f.index, name: f.name, desc: metric(featureDesc.get(f.index) ?? '') })),
      spell: l.spellcasting
        ? {
            cantrips: l.spellcasting.cantrips_known ?? 0,
            prepared: l.spellcasting.prepared_spells ?? l.spellcasting.spells_known ?? 0,
            slots: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => l.spellcasting[`spell_slots_level_${n}`] ?? 0),
          }
        : null,
      specific: l.class_specific ?? {},
    }));
  const skillChoice = (c.proficiency_choices ?? []).find((p) => (p.from?.options ?? []).some((o) => o.item?.index?.startsWith('skill-')));
  return {
    id: c.index,
    name: nameFr('classes', c.index, c.name),
    hitDie: c.hit_die,
    primary: (c.primary_ability?.ability_scores ?? []).map((a) => a.index),
    saves: (c.saving_throws ?? []).map((s) => s.index),
    skills: skillChoice ? { choose: skillChoice.choose, from: skillChoice.from.options.map((o) => skillId(o.item.index)).filter((x) => fr.skills[x]) } : { choose: 0, from: [] },
    armor: (c.proficiencies ?? []).filter((p) => /armor|shields/.test(p.index)).map((p) => p.index),
    weapons: (c.proficiencies ?? []).filter((p) => /weapons/.test(p.index)).map((p) => p.index),
    spellcasting: c.spellcasting ? { ability: c.spellcasting.spellcasting_ability.index, level: c.spellcasting.level ?? 1 } : null,
    equipment: equipOptions(c.starting_equipment_options),
    levels: lv,
    subclasses: subclassesRaw
      .filter((s) => s.class.index === c.index)
      .map((s) => ({
        id: s.index,
        name: nameFr('subclasses', s.index, s.name),
        summary: s.summary ?? '',
        desc: s.description ?? '',
        features: (s.features ?? []).map((f) => ({ level: f.level, name: f.name, desc: metric(f.description ?? '') })),
      })),
  };
});

// ---------- Espèces ----------
const traits = new Map(src('Traits').map((t) => [t.index, t]));
const traitView = (t) => ({ id: t.index, name: nameFr('traits', t.index, t.name), desc: metric(traits.get(t.index)?.description ?? '') });
const subspecies = src('Subspecies');
const species = src('Species').map((s) => ({
  id: s.index,
  name: nameFr('species', s.index, s.name),
  size: s.size,
  speed: ft(s.speed),
  darkvision: (s.traits ?? []).some((t) => t.index === 'darkvision-120') ? 36 : (s.traits ?? []).some((t) => t.index === 'darkvision-60') ? 18 : 0,
  traits: (s.traits ?? []).map(traitView),
  subspecies: subspecies
    .filter((x) => x.species?.index === s.index)
    .map((x) => ({ id: x.index, name: nameFr('subspecies', x.index, x.name), traits: (x.traits ?? []).filter((t) => !t.level || t.level <= 1).map(traitView) })),
}));

// ---------- Historiques, dons ----------
const backgrounds = src('Backgrounds').map((b) => ({
  id: b.index,
  name: nameFr('backgrounds', b.index, b.name),
  abilities: (b.ability_scores ?? []).map((a) => a.index),
  feat: b.feat ? { id: b.feat.index, note: b.feat.note ?? '' } : null,
  skills: (b.proficiencies ?? []).filter((p) => p.index.startsWith('skill-')).map((p) => skillId(p.index)),
  tools: (b.proficiencies ?? []).filter((p) => p.index.startsWith('tool-')).map((p) => p.name.replace(/^Tool: /, '')),
  equipment: equipOptions(b.equipment_options),
}));
const feats = src('Feats').map((f) => ({ id: f.index, name: nameFr('feats', f.index, f.name), type: f.type ?? '', desc: metric(f.description ?? '') }));

const conditions = src('Conditions').map((c) => ({ id: c.index, name: nameFr('conditions', c.index, c.name), desc: (c.description ?? c.desc ?? []).toString() }));
const skills = src('Skills').map((s) => ({ id: s.index, name: nameFr('skills', s.index, s.name), ability: s.ability_score.index }));

out('core.json', {
  version: '5.2.1',
  classes,
  species,
  backgrounds,
  feats,
  conditions,
  skills,
  weapons,
  armors,
  gear,
  weaponProperties: src('Weapon-Properties').map((p) => ({ id: p.index, name: nameFr('weaponProperties', p.index, p.name), desc: (p.description ?? p.desc ?? '').toString() })),
});

// ---------- Sorts ----------
const spells = src('Spells').map((s) => ({
  id: s.index,
  name: s.name,
  level: s.level,
  school: s.school?.index ?? '',
  classes: (s.classes ?? []).map((c) => c.index),
  time: s.casting_time ?? '',
  range: metric(s.range ?? ''),
  components: (s.components ?? []).join(', ') + (s.material ? ` (${s.material})` : ''),
  duration: s.duration ?? '',
  concentration: !!s.concentration,
  ritual: !!s.ritual,
  attack: s.attack_type ?? null,
  save: s.dc?.dc_type?.index ?? null,
  damage: s.damage
    ? {
        type: s.damage.damage_type?.index ?? null,
        byLevel: s.damage.damage_at_slot_level ?? null,
        byCharLevel: s.damage.damage_at_character_level ?? null,
      }
    : null,
  heal: s.heal_at_slot_level ?? null,
  desc: metric(s.description ?? ''),
  higher: metric((s.higher_level ?? '').toString()),
}));
out('spells.json', spells);

// ---------- Créatures ----------
const crFr = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));
const action = (a) => ({
  name: a.name,
  desc: metric(a.desc ?? ''),
  attack: a.attack_bonus ?? null,
  ranged: /Ranged Attack/.test(a.desc ?? ''),
  damage: (a.damage ?? []).filter((d) => d.damage_dice).map((d) => ({ dice: d.damage_dice.replace(/\s/g, ''), type: d.damage_type?.index ?? '' })),
  save: a.dc ? { ability: a.dc.dc_type.index, dc: a.dc.dc_value } : null,
  usage: a.usage ? (a.usage.type === 'per day' ? `${a.usage.times}/jour` : a.usage.type === 'recharge on roll' ? `recharge ${a.usage.min_value}-6` : a.usage.type) : null,
});
const monsters = src('Monsters').map((m) => {
  const profs = m.proficiencies ?? [];
  return {
    id: m.index,
    name: frMonsters[m.index] ?? m.name,
    nameEn: m.name,
    size: m.size,
    type: m.type,
    alignment: m.alignment ?? '',
    cr: m.challenge_rating,
    crLabel: crFr(m.challenge_rating),
    xp: m.xp ?? 0,
    ac: m.armor_class?.[0]?.value ?? 10,
    hp: m.hit_points,
    hpRoll: (m.hit_points_roll ?? m.hit_dice ?? '').replace(/\s/g, ''),
    speed: Object.fromEntries(Object.entries(m.speed ?? {}).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, ft(v)])),
    abilities: { str: m.strength, dex: m.dexterity, con: m.constitution, int: m.intelligence, wis: m.wisdom, cha: m.charisma },
    prof: m.proficiency_bonus ?? 2,
    saves: Object.fromEntries(profs.filter((p) => p.proficiency.index.startsWith('saving-throw-')).map((p) => [p.proficiency.index.replace('saving-throw-', ''), p.value])),
    skills: Object.fromEntries(profs.filter((p) => p.proficiency.index.startsWith('skill-')).map((p) => [skillId(p.proficiency.index), p.value])),
    senses: metric(Object.entries(m.senses ?? {}).filter(([k]) => k !== 'passive_perception').map(([k, v]) => `${k} ${v}`).join(', ')),
    passive: m.senses?.passive_perception ?? 10,
    languages: m.languages ?? '',
    resist: (m.damage_resistances ?? []).join(', '),
    immune: (m.damage_immunities ?? []).join(', '),
    vulnerable: (m.damage_vulnerabilities ?? []).join(', '),
    conditionImmune: (m.condition_immunities ?? []).map((c) => c.index ?? c),
    traits: (m.special_abilities ?? []).map(action),
    actions: (m.actions ?? []).map(action),
    bonus: (m.bonus_actions ?? []).map(action),
    reactions: (m.reactions ?? []).map(action),
    legendary: (m.legendary_actions ?? []).map(action),
  };
});
out('monsters.json', monsters);

// ---------- Objets magiques ----------
const magic = src('Magic-Items').map((i) => ({
  id: i.index,
  name: i.name,
  rarity: i.rarity?.name ?? '',
  category: i.equipment_category?.name ?? '',
  desc: metric(Array.isArray(i.desc) ? i.desc.join('\n') : (i.desc ?? i.description ?? '')),
}));
out('items.json', magic);
