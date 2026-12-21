import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DOC_MJ, DOC_PUBLIC, randomId, type FormFx, type Participant } from '@squelette/shared';
import { addToken, deleteToken, setHidden, updateToken, type TokenView } from '../state/model';
import { fr } from '../i18n/fr';
import { Icon } from '../ui/icons';
import { Sep } from '../ui/kit';
import type { Ctx } from './Plateau';

/** Menu du clic droit (ou appui long sur tablette) sur un jeton. */
export function TokenMenu({
  ctx,
  token,
  participants,
  x,
  y,
  canControl,
  onClose,
  onOpenSheet,
}: {
  ctx: Ctx;
  token: TokenView | undefined;
  participants: Participant[];
  x: number;
  y: number;
  canControl: (t: TokenView) => boolean;
  onClose: () => void;
  onOpenSheet: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [sub, setSub] = useState<null | 'controle'>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ left: Math.max(8, Math.min(x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) });
  }, [x, y, sub]);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && closeRef.current();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    const timer = setTimeout(() => window.addEventListener('pointerdown', onDown), 0);
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [x, y]);

  if (!token) return null;
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ);
  const control = canControl(token);
  const set = (patch: Record<string, unknown>) => updateToken(pub, mj, token.id, patch);

  function changeForm(formId: string) {
    if (formId === token!.formId) return;
    set({ formId, formSeq: token!.formSeq + 1 });
  }

  async function addFormImage(file: File) {
    const fileId = await ctx.upload(file, `Forme : ${file.name}`);
    if (!fileId) return;
    const name = file.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 24) || 'Forme';
    const form = { id: randomId(8), name, fileId };
    set({ forms: [...token!.forms, form], formId: form.id, formSeq: token!.formSeq + 1 });
  }

  const players = participants.filter((p) => p.role === 'joueur');

  return (
    <div
      ref={ref}
      className="cadre menu ui"
      role="menu"
      aria-label={`${token.name}, actions`}
      style={{ left: `calc(${pos.left}px / var(--ui))`, top: `calc(${pos.top}px / var(--ui))` }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="titre" style={{ fontSize: 17 }}>{token.name}</div>
      {sub === null && (
        <>
          {control && (
            <>
              <div className="doux italique" style={{ marginBottom: 10 }}>Changer de forme</div>
              <div className="formes" role="group" aria-label="Formes">
                {token.forms.map((f) => (
                  <button key={f.id} role="menuitemradio" aria-checked={f.id === token.formId} className="forme" onClick={() => changeForm(f.id)}>
                    <span className={`medaillon ${token.kind} ${f.id === token.formId ? 'forme-active' : ''}`} style={{ backgroundImage: f.fileId ? `url(${ctx.url(f.fileId)})` : undefined }}>
                      {f.fileId ? '' : token.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span>{f.name}</span>
                  </button>
                ))}
                <button role="menuitem" className="forme" onClick={() => fileRef.current?.click()}>
                  <span className="medaillon neutre forme-ajout">+</span>
                  <span>Ton image</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  data-testid="forme-image"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void addFormImage(f);
                  }}
                />
              </div>
              <label className="ligne-reglage">
                <span>Effet de transformation</span>
                <select value={token.formFx} onChange={(e) => set({ formFx: e.target.value as FormFx })} aria-label="Effet de transformation">
                  {Object.entries(fr.effets).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
              <Sep />
            </>
          )}
          <button role="menuitem" className="menu-item" onClick={onOpenSheet}>
            {Icon.fiche()} Ouvrir la fiche
          </button>
          {ctx.isMj && (
            <>
              <button role="menuitem" className="menu-item" onClick={() => setSub('controle')}>
                {Icon.main()} Donner le contrôle…
              </button>
              <button
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  if (mj) setHidden(pub, mj, token.id, !token.hidden);
                  onClose();
                }}
              >
                {token.hidden ? Icon.oeil() : Icon.oeilBarre()} {token.hidden ? 'Révéler aux joueurs' : 'Cacher aux joueurs'}
              </button>
              <button
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  const { id: _id, hidden, ...data } = token;
                  const doc = hidden && mj ? mj : pub;
                  addToken(doc, { ...data, x: token.x + 70, y: token.y, path: [], moveSeq: 0 });
                  onClose();
                }}
              >
                {Icon.dupliquer()} Dupliquer
              </button>
              <button role="menuitem" className="menu-item" onClick={() => { set({ locked: !token.locked }); onClose(); }}>
                {Icon.cadenas()} {token.locked ? 'Déverrouiller' : 'Verrouiller'}
              </button>
              <button
                role="menuitem"
                className="menu-item danger"
                onClick={() => {
                  deleteToken(pub, mj, token.id);
                  onClose();
                }}
              >
                {Icon.corbeille()} Supprimer
              </button>
            </>
          )}
        </>
      )}
      {sub === 'controle' && (
        <>
          <div className="doux italique" style={{ margin: '6px 0 10px' }}>Qui peut déplacer ce jeton ? (le MJ peut toujours)</div>
          {players.length === 0 && <p className="doux">Aucun joueur à la table pour l’instant.</p>}
          {players.map((p) => (
            <label key={p.id} className="menu-item" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={token.owners.includes(p.id)}
                onChange={(e) => set({ owners: e.target.checked ? [...token.owners, p.id] : token.owners.filter((o) => o !== p.id) })}
              />
              <span style={{ color: p.color }}>{p.pseudo}</span>
            </label>
          ))}
          <button className="btn btn-petit" style={{ marginTop: 10 }} onClick={() => setSub(null)}>
            Retour
          </button>
        </>
      )}
    </div>
  );
}
