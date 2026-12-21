import { useRef, useState } from 'react';
import { PSEUDO_COLORS } from '@squelette/shared';
import { api, ApiError } from '../net/api';
import { prefs } from '../state/prefs';
import { importCampaign } from '../state/exporter';
import { errText, fr } from '../i18n/fr';
import { Losange } from '../ui/icons';
import { Sep } from '../ui/kit';
import { go } from '../App';
import { SERVER_MISSING } from '../config';

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="couleurs" role="radiogroup" aria-label={fr.couleur}>
      {PSEUDO_COLORS.map((c) => (
        <button key={c} role="radio" aria-checked={value === c} aria-label={c} className="pastille" style={{ background: c }} onClick={() => onChange(c)} />
      ))}
    </div>
  );
}

export function Accueil() {
  const [mode, setMode] = useState<'rien' | 'creer' | 'rejoindre'>('rien');
  const [name, setName] = useState('');
  const [pseudo, setPseudo] = useState(prefs.lastPseudo());
  const [color, setColor] = useState('#c8143a');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recent = prefs.recent();

  async function create() {
    setBusy(true);
    setError('');
    try {
      const res = await api.createTable(name.trim() || 'Nouvelle table', pseudo.trim() || 'MJ', color);
      prefs.setKey(res.tableId, res.key);
      prefs.setLastPseudo(pseudo.trim());
      prefs.touchRecent({ id: res.tableId, name: name.trim() || 'Nouvelle table', role: 'mj' });
      go(`/t/${res.tableId}?nouvelle=1`);
    } catch (e) {
      setError(errText(e instanceof ApiError ? e.code : 'erreur'));
    } finally {
      setBusy(false);
    }
  }

  function joinLink() {
    const m = link.match(/#\/t\/([0-9a-zA-Z]{22})(\?.*)?/);
    if (!m) return setError('Colle le lien complet que ton MJ t’a envoyé.');
    go(`/t/${m[1]}${m[2] ?? ''}`);
  }

  async function onImport(file: File) {
    setError('');
    setImporting(0);
    try {
      const id = await importCampaign(file, (f) => setImporting(f));
      go(`/t/${id}?nouvelle=1`);
    } catch (e) {
      setError(errText(e instanceof ApiError ? e.code : e instanceof Error ? e.message : 'erreur'));
    } finally {
      setImporting(null);
    }
  }

  return (
    <div className="accueil ui">
      <div className="accueil-gauche">
        <div className="accueil-marque">
          <h1 className="accueil-titre">Squelette</h1>
          <Losange size={16} />
        </div>
        <p className="accueil-accroche">{fr.accroche}</p>
        <p className="doux italique" style={{ maxWidth: 440 }}>
          Chacun chez soi, sans compte ni mot de passe. Le MJ crée la table et envoie un lien ; les joueurs entrent avec un simple pseudo.
        </p>

        {SERVER_MISSING && (
          <p className="bandeau" role="alert" style={{ maxWidth: 520 }}>
            Le serveur de jeu n’est pas encore relié à ce site. Il reste une étape à faire sur Cloudflare (voir le guide d’installation du dépôt).
          </p>
        )}
        <div className="accueil-actions">
          <button className="btn btn-rouge btn-grand" aria-expanded={mode === 'creer'} onClick={() => setMode(mode === 'creer' ? 'rien' : 'creer')}>
            {fr.creerTable}
          </button>
          <button className="btn btn-grand" aria-expanded={mode === 'rejoindre'} onClick={() => setMode(mode === 'rejoindre' ? 'rien' : 'rejoindre')}>
            {fr.rejoindreTable}
          </button>
        </div>

        {mode === 'creer' && (
          <form
            className="cadre accueil-form"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <label className="champ">
              <span>{fr.nomTable}</span>
              <input type="text" value={name} maxLength={60} placeholder="Les Marches de Velmire" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="champ">
              <span>Ton nom de MJ</span>
              <input type="text" value={pseudo} maxLength={24} placeholder="Adam" onChange={(e) => setPseudo(e.target.value)} />
            </label>
            <div className="champ">
              <span>{fr.couleur}</span>
              <ColorPicker value={color} onChange={setColor} />
            </div>
            <button className="btn btn-rouge" type="submit" disabled={busy}>
              {busy ? 'Création…' : 'Créer et entrer'}
            </button>
          </form>
        )}
        {mode === 'rejoindre' && (
          <form
            className="cadre accueil-form"
            onSubmit={(e) => {
              e.preventDefault();
              joinLink();
            }}
          >
            <label className="champ">
              <span>Lien envoyé par ton MJ</span>
              <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…#/t/…" />
            </label>
            <button className="btn btn-rouge" type="submit">
              {fr.entrer}
            </button>
          </form>
        )}
        {error && <p className="erreur" role="alert">{error}</p>}

        <div className="accueil-pied">
          <button className="btn-lien" onClick={() => fileRef.current?.click()} disabled={importing !== null}>
            {importing !== null ? `Import en cours… ${Math.round(importing * 100)} %` : `${fr.importer} (.squelette)`}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".squelette,application/zip"
            hidden
            data-testid="import-campagne"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void onImport(f);
            }}
          />
          <a className="btn-lien" href="#/composants">
            Page des composants
          </a>
        </div>
      </div>

      <aside className="accueil-droite">
        <h2 className="accueil-sous-titre">{fr.tablesRecentes}</h2>
        <Sep />
        {recent.length === 0 && <p className="doux italique">Aucune table pour l’instant. Crée la tienne, ou ouvre le lien d’un MJ.</p>}
        <ul className="liste-tables">
          {recent.map((t) => (
            <li key={t.id}>
              <a className="dalle table-recente" href={`#/t/${t.id}`}>
                <span className="titre">{t.name}</span>
                <span className="doux italique">{fr.roles[t.role] ?? t.role} · {new Date(t.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</span>
              </a>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
