import { useRef, useState } from 'react';
import { DOC_MJ, DOC_PUBLIC, SIZE_LABELS, WALL_LABELS, type FogMode, type GridType, type Participant, type SceneData, type SizeCategory, type TokenKind, type WallData, type WallKind } from '@squelette/shared';
import { clearFogShapes, createScene, deleteScene, resetExplored, setActiveScene, setHidden, updateScene, updateToken, type TokenView, type WallView } from '../state/model';
import { fr } from '../i18n/fr';
import { Icon } from '../ui/icons';
import { Medallion, Sep } from '../ui/kit';
import type { Ctx } from './Plateau';
import { DayNightSection, TokenLightSection } from './Lumieres';

/** Fiche courte du jeton sélectionné (la fiche complète arrive à l'étape 3). */
/** Niveaux de brouillard prêts à l'emploi : épaisseur de l'inconnu et de ce qui a déjà été vu. */
const FOG_LEVELS = [
  { label: 'Voile', opacity: 0.55, explored: 0.3, hint: 'On devine la carte sous un voile léger' },
  { label: 'Brume', opacity: 0.78, explored: 0.4, hint: 'Formes vagues, ce qui a été vu reste lisible' },
  { label: 'Épais', opacity: 0.92, explored: 0.5, hint: 'Presque rien ne se voit hors de la vue des jetons' },
  { label: 'Noir', opacity: 1, explored: 0.6, hint: 'Rien ne se voit hors de la vue des jetons' },
];

