import { useEffect, useRef, useState } from 'react';
import { AI_MODELS, EUR_PER_USD, formatMoney, SIZE_LABELS, type AiUsage, type Participant, type Role, type SizeCategory, type TokenKind } from '@squelette/shared';
import { saveAiSettings } from '../ai/client';
import { AiOff } from './Atelier';
import type { SyncSnapshot } from '../net/sync';
import { api, ApiError } from '../net/api';
import { exportCampaign, inviteLink, mjLink } from '../state/exporter';
import { applyUiScale, prefs } from '../state/prefs';
import { errText, fr } from '../i18n/fr';
import { CopyField, Medallion, Modal, Sep, download, slug } from '../ui/kit';
import type { Ctx } from './Plateau';

/** Fenêtre bloquante : le MJ doit mettre son lien de côté avant de continuer (cahier 3.2). */
export function MjLinkModal({ tableId, tableName, mjKey, onDone }: { tableId: string; tableName: string; mjKey: string; onDone: () => void }) {
  const [ok, setOk] = useState(false);
  const link = mjLink(tableId, mjKey);
  return (
    <Modal title="Mets ton lien MJ en lieu sûr">
      <p className="doux" style={{ marginTop: 6 }}>
        Ta table est enregistrée sur le serveur. Ce lien est ta seule clé pour la reprendre en tant que MJ, depuis un autre ordinateur ou après avoir vidé ton navigateur. Garde-le dans tes notes ou télécharge le fichier de secours.
      </p>
      <div className="bandeau" style={{ margin: '14px 0' }}>{fr.nePasPartager}</div>
      <CopyField label={fr.lienMJ} value={link} testId="lien-mj" />
      <button
        className="btn"
        style={{ marginTop: 12 }}
        onClick={() =>
          download(
            `squelette-lien-mj-${slug(tableName)}.txt`,
            new Blob(
              [
                `Squelette : fichier de secours de la table « ${tableName} »\r\n\r\nOuvre ce lien pour reprendre ta table en tant que MJ :\r\n${link}\r\n\r\nNe partage pas ce fichier : il donne les droits de MJ.\r\n`,
              ],
              { type: 'text/plain;charset=utf-8' },
            ),
          )
        }
      >
        Télécharger un fichier de secours
      </button>
      <Sep />
      <CopyField label={fr.lienInvitation} value={inviteLink(tableId)} testId="lien-invitation" />
      <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 18, cursor: 'pointer' }}>
        <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} data-testid="confirme-lien" />
        <span>J’ai mis mon lien MJ en lieu sûr</span>
      </label>
      <button className="btn btn-rouge btn-grand" style={{ marginTop: 16, width: '100%' }} disabled={!ok} onClick={onDone}>
        Continuer
      </button>
    </Modal>
  );
}

export function WaitingRoom({ isMj, participants, meId, tableName, onStart, onDismiss }: { isMj: boolean; participants: Participant[]; meId: string; tableName: string; onStart: () => void; onDismiss: () => void }) {
  return (
    <Modal title="Salle d’attente" onClose={onDismiss}>
      <p className="doux italique">{tableName}</p>
      <ul className="liste-attente">
        {participants.map((p) => (
          <li key={p.id} className="dalle">
            <Medallion letter={p.pseudo} kind={p.role === 'mj' ? 'ennemi' : 'pj'} size={36} />
            <span style={{ flex: 1, color: p.color }}>
              {p.pseudo}
              {p.id === meId ? ' (toi)' : ''}
            </span>
            <span className="doux">{fr.roles[p.role]}</span>
            <span className={`presence ${p.online ? 'oui' : ''}`}>{p.online ? 'en ligne' : 'absent'}</span>
          </li>
        ))}
      </ul>
      {isMj ? (
        <>
          <p className="doux" style={{ marginTop: 14 }}>Pendant la séance, les rôles sont verrouillés. Tu peux préparer le plateau avant de commencer.</p>
          <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
            <button className="btn btn-rouge btn-grand" style={{ flex: 1 }} onClick={onStart}>
              Commencer la séance
            </button>
            <button className="btn btn-grand" style={{ flex: 1 }} onClick={onDismiss}>
              Préparer le plateau
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="doux" style={{ marginTop: 14 }}>La séance n’a pas encore commencé. Tu peux explorer le plateau en attendant le MJ.</p>
          <button className="btn btn-grand" style={{ marginTop: 16, width: '100%' }} onClick={onDismiss}>
            Voir le plateau
          </button>
        </>
      )}
    </Modal>
  );
}

