import { useEffect, useMemo, useState } from 'react';
import {
  ABILITIES,
  CREATION_STEPS,
  POINT_BUDGET,
  POINT_COST,
  abilityMod,
  availableScores,
  backgroundBonus,
  best3of4,
  buildCharacter,
  creationExpertise,
  creationSpellChoices,
  derive,
  emptyDraft,
  finalAbilities,
  pointsSpent,
  randomId,
  roll,
  setMethod,
  signed,
  stepProblems,
  type Ability,
  type CharacterData,
  type CreationDraft,
  type SrdEquipChoice,
} from '@squelette/shared';
import { animateRoll } from '../dice/Dice3D';
import { pushRoll } from '../state/game';
import { T, itemName, meters } from '../state/srd';
import { Sep } from '../ui/kit';
import type { Ctx } from './Plateau';

const draftKey = (tableId: string, meId: string) => `squelette:brouillon:${tableId}:${meId}`;

export function loadDraft(tableId: string, meId: string): CreationDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(tableId, meId));
    return raw ? { ...emptyDraft(), ...(JSON.parse(raw) as CreationDraft) } : null;
  } catch {
    return null;
  }
}

const ADVICE: Record<string, string> = {
  barbarian: 'Conseil du barbare : la Force pour frapper, la Constitution pour encaisser.',
  bard: 'Conseil du barde : le Charisme règle tes sorts et ta présence.',
  cleric: 'Conseil du clerc : la Sagesse règle tes sorts ; un peu de Constitution aide à tenir.',
  druid: 'Conseil du druide : la Sagesse règle tes sorts.',
  fighter: 'Conseil du guerrier : la Force ou la Dextérité selon tes armes, puis la Constitution.',
  monk: 'Conseil du moine : la Dextérité et la Sagesse, toutes deux comptent pour ta CA.',
  paladin: 'Conseil du paladin : la Force pour frapper, le Charisme pour tes sorts.',
  ranger: 'Conseil du rôdeur : la Dextérité pour l’arc, la Sagesse pour tes sorts.',
  rogue: 'Conseil du roublard : la Dextérité avant tout.',
  sorcerer: 'Conseil de l’ensorceleur : le Charisme règle tes sorts.',
  warlock: 'Conseil de l’occultiste : le Charisme règle tes sorts.',
  wizard: 'Conseil du magicien : l’Intelligence règle tes sorts.',
};

