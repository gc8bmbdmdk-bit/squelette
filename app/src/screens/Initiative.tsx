import { DOC_MJ, DOC_PUBLIC } from '@squelette/shared';
import { readCombat, readHiddenCombat, sortOrder, writeCombat, type CombatState } from '../state/game';
import { endCombat, joinCombat, nextTurn, requestEndTurn } from '../state/combat';
import { meters } from '../state/srd';
import type { TokenView } from '../state/model';
import { Medallion } from '../ui/kit';
import type { Ctx } from './Plateau';

/** Barre d'initiative (en bas à gauche de la carte) : round, ordre, tour en cours. */
export function InitiativeBar({ ctx, combat, tokens, sceneId, selected, onSelect, ver }: { ctx: Ctx; combat: CombatState; tokens: TokenView[]; sceneId: string | null; selected: TokenView | null; onSelect: (id: string) => void; ver: number }) {
  void ver;
  const mj = ctx.client.doc(DOC_MJ);
  const hidden = ctx.isMj ? readHiddenCombat(mj) : { order: [], current: '' };
  const order = sortOrder([...combat.order, ...hidden.order]);
  const current = combat.current || hidden.current;
  const mine = tokens.find((t) => t.id === combat.current && t.owners.includes(ctx.meId));
  const onScene = combat.active && combat.sceneId === sceneId;

  if (!combat.active) return null;
  return (
    <div className="ui barre-initiative cadre" data-testid="initiative">
      <div className="round">
        <small>Round</small>
        <b data-testid="round">{String(combat.round).padStart(2, '0')}</b>
      </div>
      <ol className="ordre">
        {order.map((c) => {
          const t = tokens.find((x) => x.id === c.id);
          if (!t && !ctx.isMj) return null;
          return (
            <li key={c.id} className={`${c.id === current ? 'actif' : ''} ${t?.hidden ? 'cache' : ''}`} data-testid="combattant" data-actif={c.id === current ? 'oui' : undefined}>
              <button onClick={() => t && onSelect(t.id)} title={`${t?.name ?? '?'} · initiative ${c.init}${t?.hidden ? ' · caché' : ''}`}>
                <Medallion letter={t?.name ?? '?'} kind={t?.kind ?? 'neutre'} size={c.id === current ? 50 : 40} image={t?.forms.find((f) => f.id === t.formId)?.fileId ? ctx.url(t.forms.find((f) => f.id === t.formId)!.fileId!) : null} />
                <span className="init">{c.init}</span>
              </button>
              <span className="nom-combattant">{t?.name ?? ''}</span>
            </li>
          );
        })}
      </ol>
      <div className="combat-actions">
        {ctx.isMj && (
          <>
            <button className="btn btn-rouge" onClick={() => nextTurn(ctx.client)} data-testid="tour-suivant">Tour suivant</button>
            {selected && !order.some((o) => o.id === selected.id) && (
              <button className="btn btn-petit" onClick={() => joinCombat(ctx.client, ctx.srd, selected)}>Ajouter {selected.name}</button>
            )}
            <button className="btn btn-petit" onClick={() => endCombat(ctx.client)}>Fin du combat</button>
          </>
        )}
        {!ctx.isMj && mine && (
          <button
            className="btn btn-rouge"
            disabled={combat.endRequest === mine.id}
            onClick={() => {
              const pub = ctx.client.doc(DOC_PUBLIC);
              if (pub) requestEndTurn(pub, mine.id);
            }}
          >
            {combat.endRequest === mine.id ? 'Tour terminé…' : 'Finir mon tour'}
          </button>
        )}
        {!onScene && <span className="doux italique">Le combat a lieu dans une autre scène.</span>}
      </div>
    </div>
  );
}

/** « À toi de jouer » : bandeau du joueur dont c'est le tour. */
export function TurnBanner({ ctx, combat, token, speed }: { ctx: Ctx; combat: CombatState; token: TokenView; speed: number }) {
  const left = Math.max(0, speed - combat.turn.move);
  const pub = ctx.client.doc(DOC_PUBLIC);
  const toggle = (k: 'action' | 'bonus' | 'reaction') => pub && writeCombat(pub, { turn: { ...readCombat(pub).turn, [k]: !combat.turn[k] } });
  return (
    <div className="ui bandeau-tour" role="status" data-testid="a-toi">
      <b>À toi de jouer</b>
      <span>· {token.name} ·</span>
      <span data-testid="mouvement-restant">reste {meters(left)} de mouvement</span>
      <button className={combat.turn.action ? 'utilise' : ''} onClick={() => toggle('action')} title="Marquer l’action comme utilisée">· 1 action</button>
      <button className={combat.turn.bonus ? 'utilise' : ''} onClick={() => toggle('bonus')} title="Marquer l’action bonus comme utilisée">· 1 action bonus</button>
    </div>
  );
}
