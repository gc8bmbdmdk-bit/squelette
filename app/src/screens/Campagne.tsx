import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DOC_MJ,
  DOC_PUBLIC,
  formatDuration,
  JOURNAL_KIND_LABELS,
  linkBetween,
  nextStep,
  PLACE_TYPES,
  placeState,
  PLAY_STATE_LABELS,
  randomId,
  sceneState,
  UNIVERSE_KINDS,
  type Act,
  type Place,
  type PlaceType,
  type PublicJournalEntry,
  type PublicUniverseEntry,
  type SceneData,
  type UniverseEntry,
  type UniverseKind,
} from '@squelette/shared';
import {
  addJournal,
  currentAct,
  currentSession,
  deleteJournal,
  deleteUniverse,
  goToScene,
  journalPubArray,
  listActs,
  listUniverse,
  newAct,
  newUniverseEntry,
  readJournal,
  readProgress,
  readPrompter,
  renameSession,
  saveAct,
  saveUniverse,
  campaignMap,
  sessions,
  universMap,
  universPubMap,
  updateJournal,
} from '../state/campaign';
import { ambiancesMap } from '../state/ambiance';
import { createScene, listScenes, listTokens } from '../state/model';
import { Icon } from '../ui/icons';
import { Sep } from '../ui/kit';
import type { Ctx } from './Plateau';
import { Atelier, Generer } from './Atelier';

type Tab = 'deroule' | 'atelier' | 'generer' | 'univers' | 'journal' | 'resume';

/** Écran Campagne : Déroulé · Univers · Journal (MJ) ; Résumé · Univers (joueurs). */
export function CampaignScreen({ ctx, ver, onClose, onPrepare }: { ctx: Ctx; ver: number; onClose: () => void; onPrepare: (sceneId: string) => void }) {
  const [tab, setTab] = useState<Tab>(ctx.isMj ? 'deroule' : 'resume');
  const tabs: [Tab, string][] = ctx.isMj
    ? [['deroule', 'Déroulé'], ['atelier', 'Atelier'], ['generer', 'Générer'], ['univers', 'Univers'], ['journal', 'Journal']]
    : [['resume', 'Résumé de séance'], ['univers', 'Univers']];
  return (
    <div className="ui campagne-ecran" role="dialog" aria-label="Campagne" data-testid="campagne">
      <div className="cadre campagne-cadre">
        <header className="campagne-tete">
          <h2>Campagne</h2>
          <div className="onglets" role="tablist">
            {tabs.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} data-testid={`campagne-${id}`}>
                {label}
              </button>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          <SessionClock ctx={ctx} ver={ver} />
          <button className="btn" onClick={onClose} aria-label="Fermer la campagne">
            <span style={{ width: 18, height: 18, display: 'block' }}>{Icon.fermer()}</span>
          </button>
        </header>
        <div className="campagne-corps">
          {tab === 'deroule' && ctx.isMj && <Deroule ctx={ctx} ver={ver} onPrepare={onPrepare} />}
          {tab === 'atelier' && ctx.isMj && <Atelier ctx={ctx} ver={ver} onDeroule={() => setTab('deroule')} />}
          {tab === 'generer' && ctx.isMj && <Generer ctx={ctx} ver={ver} />}
          {tab === 'univers' && (ctx.isMj ? <UniverseMj ctx={ctx} ver={ver} /> : <UniversePlayer ctx={ctx} ver={ver} />)}
          {tab === 'journal' && ctx.isMj && <JournalMj ctx={ctx} ver={ver} />}
          {tab === 'resume' && <SessionSummary ctx={ctx} ver={ver} />}
        </div>
      </div>
    </div>
  );
}