/** Assistant de création d'un personnage, en 7 étapes. Le brouillon est gardé dans ce navigateur. */
export function Creation({ ctx, universe, onDone, onClose }: { ctx: Ctx; universe: string; onDone: (c: CharacterData) => void; onClose: () => void }) {
  const [d, setD] = useState<CreationDraft>(() => loadDraft(ctx.tableId, ctx.meId) ?? { ...emptyDraft(), universe });
  const [saved, setSaved] = useState(false);
  const srd = ctx.srd;
  useEffect(() => {
    localStorage.setItem(draftKey(ctx.tableId, ctx.meId), JSON.stringify(d));
    setSaved(true);
    const t = setTimeout(() => setSaved(false), 1200);
    return () => clearTimeout(t);
  }, [d, ctx.tableId, ctx.meId]);
  const set = (patch: Partial<CreationDraft>) => setD((x) => ({ ...x, ...patch }));
  const preview = useMemo(() => (srd ? buildCharacter('apercu', d, srd.core, srd.spells) : null), [d, srd]);
  const der = useMemo(() => (srd && preview ? derive(preview, srd.core, srd.spells) : null), [preview, srd]);
  if (!srd || !preview || !der) return <div className="voile ui"><p className="doux italique">Chargement des règles…</p></div>;
  const core = srd.core;
  const problems = stepProblems(d, core);
  const cls = core.classes.find((c) => c.id === d.classId);
  const species = core.species.find((s) => s.id === d.speciesId);
  const bg = core.backgrounds.find((b) => b.id === d.backgroundId);
  const go = (step: number) => set({ step: Math.max(1, Math.min(7, step)) });
  const stepDone = (i: number) => i < d.step && !stepProblems(d, core, i).length;

  function finish() {
    if (!srd) return;
    const c = buildCharacter(randomId(12), d, srd.core, srd.spells);
    localStorage.removeItem(draftKey(ctx.tableId, ctx.meId));
    onDone(c);
  }

  return (
    <div className="creation ui" role="dialog" aria-modal="true" aria-label="Créer un personnage" data-testid="creation">
      <header className="creation-haut">
        <span className="marque">Squelette</span>
        <span className="titre" style={{ fontSize: 18 }}>Nouveau personnage</span>
        <div style={{ flex: 1 }} />
        <span className={`doux italique brouillon ${saved ? 'vient' : ''}`} data-testid="brouillon">Brouillon enregistré</span>
        <button className="btn btn-petit" onClick={onClose}>Fermer (le brouillon reste)</button>
      </header>
      <ol className="etapes" aria-label="Étapes">
        {CREATION_STEPS.map((name, i) => {
          const n = i + 1;
          const label = n === 2 && species ? `Espèce · ${species.name}` : n === 3 && cls ? `Classe · ${cls.name}` : n === 4 && bg ? `Historique · ${bg.name}` : name;
          return (
            <li key={name} className={`${n === d.step ? 'en-cours' : ''} ${stepDone(n) ? 'faite' : ''}`}>
              <button onClick={() => go(n)} aria-current={n === d.step ? 'step' : undefined}>
                <i aria-hidden="true" />
                {label}
              </button>
            </li>
          );
        })}
      </ol>
      <div className="creation-corps">
        <main className="creation-main">
          <div className="doux titre" style={{ fontSize: 14, letterSpacing: '.08em' }} data-testid="numero-etape">
            Étape {d.step} / 7
          </div>
          {d.step === 1 && <StepUniverse d={d} set={set} />}
          {d.step === 2 && <StepSpecies ctx={ctx} d={d} set={set} />}
          {d.step === 3 && <StepClass ctx={ctx} d={d} set={set} />}
          {d.step === 4 && <StepBackground ctx={ctx} d={d} set={set} />}
          {d.step === 5 && <StepAbilities ctx={ctx} d={d} set={set} />}
          {d.step === 6 && <StepEquipment ctx={ctx} d={d} set={set} />}
          {d.step === 7 && <StepStory d={d} set={set} />}
          <div className="creation-pied">
            {d.step > 1 ? (
              <button className="btn" onClick={() => go(d.step - 1)}>← {CREATION_STEPS[d.step - 2]}</button>
            ) : (
              <span />
            )}
            <span className="rouge-doux italique" data-testid="manque">{problems[0] ?? ''}</span>
            {d.step < 7 ? (
              <button className="btn btn-rouge" disabled={problems.length > 0} onClick={() => go(d.step + 1)}>
                {CREATION_STEPS[d.step]} →
              </button>
            ) : (
              <button className="btn btn-rouge" disabled={[1, 2, 3, 4, 5, 6, 7].some((i) => stepProblems(d, core, i).length)} onClick={finish}>
                Créer le personnage
              </button>
            )}
          </div>
        </main>
        <aside className="creation-apercu cadre">
          <label className="portrait-depot" title="Choisir un portrait">
            {d.portrait ? <img src={ctx.url(d.portrait)} alt="Portrait" /> : <span className="doux italique">Dépose un portrait<br />ou clique ici</span>}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) {
                const id = await ctx.upload(f, `Portrait : ${f.name}`);
                if (id) set({ portrait: id });
              }
            }} />
          </label>
          <div className="titre" style={{ fontSize: 24, marginTop: 12 }}>{d.name || 'Sans nom'}</div>
          <div className="doux">
            {[species?.name, cls ? `${cls.name} niv. ${d.level}` : null, bg?.name].filter(Boolean).join(' · ') || 'À composer'}
          </div>
          <div className="stats-bloc" style={{ marginTop: 14 }}>
            <div><span>PV</span><b data-testid="apercu-pv">{cls ? der.hpMax : '–'}</b></div>
            <div><span>CA</span><b data-testid="apercu-ca">{der.ac}</b></div>
            <div><span>Sorts DD</span><b data-testid="apercu-dd">{der.spell ? der.spell.dc : '–'}</b></div>
          </div>
          <div className="carac-grille petite" style={{ marginTop: 12 }}>
            {ABILITIES.map((a) => (
              <div key={a} className="carac">
                <span>{T.abilitiesShort[a]}</span>
                <b data-testid={`apercu-${a}`}>{preview.abilities[a]}</b>
                <small>{signed(der.mods[a])}</small>
              </div>
            ))}
          </div>
          {cls && (
            <p className="doux" style={{ fontSize: 15, marginTop: 10 }}>
              Vitesse {meters(der.speed)} · initiative {signed(der.initiative)} · maîtrise {signed(der.prof)}
            </p>
          )}
          {der.skills.some((s) => s.proficient) && (
            <p className="doux" style={{ fontSize: 15 }}>
              {der.skills.filter((s) => s.proficient).map((s) => `${s.name} ${signed(s.bonus)}`).join(' · ')}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

type StepProps = { ctx: Ctx; d: CreationDraft; set: (p: Partial<CreationDraft>) => void };

function StepUniverse({ d, set }: Omit<StepProps, 'ctx'>) {
  return (
    <section>
      <h1 className="creation-titre">Qui es-tu, et d’où viens-tu ?</h1>
      <p className="doux italique">Le nom et l’univers. Tout se change plus tard.</p>
      <div className="grille-2" style={{ marginTop: 20 }}>
        <label className="champ">
          <span>Nom du personnage</span>
          <input type="text" value={d.name} maxLength={50} onChange={(e) => set({ name: e.target.value })} placeholder="Isaure Morteval" aria-label="Nom du personnage" />
        </label>
        <label className="champ">
          <span>Univers</span>
          <input type="text" value={d.universe} maxLength={80} onChange={(e) => set({ universe: e.target.value })} placeholder="Les Marches de Velmire" />
        </label>
      </div>
      <label className="case-a-cocher" style={{ marginTop: 14 }}>
        <input type="checkbox" checked={d.feminine} onChange={(e) => set({ feminine: e.target.checked })} />
        Accorder au féminin (« Empoisonnée », « semble blessée »)
      </label>
      <div className="grille-2" style={{ marginTop: 14 }}>
        <label className="champ">
          <span>Origine (lieu de naissance, famille…)</span>
          <input type="text" value={d.origin} maxLength={120} onChange={(e) => set({ origin: e.target.value })} />
        </label>
        <label className="champ">
          <span>Faction</span>
          <input type="text" value={d.faction} maxLength={120} onChange={(e) => set({ faction: e.target.value })} placeholder="La Guilde des pisteurs" />
        </label>
      </div>
    </section>
  );
}

function StepSpecies({ ctx, d, set }: StepProps) {
  const list = ctx.srd!.core.species;
  const sel = list.find((s) => s.id === d.speciesId);
  return (
    <section>
      <h1 className="creation-titre">De quel peuple es-tu ?</h1>
      <p className="doux italique">L’espèce donne ta taille, ta vitesse et quelques traits.</p>
      <div className="cartes-choix" style={{ marginTop: 16 }}>
        {list.map((s) => (
          <button key={s.id} className="carte-choix" aria-pressed={d.speciesId === s.id} onClick={() => set({ speciesId: s.id, subspeciesId: null })} data-testid={`espece-${s.id}`}>
            <b>{s.name}{s.custom ? ' · maison' : ''}</b>
            <small>{meters(s.speed)}{s.darkvision ? ` · vision dans le noir ${meters(s.darkvision)}` : ''}</small>
          </button>
        ))}
      </div>
      {sel && (
        <>
          {sel.subspecies.length > 0 && (
            <label className="champ" style={{ marginTop: 16, maxWidth: 420 }}>
              <span>Lignée ou ascendance</span>
              <select value={d.subspeciesId ?? ''} onChange={(e) => set({ subspeciesId: e.target.value || null })} aria-label="Lignée">
                <option value="">Choisir…</option>
                {sel.subspecies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          <ul className="traits">
            {sel.traits.map((t) => (
              <li key={t.id}><b>{t.name}.</b> <span className="doux">{t.desc}</span></li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function StepClass({ ctx, d, set }: StepProps) {
  const srd = ctx.srd!;
  const list = srd.core.classes;
  const cls = list.find((c) => c.id === d.classId);
  const exp = creationExpertise(d, srd.core);
  const spells = creationSpellChoices(d, srd.core, srd.spells);
  const bgSkills = srd.core.backgrounds.find((b) => b.id === d.backgroundId)?.skills ?? [];
  const toggle = (k: 'skills' | 'expertise' | 'cantrips' | 'prepared', id: string, max: number) => {
    const cur = d[k];
    set({ [k]: cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < max ? [...cur, id] : cur } as Partial<CreationDraft>);
  };
  return (
    <section>
      <h1 className="creation-titre">Quelle est ta voie ?</h1>
      <p className="doux italique">La classe décide de tes points de vie, de tes armes et de tes pouvoirs.</p>
      <div className="cartes-choix" style={{ marginTop: 16 }}>
        {list.map((c) => (
          <button key={c.id} className="carte-choix" aria-pressed={d.classId === c.id} onClick={() => set({ classId: c.id, skills: [], expertise: [], cantrips: [], prepared: [], subclassId: null, equipClass: 0 })} data-testid={`classe-${c.id}`}>
            <b>{c.name}</b>
            <small>d{c.hitDie} · {c.primary.map((a) => T.abilities[a]).join(' ou ')}</small>
          </button>
        ))}
      </div>
      {cls && (
        <>
          <div className="grille-2" style={{ marginTop: 16, maxWidth: 640 }}>
            <label className="champ">
              <span>Niveau de départ</span>
              <select value={d.level} onChange={(e) => set({ level: Number(e.target.value) })}>
                {Array.from({ length: 20 }, (_, i) => <option key={i} value={i + 1}>Niveau {i + 1}</option>)}
              </select>
            </label>
            {d.level >= 3 && cls.subclasses.length > 0 && (
              <label className="champ">
                <span>Sous-classe</span>
                <select value={d.subclassId ?? ''} onChange={(e) => set({ subclassId: e.target.value || null })}>
                  <option value="">Choisir…</option>
                  {cls.subclasses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <div className="titre petit-titre" style={{ marginTop: 16 }}>
            Compétences ({d.skills.filter((s) => cls.skills.from.includes(s)).length}/{cls.skills.choose})
          </div>
          <div className="puces-choix">
            {cls.skills.from.map((s) => (
              <button key={s} className="puce" aria-pressed={d.skills.includes(s)} disabled={bgSkills.includes(s)} onClick={() => toggle('skills', s, cls.skills.choose)} data-testid={`competence-${s}`}>
                {T.skills[s] ?? s}{bgSkills.includes(s) ? ' (historique)' : ''}
              </button>
            ))}
          </div>
          {exp > 0 && (
            <>
              <div className="titre petit-titre" style={{ marginTop: 14 }}>Expertise ({d.expertise.length}/{exp})</div>
              <div className="puces-choix">
                {[...new Set([...d.skills, ...bgSkills])].map((s) => (
                  <button key={s} className="puce" aria-pressed={d.expertise.includes(s)} onClick={() => toggle('expertise', s, exp)}>{T.skills[s] ?? s}</button>
                ))}
              </div>
            </>
          )}
          {spells && (
            <>
              <div className="titre petit-titre" style={{ marginTop: 14 }}>Tours de magie ({d.cantrips.length}/{spells.cantrips})</div>
              <div className="puces-choix">
                {spells.cantripList.map((s) => (
                  <button key={s.id} className="puce" aria-pressed={d.cantrips.includes(s.id)} onClick={() => toggle('cantrips', s.id, spells.cantrips)}>{s.name}</button>
                ))}
              </div>
              <div className="titre petit-titre" style={{ marginTop: 14 }}>Sorts préparés ({d.prepared.length}/{spells.prepared})</div>
              <div className="puces-choix">
                {spells.spellList.map((s) => (
                  <button key={s.id} className="puce" aria-pressed={d.prepared.includes(s.id)} onClick={() => toggle('prepared', s.id, spells.prepared)}>
                    {s.name} <small>niv. {s.level}</small>
                  </button>
                ))}
              </div>
              <p className="doux" style={{ fontSize: 14 }}>Noms des sorts en anglais (SRD) en attendant la version française officielle. Le choix des sorts n’est pas obligatoire pour continuer.</p>
            </>
          )}
          <details className="details" style={{ marginTop: 14 }}>
            <summary>Aptitudes de niveau 1</summary>
            <ul className="traits">
              {cls.levels.find((l) => l.level === 1)?.features.map((f) => (
                <li key={f.id}><b>{f.name}.</b> <span className="doux">{f.desc.slice(0, 400)}</span></li>
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

function StepBackground({ ctx, d, set }: StepProps) {
  const list = ctx.srd!.core.backgrounds;
  const bg = list.find((b) => b.id === d.backgroundId);
  return (
    <section>
      <h1 className="creation-titre">Qu’as-tu vécu avant l’aventure ?</h1>
      <p className="doux italique">L’historique donne deux compétences, un don et +3 à répartir sur tes caractéristiques.</p>
      <div className="cartes-choix" style={{ marginTop: 16 }}>
        {list.map((b) => (
          <button key={b.id} className="carte-choix" aria-pressed={d.backgroundId === b.id} onClick={() => set({ backgroundId: b.id, bgPlus2: null, bgPlus1: null, equipBg: 0, skills: d.skills.filter((s) => !b.skills.includes(s)) })} data-testid={`historique-${b.id}`}>
            <b>{b.name}</b>
            <small>{b.skills.map((s) => T.skills[s] ?? s).join(', ')}</small>
          </button>
        ))}
      </div>
      {bg && (
        <>
          <div className="titre petit-titre" style={{ marginTop: 16 }}>Bonus de caractéristiques : {bg.abilities.map((a) => T.abilities[a]).join(', ')}</div>
          <div className="choix-ligne">
            <label className="case-a-cocher">
              <input type="radio" name="bg-mode" checked={d.bgMode === '2-1'} onChange={() => set({ bgMode: '2-1' })} />+2 et +1
            </label>
            <label className="case-a-cocher">
              <input type="radio" name="bg-mode" checked={d.bgMode === '1-1-1'} onChange={() => set({ bgMode: '1-1-1' })} />+1 à chacune des trois
            </label>
          </div>
          {d.bgMode === '2-1' && (
            <div className="choix-ligne">
              <label className="champ">
                <span>+2</span>
                <select value={d.bgPlus2 ?? ''} onChange={(e) => set({ bgPlus2: (e.target.value || null) as Ability | null })} aria-label="Caractéristique à +2">
                  <option value="">Choisir…</option>
                  {bg.abilities.map((a) => <option key={a} value={a}>{T.abilities[a]}</option>)}
                </select>
              </label>
              <label className="champ">
                <span>+1</span>
                <select value={d.bgPlus1 ?? ''} onChange={(e) => set({ bgPlus1: (e.target.value || null) as Ability | null })} aria-label="Caractéristique à +1">
                  <option value="">Choisir…</option>
                  {bg.abilities.filter((a) => a !== d.bgPlus2).map((a) => <option key={a} value={a}>{T.abilities[a]}</option>)}
                </select>
              </label>
            </div>
          )}
          {bg.feat && <p className="doux" style={{ marginTop: 10 }}>Don d’origine : <b>{ctx.srd!.core.feats.find((f) => f.id === bg.feat!.id)?.name ?? bg.feat.id}</b>{bg.feat.note ? ` (${bg.feat.note})` : ''}</p>}
          {bg.tools.length > 0 && <p className="doux">Outils : {bg.tools.join(', ')}</p>}
        </>
      )}
    </section>
  );
}

function StepAbilities({ ctx, d, set }: StepProps) {
  const core = ctx.srd!.core;
  const pool = availableScores(d);
  const bonus = backgroundBonus(d, core);
  const fin = finalAbilities(d, core);
  const spent = d.method === 'points' ? pointsSpent(d.base as Record<Ability, number>) : 0;
  const values = d.method === 'standard' ? [15, 14, 13, 12, 10, 8] : d.rolls.map(best3of4);
  function roll4d6() {
    const r = roll('4d6');
    if (!r) return;
    const dice = r.terms[0].results;
    animateRoll([r]);
    pushRoll(ctx.client, { label: `Création · jet de caractéristique ${d.rolls.length + 1}/6`, visibility: 'prive', parts: [{ label: '4d6 (3 meilleurs)', formula: '4d6kh3', result: { ...r, formula: '4d6kh3', total: best3of4(dice) } }] });
    set({ rolls: [...d.rolls, dice] });
  }
  return (
    <section>
      <h1 className="creation-titre">De quoi est-il fait ?</h1>
      <p className="doux italique">Six caractéristiques. Choisis comment les obtenir, puis place les valeurs.</p>
      <div className="methodes" role="radiogroup" aria-label="Méthode">
        {(
          [
            ['standard', 'Tableau standard', '15, 14, 13, 12, 10, 8'],
            ['points', 'Achat de points', `${POINT_BUDGET} points, de 8 à 15`],
            ['des', 'Jets 4d6', 'on garde les 3 meilleurs dés'],
          ] as const
        ).map(([m, l, h]) => (
          <button key={m} role="radio" aria-checked={d.method === m} className="methode" onClick={() => set(setMethod(d, m))} data-testid={`methode-${m}`}>
            <b>{l}</b>
            <small>{h}</small>
          </button>
        ))}
      </div>
      {d.method === 'des' && (
        <div className="choix-ligne" style={{ marginTop: 12 }}>
          <button className="btn btn-rouge" onClick={roll4d6} disabled={d.rolls.length >= 6} data-testid="lancer-4d6">
            Lancer 4d6 ({d.rolls.length}/6)
          </button>
          <span className="doux">
            {d.rolls.map((r, i) => (
              <span key={i} className="jet-4d6">
                {[...r].sort((a, b) => b - a).map((v, k) => (k < 3 ? <b key={k}>{v}</b> : <s key={k}>{v}</s>))} = {best3of4(r)}
              </span>
            ))}
          </span>
          {d.rolls.length > 0 && (
            <button className="btn-lien" onClick={() => set({ rolls: [], base: { str: null, dex: null, con: null, int: null, wis: null, cha: null } })}>Tout relancer</button>
          )}
        </div>
      )}
      <div className="carac-cartes">
        {ABILITIES.map((a) => (
          <div key={a} className="carac-carte cadre" data-testid={`carac-${a}`}>
            <div className="titre">{T.abilities[a]}</div>
            {d.method === 'points' ? (
              <div className="points-ligne">
                <button className="btn btn-petit" aria-label={`Baisser ${T.abilities[a]}`} disabled={(d.base[a] ?? 8) <= 8} onClick={() => set({ base: { ...d.base, [a]: (d.base[a] ?? 8) - 1 } })}>−</button>
                <b className="carac-valeur">{d.base[a]}</b>
                <button
                  className="btn btn-petit"
                  aria-label={`Monter ${T.abilities[a]}`}
                  disabled={(d.base[a] ?? 8) >= 15 || spent - POINT_COST[d.base[a] ?? 8] + POINT_COST[(d.base[a] ?? 8) + 1] > POINT_BUDGET}
                  onClick={() => set({ base: { ...d.base, [a]: (d.base[a] ?? 8) + 1 } })}
                >
                  +
                </button>
              </div>
            ) : (
              <select
                value={d.base[a] ?? ''}
                aria-label={`Valeur de ${T.abilities[a]}`}
                onChange={(e) => set({ base: { ...d.base, [a]: e.target.value === '' ? null : Number(e.target.value) } })}
              >
                <option value="">–</option>
                {[...new Set([...(d.base[a] != null ? [d.base[a]!] : []), ...pool])]
                  .sort((x, y) => y - x)
                  .map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            )}
            <div className="doux" style={{ fontSize: 15 }}>
              {bonus[a] ? `+${bonus[a]} historique · ` : ''}total <b>{fin[a]}</b> ({signed(abilityMod(fin[a]))})
            </div>
          </div>
        ))}
      </div>
      {d.method === 'points' && <p className="doux" data-testid="points-restants">Points restants : {POINT_BUDGET - spent}</p>}
      {d.method !== 'points' && values.length > 0 && (
        <p className="doux">Valeurs à placer : {pool.length ? pool.join(', ') : 'toutes placées'}</p>
      )}
      {ADVICE[d.classId] && <div className="bandeau" style={{ marginTop: 12 }}>{ADVICE[d.classId]}</div>}
    </section>
  );
}

function ChoiceText({ choice }: { choice: SrdEquipChoice }) {
  const items = choice.items.map((i) => `${i.qty > 1 ? `${i.qty} × ` : ''}${itemName(i.id)}`);
  if (choice.gold) items.push(`${choice.gold} po`);
  return <>{items.join(', ')}</>;
}

function StepEquipment({ ctx, d, set }: StepProps) {
  const core = ctx.srd!.core;
  const cls = core.classes.find((c) => c.id === d.classId);
  const bg = core.backgrounds.find((b) => b.id === d.backgroundId);
  return (
    <section>
      <h1 className="creation-titre">Qu’emportes-tu ?</h1>
      <p className="doux italique">Le matériel de départ de ta classe et de ton historique, ou de l’or pour acheter le tien.</p>
      {[
        { title: `Classe · ${cls?.name ?? ''}`, opt: cls?.equipment[0], val: d.equipClass, key: 'equipClass' as const },
        { title: `Historique · ${bg?.name ?? ''}`, opt: bg?.equipment[0], val: d.equipBg, key: 'equipBg' as const },
      ].map(
        (g) =>
          g.opt && (
            <div key={g.key} style={{ marginTop: 16 }}>
              <div className="titre petit-titre">{g.title}</div>
              {g.opt.choices.map((c, i) => (
                <label key={i} className="case-a-cocher equipement-choix">
                  <input type="radio" name={g.key} checked={g.val === i} onChange={() => set({ [g.key]: i } as Partial<CreationDraft>)} />
                  <span>
                    <b>{String.fromCharCode(65 + i)}.</b> <ChoiceText choice={c} />
                  </span>
                </label>
              ))}
            </div>
          ),
      )}
      <Sep />
      <p className="doux">L’armure la plus solide et le bouclier sont équipés d’office ; les armes apparaissent comme actions sur la fiche.</p>
    </section>
  );
}

function StepStory({ d, set }: Omit<StepProps, 'ctx'>) {
  const arc = d.arc;
  return (
    <section>
      <h1 className="creation-titre">Quelle est son histoire ?</h1>
      <p className="doux italique">Ce que la table sait de toi, et un arc : quatre étapes que le MJ fera avancer.</p>
      <label className="champ" style={{ marginTop: 16 }}>
        <span>Histoire</span>
        <textarea rows={4} value={d.story} maxLength={4000} onChange={(e) => set({ story: e.target.value })} placeholder="Ancienne pisteuse de la Guilde, chassée après l’incendie de Corne-Noire…" />
      </label>
      <div className="grille-2" style={{ marginTop: 12 }}>
        <label className="champ">
          <span>Lieu</span>
          <input type="text" value={d.place} maxLength={120} onChange={(e) => set({ place: e.target.value })} />
        </label>
        <label className="champ">
          <span>Relations</span>
          <input type="text" value={d.relations} maxLength={120} onChange={(e) => set({ relations: e.target.value })} />
        </label>
      </div>
      <Sep />
      <label className="champ">
        <span>Nom de l’arc</span>
        <input type="text" value={arc.name} maxLength={60} onChange={(e) => set({ arc: { ...arc, name: e.target.value } })} placeholder="La meute perdue" aria-label="Nom de l’arc" />
      </label>
      <ol className="arc-saisie">
        {arc.steps.map((s, i) => (
          <li key={i}>
            <input type="text" value={s} maxLength={80} placeholder={['Le départ', 'L’épreuve', 'Le choix', 'Le dénouement'][i]} aria-label={`Étape ${i + 1} de l’arc`} onChange={(e) => set({ arc: { ...arc, steps: arc.steps.map((x, j) => (j === i ? e.target.value : x)) } })} />
          </li>
        ))}
      </ol>
      <label className="champ">
        <span>Évolution possible au bout de l’arc</span>
        <input type="text" value={arc.evolution} maxLength={120} onChange={(e) => set({ arc: { ...arc, evolution: e.target.value } })} placeholder="Devenir cheffe de meute" />
      </label>
    </section>
  );
}