export function TokenPanel({ ctx, token, participants, canControl, onClose }: { ctx: Ctx; token: TokenView; participants: Participant[]; canControl: boolean; onClose: () => void }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ);
  const set = (patch: Record<string, unknown>) => updateToken(pub, mj, token.id, patch);
  const form = token.forms.find((f) => f.id === token.formId) ?? token.forms[0];
  const fileRef = useRef<HTMLInputElement>(null);
  const [formTarget, setFormTarget] = useState<string | null>(null);
  const owners = participants.filter((p) => token.owners.includes(p.id));

  async function setFormImage(file: File) {
    const fileId = await ctx.upload(file, `Image : ${file.name}`);
    if (!fileId || !formTarget) return;
    set({ forms: token.forms.map((f) => (f.id === formTarget ? { ...f, fileId } : f)), formSeq: formTarget === token.formId ? token.formSeq + 1 : token.formSeq });
  }

  return (
    <div className="fiche" data-testid="fiche-jeton">
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        <Medallion letter={token.name} kind={token.kind} image={form?.fileId ? ctx.url(form.fileId) : null} size={72} />
        <div style={{ minWidth: 0 }}>
          <div className="italique" style={{ color: token.kind === 'ennemi' ? 'var(--rouge)' : 'var(--texte-2)', fontSize: 16 }}>
            {fr.camps[token.kind]}
            {token.hidden ? ' · caché aux joueurs' : ''}
          </div>
          {ctx.isMj ? (
            <input className="nom-editable" type="text" value={token.name} maxLength={40} aria-label="Nom du jeton" onChange={(e) => set({ name: e.target.value })} />
          ) : (
            <h2 style={{ fontSize: 26, lineHeight: 1.1 }}>{token.name}</h2>
          )}
          <div className="doux" style={{ fontSize: 16 }}>Forme : {form?.name}</div>
        </div>
      </div>

      {ctx.isMj && (
        <>
          <div className="grille-2" style={{ marginTop: 18 }}>
            <label className="champ">
              <span>Camp</span>
              <select value={token.kind} onChange={(e) => set({ kind: e.target.value as TokenKind })}>
                {Object.entries(fr.camps).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="champ">
              <span>Taille</span>
              <select value={token.size} onChange={(e) => set({ size: e.target.value as SizeCategory })}>
                {Object.entries(SIZE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="champ" style={{ marginTop: 12 }}>
            <span>Rotation : {token.rotation}°</span>
            <input type="range" min={-180} max={180} step={15} value={token.rotation} onChange={(e) => set({ rotation: Number(e.target.value) })} />
          </label>
          <div className="grille-2" style={{ marginTop: 12, alignItems: 'end' }}>
            <label className="case-a-cocher">
              <input type="checkbox" checked={token.sight} onChange={(e) => set({ sight: e.target.checked })} />
              <span>Donne la vue à son joueur</span>
            </label>
            <label className="champ">
              <span>Vue jusqu’à (m, 0 = sans limite)</span>
              <input type="number" min={0} max={300} step={1.5} value={token.sightRange} disabled={!token.sight} onChange={(e) => set({ sightRange: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
          </div>
        </>
      )}
      {canControl && <TokenLightSection light={token.light} darkvision={token.darkvision} canEditVision={ctx.isMj} onChange={(patch) => set(patch)} />}

      <Sep />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span className="titre" style={{ fontSize: 16 }}>Formes</span>
        <span className="doux" style={{ fontSize: 15 }}>clic droit sur le jeton pour changer</span>
      </div>
      <ul className="liste-formes">
        {token.forms.map((f) => (
          <li key={f.id} className={`dalle ${f.id === token.formId ? 'dalle-active' : ''}`}>
            <Medallion letter={token.name} kind={token.kind} image={f.fileId ? ctx.url(f.fileId) : null} size={34} />
            {canControl ? (
              <input type="text" value={f.name} maxLength={24} aria-label="Nom de la forme" onChange={(e) => set({ forms: token.forms.map((x) => (x.id === f.id ? { ...x, name: e.target.value } : x)) })} />
            ) : (
              <span>{f.name}</span>
            )}
            {canControl && (
              <span className="actions-forme">
                <button className="btn btn-petit" title="Choisir l’image de cette forme" onClick={() => { setFormTarget(f.id); fileRef.current?.click(); }}>
                  Image
                </button>
                {f.id !== token.formId && (
                  <button className="btn btn-petit" onClick={() => set({ formId: f.id, formSeq: token.formSeq + 1 })}>
                    Prendre
                  </button>
                )}
                {token.forms.length > 1 && f.id !== token.formId && (
                  <button className="btn btn-petit" aria-label={`Supprimer la forme ${f.name}`} onClick={() => set({ forms: token.forms.filter((x) => x.id !== f.id) })}>
                    <span style={{ width: 14, height: 14, display: 'block' }}>{Icon.corbeille()}</span>
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
      {canControl && (
        <button className="btn btn-petit" style={{ marginTop: 8 }} onClick={() => set({ forms: [...token.forms, { id: Math.random().toString(36).slice(2, 10), name: `Forme ${token.forms.length + 1}`, fileId: null }] })}>
          Ajouter une forme
        </button>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void setFormImage(f);
        }}
      />

      <Sep />
      <div className="doux" style={{ fontSize: 16 }}>
        Contrôlé par : {owners.length ? owners.map((p) => p.pseudo).join(', ') : 'le MJ seul'}
      </div>

      <div className="fiche-actions">
        {ctx.isMj && mj && (
          <button className="btn" style={{ flex: 1 }} onClick={() => setHidden(pub, mj, token.id, !token.hidden)}>
            {token.hidden ? 'Révéler' : 'Cacher'}
          </button>
        )}
        <button className="btn" style={{ flex: 1 }} onClick={onClose}>
          Fermer
        </button>
      </div>
    </div>
  );
}

/** Panneau du MJ quand rien n'est sélectionné : scènes et grille. Pour les joueurs : ses jetons. */
export function ScenePanel({
  ctx,
  scenes,
  activeId,
  viewId,
  tokens,
  onView,
  onImportMap,
  onCreateMap,
  onAlign,
  onSelectToken,
  wallCount = 0,
  fogShapeCount = 0,
}: {
  ctx: Ctx;
  scenes: SceneData[];
  activeId: string | null;
  viewId: string | null;
  tokens: TokenView[];
  onView: (id: string) => void;
  onImportMap: () => void;
  onCreateMap: () => void;
  onAlign: () => void;
  onSelectToken: (id: string) => void;
  wallCount?: number;
  fogShapeCount?: number;
}) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ);
  const scene = scenes.find((s) => s.id === viewId);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  if (!ctx.isMj) {
    const mine = tokens.filter((t) => t.owners.includes(ctx.meId));
    return (
      <div className="fiche">
        <h2 style={{ fontSize: 24 }}>{scene?.name ?? 'Plateau'}</h2>
        {scene?.place && <p className="doux italique">{scene.place}</p>}
        <Sep />
        <div className="titre" style={{ fontSize: 16, marginBottom: 8 }}>Tes jetons</div>
        {mine.length === 0 && <p className="doux italique">Le MJ ne t’a pas encore confié de jeton. Tu peux mesurer et pointer sur la carte.</p>}
        {scene && scene.fogMode !== 'aucun' && (
          <p className="doux italique" style={{ fontSize: 15 }}>Le brouillard est actif : tu ne vois que ce que voient tes jetons. Les lieux déjà visités restent en gris.</p>
        )}
        <ul className="liste-formes">
          {mine.map((t) => (
            <li key={t.id}>
              <button className="dalle" style={{ display: 'flex', gap: 12, alignItems: 'center', width: '100%' }} onClick={() => onSelectToken(t.id)}>
                <Medallion letter={t.name} kind={t.kind} image={t.forms.find((f) => f.id === t.formId)?.fileId ? ctx.url(t.forms.find((f) => f.id === t.formId)!.fileId!) : null} size={34} />
                <span>{t.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <Sep />
        <p className="doux" style={{ fontSize: 15 }}>
          Glisse un de tes jetons pour le déplacer. Molette ou pincement pour zoomer, glisser le fond pour te déplacer. Touche <b>?</b> pour les raccourcis.
        </p>
      </div>
    );
  }

  const grid = scene?.grid;
  const setGrid = (patch: Partial<SceneData['grid']>) => scene && updateScene(pub, scene.id, { grid: { ...scene.grid, ...patch } });

  return (
    <div className="fiche">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h2 style={{ fontSize: 22 }}>Scènes</h2>
        <button className="btn btn-petit" onClick={() => onView(createScene(pub, `Scène ${scenes.length + 1}`))}>
          Nouvelle scène
        </button>
      </div>
      <ul className="liste-scenes">
        {scenes.map((s) => (
          <li key={s.id} className={`dalle ${s.id === viewId ? 'dalle-active' : ''}`}>
            <button className="scene-nom" onClick={() => onView(s.id)} title="Préparer cette scène (les joueurs ne la voient pas)">
              <span className="titre">{s.name}</span>
              <span className="doux italique" style={{ fontSize: 15 }}>
                {s.id === activeId ? 'montrée aux joueurs' : 'en préparation'} · {s.map ? 'carte posée' : 'sans carte'}
              </span>
            </button>
            {s.id !== activeId && (
              <button className="btn btn-petit" onClick={() => setActiveScene(pub, s.id)}>
                Montrer
              </button>
            )}
            {s.id !== activeId &&
              (confirmDelete === s.id ? (
                <button className="btn btn-petit btn-rouge" onClick={() => { deleteScene(pub, mj, s.id); setConfirmDelete(null); }}>
                  Sûr ?
                </button>
              ) : (
                <button className="btn btn-petit" aria-label={`Supprimer ${s.name}`} onClick={() => setConfirmDelete(s.id)}>
                  <span style={{ width: 14, height: 14, display: 'block' }}>{Icon.corbeille()}</span>
                </button>
              ))}
          </li>
        ))}
      </ul>

      {scene && grid && (
        <>
          <Sep />
          <div className="grille-2">
            <label className="champ">
              <span>Nom de la scène</span>
              <input type="text" value={scene.name} maxLength={60} onChange={(e) => updateScene(pub, scene.id, { name: e.target.value })} />
            </label>
            <label className="champ">
              <span>Lieu, ambiance</span>
              <input type="text" value={scene.place} maxLength={80} placeholder="nuit et pluie fine" onChange={(e) => updateScene(pub, scene.id, { place: e.target.value })} />
            </label>
          </div>
          <button className="btn" style={{ marginTop: 12, width: '100%' }} onClick={onCreateMap}>
            {scene.map ? 'Créer une autre carte' : 'Créer la carte'}
          </button>
          <button className="btn" style={{ marginTop: 8, width: '100%' }} onClick={onImportMap}>
            {scene.map ? 'Remplacer la carte' : 'Importer une carte'}
          </button>
          {scene.map && <p className="doux" style={{ fontSize: 15, marginTop: 6 }}>Carte de {scene.map.width} × {scene.map.height} px</p>}

          <Sep />
          <div className="titre" style={{ fontSize: 16, marginBottom: 8 }}>Grille</div>
          <div className="grille-2">
            <label className="champ">
              <span>Type</span>
              <select value={grid.type} onChange={(e) => setGrid({ type: e.target.value as GridType })}>
                <option value="carree">Carrée</option>
                <option value="hex">Hexagonale</option>
                <option value="aucune">Sans grille</option>
              </select>
            </label>
            <label className="champ">
              <span>Une case =</span>
              <select value={grid.unit} onChange={(e) => setGrid({ unit: Number(e.target.value) })}>
                <option value={1.5}>1,5 m</option>
                <option value={3}>3 m</option>
                <option value={1}>1 m</option>
                <option value={5}>5 m</option>
              </select>
            </label>
          </div>
          <label className="champ" style={{ marginTop: 10 }}>
            <span>Taille d’une case : {Math.round(grid.size)} px</span>
            <input type="range" min={20} max={300} step={1} value={grid.size} onChange={(e) => setGrid({ size: Number(e.target.value) })} />
          </label>
          <div className="grille-2" style={{ marginTop: 6 }}>
            <label className="champ">
              <span>Décalage horizontal</span>
              <input type="range" min={0} max={grid.size} step={1} value={grid.offsetX % grid.size} onChange={(e) => setGrid({ offsetX: Number(e.target.value) })} />
            </label>
            <label className="champ">
              <span>Décalage vertical</span>
              <input type="range" min={0} max={grid.size} step={1} value={grid.offsetY % grid.size} onChange={(e) => setGrid({ offsetY: Number(e.target.value) })} />
            </label>
          </div>
          <button className="btn" style={{ marginTop: 12, width: '100%' }} onClick={onAlign} disabled={grid.type === 'aucune'}>
            Aligner sur la carte en deux clics
          </button>

          <Sep />
          <div className="titre" style={{ fontSize: 16, marginBottom: 8 }}>Brouillard et vision</div>
          <label className="champ">
            <span>Brouillard</span>
            <select value={scene.fogMode} onChange={(e) => updateScene(pub, scene.id, { fogMode: e.target.value as FogMode })} data-testid="mode-brouillard">
              <option value="dynamique">Selon la vue des jetons (murs, portes)</option>
              <option value="manuel">À la main seulement</option>
              <option value="aucun">Aucun, tout est visible</option>
            </select>
          </label>
          {scene.fogMode !== 'aucun' && (
            <>
              <div className="niveaux-brouillard" role="group" aria-label="Épaisseur du brouillard" style={{ marginTop: 10 }}>
                {FOG_LEVELS.map((l) => (
                  <button
                    key={l.label}
                    className="btn btn-petit"
                    aria-pressed={Math.abs(scene.fogOpacity - l.opacity) < 0.01 && Math.abs(scene.fogExplored - l.explored) < 0.01}
                    title={l.hint}
                    onClick={() => updateScene(pub, scene.id, { fogOpacity: l.opacity, fogExplored: l.explored })}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              <div className="grille-2" style={{ marginTop: 10 }}>
                <label className="champ">
                  <span>Pour les joueurs : {Math.round(scene.fogOpacity * 100)} %</span>
                  <input type="range" min={0.3} max={1} step={0.05} value={scene.fogOpacity} onChange={(e) => updateScene(pub, scene.id, { fogOpacity: Number(e.target.value) })} aria-label="Opacité du brouillard pour les joueurs" />
                </label>
                <label className="champ">
                  <span>Pour toi : {Math.round(scene.mjFogOpacity * 100)} %</span>
                  <input type="range" min={0} max={0.8} step={0.05} value={scene.mjFogOpacity} onChange={(e) => updateScene(pub, scene.id, { mjFogOpacity: Number(e.target.value) })} aria-label="Opacité du brouillard pour le MJ" />
                </label>
              </div>
              {scene.fogMode === 'dynamique' && (
                <label className="champ" style={{ marginTop: 10 }}>
                  <span>Déjà vu par les joueurs : {Math.round(scene.fogExplored * 100)} % du brouillard</span>
                  <input type="range" min={0} max={1} step={0.05} value={scene.fogExplored} onChange={(e) => updateScene(pub, scene.id, { fogExplored: Number(e.target.value) })} aria-label="Brouillard sur les zones déjà vues" />
                </label>
              )}
              <label className="case-a-cocher" style={{ marginTop: 10 }}>
                <input type="checkbox" checked={scene.fogMist} onChange={(e) => updateScene(pub, scene.id, { fogMist: e.target.checked })} data-testid="brume-animee" />
                <span>Brume naturelle (volutes qui bougent, bords doux)</span>
              </label>
              <label className="case-a-cocher" style={{ marginTop: 10 }}>
                <input type="checkbox" checked={scene.playersOpenDoors} onChange={(e) => updateScene(pub, scene.id, { playersOpenDoors: e.target.checked })} />
                <span>Les joueurs ouvrent les portes proches de leurs jetons</span>
              </label>
              <p className="doux" style={{ fontSize: 15, marginTop: 6 }}>
                {wallCount} {wallCount > 1 ? 'murs' : 'mur'} · {fogShapeCount} {fogShapeCount > 1 ? 'zones tracées' : 'zone tracée'} à la main
              </p>
              <div className="grille-2" style={{ marginTop: 6 }}>
                <button className="btn btn-petit" onClick={() => resetExplored(pub, scene.id)}>Oublier l’exploration</button>
                <button className="btn btn-petit" onClick={() => clearFogShapes(pub, scene.id)} disabled={fogShapeCount === 0}>Effacer le tracé manuel</button>
              </div>
            </>
          )}

          <Sep />
          <DayNightSection scene={scene} onChange={(patch) => updateScene(pub, scene.id, patch)} />

          <Sep />
          <div className="titre" style={{ fontSize: 16, marginBottom: 8 }}>Jetons de la scène ({tokens.length})</div>
          <ul className="liste-formes">
            {tokens.map((t) => (
              <li key={t.id}>
                <button className="dalle" style={{ display: 'flex', gap: 12, alignItems: 'center', width: '100%', textAlign: 'left' }} onClick={() => onSelectToken(t.id)}>
                  <Medallion letter={t.name} kind={t.kind} size={30} />
                  <span style={{ flex: 1 }}>{t.name}</span>
                  {t.hidden && <span className="doux italique" style={{ fontSize: 15 }}>caché</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Panneau du mur ou de la porte sélectionné (outil Murs). */
export function WallPanel({ wall, onChange, onDelete, onClose }: { wall: WallView; onChange: (patch: Partial<WallData>) => void; onDelete: () => void; onClose: () => void }) {
  const len = Math.round(Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1));
  return (
    <div className="fiche" data-testid="fiche-mur">
      <h2 style={{ fontSize: 24 }}>{wall.kind === 'porte' ? 'Porte' : 'Mur'}</h2>
      <p className="doux" style={{ fontSize: 15 }}>Longueur : {len} px</p>
      <label className="champ" style={{ marginTop: 12 }}>
        <span>Type</span>
        <select value={wall.kind} onChange={(e) => onChange({ kind: e.target.value as WallKind })}>
          {Object.entries(WALL_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </label>
      {wall.kind === 'porte' && (
        <>
          <label className="case-a-cocher" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={!!wall.open} onChange={(e) => onChange({ open: e.target.checked })} />
            <span>Ouverte</span>
          </label>
          <label className="case-a-cocher" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={!!wall.locked} onChange={(e) => onChange({ locked: e.target.checked })} />
            <span>Verrouillée (les joueurs ne peuvent pas l’ouvrir)</span>
          </label>
        </>
      )}
      <div className="fiche-actions">
        <button className="btn" style={{ flex: 1 }} onClick={onDelete}>
          Supprimer
        </button>
        <button className="btn" style={{ flex: 1 }} onClick={onClose}>
          Fermer
        </button>
      </div>
      <p className="doux" style={{ fontSize: 15, marginTop: 10 }}>Touche Suppr pour effacer le mur sélectionné.</p>
    </div>
  );
}
