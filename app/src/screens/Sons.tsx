import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { DOC_MJ, DOC_PUBLIC, randomId, ZONE_MODE_LABELS, type Ambiance, type SceneData, type SoundRef, type Track, type TrackKind, type ZoneMode } from '@squelette/shared';
import { audio } from '../audio/engine';
import { allSounds, ambiancesMap, audioMap, launchAmbiance, newTrack, readAudio, setBoardSlot, soundsMap } from '../state/ambiance';
import { patchMapValue, soundZonesMap, updateScene, type ZoneView } from '../state/model';
import { Icon } from '../ui/icons';
import { Sep } from '../ui/kit';
import type { Ctx } from './Plateau';

const KIND_LABELS: Record<TrackKind, string> = { musique: 'Musique', ambiance: 'Ambiance', ponctuel: 'Ponctuel' };

/** Envoie un bruitage à toute la table (et le joue chez soi). */
export function playForAll(ctx: Ctx, ref: SoundRef, volume = 1) {
  void audio.playSfx(ref, volume);
  ctx.client.sendEphemeral({ kind: 'sfx', soundId: ref.soundId, fileId: ref.fileId, name: ref.name, volume });
}

/** Onglet « Sons » du MJ. */
export function SoundsPanel({
  ctx,
  scene,
  zones,
  selectedZone,
  onSelectZone,
  onZoneTool,
  ver,
}: {
  ctx: Ctx;
  scene: SceneData | null;
  zones: ZoneView[];
  selectedZone: string | null;
  onSelectZone: (id: string | null) => void;
  onZoneTool: () => void;
  ver: number;
}) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const state = useMemo(() => readAudio(pub), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const ambiances = useMemo(() => [...ambiancesMap(mj).values()].sort((a, b) => a.name.localeCompare(b.name)), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const sounds = useMemo(() => allSounds(mj), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [editing, setEditing] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const zone = zones.find((z) => z.id === selectedZone) ?? null;

  async function importSound(file: File) {
    const fileId = await ctx.upload(file, `Son : ${file.name}`, 'son');
    if (!fileId) return;
    const name = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').slice(0, 40) || 'Son';
    const id = `son:${randomId(8)}`;
    soundsMap(mj).set(id, { id, name, fileId, kind: 'ambiance' });
    ctx.toast(`Son importé : ${name}`);
  }

  const soundSelect = (value: SoundRef | null, onChange: (r: SoundRef | null) => void, label: string, allowNone = false) => (
    <select
      aria-label={label}
      value={value ? value.fileId ?? value.soundId : ''}
      onChange={(e) => {
        const s = sounds.find((x) => (x.fileId ?? x.soundId) === e.target.value);
        onChange(s ? { soundId: s.soundId, fileId: s.fileId, name: s.name } : null);
      }}
    >
      {allowNone && <option value="">Aucun</option>}
      {sounds.map((s) => (
        <option key={s.fileId ?? s.soundId} value={s.fileId ?? s.soundId}>
          {s.name}
        </option>
      ))}
    </select>
  );

  return (
    <div className="fiche sons" data-testid="panneau-sons">
      <div className="titre petit-titre">En ce moment</div>
      <div className="dalle ambiance-courante">
        <span className="ambiance-nom" data-testid="ambiance-en-cours">{state.current ? state.current.name : 'Silence'}</span>
        {state.current && (
          <button className="btn btn-petit" onClick={() => launchAmbiance(pub, null)}>
            Arrêter en fondu
          </button>
        )}
      </div>
      <label className="champ" style={{ marginTop: 10 }}>
        <span>Volume général (pour toute la table) : {Math.round(state.master * 100)} %</span>
        <input type="range" min={0} max={1} step={0.05} value={state.master} onChange={(e) => audioMap(pub).set('master', Number(e.target.value))} aria-label="Volume général" />
      </label>

      <Sep />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div className="titre petit-titre">Ambiances</div>
        <button
          className="btn btn-petit"
          onClick={() => {
            const a: Ambiance = { id: randomId(8), name: 'Nouvelle ambiance', tracks: [] };
            ambiancesMap(mj).set(a.id, a);
            setEditing(a.id);
          }}
        >
          Nouvelle
        </button>
      </div>
      {scene && (
        <label className="champ" style={{ marginBottom: 10 }}>
          <span>Lancée avec la scène « {scene.name} »</span>
          <select value={scene.ambianceId ?? ''} onChange={(e) => updateScene(pub, scene.id, { ambianceId: e.target.value || null })} aria-label="Ambiance de la scène">
            <option value="">Aucune (on garde l’ambiance en cours)</option>
            {ambiances.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </label>
      )}
      <ul className="liste-ambiances">
        {ambiances.map((a) => (
          <li key={a.id} className={`dalle ${state.current?.id === a.id ? 'dalle-active' : ''}`}>
            <div className="ambiance-ligne">
              <span className="titre" style={{ flex: 1 }}>{a.name}</span>
              <span className="doux" style={{ fontSize: 14 }}>{a.tracks.length} piste{a.tracks.length > 1 ? 's' : ''}</span>
              <button className="btn btn-petit btn-rouge" onClick={() => launchAmbiance(pub, a)} data-testid={`lancer-${a.name}`}>
                Lancer
              </button>
              <button className="btn btn-petit" onClick={() => setEditing(editing === a.id ? null : a.id)} aria-expanded={editing === a.id}>
                {editing === a.id ? 'Fermer' : 'Modifier'}
              </button>
            </div>
            {editing === a.id && <AmbianceEditor ambiance={a} onChange={(next) => ambiancesMap(mj).set(a.id, next)} onDelete={() => ambiancesMap(mj).delete(a.id)} soundSelect={soundSelect} sounds={sounds} />}
          </li>
        ))}
      </ul>

      <Sep />
      <div className="titre petit-titre">Bruitages (touches 1 à 9)</div>
      <ul className="liste-bruitages">
        {state.board.map((slot, i) => (
          <li key={i} className="bruitage">
            <kbd>{i + 1}</kbd>
            {soundSelect(slot, (r) => setBoardSlot(pub, i, r), `Bruitage ${i + 1}`, true)}
            <button className="btn btn-petit" disabled={!slot} onClick={() => slot && playForAll(ctx, slot)} aria-label={`Jouer ${slot?.name ?? ''} pour tous`} title="Jouer pour toute la table">
              <span style={{ width: 14, height: 14, display: 'block' }}>{Icon.son()}</span>
            </button>
          </li>
        ))}
      </ul>

      <Sep />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div className="titre petit-titre">Zones sonores ({zones.length})</div>
        <button className="btn btn-petit" onClick={onZoneTool}>Tracer une zone (Z)</button>
      </div>
      {!zones.length && <p className="doux italique" style={{ fontSize: 15 }}>Outil Zone sonore : glisse sur la carte pour dessiner un cercle. Un son peut se déclencher quand un jeton entre, ou monter quand il s’approche.</p>}
      <ul className="liste-formes">
        {zones.map((z) => (
          <li key={z.id}>
            <button className={`dalle ${z.id === selectedZone ? 'dalle-active' : ''}`} style={{ width: '100%', textAlign: 'left' }} onClick={() => onSelectZone(z.id === selectedZone ? null : z.id)}>
              <span className="titre" style={{ fontSize: 15 }}>{z.name}</span> <span className="doux" style={{ fontSize: 14 }}>· {ZONE_MODE_LABELS[z.mode].toLowerCase()}</span>
            </button>
          </li>
        ))}
      </ul>
      {zone && (
        <div className="cadre-leger" data-testid="zone-choisie">
          <label className="champ">
            <span>Son</span>
            {soundSelect(zone, (r) => r && patchMapValue(soundZonesMap(pub), zone.id, { ...r }), 'Son de la zone')}
          </label>
          <label className="champ" style={{ marginTop: 8 }}>
            <span>Déclenchement</span>
            <select value={zone.mode} onChange={(e) => patchMapValue(soundZonesMap(pub), zone.id, { mode: e.target.value as ZoneMode, triggers: 0 })} aria-label="Déclenchement">
              {Object.entries(ZONE_MODE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <label className="champ" style={{ marginTop: 8 }}>
            <span>Volume : {Math.round(zone.volume * 100)} %</span>
            <input type="range" min={0} max={1} step={0.05} value={zone.volume} onChange={(e) => patchMapValue(soundZonesMap(pub), zone.id, { volume: Number(e.target.value) })} />
          </label>
          {zone.mode === 'entree' && <p className="doux" style={{ fontSize: 14 }}>{zone.triggers ? 'Déjà déclenchée.' : 'Pas encore déclenchée.'}</p>}
          <div className="fiche-actions">
            {zone.mode === 'entree' && zone.triggers > 0 && (
              <button className="btn btn-petit" onClick={() => patchMapValue(soundZonesMap(pub), zone.id, { triggers: 0 })}>Réarmer</button>
            )}
            <button className="btn btn-petit" onClick={() => { soundZonesMap(pub).delete(zone.id); onSelectZone(null); }}>Supprimer</button>
          </div>
        </div>
      )}

      <Sep />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div className="titre petit-titre">Bibliothèque de sons</div>
        <button className="btn btn-petit" onClick={() => fileRef.current?.click()}>Importer un son</button>
      </div>
      <p className="doux" style={{ fontSize: 14 }}>MP3, OGG ou WAV, 20 Mo au plus. Écoute : toi seul.</p>
      <ul className="liste-sons">
        {sounds.map((s) => (
          <li key={s.fileId ?? s.soundId} className="son-ligne">
            <button className="btn btn-petit" onClick={() => audio.preview(s)} aria-label={`Écouter ${s.name}`}>
              <span style={{ width: 14, height: 14, display: 'block' }}>{Icon.son()}</span>
            </button>
            <span style={{ flex: 1 }}>{s.name}</span>
            <span className="doux" style={{ fontSize: 13 }}>{s.builtin ? KIND_LABELS[s.kind] : 'importé'}</span>
            {!s.builtin && (
              <button className="btn btn-petit" aria-label={`Supprimer ${s.name}`} onClick={() => soundsMap(mj).delete(s.soundId)}>
                <span style={{ width: 14, height: 14, display: 'block' }}>{Icon.corbeille()}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <input
        ref={fileRef}
        type="file"
        accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav"
        hidden
        data-testid="import-son"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importSound(f);
        }}
      />
    </div>
  );
}

function AmbianceEditor({
  ambiance,
  onChange,
  onDelete,
  soundSelect,
  sounds,
}: {
  ambiance: Ambiance;
  onChange: (a: Ambiance) => void;
  onDelete: () => void;
  soundSelect: (v: SoundRef | null, f: (r: SoundRef | null) => void, label: string, none?: boolean) => ReactElement;
  sounds: (SoundRef & { kind: TrackKind })[];
}) {
  const setTrack = (id: string, patch: Partial<Track>) => onChange({ ...ambiance, tracks: ambiance.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  return (
    <div className="ambiance-edit">
      <label className="champ">
        <span>Nom</span>
        <input type="text" value={ambiance.name} maxLength={50} onChange={(e) => onChange({ ...ambiance, name: e.target.value })} />
      </label>
      {ambiance.tracks.map((t) => (
        <div key={t.id} className="piste">
          <div className="grille-2">
            {soundSelect(t, (r) => r && setTrack(t.id, { ...r }), 'Son de la piste')}
            <select value={t.kind} aria-label="Type de piste" onChange={(e) => {
              const kind = e.target.value as TrackKind;
              setTrack(t.id, { kind, loop: kind !== 'ponctuel' });
            }}>
              {Object.entries(KIND_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div className="piste-reglages">
            <label className="champ-ligne">
              <span>Volume</span>
              <input type="range" min={0} max={1} step={0.05} value={t.volume} onChange={(e) => setTrack(t.id, { volume: Number(e.target.value) })} />
            </label>
            {t.kind === 'ponctuel' ? (
              <label className="champ-ligne">
                <span>toutes les</span>
                <input type="number" min={1} max={600} value={t.min} onChange={(e) => setTrack(t.id, { min: Number(e.target.value) || 1 })} style={{ width: 56 }} />
                <span>à</span>
                <input type="number" min={1} max={600} value={t.max} onChange={(e) => setTrack(t.id, { max: Number(e.target.value) || 1 })} style={{ width: 56 }} />
                <span>s</span>
              </label>
            ) : (
              <>
                <label className="champ-ligne">
                  <span>Fondu</span>
                  <input type="number" min={0} max={20} step={0.5} value={t.fade} onChange={(e) => setTrack(t.id, { fade: Number(e.target.value) || 0 })} style={{ width: 56 }} />
                  <span>s</span>
                </label>
                <label className="case-a-cocher">
                  <input type="checkbox" checked={t.loop} onChange={(e) => setTrack(t.id, { loop: e.target.checked })} />
                  <span>Boucle</span>
                </label>
              </>
            )}
            <button className="btn btn-petit" aria-label="Retirer la piste" onClick={() => onChange({ ...ambiance, tracks: ambiance.tracks.filter((x) => x.id !== t.id) })}>
              <span style={{ width: 14, height: 14, display: 'block' }}>{Icon.corbeille()}</span>
            </button>
          </div>
        </div>
      ))}
      <div className="fiche-actions">
        <button
          className="btn btn-petit"
          onClick={() => {
            const s = sounds[0];
            if (s) onChange({ ...ambiance, tracks: [...ambiance.tracks, newTrack({ soundId: s.soundId, fileId: s.fileId, name: s.name }, s.kind)] });
          }}
        >
          Ajouter une piste
        </button>
        <button className="btn btn-petit" onClick={onDelete}>Supprimer l’ambiance</button>
      </div>
    </div>
  );
}

/** Réglage du volume personnel (chacun le sien, jamais partagé). */
export function VolumeButton() {
  const [open, setOpen] = useState(false);
  const v = useSyncExternalStore(
    (fn) => audio.subscribe(fn),
    () => audio.personal,
  );
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  return (
    <div className="volume-perso" ref={ref}>
      <button className="btn" onClick={() => setOpen(!open)} aria-label="Mon volume" title="Mon volume (n’agit que chez toi)" aria-expanded={open} data-testid="mon-volume">
        <span style={{ width: 20, height: 20, display: 'block' }}>{v === 0 ? Icon.sonCoupe() : Icon.son()}</span>
      </button>
      {open && (
        <div className="cadre volume-pop">
          <label className="champ">
            <span>Mon volume : {Math.round(v * 100)} %</span>
            <input type="range" min={0} max={1} step={0.05} value={v} onChange={(e) => audio.setPersonal(Number(e.target.value))} aria-label="Mon volume" data-testid="curseur-volume" />
          </label>
          <p className="doux" style={{ fontSize: 13, marginTop: 6 }}>N’agit que chez toi.</p>
        </div>
      )}
    </div>
  );
}
