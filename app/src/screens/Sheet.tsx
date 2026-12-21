import { useMemo, useState } from 'react';
import {
  ABILITIES,
  DOC_MJ,
  DOC_PUBLIC,
  applyDamage,
  applyHeal,
  critFormula,
  d20Formula,
  derive,
  effectiveStats,
  levelUpOptions,
  monsterDerived,
  randomId,
  signed,
  type Ability,
  type Arc,
  type Attack,
  type CharacterData,
  type Derived,
} from '@squelette/shared';
import { readSheet, revealedMap, secretsMap, tokenConditions, writeSheet, type TokenCondition } from '../state/game';
import { damageName, meters, T } from '../state/srd';
import type { TokenView } from '../state/model';
import { Sep } from '../ui/kit';
import type { Ctx } from './Plateau';
import { LevelUpModal } from './LevelUp';

export type SheetTab = 'combat' | 'sorts' | 'histoire' | 'arcs' | 'notes';

/** Jet d'attaque puis de dégâts (critique : dés doublés). */
export function rollAttack(ctx: Ctx, who: string, a: Attack) {
  const parts: { label: string; formula: string }[] = [];
  if (a.bonus != null) parts.push({ label: 'Attaque', formula: d20Formula(a.bonus) });
  if (a.damage) parts.push({ label: `Dégâts ${damageName(a.damageType)}`.trim(), formula: a.damage });
  const save = a.save ? ` · sauvegarde de ${T.abilities[a.save.ability]} DD ${a.save.dc}` : '';
  ctx.roll({ label: `${who} · ${a.name}${save}`, parts, critDamage: (f) => critFormula(f) });
}

export function useDerived(ctx: Ctx, sheet: CharacterData | null): Derived | null {
  return useMemo(() => {
    if (!sheet || !ctx.srd) return null;
    if (sheet.kind === 'creature') return monsterDerived(sheet, ctx.srd.monsters.find((m) => m.id === sheet.monsterId), ctx.srd.core);
    return derive(sheet, ctx.srd.core, ctx.srd.spells);
  }, [sheet, ctx.srd]);
}