function SessionClock({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const s = useMemo(() => currentSession(pub), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!s) return <span className="doux italique">Aucune séance commencée</span>;
  const running = !s.endedAt;
  return (
    <span className="doux" data-testid="duree-seance">
      {s.title} · {running ? 'depuis ' : ''}
      {formatDuration((s.endedAt ?? Date.now()) - s.startedAt)}
      {running ? '' : ' (terminée)'}
    </span>
  );
}

// ---------- Déroulé ----------

const CARD_W = 190;
const CARD_H = 92;

function Deroule({ ctx, ver, onPrepare }: { ctx: Ctx; ver: number; onPrepare: (sceneId: string) => void }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const acts = useMemo(() => listActs(mj), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useMemo(() => currentAct(mj), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const scenes = useMemo(() => listScenes(pub), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const progress = useMemo(() => readProgress(pub, mj), [pub, mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [selected, setSelected] = useState<string | null>(null);
  const [linkTo, setLinkTo] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; x: number; y: number } | null>(null);
  const mapRef = useRef<HTMLDivElement>(null);

  if (!act) {
    return (
      <div className="vide-centre">
        <p className="doux italique">Un acte rassemble des lieux reliés entre eux, chacun avec ses scènes.</p>
        <button className="btn btn-rouge" onClick={() => newAct(mj, 'Acte I')}>Créer le premier acte</button>
      </div>
    );
  }
  const place = act.places.find((p) => p.id === selected) ?? null;
  const save = (next: Act) => saveAct(mj, next);
  const setPlace = (id: string, patch: Partial<Place>) => save({ ...act, places: act.places.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const step = nextStep(act, progress);
  const currentPlace = act.places.find((p) => progress.activeSceneId && p.scenes.includes(progress.activeSceneId)) ?? null;

  function addPlace() {
    const n = act!.places.length;
    const p: Place = { id: randomId(8), name: `Lieu ${n + 1}`, type: 'ville', x: 30 + (n % 4) * (CARD_W + 50), y: 30 + Math.floor(n / 4) * (CARD_H + 70), scenes: [], notes: '', npcs: [] };
    save({ ...act!, places: [...act!.places, p] });
    setSelected(p.id);
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!drag || !mapRef.current) return;
    const r = mapRef.current.getBoundingClientRect();
    const z = r.width / mapRef.current.offsetWidth || 1;
    setDrag({ ...drag, x: Math.max(0, (e.clientX - r.left) / z + mapRef.current.scrollLeft - drag.dx), y: Math.max(0, (e.clientY - r.top) / z + mapRef.current.scrollTop - drag.dy) });
  }
  function onPointerUp() {
    if (drag) setPlace(drag.id, { x: Math.round(drag.x), y: Math.round(drag.y) });
    setDrag(null);
  }
  const pos = (p: Place) => (drag?.id === p.id ? { x: drag.x, y: drag.y } : { x: p.x, y: p.y });
  const width = Math.max(900, ...act.places.map((p) => pos(p).x + CARD_W + 40));
  const height = Math.max(380, ...act.places.map((p) => pos(p).y + CARD_H + 60));

  return (
    <div className="deroule">
      <div className="deroule-barre">
        <select value={act.id} onChange={(e) => campaignMap(mj).set('currentAct', e.target.value)} aria-label="Acte">
          {acts.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
        <input type="text" value={act.name} maxLength={50} onChange={(e) => save({ ...act, name: e.target.value })} aria-label="Nom de l’acte" style={{ width: 180 }} />
        <button className="btn btn-petit" onClick={() => newAct(mj, `Acte ${acts.length + 1}`)}>Nouvel acte</button>
        <button className="btn btn-petit" onClick={addPlace} data-testid="ajouter-lieu">Ajouter un lieu</button>
        <div style={{ flex: 1 }} />
        <NextSceneButtons ctx={ctx} step={step} />
      </div>
      <div className="deroule-milieu">
        <div className="carte-acte" ref={mapRef} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp} data-testid="carte-acte">
          <div style={{ position: 'relative', width, height }}>
            <svg className="liens-acte" width={width} height={height} aria-hidden="true">
              <defs>
                <marker id="fleche" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0L10 5L0 10z" fill="currentColor" />
                </marker>
              </defs>
              {act.links.map((l) => {
                const a = act.places.find((p) => p.id === l.from);
                const b = act.places.find((p) => p.id === l.to);
                if (!a || !b) return null;
                const pa = pos(a);
                const pb = pos(b);
                const x1 = pa.x + CARD_W;
                const y1 = pa.y + CARD_H / 2;
                const x2 = pb.x;
                const y2 = pb.y + CARD_H / 2;
                const taken = progress.taken.includes(l.id);
                const mx = (x1 + x2) / 2;
                return (
                  <g key={l.id} className={taken ? 'lien-pris' : ''}>
                    <path d={`M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2 - 4} ${y2}`} fill="none" stroke="currentColor" strokeWidth={taken ? 3 : 1.6} strokeDasharray={l.label && !taken ? '6 5' : undefined} markerEnd="url(#fleche)" />
                    {l.label && (
                      <text x={mx} y={(y1 + y2) / 2 - 8} textAnchor="middle" className="lien-texte">
                        {l.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            {act.places.map((p) => {
              const st = placeState(p, progress);
              const q = pos(p);
              return (
                <button
                  key={p.id}
                  className={`carte-lieu etat-${st} ${selected === p.id ? 'choisie' : ''}`}
                  style={{ left: q.x, top: q.y, width: CARD_W, height: CARD_H }}
                  onClick={() => setSelected(p.id)}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !mapRef.current) return;
                    const r = mapRef.current.getBoundingClientRect();
                    const z = r.width / mapRef.current.offsetWidth || 1;
                    const mx = (e.clientX - r.left) / z + mapRef.current.scrollLeft;
                    const my = (e.clientY - r.top) / z + mapRef.current.scrollTop;
                    setDrag({ id: p.id, dx: mx - p.x, dy: my - p.y, x: p.x, y: p.y });
                  }}
                  data-testid={`lieu-${p.name}`}
                >
                  <span className="lieu-type">{PLACE_TYPES[p.type]}</span>
                  <span className="lieu-nom">{p.name}</span>
                  <span className="lieu-pied">
                    <span className={`pastille-etat ${st}`} data-testid={`etat-${p.name}`}>{PLAY_STATE_LABELS[st]}</span>
                    <span className="doux">
                      {p.scenes.length} scène{p.scenes.length > 1 ? 's' : ''} · {p.npcs.length} PNJ
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <aside className="deroule-lieu">
          {!place ? (
            <p className="doux italique">Choisis un lieu pour voir et préparer ses scènes. Glisse les lieux pour les ranger.{currentPlace ? ` En ce moment : ${currentPlace.name}.` : ''}</p>
          ) : (
            <PlaceEditor
              ctx={ctx}
              act={act}
              place={place}
              scenes={scenes}
              progress={progress}
              onChange={(patch) => setPlace(place.id, patch)}
              onDelete={() => {
                save({ ...act, places: act.places.filter((p) => p.id !== place.id), links: act.links.filter((l) => l.from !== place.id && l.to !== place.id) });
                setSelected(null);
              }}
              onPrepare={onPrepare}
              linkTo={linkTo}
              setLinkTo={setLinkTo}
              linkLabel={linkLabel}
              setLinkLabel={setLinkLabel}
              onLink={() => {
                if (!linkTo || linkTo === place.id) return;
                save({ ...act, links: [...act.links.filter((l) => !(l.from === place.id && l.to === linkTo)), { id: randomId(8), from: place.id, to: linkTo, label: linkLabel.trim() }] });
                setLinkTo('');
                setLinkLabel('');
              }}
              onUnlink={(id) => save({ ...act, links: act.links.filter((l) => l.id !== id) })}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

/** « Passer à la scène suivante » : une scène, ou le choix entre les branches. */
export function NextSceneButtons({ ctx, step }: { ctx: Ctx; step: ReturnType<typeof nextStep> }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const scenes = listScenes(pub);
  const name = (id: string | null) => scenes.find((s) => s.id === id)?.name ?? '?';
  if (step.kind === 'fin') return <span className="doux italique">Fin de l’acte : plus de scène après celle-ci.</span>;
  if (step.kind === 'scene') {
    return (
      <button className="btn btn-rouge" onClick={() => goToScene(ctx.client, step.sceneId, step.linkId)} data-testid="passer-scene-suivante">
        Passer à la scène suivante : {name(step.sceneId)}
      </button>
    );
  }
  return (
    <span className="branches" data-testid="branches">
      <span className="doux">Quel chemin ?</span>
      {step.options.map((o) => (
        <button key={o.linkId} className="btn btn-rouge btn-petit" disabled={!o.sceneId} title={o.sceneId ? `Aller à ${name(o.sceneId)}` : 'Ce lieu n’a pas encore de scène'} onClick={() => o.sceneId && goToScene(ctx.client, o.sceneId, o.linkId)}>
          {o.label ? `${o.label} → ` : ''}
          {o.placeName}
        </button>
      ))}
    </span>
  );
}

function PlaceEditor({
  ctx,
  act,
  place,
  scenes,
  progress,
  onChange,
  onDelete,
  onPrepare,
  linkTo,
  setLinkTo,
  linkLabel,
  setLinkLabel,
  onLink,
  onUnlink,
}: {
  ctx: Ctx;
  act: Act;
  place: Place;
  scenes: SceneData[];
  progress: ReturnType<typeof readProgress>;
  onChange: (patch: Partial<Place>) => void;
  onDelete: () => void;
  onPrepare: (sceneId: string) => void;
  linkTo: string;
  setLinkTo: (v: string) => void;
  linkLabel: string;
  setLinkLabel: (v: string) => void;
  onLink: () => void;
  onUnlink: (id: string) => void;
}) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const [confirm, setConfirm] = useState(false);
  const used = new Set(act.places.flatMap((p) => p.scenes));
  const free = scenes.filter((s) => !used.has(s.id));
  const move = (i: number, d: number) => {
    const list = [...place.scenes];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    onChange({ scenes: list });
  };
  const outLinks = act.links.filter((l) => l.from === place.id);
  return (
    <div className="fiche" data-testid="lieu-choisi">
      <div className="grille-2">
        <label className="champ">
          <span>Nom du lieu</span>
          <input type="text" value={place.name} maxLength={50} onChange={(e) => onChange({ name: e.target.value })} aria-label="Nom du lieu" />
        </label>
        <label className="champ">
          <span>Type</span>
          <select value={place.type} onChange={(e) => onChange({ type: e.target.value as PlaceType })} aria-label="Type de lieu">
            {Object.entries(PLACE_TYPES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="champ" style={{ marginTop: 8 }}>
        <span>PNJ prévus (séparés par des virgules)</span>
        <input type="text" value={place.npcs.join(', ')} onChange={(e) => onChange({ npcs: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
      </label>

      <Sep />
      <div className="titre petit-titre">Scènes</div>
      <ol className="scenes-lieu">
        {place.scenes.map((id, i) => {
          const s = scenes.find((x) => x.id === id);
          if (!s) return null;
          const st = sceneState(id, progress);
          const tokens = listTokens(pub, mj, id).length;
          const notes = readPrompter(mj, id);
          const amb = s.ambianceId ? ambiancesMap(mj).get(s.ambianceId)?.name : null;
          return (
            <li key={id} className={`dalle scene-lieu etat-${st}`}>
              <div className="scene-lieu-tete">
                <span className="titre">
                  {i + 1}. {s.name}
                </span>
                <span className={`pastille-etat ${st}`}>{PLAY_STATE_LABELS[st]}</span>
              </div>
              <div className="doux scene-lieu-infos">
                {s.map ? 'carte posée' : 'sans carte'} · brouillard {s.fogMode === 'aucun' ? 'aucun' : s.fogMode === 'dynamique' ? `dynamique, ${Math.round(s.fogOpacity * 100)} %` : 'à la main'} · {amb ? `musique : ${amb}` : 'sans musique'} · {tokens} jeton{tokens > 1 ? 's' : ''} · {notes.lire.length + notes.si.length} note{notes.lire.length + notes.si.length > 1 ? 's' : ''} du souffleur
              </div>
              <div className="scene-lieu-actions">
                <button className="btn btn-petit" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Monter">↑</button>
                <button className="btn btn-petit" onClick={() => move(i, 1)} disabled={i === place.scenes.length - 1} aria-label="Descendre">↓</button>
                <button className="btn btn-petit" onClick={() => onPrepare(id)}>Préparer</button>
                {st !== 'en-cours' && (
                  <button className="btn btn-petit btn-rouge" onClick={() => goToScene(ctx.client, id)}>
                    Montrer
                  </button>
                )}
                <button className="btn btn-petit" onClick={() => onChange({ scenes: place.scenes.filter((x) => x !== id) })} aria-label={`Retirer ${s.name} du lieu`}>
                  Retirer
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="fiche-actions">
        <button
          className="btn btn-petit"
          onClick={() => {
            const id = createScene(pub, `${place.name} : scène ${place.scenes.length + 1}`, place.name);
            onChange({ scenes: [...place.scenes, id] });
          }}
          data-testid="nouvelle-scene-lieu"
        >
          Nouvelle scène ici
        </button>
        {free.length > 0 && (
          <select
            value=""
            aria-label="Ajouter une scène existante"
            onChange={(e) => e.target.value && onChange({ scenes: [...place.scenes, e.target.value] })}
          >
            <option value="">Ajouter une scène existante…</option>
            {free.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        )}
      </div>

      <Sep />
      <div className="titre petit-titre">Chemins depuis ce lieu</div>
      <ul className="liste-liens">
        {outLinks.map((l) => (
          <li key={l.id}>
            → {act.places.find((p) => p.id === l.to)?.name}
            {l.label ? <span className="italique doux"> ({l.label})</span> : null}
            <button className="btn btn-petit" onClick={() => onUnlink(l.id)} aria-label="Supprimer ce chemin">
              <span style={{ width: 12, height: 12, display: 'block' }}>{Icon.fermer()}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="grille-2" style={{ marginTop: 6 }}>
        <select value={linkTo} onChange={(e) => setLinkTo(e.target.value)} aria-label="Relier à">
          <option value="">Relier à…</option>
          {act.places.filter((p) => p.id !== place.id).map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <input type="text" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} placeholder="si Corvin est livré (facultatif)" aria-label="Condition du chemin" />
      </div>
      <button className="btn btn-petit" style={{ marginTop: 6 }} disabled={!linkTo} onClick={onLink}>
        Relier
      </button>
      {linkBetween(act, place.id, linkTo) && <p className="doux" style={{ fontSize: 13 }}>Ce chemin existe déjà : il sera remplacé.</p>}

      <Sep />
      <label className="champ">
        <span>Notes du lieu (MJ)</span>
        <textarea rows={3} value={place.notes} onChange={(e) => onChange({ notes: e.target.value })} />
      </label>
      <div className="fiche-actions">
        {confirm ? (
          <button className="btn btn-petit btn-rouge" onClick={onDelete}>Supprimer ce lieu ?</button>
        ) : (
          <button className="btn btn-petit" onClick={() => setConfirm(true)}>Supprimer le lieu</button>
        )}
      </div>
    </div>
  );
}

// ---------- Univers ----------

const KINDS = Object.keys(UNIVERSE_KINDS) as UniverseKind[];

function UniverseMj({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const all = useMemo(() => listUniverse(mj), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [kind, setKind] = useState<UniverseKind>('lieu');
  const [sel, setSel] = useState<string | null>(null);
  const list = all.filter((e) => e.kind === kind).sort((a, b) => (kind === 'evenement' ? a.order - b.order : a.name.localeCompare(b.name)));
  const entry = all.find((e) => e.id === sel) ?? null;
  const fileRef = useRef<HTMLInputElement>(null);
  // Relire la fiche dans le document : deux saisies rapprochées partiraient sinon de l'affichage précédent et l'une effacerait l'autre.
  const set = (patch: Partial<UniverseEntry>) => {
    const cur = sel ? universMap(mj).get(sel) : undefined;
    if (cur) saveUniverse(pub, mj, { ...cur, ...patch });
  };

  return (
    <div className="univers">
      <nav className="univers-types" aria-label="Types">
        {KINDS.map((k) => (
          <button key={k} className="dalle" aria-pressed={kind === k} onClick={() => { setKind(k); setSel(null); }}>
            {UNIVERSE_KINDS[k]} <span className="doux">{all.filter((e) => e.kind === k).length}</span>
          </button>
        ))}
      </nav>
      <div className="univers-liste">
        <button
          className="btn btn-petit"
          onClick={() => {
            const e = newUniverseEntry(kind, kind === 'evenement' ? 'Nouvel événement' : 'Sans nom', list.length ? Math.max(...list.map((x) => x.order)) + 1 : 0);
            saveUniverse(pub, mj, e);
            setSel(e.id);
          }}
          data-testid="univers-ajouter"
        >
          Ajouter
        </button>
        {kind === 'evenement' && list.length > 0 && (
          <p className="chronologie" data-testid="chronologie">
            {list.map((e, i) => (
              <span key={e.id}>
                {i > 0 && <span className="fleche-chrono"> → </span>}
                {e.name}
              </span>
            ))}
          </p>
        )}
        <ul>
          {list.map((e, i) => (
            <li key={e.id}>
              <button className={`dalle ${e.id === sel ? 'dalle-active' : ''}`} onClick={() => setSel(e.id)} style={{ width: '100%', textAlign: 'left' }}>
                <span>{e.name}</span>
                <span className={`pastille-connu ${e.known ? 'oui' : ''}`}>{e.known ? 'connu' : 'secret'}</span>
              </button>
              {kind === 'evenement' && (
                <span className="ordre">
                  <button className="btn btn-petit" disabled={i === 0} onClick={() => { const o = list[i - 1]; saveUniverse(pub, mj, { ...e, order: o.order }); saveUniverse(pub, mj, { ...o, order: e.order }); }} aria-label="Plus tôt">↑</button>
                  <button className="btn btn-petit" disabled={i === list.length - 1} onClick={() => { const o = list[i + 1]; saveUniverse(pub, mj, { ...e, order: o.order }); saveUniverse(pub, mj, { ...o, order: e.order }); }} aria-label="Plus tard">↓</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
      <div className="univers-fiche">
        {!entry ? (
          <p className="doux italique">Lieux, factions, PNJ, objets, documents, arcs et chronologie. Chaque fiche peut rester secrète ou être connue des joueurs ; le secret n’est jamais envoyé.</p>
        ) : (
          <div className="fiche" data-testid="fiche-univers">
            <div style={{ display: 'flex', gap: 14 }}>
              <button className="univers-image" onClick={() => fileRef.current?.click()} title="Choisir une image">
                {entry.image ? <img src={ctx.url(entry.image)} alt="" /> : <span className="doux">Image</span>}
              </button>
              <div style={{ flex: 1 }}>
                <input className="nom-editable" type="text" value={entry.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} aria-label="Nom" />
                <label className="case-a-cocher" style={{ marginTop: 6 }}>
                  <input type="checkbox" checked={entry.known} onChange={(e) => set({ known: e.target.checked })} data-testid="connu-joueurs" />
                  <span>Connu des joueurs</span>
                </label>
              </div>
            </div>
            <label className="champ" style={{ marginTop: 10 }}>
              <span>Ce que les joueurs peuvent savoir</span>
              <textarea rows={4} value={entry.text} onChange={(e) => set({ text: e.target.value })} aria-label="Texte connu" />
            </label>
            <label className="champ" style={{ marginTop: 10 }}>
              <span>Secret (toi seul)</span>
              <textarea rows={3} value={entry.secret} onChange={(e) => set({ secret: e.target.value })} aria-label="Secret" />
            </label>
            <div className="champ" style={{ marginTop: 10 }}>
              <span>Liens</span>
              <div className="puces">
                {entry.links.map((id) => {
                  const o = all.find((x) => x.id === id);
                  return o ? (
                    <button key={id} className="puce" onClick={() => set({ links: entry.links.filter((l) => l !== id) })} title="Retirer ce lien">
                      {o.name} ✕
                    </button>
                  ) : null;
                })}
                <select value="" onChange={(e) => e.target.value && set({ links: [...entry.links, e.target.value] })} aria-label="Ajouter un lien">
                  <option value="">Relier à…</option>
                  {all.filter((x) => x.id !== entry.id && !entry.links.includes(x.id)).map((x) => (
                    <option key={x.id} value={x.id}>{UNIVERSE_KINDS[x.kind]} · {x.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="fiche-actions">
              <button className="btn btn-petit" onClick={() => { deleteUniverse(pub, mj, entry.id); setSel(null); }}>Supprimer</button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                const id = await ctx.upload(f, `Image : ${f.name}`);
                if (id) set({ image: id });
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function UniversePlayer({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const all = useMemo(() => [...universPubMap(pub).values()], [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<string | null>(null);
  const entry = all.find((e) => e.id === sel) ?? null;
  if (!all.length) return <p className="doux italique vide-centre">Le MJ n’a encore rien révélé de cet univers.</p>;
  return (
    <div className="univers univers-joueur">
      <div className="univers-liste">
        {KINDS.filter((k) => all.some((e) => e.kind === k)).map((k) => (
          <div key={k}>
            <div className="titre petit-titre">{UNIVERSE_KINDS[k]}</div>
            {k === 'evenement' ? (
              <p className="chronologie">
                {all.filter((e) => e.kind === k).sort((a, b) => a.order - b.order).map((e, i) => (
                  <span key={e.id}>
                    {i > 0 && <span className="fleche-chrono"> → </span>}
                    <button className="lien-texte-btn" onClick={() => setSel(e.id)}>{e.name}</button>
                  </span>
                ))}
              </p>
            ) : (
              <ul>
                {all.filter((e) => e.kind === k).map((e) => (
                  <li key={e.id}>
                    <button className={`dalle ${e.id === sel ? 'dalle-active' : ''}`} style={{ width: '100%', textAlign: 'left' }} onClick={() => setSel(e.id)}>
                      {e.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <div className="univers-fiche">{entry ? <PublicEntry ctx={ctx} e={entry} all={all} onOpen={setSel} /> : <p className="doux italique">Choisis une fiche.</p>}</div>
    </div>
  );
}

function PublicEntry({ ctx, e, all, onOpen }: { ctx: Ctx; e: PublicUniverseEntry; all: PublicUniverseEntry[]; onOpen: (id: string) => void }) {
  return (
    <div className="fiche">
      {e.image && <img className="univers-grande-image" src={ctx.url(e.image)} alt="" />}
      <div className="doux italique">{UNIVERSE_KINDS[e.kind]}</div>
      <h2 style={{ fontSize: 26 }}>{e.name}</h2>
      <p className="texte-long">{e.text || '…'}</p>
      {e.links.length > 0 && (
        <div className="puces" style={{ marginTop: 10 }}>
          {e.links.map((id) => {
            const o = all.find((x) => x.id === id);
            return o ? (
              <button key={id} className="puce" onClick={() => onOpen(id)}>{o.name}</button>
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}

// ---------- Journal ----------

function JournalMj({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const entries = useMemo(() => readJournal(mj), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => sessions(mj), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = currentSession(pub);
  const [n, setN] = useState<number>(cur?.n ?? list[list.length - 1]?.n ?? 0);
  const [text, setText] = useState('');
  const [known, setKnown] = useState(true);
  const shown = entries.filter((e) => e.session === n);
  const session = list.find((s) => s.n === n);
  return (
    <div className="journal">
      <nav className="journal-seances" aria-label="Séances">
        {list.map((s) => (
          <button key={s.n} className="dalle" aria-pressed={s.n === n} onClick={() => setN(s.n)}>
            <span className="titre">{s.title}</span>
            <span className="doux" style={{ fontSize: 13 }}>{new Date(s.startedAt).toLocaleDateString('fr-FR')}{s.endedAt ? ` · ${formatDuration(s.endedAt - s.startedAt)}` : ' · en cours'}</span>
          </button>
        ))}
        <button className="dalle" aria-pressed={n === 0} onClick={() => setN(0)}>
          <span className="titre">Hors séance</span>
        </button>
      </nav>
      <div className="journal-entrees">
        {session && (
          <input className="nom-editable" type="text" value={session.title} maxLength={60} onChange={(e) => renameSession(pub, mj, session.n, e.target.value)} aria-label="Titre de la séance" />
        )}
        <form
          className="journal-ajout"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            addJournal(ctx.client, { kind: 'note', text: text.trim(), known });
            setText('');
          }}
        >
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Une note pour le journal…" aria-label="Nouvelle note" maxLength={600} />
          <label className="case-a-cocher">
            <input type="checkbox" checked={known} onChange={(e) => setKnown(e.target.checked)} />
            <span>Connue des joueurs</span>
          </label>
          <button className="btn btn-petit" type="submit">Noter</button>
        </form>
        {!shown.length && <p className="doux italique">Rien pour l’instant. Le plateau note seul les coups critiques, les créatures vaincues, les documents envoyés, les arcs et les scènes.</p>}
        <ul data-testid="journal-mj">
          {shown.map((e) => (
            <li key={e.id} className={`entree-journal ${e.known ? '' : 'secrete'}`}>
              <span className="heure">{new Date(e.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="genre">{JOURNAL_KIND_LABELS[e.kind]}</span>
              <span className="texte">{e.text}</span>
              <button className="btn btn-petit" onClick={() => updateJournal(pub, mj, e.id, { known: !e.known })} title={e.known ? 'Rendre secrète' : 'Montrer aux joueurs'}>
                {e.known ? 'connue' : 'secrète'}
              </button>
              <button className="btn btn-petit" onClick={() => deleteJournal(pub, mj, e.id)} aria-label="Supprimer">
                <span style={{ width: 12, height: 12, display: 'block' }}>{Icon.corbeille()}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Résumé de séance des joueurs : seulement les notes « connues des joueurs ». */
export function SessionSummary({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const entries = useMemo(() => journalPubArray(pub).toArray(), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = currentSession(pub);
  const groups = new Map<number, PublicJournalEntry[]>();
  for (const e of entries) groups.set(e.session, [...(groups.get(e.session) ?? []), e]);
  const order = [...groups.keys()].sort((a, b) => b - a);
  if (!entries.length) return <p className="doux italique vide-centre">Le résumé se remplit au fil de la séance.</p>;
  return (
    <div className="resume" data-testid="resume-seance">
      {order.map((n) => (
        <section key={n}>
          <h3>{n === 0 ? 'Avant les séances' : cur?.n === n ? cur.title : `Séance ${n}`}</h3>
          <ul>
            {groups.get(n)!.map((e) => (
              <li key={e.id} className="entree-journal">
                <span className="heure">{new Date(e.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="genre">{JOURNAL_KIND_LABELS[e.kind]}</span>
                <span className="texte">{e.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
