import { useMemo, useState } from 'react';
import { DOC_MJ, DOC_PUBLIC, cellDistance, emptyCharacter, formatMeters, playerDoc, randomId, type Participant, type SceneData } from '@squelette/shared';
import { allSheets, linkToken, publicHealth, revealedMap, sheetsMap, sheetsPubMap, tokenSheetRef, writeSheet } from '../state/game';
import type { TokenView } from '../state/model';
import { Medallion } from '../ui/kit';
import { TokenPanel } from './Panels';
import { OtherView, Sheet } from './Sheet';
import type { Ctx } from './Plateau';

/** Panneau d'un jeton sélectionné : sa fiche (si on y a droit), sinon ce qu'on en sait. */
export function TokenSide({
  ctx,
  token,
  tokens,
  scene,
  participants,
  canControl,
  onClose,
  onCreate,
  ver,
}: {
  ctx: Ctx;
  token: TokenView;
  tokens: TokenView[];
  scene: SceneData | null;
  participants: Participant[];
  canControl: boolean;
  onClose: () => void;
  onCreate: () => void;
  ver: number;
}) {
  const [settings, setSettings] = useState(false);
  const ref = tokenSheetRef(token);
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ);
  const readable = ref && ctx.client.doc(ref.doc) && sheetsMap(ctx.client.doc(ref.doc)!).has(ref.id);
  const form = token.forms.find((f) => f.id === token.formId) ?? token.forms[0];

  // Ce que voit un joueur d'un jeton qui n'est pas à lui.
  if (!canControl || (!ctx.isMj && ref && !readable)) {
    const pubSheet = token.sheetId ? sheetsPubMap(pub).get(token.sheetId) : undefined;
    const revealed = token.sheetId ? revealedMap(pub).get(token.sheetId) : undefined;
    const mine = tokens.filter((t) => t.owners.includes(ctx.meId) && t.id !== token.id);
    const from = mine[0];
    let distance: string | null = null;
    if (from && scene) {
      const m = cellDistance({ x: from.x, y: from.y }, { x: token.x, y: token.y }, scene.grid) * scene.grid.unit;
      distance = `à ${formatMeters(m)} de ${from.name}`;
    }
    return (
      <div className="fiche" data-testid="fiche-jeton">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <Medallion letter={token.name} kind={token.kind} image={form?.fileId ? ctx.url(form.fileId) : null} size={64} />
          <div>
            <div className="italique" style={{ color: token.kind === 'ennemi' ? 'var(--rouge)' : 'var(--texte-2)', fontSize: 16 }}>{{ pj: 'personnage', allie: 'allié', ennemi: token.kind === 'ennemi' && pubSheet?.feminine ? 'ennemie' : 'ennemi', neutre: 'neutre' }[token.kind]}</div>
            <h2 style={{ fontSize: 26 }}>{token.name}</h2>
          </div>
        </div>
        <OtherView ctx={ctx} token={token} health={publicHealth(pubSheet)} revealed={revealed} distance={distance} />
        <div className="fiche-actions">
          <button className="btn" style={{ flex: 1 }} onClick={onClose}>Fermer</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {ref && readable ? (
        <Sheet ctx={ctx} sheetRef={ref} token={token} ver={ver} />
      ) : (
        <NoSheet ctx={ctx} token={token} participants={participants} onCreate={onCreate} ver={ver} />
      )}
      <div className="fiche-actions">
        <button className="btn btn-petit" aria-expanded={settings} onClick={() => setSettings(!settings)}>{settings ? 'Masquer les réglages du jeton' : 'Réglages du jeton'}</button>
        {ctx.isMj && ref && (
          <button className="btn btn-petit" onClick={() => linkToken(pub, mj, token.id, null, null)} title="Le jeton n’est plus relié à cette fiche (la fiche reste)">Détacher la fiche</button>
        )}
      </div>
      {settings && <TokenPanel ctx={ctx} token={token} participants={participants} canControl={canControl} onClose={onClose} />}
      {!settings && (
        <div className="fiche-actions">
          <button className="btn" style={{ flex: 1 }} onClick={onClose}>Fermer</button>
        </div>
      )}
    </div>
  );
}

/** Jeton sans fiche : en créer une ou le relier à une fiche existante. */
function NoSheet({ ctx, token, participants, onCreate, ver }: { ctx: Ctx; token: TokenView; participants: Participant[]; onCreate: () => void; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ);
  const sheets = useMemo(() => allSheets(ctx.client), [ctx.client, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pick, setPick] = useState('');
  const owner = (doc: string) => (doc.startsWith('joueur:') ? participants.find((p) => playerDoc(p.id) === doc)?.pseudo : null);
  return (
    <div className="fiche" data-testid="sans-fiche">
      <h2 style={{ fontSize: 24 }}>{token.name}</h2>
      <p className="doux italique">Ce jeton n’a pas encore de fiche.</p>
      {sheets.length > 0 && (
        <div className="choix-ligne" style={{ marginTop: 10 }}>
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Fiche à relier">
            <option value="">Relier à une fiche…</option>
            {sheets.map((s) => (
              <option key={`${s.doc}/${s.sheet.id}`} value={`${s.doc}/${s.sheet.id}`}>
                {s.sheet.name}{owner(s.doc) ? ` (${owner(s.doc)})` : s.sheet.kind === 'creature' ? ' (créature)' : ''}
              </option>
            ))}
          </select>
          <button
            className="btn btn-petit"
            disabled={!pick}
            onClick={() => {
              const i = pick.lastIndexOf('/');
              linkToken(pub, mj, token.id, pick.slice(i + 1), pick.slice(0, i));
            }}
          >
            Relier
          </button>
        </div>
      )}
      <div className="choix-ligne" style={{ marginTop: 10 }}>
        <button className="btn btn-rouge" onClick={onCreate}>Créer un personnage</button>
        {ctx.isMj && (
          <button
            className="btn"
            onClick={() => {
              const id = randomId(12);
              const c = emptyCharacter(id, token.name, 'creature');
              writeSheet(ctx.client, DOC_MJ, { ...c, hpMax: 10, hp: 10, acOverride: 10, speedOverride: 9 });
              linkToken(pub, mj, token.id, id, DOC_MJ);
            }}
          >
            Fiche de créature vierge
          </button>
        )}
      </div>
    </div>
  );
}