export function Sheet({ ctx, sheetRef, token, ver }: { ctx: Ctx; sheetRef: { id: string; doc: string }; token: TokenView | null; ver: number }) {
  const sheet = useMemo(() => readSheet(ctx.client, sheetRef.doc, sheetRef.id), [ctx.client, sheetRef.doc, sheetRef.id, ver]);
  const d = useDerived(ctx, sheet);
  const [tab, setTab] = useState<SheetTab>('combat');
  const [amount, setAmount] = useState('');
  const [levelUp, setLevelUp] = useState(false);
  const owner = sheetRef.doc.startsWith('joueur:') ? sheetRef.doc.slice(7) : null;
  const canEdit = ctx.isMj || owner === ctx.meId;
  if (!sheet) return <p className="doux italique">Fiche introuvable (elle a peut-être été supprimée).</p>;
  if (!d || !ctx.srd) return <p className="doux italique">Chargement des règles…</p>;
  const formId = token && sheet.formStats[token.formId] ? token.formId : null;
  const eff = effectiveStats(sheet, d, formId);
  const save = (next: CharacterData) => writeSheet(ctx.client, sheetRef.doc, next, formId);
  const set = (patch: Partial<CharacterData>) => save({ ...sheet, ...patch });
  const cls = ctx.srd.core.classes.find((c) => c.id === sheet.classId);
  const species = ctx.srd.core.species.find((s) => s.id === sheet.speciesId);
  const who = sheet.name;

  function changeHp(kind: 'degats' | 'soin' | 'temp') {
    const n = Math.max(0, Math.floor(Number(amount)));
    if (!n || !sheet) return;
    if (formId) {
      const f = sheet.formStats[formId];
      const hp = kind === 'degats' ? Math.max(0, f.hp - n) : kind === 'soin' ? Math.min(f.hpMax, f.hp + n) : f.hp;
      save({ ...sheet, formStats: { ...sheet.formStats, [formId]: { ...f, hp } } });
    } else if (kind === 'degats') {
      const r = applyDamage(sheet.hp, sheet.hpTemp, n);
      set({ hp: r.hp, hpTemp: r.temp });
    } else if (kind === 'soin') set({ hp: applyHeal(sheet.hp, sheet.hpMax, n) });
    else set({ hpTemp: Math.max(sheet.hpTemp, n) });
    setAmount('');
  }

  const subtitle =
    sheet.kind === 'pj'
      ? `${cls?.name ?? 'Sans classe'} niv. ${sheet.level}${species ? ` · ${species.name}` : ''}`
      : `${sheet.cr ? `FP ${sheet.cr}` : 'Créature'}${sheet.monsterId ? '' : ' · fiche libre'}`;
  const tabs: [SheetTab, string][] = [
    ['combat', sheet.kind === 'pj' ? 'Actions' : 'Combat'],
    ...(d.spell ? ([['sorts', 'Sorts']] as [SheetTab, string][]) : []),
    ['histoire', 'Histoire'],
    ['arcs', 'Arcs'],
    ...(ctx.isMj ? ([['notes', 'Notes MJ']] as [SheetTab, string][]) : []),
  ];
  const pct = Math.max(0, Math.min(100, (eff.hp / Math.max(1, eff.hpMax)) * 100));

  return (
    <div className="fiche-perso" data-testid="fiche-perso">
      <div className="fiche-entete">
        {canEdit ? (
          <input className="nom-editable" type="text" value={sheet.name} maxLength={50} aria-label="Nom" onChange={(e) => set({ name: e.target.value })} />
        ) : (
          <h2 style={{ fontSize: 28 }}>{sheet.name}</h2>
        )}
        <div className="doux">{subtitle}{eff.form ? ` · forme ${token?.forms.find((f) => f.id === eff.form)?.name}` : ''}</div>
      </div>
      <div className="stats-bloc">
        <div style={{ flex: 1.4 }}>
          <span>PV</span>
          <b data-testid="pv">
            {eff.hp}
            <small>/{eff.hpMax}</small>
            {!formId && sheet.hpTemp > 0 && <small> +{sheet.hpTemp}</small>}
          </b>
          <i className="barre-pv"><i style={{ width: `${pct}%` }} /></i>
        </div>
        <div>
          <span>CA</span>
          <b data-testid="ca">{eff.ac}</b>
        </div>
        <div>
          <span>Vit.</span>
          <b>{String(Math.round(d.speed * 10) / 10).replace('.', ',')}<small> m</small></b>
        </div>
        <div>
          <span>Init.</span>
          <b>{signed(d.initiative)}</b>
        </div>
      </div>
      {canEdit && (
        <div className="pv-rapide">
          <input type="number" min={0} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Nombre de points de vie" placeholder="0" onKeyDown={(e) => e.key === 'Enter' && changeHp('degats')} />
          <button className="btn btn-petit btn-rouge" onClick={() => changeHp('degats')}>Dégâts</button>
          <button className="btn btn-petit" onClick={() => changeHp('soin')}>Soin</button>
          {!formId && <button className="btn btn-petit" onClick={() => changeHp('temp')} title="Points de vie temporaires">PV temp.</button>}
        </div>
      )}
      {token && <ConditionsLine ctx={ctx} token={token} />}

      <div className="onglets" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'combat' && (
        <>
          <ul className="actions-liste">
            {eff.attacks.map((a) => (
              <li key={a.id}>
                <button className="action" onClick={() => rollAttack(ctx, who, a)} disabled={!canEdit} aria-label={`${a.verb} : ${a.name}`}>
                  <span>
                    <b>{a.name}</b>
                    <small>
                      {a.bonus != null ? `${signed(a.bonus)} au toucher · ` : a.save ? `DD ${a.save.dc} ${T.abilitiesShort[a.save.ability]} · ` : ''}
                      {a.damage} {damageName(a.damageType)}
                      {a.range ? ` · ${a.range}` : ''}
                      {a.note ? ` · ${a.note}` : ''}
                    </small>
                  </span>
                  <em>{a.verb}</em>
                </button>
              </li>
            ))}
            {!eff.attacks.length && <li className="doux italique">Aucune attaque. Les armes de l’équipement apparaissent ici.</li>}
          </ul>
          {sheet.uses.length > 0 && (
            <div className="usages">
              {sheet.uses.map((u, i) => (
                <label key={u.name} className="case-a-cocher">
                  <span style={{ flex: 1 }}>{u.name}</span>
                  {Array.from({ length: u.max }, (_, k) => (
                    <input
                      key={k}
                      type="checkbox"
                      checked={k < u.used}
                      disabled={!canEdit}
                      aria-label={`${u.name} : utilisation ${k + 1}`}
                      onChange={(e) => set({ uses: sheet.uses.map((x, j) => (j === i ? { ...x, used: e.target.checked ? k + 1 : k } : x)) })}
                    />
                  ))}
                </label>
              ))}
            </div>
          )}
          <Sep />
          <div className="carac-grille">
            {ABILITIES.map((a) => (
              <button key={a} className="carac" onClick={() => ctx.roll({ label: `${who} · test de ${T.abilities[a]}`, parts: [{ label: T.abilities[a], formula: d20Formula(d.mods[a]) }] })} disabled={!canEdit} title={`Test de ${T.abilities[a]}`}>
                <span>{T.abilitiesShort[a]}</span>
                <b>{signed(d.mods[a])}</b>
                <small>{sheet.abilities[a]}</small>
              </button>
            ))}
          </div>
          <div className="titre petit-titre">Jets de sauvegarde</div>
          <div className="jets-ligne">
            {ABILITIES.map((a) => (
              <button key={a} className={`jet ${d.saves[a].proficient ? 'maitrise' : ''}`} disabled={!canEdit} onClick={() => ctx.roll({ label: `${who} · sauvegarde de ${T.abilities[a]}`, parts: [{ label: 'Sauvegarde', formula: d20Formula(d.saves[a].bonus) }] })}>
                {T.abilitiesShort[a]} {signed(d.saves[a].bonus)}
              </button>
            ))}
          </div>
          <div className="titre petit-titre">Compétences</div>
          <div className="competences">
            {d.skills.map((s) => (
              <button key={s.id} className={`jet ${s.proficient ? 'maitrise' : ''}`} disabled={!canEdit} onClick={() => ctx.roll({ label: `${who} · ${s.name}`, parts: [{ label: s.name, formula: d20Formula(s.bonus) }] })}>
                <span>{s.name}{s.expertise ? ' ✦' : ''}</span>
                <b>{signed(s.bonus)}</b>
              </button>
            ))}
          </div>
          <p className="doux" style={{ fontSize: 15, marginTop: 8 }}>Perception passive {d.passivePerception} · maîtrise {signed(d.prof)}</p>
          {sheet.kind === 'creature' && ctx.isMj && <CreatureEditor sheet={sheet} set={set} />}
          {token && token.forms.length > 1 && canEdit && <FormStatsEditor ctx={ctx} sheet={sheet} token={token} save={save} base={{ hpMax: sheet.hpMax, ac: d.ac, attacks: d.attacks }} />}
          {sheet.kind === 'pj' && canEdit && levelUpOptions(sheet, ctx.srd.core) && (
            <button className="btn" style={{ marginTop: 14 }} onClick={() => setLevelUp(true)}>
              Monter au niveau {sheet.level + 1}
            </button>
          )}
        </>
      )}

      {tab === 'sorts' && d.spell && <SpellsTab ctx={ctx} sheet={sheet} d={d} canEdit={canEdit} set={set} />}
      {tab === 'histoire' && <StoryTab ctx={ctx} sheet={sheet} sheetRef={sheetRef} canEdit={canEdit} set={set} ver={ver} />}
      {tab === 'arcs' && <ArcsTab arcs={sheet.arcs} canEdit={ctx.isMj} onChange={(arcs) => set({ arcs })} />}
      {tab === 'notes' && ctx.isMj && <MjNotes ctx={ctx} sheetId={sheet.id} ver={ver} />}
      {levelUp && <LevelUpModal ctx={ctx} sheet={sheet} onDone={(next) => { if (next) save(next); setLevelUp(false); }} />}
    </div>
  );
}

