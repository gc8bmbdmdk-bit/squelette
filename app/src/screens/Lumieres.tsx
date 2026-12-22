import { DAY_PRESETS, LIGHT_PRESETS, lightPresetId, type LightData, type LightSpec, type SceneData, type Weather } from '@squelette/shared';
import type { LightView } from '../state/model';

const WEATHERS: Record<Weather, string> = { aucune: 'Aucune', pluie: 'Pluie', brume: 'Brume qui dérive', braises: 'Braises', neige: 'Neige' };

/** Réglages de la nuit et de la météo d'une scène (panneau Scène du MJ). */
export function DayNightSection({ scene, onChange }: { scene: SceneData; onChange: (patch: Partial<SceneData>) => void }) {
  const label = DAY_PRESETS.reduce((best, p) => (Math.abs(p.value - scene.darkness) < Math.abs(best.value - scene.darkness) ? p : best), DAY_PRESETS[0]).name;
  return (
    <>
      <div className="titre" style={{ fontSize: 16, marginBottom: 8 }}>Lumière et météo</div>
      <label className="champ">
        <span>
          Jour ↔ nuit : {Math.round(scene.darkness * 100)} % ({label.toLowerCase()})
        </span>
        <input type="range" min={0} max={1} step={0.05} value={scene.darkness} onChange={(e) => onChange({ darkness: Number(e.target.value) })} aria-label="Jour ou nuit" data-testid="jour-nuit" />
      </label>
      <div className="presets-jour">
        {DAY_PRESETS.map((p) => (
          <button key={p.name} className="btn btn-petit" aria-pressed={Math.abs(scene.darkness - p.value) < 0.01} onClick={() => onChange({ darkness: p.value })}>
            {p.name}
          </button>
        ))}
      </div>
      <label className="champ" style={{ marginTop: 10 }}>
        <span>Météo</span>
        <select value={scene.weather} onChange={(e) => onChange({ weather: e.target.value as Weather })} aria-label="Météo">
          {Object.entries(WEATHERS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </label>
      {scene.darkness >= 0.5 && scene.fogMode === 'dynamique' && (
        <p className="doux italique" style={{ fontSize: 14, marginTop: 6 }}>De nuit, un jeton sans vision dans le noir ne voit que ce qui est éclairé.</p>
      )}
    </>
  );
}

/** Lumière portée et vision dans le noir d'un jeton. */
export function TokenLightSection({ light, darkvision, canEditVision, onChange }: { light: LightSpec | null; darkvision: number; canEditVision: boolean; onChange: (patch: { light?: LightSpec | null; darkvision?: number }) => void }) {
  const preset = lightPresetId(light);
  return (
    <div className="grille-2" style={{ marginTop: 12 }}>
      <label className="champ">
        <span>Lumière portée</span>
        <select
          value={preset}
          aria-label="Lumière portée"
          onChange={(e) => {
            const p = LIGHT_PRESETS.find((x) => x.id === e.target.value);
            if (p) onChange({ light: p.spec ? { ...p.spec } : null });
          }}
        >
          {LIGHT_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
          {preset === 'perso' && <option value="perso">Personnalisée</option>}
        </select>
      </label>
      <label className="champ">
        <span>Vision dans le noir</span>
        <select value={darkvision} disabled={!canEditVision} onChange={(e) => onChange({ darkvision: Number(e.target.value) })} aria-label="Vision dans le noir">
          <option value={0}>Aucune</option>
          <option value={9}>9 m</option>
          <option value={18}>18 m</option>
          <option value={36}>36 m</option>
        </select>
      </label>
    </div>
  );
}

/** Lumière posée sur la carte (outil Lumières). */
export function LightPanel({ light, onChange, onDelete, onClose }: { light: LightView; onChange: (patch: Partial<LightData>) => void; onDelete: () => void; onClose: () => void }) {
  const preset = lightPresetId(light);
  return (
    <div className="fiche" data-testid="fiche-lumiere">
      <h2 style={{ fontSize: 24 }}>Lumière</h2>
      <label className="champ" style={{ marginTop: 10 }}>
        <span>Nom</span>
        <input type="text" value={light.name} maxLength={40} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      <label className="champ" style={{ marginTop: 10 }}>
        <span>Type</span>
        <select
          value={preset}
          onChange={(e) => {
            const p = LIGHT_PRESETS.find((x) => x.id === e.target.value);
            if (p?.spec) onChange({ ...p.spec, name: p.name.replace(/ \(.*\)$/, '') });
          }}
        >
          {LIGHT_PRESETS.filter((p) => p.spec).map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
          {preset === 'perso' && <option value="perso">Personnalisée</option>}
        </select>
      </label>
      <div className="grille-2" style={{ marginTop: 10 }}>
        <label className="champ">
          <span>Lumière vive (m)</span>
          <input type="number" min={0} max={60} step={1.5} value={light.bright} onChange={(e) => onChange({ bright: Math.max(0, Number(e.target.value) || 0) })} />
        </label>
        <label className="champ">
          <span>Pénombre en plus (m)</span>
          <input type="number" min={0} max={60} step={1.5} value={light.dim} onChange={(e) => onChange({ dim: Math.max(0, Number(e.target.value) || 0) })} />
        </label>
      </div>
      <div className="grille-2" style={{ marginTop: 10, alignItems: 'end' }}>
        <label className="champ">
          <span>Couleur</span>
          <input type="color" value={light.color} onChange={(e) => onChange({ color: e.target.value })} />
        </label>
        <label className="case-a-cocher">
          <input type="checkbox" checked={light.flicker} onChange={(e) => onChange({ flicker: e.target.checked })} />
          <span>Scintille</span>
        </label>
      </div>
      <p className="doux" style={{ fontSize: 14, marginTop: 8 }}>Les murs projettent des ombres. Glisse la lumière avec l’outil Lumières.</p>
      <div className="fiche-actions">
        <button className="btn" style={{ flex: 1 }} onClick={onDelete}>Supprimer</button>
        <button className="btn" style={{ flex: 1 }} onClick={onClose}>Fermer</button>
      </div>
    </div>
  );
}
