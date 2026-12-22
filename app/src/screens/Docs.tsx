import { useMemo, useState } from 'react';
import { playerDoc, type Participant } from '@squelette/shared';
import { handoutsArray, markHandoutSeen, sendHandout, type Handout } from '../state/game';
import { addJournal } from '../state/campaign';
import { Modal } from '../ui/kit';
import type { Ctx } from './Plateau';

/** Documents (handouts) : le MJ envoie à qui il veut ; chaque joueur ne reçoit que les siens. */
export function DocsPanel({ ctx, participants, ver }: { ctx: Ctx; participants: Participant[]; ver: number }) {
  const [composing, setComposing] = useState(false);
  const [open, setOpen] = useState<Handout | null>(null);
  const players = participants.filter((p) => p.role === 'joueur');
  const list = useMemo(() => {
    if (!ctx.isMj) {
      const d = ctx.client.doc(playerDoc(ctx.meId));
      return d ? handoutsArray(d).toArray().map((h) => ({ h, to: [ctx.meId] })) : [];
    }
    // MJ : un même envoi apparaît une fois, avec ses destinataires.
    const byId = new Map<string, { h: Handout; to: string[] }>();
    for (const p of players) {
      const d = ctx.client.doc(playerDoc(p.id));
      d && handoutsArray(d).forEach((h) => {
        const cur = byId.get(h.id) ?? { h, to: [] };
        cur.to.push(p.id);
        byId.set(h.id, cur);
      });
    }
    return [...byId.values()];
  }, [ctx.client, ctx.isMj, ctx.meId, ver, players.map((p) => p.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (id: string) => participants.find((p) => p.id === id)?.pseudo ?? '?';
  return (
    <div className="documents" data-testid="documents">
      {ctx.isMj && (
        <button className="btn btn-rouge" onClick={() => setComposing(true)} disabled={!players.length} style={{ width: '100%' }}>
          Envoyer un document
        </button>
      )}
      {ctx.isMj && !players.length && <p className="doux italique" style={{ marginTop: 6 }}>Aucun joueur n’a encore rejoint la table.</p>}
      <ul className="docs-liste">
        {[...list].reverse().map(({ h, to }) => (
          <li key={h.id}>
            <button className="dalle doc-ligne" onClick={() => setOpen(h)}>
              <b>{h.title}</b>
              <small className="doux">{ctx.isMj ? `à ${to.map(name).join(', ')}` : h.seen ? 'lu' : 'nouveau'}</small>
            </button>
          </li>
        ))}
        {!list.length && <li className="doux italique">{ctx.isMj ? 'Lettres, cartes, indices : envoie-les ici à un joueur ou à plusieurs.' : 'Le MJ ne t’a encore rien envoyé.'}</li>}
      </ul>
      {composing && <ComposeHandout ctx={ctx} players={players} onClose={() => setComposing(false)} />}
      {open && <HandoutView ctx={ctx} h={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function ComposeHandout({ ctx, players, onClose }: { ctx: Ctx; players: Participant[]; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [fileId, setFileId] = useState<string | null>(null);
  const [to, setTo] = useState<string[]>([]);
  const ok = title.trim() && (text.trim() || fileId) && to.length;
  return (
    <Modal title="Envoyer un document" onClose={onClose}>
      <label className="champ">
        <span>Titre</span>
        <input type="text" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Lettre scellée" aria-label="Titre du document" />
      </label>
      <label className="champ" style={{ marginTop: 10 }}>
        <span>Texte</span>
        <textarea rows={6} value={text} maxLength={8000} onChange={(e) => setText(e.target.value)} aria-label="Texte du document" />
      </label>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10 }}>
        <label className="btn btn-petit">
          {fileId ? 'Changer l’image' : 'Joindre une image'}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) setFileId(await ctx.upload(f, `Document : ${f.name}`));
          }} />
        </label>
        {fileId && <img src={ctx.url(fileId)} alt="" style={{ height: 48 }} />}
      </div>
      <div className="titre petit-titre" style={{ marginTop: 14 }}>Destinataires</div>
      <div className="puces-choix">
        {players.map((p) => (
          <button key={p.id} className="puce" aria-pressed={to.includes(p.id)} onClick={() => setTo(to.includes(p.id) ? to.filter((x) => x !== p.id) : [...to, p.id])}>
            {p.pseudo}
          </button>
        ))}
      </div>
      <p className="doux" style={{ fontSize: 15 }}>Seuls les joueurs choisis le reçoivent : les autres n’en ont aucune trace.</p>
      <div className="modal-pied">
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={onClose}>Annuler</button>
        <button
          className="btn btn-rouge"
          disabled={!ok}
          onClick={() => {
            sendHandout(ctx.client, to, { title: title.trim(), text: text.trim(), fileId });
            if (ctx.isMj) {
              const names = to.map((id) => players.find((p) => p.id === id)?.pseudo ?? '?').join(', ');
              addJournal(ctx.client, { kind: 'document', text: `Document « ${title.trim()} » envoyé à ${names}.`, known: false });
            }
            ctx.toast(`Document envoyé à ${to.length} joueur${to.length > 1 ? 's' : ''}.`);
            onClose();
          }}
        >
          Envoyer
        </button>
      </div>
    </Modal>
  );
}

export function HandoutView({ ctx, h, onClose }: { ctx: Ctx; h: Handout; onClose: () => void }) {
  return (
    <Modal title={h.title} onClose={onClose} wide={!!h.fileId}>
      <div className="document-ouvert" data-testid="document-ouvert">
        {h.fileId && <img src={ctx.url(h.fileId)} alt={h.title} />}
        {h.text && <p style={{ whiteSpace: 'pre-wrap' }}>{h.text}</p>}
      </div>
    </Modal>
  );
}

/** Arrivée d'un document chez le joueur : il s'ouvre avec une petite animation. */
export function HandoutArrival({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const doc = ctx.client.doc(playerDoc(ctx.meId));
  const unseen = useMemo(() => (doc ? handoutsArray(doc).toArray().find((h) => !h.seen) ?? null : null), [doc, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!unseen || !doc || ctx.isMj) return null;
  return (
    <div className="voile ui arrivee-doc" data-testid="document-recu">
      <div className="cadre fenetre parchemin">
        <div className="doux italique">Le MJ te fait parvenir un document</div>
        <h2>{unseen.title}</h2>
        <div className="document-ouvert">
          {unseen.fileId && <img src={ctx.url(unseen.fileId)} alt={unseen.title} />}
          {unseen.text && <p style={{ whiteSpace: 'pre-wrap' }}>{unseen.text}</p>}
        </div>
        <button className="btn btn-rouge" style={{ marginTop: 16 }} onClick={() => markHandoutSeen(doc, unseen.id)} autoFocus>
          Ranger dans mes documents
        </button>
      </div>
    </div>
  );
}