/* ---------- États sur le jeton ---------- */

export function ConditionsLine({ ctx, token }: { ctx: Ctx; token: TokenView }) {
  const list = tokenConditions(token);
  const [adding, setAdding] = useState(false);
  const [key, setKey] = useState('poisoned');
  const [free, setFree] = useState('');
  const [rounds, setRounds] = useState('');
  const [conc, setConc] = useState(false);
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ);
  const canEdit = ctx.isMj || token.owners.includes(ctx.meId);
  const update = (next: TokenCondition[]) => {
    import('../state/game').then((g) => g.setConditions(pub, mj, token.id, next));
  };
  const sheetFem = token.sheetId ? (ctx.client.doc(DOC_PUBLIC)?.getMap('sheetsPub').get(token.sheetId) as { feminine?: boolean } | undefined)?.feminine : false;
  function add() {
    const label = key === 'libre' ? free.trim() : (sheetFem ? T.conditionsFeminine[key] : undefined) ?? T.conditions[key];
    if (!label) return;
    const r = rounds ? Math.max(1, Math.floor(Number(rounds))) : null;
    update([...list, { id: randomId(8), key, label, rounds: r, concentration: conc }]);
    setAdding(false);
    setFree('');
    setRounds('');
    setConc(false);
  }
  return (
    <div className="etats" data-testid="etats">
      {list.map((c) => (
        <span key={c.id} className="etat-pastille">
          {c.label}
          {c.rounds != null ? ` · ${c.rounds} ${c.rounds > 1 ? 'tours' : 'tour'}` : ''}
          {c.concentration ? ' · concentration' : ''}
          {canEdit && (
            <button aria-label={`Retirer ${c.label}`} onClick={() => update(list.filter((x) => x.id !== c.id))}>
              ×
            </button>
          )}
        </span>
      ))}
      {canEdit && !adding && (
        <button className="btn-lien" onClick={() => setAdding(true)}>
          + État
        </button>
      )}
      {adding && (
        <div className="etat-ajout">
          <select value={key} onChange={(e) => setKey(e.target.value)} aria-label="État">
            {Object.entries(T.conditions).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
            <option value="libre">Autre effet…</option>
          </select>
          {key === 'libre' && <input type="text" value={free} placeholder="Béni, Marqué…" maxLength={30} onChange={(e) => setFree(e.target.value)} aria-label="Nom de l’effet" />}
          <input type="number" min={1} max={100} value={rounds} placeholder="tours" onChange={(e) => setRounds(e.target.value)} aria-label="Durée en tours" style={{ width: 70 }} />
          <label className="case-a-cocher" style={{ fontSize: 15 }}>
            <input type="checkbox" checked={conc} onChange={(e) => setConc(e.target.checked)} />
            Concentration
          </label>
          <button className="btn btn-petit btn-rouge" onClick={add}>Ajouter</button>
          <button className="btn btn-petit" onClick={() => setAdding(false)}>Annuler</button>
        </div>
      )}
    </div>
  );
}

