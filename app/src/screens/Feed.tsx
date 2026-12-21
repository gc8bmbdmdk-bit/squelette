import { useEffect, useMemo, useRef, useState } from 'react';
import { DOC_MJ, DOC_PUBLIC, parseFormula, type Participant } from '@squelette/shared';
import { chatArray, pushChat, rollsArray, type ChatMessage, type RollRecord, type RollVisibility } from '../state/game';
import { partText } from '../state/rolling';
import type { Ctx } from './Plateau';

type Entry = { kind: 'roll'; at: number; r: RollRecord } | { kind: 'chat'; at: number; m: ChatMessage };

const QUICK = ['1d4', '1d6', '1d8', '1d10', '1d12', '1d20', '1d100'];

/** Fil de la table : jets et messages, dans l'ordre. Le MJ voit aussi les jets cachés et les échanges privés. */
export function Feed({ ctx, participants, ver }: { ctx: Ctx; participants: Participant[]; ver: number }) {
  const entries = useMemo(() => {
    const out: Entry[] = [];
    for (const [name, doc] of ctx.client.docs) {
      rollsArray(doc).forEach((r) => out.push({ kind: 'roll', at: r.at, r }));
      if (name === DOC_PUBLIC || name.startsWith('joueur:')) chatArray(doc).forEach((m) => out.push({ kind: 'chat', at: m.at, m }));
    }
    return out.sort((a, b) => a.at - b.at).slice(-200);
  }, [ctx.client, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);

  return (
    <div className="fil" data-testid="fil">
      <ol className="fil-liste" ref={list} aria-live="polite">
        {entries.map((e) => (e.kind === 'roll' ? <RollLine key={e.r.id} r={e.r} meId={ctx.meId} /> : <ChatLine key={e.m.id} m={e.m} meId={ctx.meId} isMj={ctx.isMj} participants={participants} />))}
        {!entries.length && <li className="doux italique">Les jets de dés et les messages de la table apparaîtront ici.</li>}
      </ol>
      <DiceBar ctx={ctx} />
      <ChatInput ctx={ctx} participants={participants} />
    </div>
  );
}

function RollLine({ r, meId }: { r: RollRecord; meId: string }) {
  const vis = r.visibility === 'cache' ? 'caché' : r.visibility === 'prive' ? 'privé' : '';
  return (
    <li className={`fil-jet ${r.visibility !== 'public' ? 'fil-secret' : ''}`} data-testid="jet">
      <div className="fil-qui">
        <b style={{ color: r.color }}>{r.by === meId ? 'Toi' : r.byName}</b> · {r.label.startsWith(`${r.byName} · `) ? r.label.slice(r.byName.length + 3) : r.label}
        {vis && <em className="fil-marque"> · {vis}</em>}
      </div>
      <div className="fil-parts">
        {r.parts.map((p, i) => (
          <span key={i} className={`fil-part ${p.result.crit ? 'crit' : ''} ${p.result.fumble ? 'echec' : ''}`} title={`${p.formula} : ${partText(p.result)}`}>
            <small>{p.label}</small>
            <b data-testid="total">{p.result.total}</b>
            <small className="doux">{partText(p.result)}</small>
            {p.result.crit && <small className="rouge-clair">critique</small>}
          </span>
        ))}
      </div>
    </li>
  );
}

function ChatLine({ m, meId, isMj, participants }: { m: ChatMessage; meId: string; isMj: boolean; participants: Participant[] }) {
  if (m.system) return <li className="fil-systeme" data-testid="message-systeme">{m.text}</li>;
  const to = m.to ? participants.find((p) => p.id === m.to)?.pseudo ?? 'un joueur' : null;
  const fromMj = participants.find((p) => p.id === m.from)?.role === 'mj';
  const priv = m.to ? (fromMj ? (isMj ? `à ${to}, en privé` : 'à toi, en privé') : isMj ? 'au MJ, en privé' : 'au MJ, en privé') : '';
  return (
    <li className={`fil-message ${m.narrator ? 'narration' : ''} ${m.to ? 'fil-secret' : ''}`} data-testid="message">
      {!m.narrator && (
        <span className="fil-qui">
          <b style={{ color: m.color }}>{m.from === meId ? 'Toi' : m.fromName}</b>
          {priv && <em className="fil-marque"> · {priv}</em>}
        </span>
      )}
      <span className="fil-texte">{m.text}</span>
    </li>
  );
}

/** Barre de dés rapide : formule libre, dés courants, avantage, visibilité. */
function DiceBar({ ctx }: { ctx: Ctx }) {
  const [formula, setFormula] = useState('');
  const [mode, setMode] = useState<'normal' | 'avantage' | 'desavantage'>('normal');
  const ok = !formula.trim() || !!parseFormula(formula);
  function rollF(f: string) {
    let fx = f.replace(/\s/g, '');
    if (mode !== 'normal') fx = fx.replace(/^1?d20/, mode === 'avantage' ? '2d20kh1' : '2d20kl1');
    if (!parseFormula(fx)) return;
    ctx.roll({ label: mode === 'normal' ? 'Jet' : mode === 'avantage' ? 'Jet avec avantage' : 'Jet avec désavantage', parts: [{ label: fx, formula: fx }] });
  }
  const visOptions: [RollVisibility, string][] = ctx.isMj ? [['public', 'Public'], ['cache', 'Caché']] : [['public', 'Public'], ['prive', 'Privé']];
  return (
    <div className="des-barre" data-testid="des-barre">
      <div className="des-rapides">
        {QUICK.map((q) => (
          <button key={q} className="de-rapide" onClick={() => rollF(q)} title={`Lancer ${q}`}>
            {q.slice(1)}
          </button>
        ))}
      </div>
      <form
        className="des-formule"
        onSubmit={(e) => {
          e.preventDefault();
          if (formula.trim() && ok) {
            rollF(formula);
            setFormula('');
          }
        }}
      >
        <input type="text" value={formula} onChange={(e) => setFormula(e.target.value)} placeholder="2d6+3" aria-label="Formule de dés" maxLength={80} aria-invalid={!ok} />
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} aria-label="Avantage">
          <option value="normal">Normal</option>
          <option value="avantage">Avantage</option>
          <option value="desavantage">Désavantage</option>
        </select>
        <select value={ctx.rollVisibility} onChange={(e) => ctx.setRollVisibility(e.target.value as RollVisibility)} aria-label="Qui voit le jet" data-testid="visibilite-jet">
          {visOptions.map(([v, l]) => (
            <option key={v} value={v}>{l}</option>
          ))}
        </select>
        <button className="btn btn-petit btn-rouge" disabled={!formula.trim() || !ok}>Lancer</button>
      </form>
      {!ok && <div className="erreur" style={{ fontSize: 14 }}>Formule non comprise. Exemples : 1d20+5, 2d6+3, 4d6kh3.</div>}
    </div>
  );
}

