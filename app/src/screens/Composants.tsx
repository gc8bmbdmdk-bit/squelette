import { useState } from 'react';
import { prefs } from '../state/prefs';
import { Icon, Losange } from '../ui/icons';
import { Medallion, Sep } from '../ui/kit';

const PALETTE: [string, string][] = [
  ['Fond', '#09090b'],
  ['Panneaux', '#141417'],
  ['Cadres métal', '#6c6f76'],
  ['Argent', '#d3d6db'],
  ['Rouge vif', '#c8143a'],
  ['Rouge sombre', '#5e0819'],
  ['Texte', '#e9eaec'],
  ['Texte secondaire', '#9a9ca3'],
];

/** Image de test fixe : elle ne doit pas changer de taille quand on règle l'échelle de l'interface. */
const TEST_IMAGE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='320' height='200' viewBox='0 0 320 200'><defs><pattern id='g' width='40' height='40' patternUnits='userSpaceOnUse'><rect width='40' height='40' fill='#222327'/><path d='M40 0H0V40' fill='none' stroke='#fff' stroke-opacity='.12'/></pattern></defs><rect width='320' height='200' fill='url(#g)'/><circle cx='120' cy='100' r='30' fill='#09090b' stroke='#6c6f76' stroke-width='3'/><circle cx='120' cy='100' r='25' fill='#1d1e22' stroke='#d3d6db' stroke-width='1.5'/><circle cx='210' cy='100' r='30' fill='#09090b' stroke='#5e0819' stroke-width='3'/><circle cx='210' cy='100' r='25' fill='#2a0a12' stroke='#c8143a' stroke-width='1.5'/></svg>`,
  );

/** Page de démonstration du thème (étape 0) : couleurs, polices, cadres, boutons, échelle. */
export function Composants() {
  const [scale, setScale] = useState(prefs.uiScale());
  const apply = (v: number) => {
    setScale(v);
    prefs.setUiScale(v);
  };
  return (
    <div className="composants">
      <div className="composants-carte" aria-label="Image de test, hors de l’interface">
        <img src={TEST_IMAGE} width={320} height={200} alt="Image de test : un bout de carte avec deux jetons" data-testid="image-test" />
        <p className="doux italique" style={{ fontSize: 15 }}>Image de test (comme la carte) : sa taille ne suit pas l’échelle de l’interface.</p>
      </div>
      <div className="ui composants-contenu">
        <header style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <a href="#/" className="marque">Squelette</a>
          <Losange />
          <span className="doux italique">Composants du thème Dark fantasy, Sang et argent</span>
        </header>

        <section className="cadre bloc" data-testid="bloc-echelle">
          <h2>Échelle de l’interface</h2>
          <p className="doux">Réglable de 80 à 125 %, séparée du zoom de la carte. Compact (85 %) par défaut.</p>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
            <button className={`btn ${scale === 0.85 ? 'btn-rouge' : ''}`} onClick={() => apply(0.85)} data-testid="compact">
              Compact (85 %)
            </button>
            <button className={`btn ${scale === 1 ? 'btn-rouge' : ''}`} onClick={() => apply(1)} data-testid="confort">
              Confort (100 %)
            </button>
            <input type="range" min={0.8} max={1.25} step={0.05} value={scale} onChange={(e) => apply(Number(e.target.value))} aria-label="Échelle" style={{ maxWidth: 260 }} />
            <span className="titre">{Math.round(scale * 100)} %</span>
          </div>
        </section>

        <section className="cadre bloc">
          <h2>Palette</h2>
          <div className="nuancier">
            {PALETTE.map(([n, c]) => (
              <div key={c} className="nuance">
                <span style={{ background: c }} />
                <b>{n}</b>
                <code>{c}</code>
              </div>
            ))}
          </div>
        </section>

        <section className="cadre bloc">
          <h2>Typographie</h2>
          <p className="titre" style={{ fontSize: 34, fontWeight: 900, letterSpacing: '.08em', color: 'var(--argent)' }}>Squelette</p>
          <p className="titre" style={{ fontSize: 22 }}>Ruines de la tour de guet</p>
          <p className="italique doux">Les Marches de Velmire, nuit et pluie fine</p>
          <p style={{ marginTop: 8, maxWidth: 640 }}>
            Ancienne pisteuse de la Guilde, chassée après l’incendie de Corne-Noire. Elle protège sa meute plus que sa vie. <i>Cinzel</i> pour les titres et les noms, <i>Crimson Pro</i> pour le texte.
          </p>
        </section>

        <section className="cadre bloc">
          <h2>Boutons et outils</h2>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
            <button className="btn">Vue joueurs</button>
            <button className="btn btn-rouge">Scène suivante</button>
            <button className="btn btn-petit">Petit</button>
            <button className="btn" disabled>
              Désactivé
            </button>
            <button className="outil" aria-pressed="true" aria-label="Déplacer">{Icon.deplacer()}</button>
            <button className="outil" aria-label="Mesurer">{Icon.mesurer()}</button>
            <button className="outil" aria-label="Pointer">{Icon.pointer()}</button>
            <button className="outil" aria-label="Carte">{Icon.carte()}</button>
          </div>
          <Sep />
          <div style={{ display: 'flex', gap: 22, alignItems: 'center' }}>
            <Medallion letter="Brann" kind="pj" size={64} />
            <Medallion letter="Isaure" kind="allie" size={64} />
            <Medallion letter="Vesna" kind="ennemi" size={64} />
            <Medallion letter="Corvin" kind="neutre" size={64} />
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                <span className="titre doux" style={{ fontSize: 13, width: 26 }}>PV</span>
                <div className="barre-pv"><div style={{ width: '64%' }} /></div>
                <span className="titre">37<span className="doux" style={{ fontSize: 13 }}> / 58</span></span>
              </div>
            </div>
          </div>
        </section>

        <section className="cadre bloc">
          <h2>Dalles et champs</h2>
          <div className="grille-2" style={{ marginTop: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="dalle dalle-active">Isaure · initiative 18</div>
              <div className="dalle">Vesna · initiative 16</div>
              <div className="dalle">Brann · initiative 12</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <label className="champ">
                <span>Ton pseudo</span>
                <input type="text" defaultValue="Isaure" />
              </label>
              <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <input type="checkbox" defaultChecked /> Changer aussi la fiche (PV, CA)
              </label>
              <div className="bandeau">
                <span style={{ color: 'var(--rouge)', fontStyle: 'italic' }}>Secret, visible par le MJ.</span> C’est elle qui a caché Corvin Vantelme.
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