/* ---------- Créature : statistiques modifiables ---------- */

function CreatureEditor({ sheet, set }: { sheet: CharacterData; set: (p: Partial<CharacterData>) => void }) {
  return (
    <details className="details">
      <summary>Modifier les statistiques</summary>
      <div className="grille-3" style={{ marginTop: 10 }}>
        <label className="champ">
          <span>PV max</span>
          <input type="number" min={1} value={sheet.hpMax} onChange={(e) => set({ hpMax: Math.max(1, Number(e.target.value) || 1) })} />
        </label>
        <label className="champ">
          <span>CA</span>
          <input type="number" min={0} value={sheet.acOverride ?? 10} onChange={(e) => set({ acOverride: Number(e.target.value) || 0 })} />
        </label>
        <label className="champ">
          <span>Vitesse (m)</span>
          <input type="number" min={0} step={1.5} value={sheet.speedOverride ?? 9} onChange={(e) => set({ speedOverride: Number(e.target.value) || 0 })} />
        </label>
      </div>
      <label className="case-a-cocher" style={{ marginTop: 8 }}>
        <input type="checkbox" checked={sheet.feminine} onChange={(e) => set({ feminine: e.target.checked })} />
        Accorder au féminin (« semble blessée »)
      </label>
    </details>
  );
}

