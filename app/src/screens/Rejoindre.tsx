import { useEffect, useState } from 'react';
import { api, ApiError } from '../net/api';
import { prefs } from '../state/prefs';
import { errText, fr } from '../i18n/fr';
import { ColorPicker } from './Accueil';
import { Losange } from '../ui/icons';

export function Rejoindre({ tableId, onJoined, notice }: { tableId: string; onJoined: (key: string) => void; notice?: string }) {
  const [info, setInfo] = useState<{ tableName: string } | null>(null);
  const [missing, setMissing] = useState(false);
  const [pseudo, setPseudo] = useState(prefs.lastPseudo());
  const [color, setColor] = useState(prefs.lastColor());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.info(tableId).then(setInfo, (e) => {
      if (e instanceof ApiError && e.status === 404) setMissing(true);
      else setError(errText(e instanceof ApiError ? e.code : 'erreur'));
    });
  }, [tableId]);

  async function join() {
    if (!pseudo.trim()) return setError(errText('pseudo-vide'));
    setBusy(true);
    setError('');
    try {
      const res = await api.join(tableId, pseudo.trim(), color);
      prefs.setLastPseudo(pseudo.trim());
      prefs.setLastColor(color);
      onJoined(res.key);
    } catch (e) {
      setError(errText(e instanceof ApiError ? e.code : 'erreur'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rejoindre ui">
      <form
        className="cadre rejoindre-carte"
        onSubmit={(e) => {
          e.preventDefault();
          void join();
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="titre" style={{ fontSize: 20, letterSpacing: '.08em', color: 'var(--argent)' }}>Squelette</span>
          <Losange />
        </div>
        {missing ? (
          <>
            <h2 style={{ fontSize: 28 }}>Table introuvable</h2>
            <p className="doux">{errText('table-inconnue')}</p>
            <a className="btn" href="#/">Retour à l’accueil</a>
          </>
        ) : (
          <>
            <p className="doux italique">Tu es invité à la table</p>
            <h2 style={{ fontSize: 30, lineHeight: 1.1 }}>{info?.tableName ?? '…'}</h2>
            {notice && <p className="bandeau">{notice}</p>}
            <label className="champ">
              <span>{fr.pseudo}</span>
              <input type="text" value={pseudo} maxLength={24} autoFocus onChange={(e) => setPseudo(e.target.value)} placeholder="Isaure" data-testid="pseudo" />
            </label>
            <div className="champ">
              <span>{fr.couleur}</span>
              <ColorPicker value={color} onChange={setColor} />
            </div>
            {error && <p className="erreur" role="alert">{error}</p>}
            <button className="btn btn-rouge btn-grand" type="submit" disabled={busy}>
              {busy ? 'Entrée…' : fr.entrer}
            </button>
            <p className="doux italique" style={{ fontSize: 15 }}>Pas de mot de passe : ce navigateur se souviendra de toi pour la prochaine séance.</p>
          </>
        )}
      </form>
    </div>
  );
}