export function EndSessionModal({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  return (
    <Modal title="Séance terminée" onClose={onClose}>
      <p className="doux" style={{ marginTop: 6 }}>
        Tout est enregistré sur le serveur. Tu peux aussi garder une copie complète de la campagne sur ton ordinateur : elle contient aussi ton lien MJ.
      </p>
      <div style={{ display: 'flex', gap: 12, marginTop: 18 }}>
        <button
          className="btn btn-rouge btn-grand"
          style={{ flex: 1 }}
          disabled={busy !== null}
          onClick={async () => {
            setBusy(0);
            try {
              const blob = await exportCampaign(ctx.client, setBusy);
              download(`${slug(ctx.client.snapshot.tableName)}-${new Date().toISOString().slice(0, 10)}.squelette`, blob);
              onClose();
            } catch {
              ctx.toast('L’export a échoué. Réessaie.');
              setBusy(null);
            }
          }}
        >
          {busy !== null ? `Export… ${Math.round(busy * 100)} %` : 'Exporter la campagne'}
        </button>
        <button className="btn btn-grand" style={{ flex: 1 }} onClick={onClose}>
          Plus tard
        </button>
      </div>
    </Modal>
  );
}

export function AddTokenModal({ ctx, onAdd, onClose }: { ctx: Ctx; onAdd: (d: { name: string; kind: TokenKind; size: SizeCategory; fileId: string | null; hidden: boolean }) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TokenKind>('pj');
  const [size, setSize] = useState<SizeCategory>('M');
  const [hidden, setHidden] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <Modal title="Ajouter un jeton" onClose={onClose}>
      <form
        style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          const fileId = file ? await ctx.upload(file, `Jeton : ${file.name}`) : null;
          setBusy(false);
          if (file && !fileId) return;
          onAdd({ name: name.trim() || 'Jeton', kind, size, fileId, hidden });
        }}
      >
        <div style={{ display: 'flex', gap: 18, alignItems: 'center' }}>
          <button type="button" onClick={() => fileRef.current?.click()} title="Choisir une image" aria-label="Choisir une image">
            <Medallion letter={name || '?'} kind={kind} image={preview} size={84} />
          </button>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label className="champ">
              <span>Nom</span>
              <input type="text" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Brann" data-testid="nom-jeton" />
            </label>
            <button type="button" className="btn btn-petit" style={{ alignSelf: 'flex-start' }} onClick={() => fileRef.current?.click()}>
              {file ? 'Changer l’image' : 'Choisir une image'}
            </button>
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          data-testid="image-jeton"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setFile(f);
            setPreview(URL.createObjectURL(f));
            if (!name) setName(f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').slice(0, 40));
          }}
        />
        <div className="grille-2">
          <label className="champ">
            <span>Camp</span>
            <select value={kind} onChange={(e) => setKind(e.target.value as TokenKind)}>
              {Object.entries(fr.camps).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <label className="champ">
            <span>Taille</span>
            <select value={size} onChange={(e) => setSize(e.target.value as SizeCategory)}>
              {Object.entries(SIZE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
        </div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', cursor: 'pointer' }}>
          <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
          <span>Caché aux joueurs</span>
        </label>
        <button className="btn btn-rouge btn-grand" type="submit" disabled={busy}>
          {busy ? 'Envoi de l’image…' : 'Poser sur la carte'}
        </button>
      </form>
    </Modal>
  );
}

export function ShortcutsModal({ isMj, onClose }: { isMj: boolean; onClose: () => void }) {
  const rows: [string, string][] = [
    ['V', 'Déplacer et sélectionner'],
    ['M', 'Mesurer'],
    ['P ou Alt + clic', 'Pointer pour tous'],
    ...(isMj
      ? ([
          ['W', 'Murs et portes (Maj : angle droit, Ctrl : sans grille)'],
          ['B', 'Brouillard à la main'],
          ['Suppr', 'Effacer le mur ou la lumière sélectionnés'],
          ['L', 'Lumières : poser, glisser'],
          ['Z', 'Zones sonores'],
          ['1 à 9', 'Bruitages, entendus par toute la table'],
          ['S', 'Ouvrir ou fermer le souffleur'],
          ['G', 'Aligner la grille en deux clics'],
        ] as [string, string][])
      : []),
    ['Clic sur une porte', 'Ouvrir ou fermer'],
    ['F', 'Voir toute la carte'],
    ['+ / −', 'Zoomer, dézoomer'],
    ['Clic droit (appui long sur tablette)', 'Menu du jeton : formes, contrôle…'],
    ['Échap', 'Tout désélectionner'],
    ['?', 'Cette aide'],
  ];
  return (
    <Modal title="Raccourcis" onClose={onClose}>
      <table className="raccourcis">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td><kbd>{k}</kbd></td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

export function OptionsModal({ ctx, snap, onClose, onShowBackup }: { ctx: Ctx; snap: SyncSnapshot; onClose: () => void; onShowBackup: () => void }) {
  const [tab, setTab] = useState<'affichage' | 'table' | 'participants' | 'sauvegarde' | 'ia' | 'apropos'>(ctx.isMj ? 'table' : 'affichage');
  const [scale, setScale] = useState(prefs.uiScale());
  const [seat, setSeat] = useState<{ pid: string; link: string } | null>(null);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState<number | null>(null);

  const tabs = ctx.isMj ? (['table', 'participants', 'sauvegarde', 'ia', 'affichage', 'apropos'] as const) : (['affichage', 'table', 'apropos'] as const);
  const labels = { affichage: 'Affichage', table: 'Liens', participants: 'Participants', sauvegarde: 'Sauvegarde', ia: 'IA', apropos: 'À propos' };

  async function admin(action: Parameters<typeof api.admin>[2]) {
    setError('');
    try {
      return await api.admin<{ ok?: boolean; key?: string }>(ctx.tableId, ctx.key, action);
    } catch (e) {
      setError(errText(e instanceof ApiError ? e.code : 'erreur'));
      return null;
    }
  }

  return (
    <Modal title="Options" onClose={onClose} wide>
      <div role="tablist" className="onglets">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {labels[t]}
          </button>
        ))}
      </div>

      {tab === 'affichage' && (
        <div className="onglet">
          <label className="champ">
            <span>Échelle de l’interface : {Math.round(scale * 100)} % (le zoom de la carte ne change pas)</span>
            <input
              type="range"
              min={0.8}
              max={1.25}
              step={0.05}
              value={scale}
              onChange={(e) => {
                const v = Number(e.target.value);
                setScale(v);
                prefs.setUiScale(v);
              }}
              data-testid="echelle"
            />
          </label>
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            {[
              ['Compact', 0.85],
              ['Confort', 1],
            ].map(([l, v]) => (
              <button
                key={l}
                className={`btn ${scale === v ? 'btn-rouge' : ''}`}
                onClick={() => {
                  setScale(v as number);
                  prefs.setUiScale(v as number);
                }}
              >
                {l} ({Math.round((v as number) * 100)} %)
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'table' && (
        <div className="onglet" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <CopyField label={fr.lienInvitation} value={inviteLink(ctx.tableId)} />
          {ctx.isMj && (
            <>
              <CopyField label={`${fr.lienMJ} (${fr.nePasPartager.toLowerCase()})`} value={mjLink(ctx.tableId, ctx.key)} />
              <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={onShowBackup}>
                Fichier de secours du lien MJ
              </button>
              <label className="champ">
                <span>{fr.nomTable}</span>
                <input type="text" defaultValue={snap.tableName} maxLength={60} onBlur={(e) => e.target.value.trim() && void admin({ action: 'rename', name: e.target.value.trim() })} />
              </label>
            </>
          )}
        </div>
      )}

      {tab === 'participants' && ctx.isMj && (
        <div className="onglet">
          {snap.sessionActive && <p className="bandeau" style={{ marginBottom: 12 }}>{errText('session')}</p>}
          <ul className="liste-attente">
            {snap.participants.map((p) => (
              <li key={p.id} className="dalle" style={{ flexWrap: 'wrap' }}>
                <Medallion letter={p.pseudo} kind={p.role === 'mj' ? 'ennemi' : 'pj'} size={36} />
                <span style={{ flex: 1, color: p.color }}>
                  {p.pseudo}
                  {p.id === ctx.meId ? ' (toi)' : ''}
                  {p.unclaimed ? <span className="doux italique"> · siège libre</span> : null}
                </span>
                {p.role === 'mj' ? (
                  <span className="doux">MJ</span>
                ) : (
                  <>
                    <select
                      aria-label={`Rôle de ${p.pseudo}`}
                      value={p.role}
                      disabled={snap.sessionActive}
                      data-testid={`role-${p.pseudo}`}
                      onChange={(e) => void admin({ action: 'role', participantId: p.id, role: e.target.value as Role })}
                    >
                      <option value="joueur">Joueur</option>
                      <option value="spectateur">Spectateur</option>
                      <option value="mj">MJ (tu deviens joueur)</option>
                    </select>
                    <button
                      className="btn btn-petit"
                      title="Nouveau lien pour ce siège (nouvel ordinateur du joueur). L’ancien accès est coupé."
                      onClick={async () => {
                        const r = await admin({ action: 'seatLink', participantId: p.id });
                        if (r?.key) setSeat({ pid: p.id, link: mjLink(ctx.tableId, r.key) });
                      }}
                    >
                      Lien de siège
                    </button>
                    <button className="btn btn-petit" onClick={() => void admin({ action: 'kick', participantId: p.id })}>
                      Exclure
                    </button>
                  </>
                )}
                {seat?.pid === p.id && (
                  <div style={{ width: '100%', marginTop: 10 }}>
                    <CopyField label={`Lien personnel de ${p.pseudo} (à lui envoyer, il retrouve son siège)`} value={seat.link} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {error && <p className="erreur" role="alert" style={{ marginTop: 10 }}>{error}</p>}
          <p className="doux" style={{ fontSize: 15, marginTop: 12 }}>
            Passer quelqu’un en MJ te fait passer joueur : tu perds l’accès aux secrets. Les rôles ne changent qu’en dehors d’une séance.
          </p>
        </div>
      )}

      {tab === 'sauvegarde' && ctx.isMj && (
        <div className="onglet">
          <p className="doux">Ta campagne vit sur le serveur. L’export te donne une copie complète (scènes, cartes, jetons, images et ton lien MJ) dans un fichier <b>.squelette</b>, à réimporter depuis l’accueil dans une nouvelle table.</p>
          <button
            className="btn btn-rouge btn-grand"
            style={{ marginTop: 16 }}
            disabled={exporting !== null}
            onClick={async () => {
              setExporting(0);
              try {
                const blob = await exportCampaign(ctx.client, setExporting);
                download(`${slug(snap.tableName)}-${new Date().toISOString().slice(0, 10)}.squelette`, blob);
              } catch {
                setError('L’export a échoué. Réessaie.');
              }
              setExporting(null);
            }}
          >
            {exporting !== null ? `Export… ${Math.round(exporting * 100)} %` : 'Exporter la campagne'}
          </button>
          {error && <p className="erreur">{error}</p>}
        </div>
      )}
      {tab === 'ia' && ctx.isMj && <AiOptions ctx={ctx} />}
      {tab === 'apropos' && (
        <div data-testid="a-propos">
          <p className="doux">Squelette, table de jeu en ligne. Règles : celles du SRD 5.2.1 (édition 2024 de la 5e).</p>
          <p style={{ marginTop: 10, fontSize: 15 }}>
            This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at{' '}
            <a href="https://www.dndbeyond.com/srd" target="_blank" rel="noreferrer">https://www.dndbeyond.com/srd</a>. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer">https://creativecommons.org/licenses/by/4.0/legalcode</a>.
          </p>
          <p className="doux" style={{ marginTop: 10, fontSize: 15 }}>
            Noms français : traduction de travail en attendant l’intégration de la version française officielle du SRD 5.2.1. Données : projet 5e-database (MIT). Dés 3D : dice-box-threejs (MIT), three.js (MIT), cannon-es (MIT). Polices : Cinzel et Crimson Pro (SIL OFL 1.1).
          </p>
        </div>
      )}
    </Modal>
  );
}

export { applyUiScale };

/** Options de l'IA (MJ) : activée ou non (jamais la clé), consommation, plafond mensuel, modèles. */
function AiOptions({ ctx }: { ctx: Ctx }) {
  const s = ctx.aiStatus;
  const [cap, setCap] = useState(s ? String(Math.round(s.capUsd * EUR_PER_USD * 100) / 100) : '');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    ctx.refreshAi();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (s) setCap(String(Math.round(s.capUsd * EUR_PER_USD * 100) / 100));
  }, [s?.capUsd]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <p className="doux italique">Lecture de l’état de l’IA…</p>;
  async function save(patch: Parameters<typeof saveAiSettings>[2]) {
    setSaving(true);
    await saveAiSettings(ctx.tableId, ctx.key, patch);
    setSaving(false);
    ctx.refreshAi();
  }
  const models = AI_MODELS.filter((m) => !s.configured || s.providers.includes(m.provider));
  const row = (label: string, u: AiUsage) => (
    <tr>
      <td>{label}</td>
      <td>{u.calls}</td>
      <td>{(u.input + u.output).toLocaleString('fr-FR')}</td>
      <td>{formatMoney(u.usd)}</td>
    </tr>
  );
  return (
    <div className="options-ia" data-testid="options-ia">
      <p>
        Clé d’IA : <strong data-testid="ia-cle">{s.configured ? (s.mock ? 'IA simulée (tests)' : `configurée (${s.providers.map((p) => (p === 'vercel' ? 'Vercel' : 'Claude')).join(' et ')})`) : 'non configurée'}</strong>. La clé n’est jamais affichée ni envoyée au navigateur.
      </p>
      {!s.configured && <AiOff ctx={ctx} />}
      {s.paused && <p className="erreur" role="alert">L’IA est en pause : le plafond du mois est atteint. Relève-le pour continuer.</p>}
      <table className="conso-ia" data-testid="conso-ia">
        <thead>
          <tr>
            <th />
            <th>Appels</th>
            <th>Jetons</th>
            <th>Coût estimé</th>
          </tr>
        </thead>
        <tbody>
          {row('Aujourd’hui', s.today)}
          {row('Ce mois-ci', s.month)}
        </tbody>
      </table>
      <form
        className="ligne-reglage"
        onSubmit={(e) => {
          e.preventDefault();
          const eur = Number(cap.replace(',', '.'));
          if (Number.isFinite(eur) && eur >= 0) void save({ capUsd: eur / EUR_PER_USD });
        }}
      >
        <span>Plafond mensuel (€)</span>
        <input type="text" inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} aria-label="Plafond mensuel en euros" style={{ width: 90 }} />
        <button className="btn btn-petit" disabled={saving}>Enregistrer</button>
      </form>
      <label className="ligne-reglage">
        <span>Grandes générations (Génère tout, Générer)</span>
        <select value={s.models.big} onChange={(e) => void save({ models: { big: e.target.value } })} aria-label="Modèle des grandes générations">
          {models.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </label>
      <label className="ligne-reglage">
        <span>Souffleur, mentor, coups de pouce</span>
        <select value={s.models.small} onChange={(e) => void save({ models: { small: e.target.value } })} aria-label="Modèle du souffleur et du mentor">
          {models.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </label>
      <p className="doux">Coûts estimés à partir des prix publics de l’API (en dollars, convertis en euros au taux indicatif de {EUR_PER_USD}). Le montant réel est sur le site du fournisseur (Vercel ou Claude).</p>
      {s.providers.includes('vercel') && (
        <p className="doux">Avec Vercel, les modèles « offre gratuite » puisent dans le crédit offert chaque mois. Si l’un d’eux ne répond pas, un autre modèle gratuit prend le relais.</p>
      )}
    </div>
  );
}