/* ---------- Fiche par forme ---------- */

function FormStatsEditor({ ctx, sheet, token, save, base }: { ctx: Ctx; sheet: CharacterData; token: TokenView; save: (c: CharacterData) => void; base: { hpMax: number; ac: number; attacks: Attack[] } }) {
  const [monster, setMonster] = useState('');
  return (
    <details className="details" open>
      <summary>Fiche selon la forme</summary>
      {token.forms
        .filter((f) => f.id !== token.forms[0].id)
        .map((f) => {
          const st = sheet.formStats[f.id];
          const setSt = (patch: Partial<NonNullable<typeof st>> | null) => {
            const next = { ...sheet.formStats };
            if (patch === null) delete next[f.id];
            else next[f.id] = { ...(st ?? { hpMax: base.hpMax, hp: base.hpMax, ac: base.ac, attacks: base.attacks }), ...patch };
            save({ ...sheet, formStats: next });
          };
          return (
            <div key={f.id} className="forme-fiche">
              <label className="case-a-cocher">
                <input type="checkbox" checked={!!st} onChange={(e) => setSt(e.target.checked ? {} : null)} aria-label={`Changer aussi la fiche pour la forme ${f.name}`} />
                <span>
                  <b>{f.name}</b> : changer aussi la fiche
                </span>
              </label>
              {st && (
                <div className="grille-3" style={{ marginTop: 8 }}>
                  <label className="champ">
                    <span>PV max</span>
                    <input type="number" min={1} value={st.hpMax} aria-label={`PV max de la forme ${f.name}`} onChange={(e) => setSt({ hpMax: Math.max(1, Number(e.target.value) || 1), hp: Math.max(1, Number(e.target.value) || 1) })} />
                  </label>
                  <label className="champ">
                    <span>CA</span>
                    <input type="number" min={0} value={st.ac} aria-label={`CA de la forme ${f.name}`} onChange={(e) => setSt({ ac: Number(e.target.value) || 0 })} />
                  </label>
                  <label className="champ">
                    <span>Attaques d’une créature</span>
                    <input
                      list="liste-creatures"
                      value={monster}
                      placeholder="Ours brun…"
                      aria-label={`Attaques de la forme ${f.name}`}
                      onChange={(e) => {
                        setMonster(e.target.value);
                        const m = ctx.srd?.monsters.find((x) => x.name === e.target.value);
                        if (m) {
                          import('@squelette/shared').then((s) => {
                            const c = s.characterFromMonster('tmp', m);
                            setSt({ attacks: c.attacks, ac: m.ac, hpMax: m.hp, hp: m.hp });
                          });
                        }
                      }}
                    />
                  </label>
                  <datalist id="liste-creatures">
                    {ctx.srd?.monsters.map((m) => <option key={m.id} value={m.name} />)}
                  </datalist>
                  <p className="doux" style={{ gridColumn: '1 / -1', fontSize: 15 }}>
                    Attaques : {st.attacks.map((a) => a.name).join(', ') || 'aucune'}
                  </p>
                </div>
              )}
            </div>
          );
        })}
    </details>
  );
}

/* ---------- Sorts ---------- */

