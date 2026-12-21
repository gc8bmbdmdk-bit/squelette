import { useState } from 'react';
import { ABILITIES, applyLevelUp, levelUpOptions, randomDie, type Ability, type CharacterData } from '@squelette/shared';
import { Modal } from '../ui/kit';
import { T } from '../state/srd';
import type { Ctx } from './Plateau';

/** Passage au niveau suivant : PV (moyenne ou jet), sous-classe, amélioration de caractéristique, sorts, expertise. */
export function LevelUpModal({ ctx, sheet, onDone }: { ctx: Ctx; sheet: CharacterData; onDone: (next: CharacterData | null) => void }) {
  const srd = ctx.srd!;
  const o = levelUpOptions(sheet, srd.core)!;
  const [hp, setHp] = useState<'moyenne' | number>('moyenne');
  const [subclassId, setSubclassId] = useState<string | null>(null);
  const [asiMode, setAsiMode] = useState<'2' | '1-1'>('2');
  const [asiA, setAsiA] = useState<Ability | ''>('');
  const [asiB, setAsiB] = useState<Ability | ''>('');
  const [cantrips, setCantrips] = useState<string[]>([]);
  const [prepared, setPrepared] = useState<string[]>([]);
  const [expertise, setExpertise] = useState<string[]>([]);

  const cls = srd.core.classes.find((c) => c.id === sheet.classId);
  const maxLevel = o.spells ? o.spells.slotsAfter.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0) : 0;
  const spellPool = srd.spells.filter((s) => s.classes.includes(sheet.classId) && !sheet.cantrips.includes(s.id) && !sheet.prepared.includes(s.id));
  const cantripPool = spellPool.filter((s) => s.level === 0);
  const preparedPool = spellPool.filter((s) => s.level >= 1 && s.level <= maxLevel);
  const nCantrips = Math.max(0, o.spells?.cantrips ?? 0);
  const nPrepared = Math.max(0, o.spells?.prepared ?? 0);
  const expertisePool = sheet.skills.filter((s) => !sheet.expertise.includes(s));

  const asi: Partial<Record<Ability, number>> = {};
  if (o.asi) {
    if (asiMode === '2' && asiA) asi[asiA] = 2;
    if (asiMode === '1-1') {
      if (asiA) asi[asiA] = 1;
      if (asiB && asiB !== asiA) asi[asiB] = 1;
    }
  }
  const problems: string[] = [];
  if (o.subclassChoice && !subclassId) problems.push('Choisis une sous-classe.');
  if (o.asi && (asiMode === '2' ? !asiA : !asiA || !asiB || asiA === asiB)) problems.push('Répartis ton amélioration de caractéristique.');
  if (cantrips.length !== Math.min(nCantrips, cantripPool.length)) problems.push(`Choisis ${nCantrips} tour(s) de magie.`);
  if (prepared.length !== Math.min(nPrepared, preparedPool.length)) problems.push(`Choisis ${nPrepared} sort(s).`);
  if (expertise.length !== Math.min(o.expertise, expertisePool.length)) problems.push(`Choisis ${o.expertise} expertise(s).`);

  const conTxt = o.conMod >= 0 ? `+ ${o.conMod}` : `− ${-o.conMod}`;
  const toggle = (list: string[], set: (l: string[]) => void, id: string, max: number) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : list.length < max ? [...list, id] : list);

  return (
    <Modal title={`${sheet.name} passe au niveau ${o.newLevel}`} onClose={() => onDone(null)} wide>
      <div className="montee" data-testid="montee-niveau">
        <section>
          <div className="titre petit-titre">Points de vie</div>
          <div className="choix-ligne">
            <label className="case-a-cocher">
              <input type="radio" name="pv" checked={hp === 'moyenne'} onChange={() => setHp('moyenne')} />
              Moyenne : {o.hpAverage} {conTxt} (Constitution)
            </label>
            <label className="case-a-cocher">
              <input type="radio" name="pv" checked={hp !== 'moyenne'} onChange={() => setHp(randomDie(o.hitDie))} />
              Lancer 1d{o.hitDie}
              {hp !== 'moyenne' && <b> : {hp}</b>}
            </label>
          </div>
        </section>
        {o.features.length > 0 && (
          <section>
            <div className="titre petit-titre">Nouvelles aptitudes</div>
            <ul className="aptitudes">
              {o.features.map((f) => (
                <li key={f.name}>
                  <details>
                    <summary>{f.name}</summary>
                    <p className="doux">{f.desc}</p>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        )}
        {o.subclassChoice && (
          <section>
            <div className="titre petit-titre">Sous-classe de {cls?.name}</div>
            <div className="cartes-choix">
              {o.subclassChoice.map((s) => (
                <button key={s.id} className="carte-choix" aria-pressed={subclassId === s.id} onClick={() => setSubclassId(s.id)}>
                  <b>{s.name}</b>
                  <small>{s.summary}</small>
                </button>
              ))}
            </div>
          </section>
        )}
        {o.asi && (
          <section>
            <div className="titre petit-titre">Amélioration de caractéristique</div>
            <div className="choix-ligne">
              <label className="case-a-cocher">
                <input type="radio" name="asi" checked={asiMode === '2'} onChange={() => setAsiMode('2')} />+2 à une caractéristique
              </label>
              <label className="case-a-cocher">
                <input type="radio" name="asi" checked={asiMode === '1-1'} onChange={() => setAsiMode('1-1')} />+1 à deux caractéristiques
              </label>
            </div>
            <div className="choix-ligne">
              <select value={asiA} onChange={(e) => setAsiA(e.target.value as Ability)} aria-label="Première caractéristique">
                <option value="">Choisir…</option>
                {ABILITIES.map((a) => (
                  <option key={a} value={a} disabled={sheet.abilities[a] >= 20}>
                    {T.abilities[a]} ({sheet.abilities[a]})
                  </option>
                ))}
              </select>
              {asiMode === '1-1' && (
                <select value={asiB} onChange={(e) => setAsiB(e.target.value as Ability)} aria-label="Seconde caractéristique">
                  <option value="">Choisir…</option>
                  {ABILITIES.map((a) => (
                    <option key={a} value={a} disabled={sheet.abilities[a] >= 20 || a === asiA}>
                      {T.abilities[a]} ({sheet.abilities[a]})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <p className="doux" style={{ fontSize: 15 }}>Tu peux aussi prendre un don à la place : note-le dans la fiche, le MJ ajuste.</p>
          </section>
        )}
        {o.expertise > 0 && (
          <section>
            <div className="titre petit-titre">Expertise ({expertise.length}/{o.expertise})</div>
            <div className="puces-choix">
              {expertisePool.map((s) => (
                <button key={s} className="puce" aria-pressed={expertise.includes(s)} onClick={() => toggle(expertise, setExpertise, s, o.expertise)}>
                  {T.skills[s] ?? s}
                </button>
              ))}
            </div>
          </section>
        )}
        {nCantrips > 0 && (
          <section>
            <div className="titre petit-titre">Nouveaux tours de magie ({cantrips.length}/{nCantrips})</div>
            <div className="puces-choix">
              {cantripPool.map((s) => (
                <button key={s.id} className="puce" aria-pressed={cantrips.includes(s.id)} onClick={() => toggle(cantrips, setCantrips, s.id, nCantrips)}>
                  {s.name}
                </button>
              ))}
            </div>
          </section>
        )}
        {nPrepared > 0 && (
          <section>
            <div className="titre petit-titre">Nouveaux sorts ({prepared.length}/{nPrepared})</div>
            <div className="puces-choix">
              {preparedPool.map((s) => (
                <button key={s.id} className="puce" aria-pressed={prepared.includes(s.id)} onClick={() => toggle(prepared, setPrepared, s.id, nPrepared)}>
                  {s.name} <small>niv. {s.level}</small>
                </button>
              ))}
            </div>
          </section>
        )}
        {o.spells && o.spells.slotsAfter.some((n, i) => n !== o.spells!.slotsBefore[i]) && (
          <p className="doux">
            Emplacements de sorts :{' '}
            {o.spells.slotsAfter
              .map((n, i) => (n ? `niv. ${i + 1} × ${n}` : ''))
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </div>
      <div className="modal-pied">
        {problems.length > 0 && <span className="rouge-doux italique">{problems[0]}</span>}
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={() => onDone(null)}>Annuler</button>
        <button
          className="btn btn-rouge"
          disabled={problems.length > 0}
          onClick={() => onDone(applyLevelUp(sheet, srd.core, { hp, subclassId, asi, cantrips, prepared, expertise }))}
        >
          Passer au niveau {o.newLevel}
        </button>
      </div>
    </Modal>
  );
}