function ChatInput({ ctx, participants }: { ctx: Ctx; participants: Participant[] }) {
  const [text, setText] = useState('');
  const [to, setTo] = useState('');
  const [narrator, setNarrator] = useState(false);
  const players = participants.filter((p) => p.role === 'joueur');
  const isPlayer = ctx.client.snapshot.me?.role === 'joueur';
  if (!ctx.isMj && !isPlayer) return null;
  return (
    <form
      className="chat-saisie"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        // Joueur → MJ en privé : le message vit dans son propre document.
        pushChat(ctx.client, { text, to: ctx.isMj ? to || undefined : to ? ctx.meId : undefined, narrator: ctx.isMj && narrator && !to });
        setText('');
      }}
    >
      <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Écrire à la table…" aria-label="Message" maxLength={2000} />
      <div className="chat-options">
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Destinataire">
          <option value="">À tous</option>
          {ctx.isMj ? players.map((p) => <option key={p.id} value={p.id}>À {p.pseudo}, en privé</option>) : <option value="mj">Au MJ, en privé</option>}
        </select>
        {ctx.isMj && (
          <label className="case-a-cocher" title="Texte de narration mis en forme">
            <input type="checkbox" checked={narrator} onChange={(e) => setNarrator(e.target.checked)} />
            Narration
          </label>
        )}
        <button className="btn btn-petit">Envoyer</button>
      </div>
    </form>
  );
}

export const docsForFeed = (isMj: boolean) => (isMj ? [DOC_PUBLIC, DOC_MJ] : [DOC_PUBLIC]);