function SpellsTab({ ctx, sheet, d, canEdit, set }: { ctx: Ctx; sheet: CharacterData; d: Derived; canEdit: boolean; set: (p: Partial<CharacterData>) => void }) {
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const sp = d.spell!;
  const spells = ctx.srd!.spells;
  const known = [...sheet.cantrips, ...sheet.prepared].map((id) => spells.find((s) => s.id === id)).filter((s) => !!s);
  const maxLevel = sp.slots.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  const choices = spells.filter((s) => s.classes.includes(sheet.classId) && s.level <= maxLevel && !sheet.cantrips.includes(s.id) && !sheet.prepared.includes(s.id));
  return (
    <div>
      <p className="doux">
        Caractéristique : {T.abilities[sp.ability]} · DD des sorts <b data-testid="dd-sorts">{sp.dc}</b> · attaque {signed(sp.attack)}
      </p>
      <div className="emplacements">
        {sp.slots.map((n, lvl) =>
          n ? (
            <div key={lvl} className="case-a-cocher">
              <span>Niveau {lvl + 1}</span>
              {Array.from({ length: n }, (_, k) => (
                <input
                  key={k}
                  type="checkbox"
                  aria-label={`Emplacement de niveau ${lvl + 1}, ${k + 1}`}
                  checked={k < (sheet.slotsUsed[lvl] ?? 0)}
                  disabled={!canEdit}
                  onChange={(e) => set({ slotsUsed: sheet.slotsUsed.map((u, j) => (j === lvl ? (e.target.checked ? k + 1 : k) : u)) })}
                />
              ))}
            </div>
          ) : null,
        )}
      </div>
      <ul className="sorts">
        {known.map((s) => (
          <li key={s.id}>
            <button className="sort-nom" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>
              <b>{s.name}</b>
              <small>{s.level === 0 ? 'tour de magie' : `niveau ${s.level}`} · {T.schools[s.school] ?? s.school}{s.concentration ? ' · concentration' : ''}</small>
            </button>
            {(s.attack || s.save || s.damage || s.heal) && canEdit && (
              <button
                className="btn btn-petit"
                onClick={() => {
                  const dmg = s.level === 0 ? null : s.damage?.byLevel ? Object.values(s.damage.byLevel)[0] : s.heal ? Object.values(s.heal)[0] : null;
                  const cantrip = d.attacks.find((a) => a.id === `sort:${s.id}`);
                  if (cantrip) return rollAttack(ctx, sheet.name, cantrip);
                  const parts = [];
                  if (s.attack) parts.push({ label: 'Attaque de sort', formula: d20Formula(sp.attack) });
                  if (dmg) parts.push({ label: s.heal ? 'Soins' : `Dégâts ${damageName(s.damage?.type ?? '')}`, formula: dmg.replace(/\s/g, '').replace('MOD', String(d.mods[sp.ability])) });
                  ctx.roll({ label: `${sheet.name} · ${s.name}${s.save ? ` · sauvegarde de ${T.abilities[s.save]} DD ${sp.dc}` : ''}`, parts });
                }}
              >
                Lancer
              </button>
            )}
            {canEdit && (
              <button className="btn btn-petit" aria-label={`Retirer ${s.name}`} onClick={() => set({ cantrips: sheet.cantrips.filter((x) => x !== s.id), prepared: sheet.prepared.filter((x) => x !== s.id) })}>
                ×
              </button>
            )}
            {open === s.id && (
              <div className="sort-texte">
                <p className="doux">{s.time} · {s.range} · {s.components} · {s.duration}</p>
                <p>{s.desc}</p>
                {s.higher && <p className="doux">{s.higher}</p>}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="doux" style={{ fontSize: 15 }}>
        Tours de magie {sheet.cantrips.length}/{sp.cantrips} · sorts préparés {sheet.prepared.length}/{sp.prepared}
      </p>
      {canEdit &&
        (adding ? (
          <select
            autoFocus
            aria-label="Ajouter un sort"
            onChange={(e) => {
              const s = spells.find((x) => x.id === e.target.value);
              if (s) set(s.level === 0 ? { cantrips: [...sheet.cantrips, s.id] } : { prepared: [...sheet.prepared, s.id] });
              setAdding(false);
            }}
            defaultValue=""
          >
            <option value="" disabled>Choisir un sort…</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.level === 0 ? 'Tour' : `Niv. ${s.level}`} · {s.name}
              </option>
            ))}
          </select>
        ) : (
          <button className="btn btn-petit" onClick={() => setAdding(true)}>Ajouter un sort</button>
        ))}
      <p className="doux" style={{ fontSize: 14, marginTop: 10 }}>Textes des sorts en anglais (SRD 5.2.1) en attendant la version française officielle.</p>
    </div>
  );
}

/* ---------- Histoire et révélation ---------- */

function StoryTab({ ctx, sheet, sheetRef, canEdit, set, ver }: { ctx: Ctx; sheet: CharacterData; sheetRef: { id: string; doc: string }; canEdit: boolean; set: (p: Partial<CharacterData>) => void; ver: number }) {
  const mj = ctx.client.doc(DOC_MJ);
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const secret = useMemo(() => (mj ? secretsMap(mj).get(sheet.id) : undefined), [mj, sheet.id, ver]);
  const revealed = useMemo(() => revealedMap(pub).get(sheet.id), [pub, sheet.id, ver]);
  const setSecret = (patch: Partial<{ secret: string; notesMj: string }>) => mj && secretsMap(mj).set(sheet.id, { secret: '', notesMj: '', ...secret, ...patch });
  const isCreature = sheetRef.doc === DOC_MJ;
  const reveal = (part: 'story' | 'arcs' | 'combat', on: boolean) => {
    const cur = { ...(revealedMap(pub).get(sheet.id) ?? {}) };
    if (!on) delete cur[part];
    else if (part === 'story') cur.story = sheet.story;
    else if (part === 'arcs') cur.arcs = sheet.arcs;
    else cur.combat = { ac: sheet.acOverride ?? 10, speed: sheet.speedOverride ?? 9 };
    cur.name = sheet.name;
    revealedMap(pub).set(sheet.id, cur);
  };
  const u = sheet.universe;
  return (
    <div className="histoire">
      <label className="champ">
        <span>{isCreature ? 'Histoire (cachée aux joueurs tant qu’elle n’est pas révélée)' : 'Ce que les joueurs savent'}</span>
        <textarea rows={5} value={sheet.story} readOnly={!canEdit} onChange={(e) => set({ story: e.target.value })} aria-label="Histoire" />
      </label>
      <div className="grille-2" style={{ marginTop: 10 }}>
        {(['origin', 'faction', 'place', 'relations'] as const).map((k) => (
          <label key={k} className="champ">
            <span>{{ origin: 'Origine', faction: 'Faction', place: 'Lieu', relations: 'Relations' }[k]}</span>
            <input type="text" value={u[k]} readOnly={!canEdit} maxLength={120} onChange={(e) => set({ universe: { ...u, [k]: e.target.value } })} />
          </label>
        ))}
      </div>
      {ctx.isMj && (
        <>
          <Sep />
          <label className="champ">
            <span>Secret, visible par le MJ seul</span>
            <textarea rows={3} value={secret?.secret ?? ''} onChange={(e) => setSecret({ secret: e.target.value })} aria-label="Secret" />
          </label>
          {isCreature && (
            <div className="reveler" data-testid="reveler">
              <div className="titre petit-titre">Révéler aux joueurs</div>
              {(
                [
                  ['story', 'L’histoire'],
                  ['arcs', 'Les arcs'],
                  ['combat', 'CA et vitesse'],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="case-a-cocher">
                  <input type="checkbox" checked={!!revealed?.[k]} onChange={(e) => reveal(k, e.target.checked)} />
                  {label}
                </label>
              ))}
              {revealed?.story != null && revealed.story !== sheet.story && (
                <button className="btn btn-petit" onClick={() => reveal('story', true)}>Mettre à jour le texte révélé</button>
              )}
            </div>
          )}
        </>
      )}
      {!isCreature && (
        <label className="champ" style={{ marginTop: 10 }}>
          <span>Notes du joueur</span>
          <textarea rows={3} value={sheet.notes} readOnly={!canEdit} onChange={(e) => set({ notes: e.target.value })} />
        </label>
      )}
    </div>
  );
}

function MjNotes({ ctx, sheetId, ver }: { ctx: Ctx; sheetId: string; ver: number }) {
  const mj = ctx.client.doc(DOC_MJ)!;
  const cur = useMemo(() => secretsMap(mj).get(sheetId), [mj, sheetId, ver]);
  return (
    <label className="champ">
      <span>Notes MJ (jamais visibles des joueurs)</span>
      <textarea rows={8} value={cur?.notesMj ?? ''} onChange={(e) => secretsMap(mj).set(sheetId, { secret: '', ...cur, notesMj: e.target.value })} />
    </label>
  );
}

/* ---------- Arcs ---------- */

export function ArcsTab({ arcs, canEdit, onChange }: { arcs: Arc[]; canEdit: boolean; onChange: (a: Arc[]) => void }) {
  const upd = (i: number, patch: Partial<Arc>) => onChange(arcs.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  return (
    <div className="arcs" data-testid="arcs">
      {arcs.map((a, i) => (
        <div key={a.id} className="arc">
          {canEdit ? <input type="text" className="arc-nom" value={a.name} onChange={(e) => upd(i, { name: e.target.value })} aria-label="Nom de l’arc" /> : <div className="titre">{a.name}</div>}
          <ol className="arc-etapes">
            {a.steps.map((s, k) => (
              <li key={k} className={k < a.current ? 'faite' : k === a.current ? 'en-cours' : ''}>
                {canEdit ? <input type="text" value={s.name} onChange={(e) => upd(i, { steps: a.steps.map((x, j) => (j === k ? { name: e.target.value } : x)) })} aria-label={`Étape ${k + 1}`} /> : s.name}
              </li>
            ))}
          </ol>
          <div className="doux" data-testid="arc-etape">
            Étape {Math.min(a.current + 1, a.steps.length)} sur {a.steps.length}
          </div>
          {canEdit && (
            <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
              <button className="btn btn-petit" disabled={a.current <= 0} onClick={() => upd(i, { current: a.current - 1 })}>Reculer</button>
              <button className="btn btn-petit btn-rouge" disabled={a.current >= a.steps.length - 1} onClick={() => upd(i, { current: a.current + 1 })}>Avancer l’arc</button>
              <button className="btn btn-petit" onClick={() => upd(i, { steps: [...a.steps, { name: `Étape ${a.steps.length + 1}` }] })}>+ étape</button>
              <button className="btn btn-petit" onClick={() => onChange(arcs.filter((_, j) => j !== i))}>Supprimer</button>
            </div>
          )}
          {(a.evolution || canEdit) && (
            <label className="champ" style={{ marginTop: 8 }}>
              <span>Évolution possible{a.evolutionReached ? ' · atteinte' : ' · prévue'}</span>
              {canEdit ? <input type="text" value={a.evolution} onChange={(e) => upd(i, { evolution: e.target.value })} /> : <span>{a.evolution}</span>}
            </label>
          )}
          {canEdit && (
            <label className="case-a-cocher">
              <input type="checkbox" checked={a.evolutionReached} onChange={(e) => upd(i, { evolutionReached: e.target.checked })} />
              Grosse évolution atteinte
            </label>
          )}
        </div>
      ))}
      {!arcs.length && <p className="doux italique">Aucun arc pour l’instant.</p>}
      {canEdit && (
        <button className="btn btn-petit" onClick={() => onChange([...arcs, { id: randomId(6), name: 'Nouvel arc', steps: [{ name: 'Début' }, { name: 'Épreuve' }, { name: 'Choix' }, { name: 'Dénouement' }], current: 0, evolution: '', evolutionReached: false }])}>
          Ajouter un arc
        </button>
      )}
    </div>
  );
}

/** Vue d'une créature qu'on ne contrôle pas : nom, état, distance, ce qui a été révélé. */
export function OtherView({ ctx, token, health, revealed, distance }: { ctx: Ctx; token: TokenView; health: string | null; revealed: ReturnType<typeof revealedMap>['get'] extends (k: string) => infer R ? R : never; distance: string | null }) {
  void ctx;
  return (
    <div className="fiche-autre" data-testid="fiche-autre">
      {health && <div className={token.kind === 'ennemi' ? 'rouge-clair' : 'doux'} data-testid="etat-sante">{health}</div>}
      {distance && <div className="doux" data-testid="distance">{distance}</div>}
      <ConditionsLine ctx={ctx} token={token} />
      {revealed?.combat && <p>CA {revealed.combat.ac} · vitesse {meters(revealed.combat.speed)}</p>}
      {revealed?.story && (
        <>
          <div className="titre petit-titre">Ce que vous savez</div>
          <p data-testid="histoire-revelee" style={{ whiteSpace: 'pre-wrap' }}>{revealed.story}</p>
        </>
      )}
      {revealed?.arcs && <ArcsTab arcs={revealed.arcs} canEdit={false} onChange={() => {}} />}
    </div>
  );
}
