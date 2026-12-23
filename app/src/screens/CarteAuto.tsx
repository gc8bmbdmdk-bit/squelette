import { useEffect, useRef, useState } from 'react';
import { cleanMapPlan, DOC_MJ, DOC_PUBLIC, freeSpots, layoutLights, layoutMap, layoutWalls, MAP_CELL, onFloor, type MapLayout, type MapPlan, type SceneData } from '@squelette/shared';
import { useAiRun } from '../ai/client';
import { buildContext } from '../state/atelier';
import { prompterMap, readPrompter } from '../state/campaign';
import { addWalls, deleteWall, lightsMap, listLights, listTokens, listWalls, resetExplored, updateScene, updateToken } from '../state/model';
import { Modal } from '../ui/kit';
import { AiOff } from './Atelier';
import type { Ctx } from './Plateau';

/** Lumières posées par « Créer la carte » : reconnues à leur nom quand la carte est refaite. */
const LIGHT_PREFIX = 'Carte : ';
const SECRET_NOTE = 'Passage secret : ';

interface Drawn {
  layout: MapLayout;
  blob: Blob;
  url: string;
}

/** Dessine la carte dans un worker. `cancel` l'arrête. */
function paint(layout: MapLayout): { result: Promise<Blob>; cancel: () => void } {
  const worker = new Worker(new URL('../cartes/peintre.worker.ts', import.meta.url), { type: 'module' });
  const result = new Promise<Blob>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<Blob>) => resolve(e.data);
    worker.onerror = () => reject(new Error('dessin'));
    worker.postMessage(layout);
  }).finally(() => worker.terminate());
  return { result, cancel: () => worker.terminate() };
}

/**
 * « Créer la carte » : l'IA écrit un plan (salles, passages, objets), Squelette le dessine et pose
 * d'un coup la grille, les murs, les portes et les lumières. Rien ne change sur la scène avant « Utiliser ».
 */
export function MapMakerModal({ ctx, scene, onClose }: { ctx: Ctx; scene: SceneData; onClose: () => void }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const ai = useAiRun(ctx.tableId, ctx.key, ctx.refreshAi);
  const [wish, setWish] = useState('');
  const [plan, setPlan] = useState<MapPlan | null>(null);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [painting, setPainting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const url = useRef<string | null>(null);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      cancel.current?.();
      if (url.current) URL.revokeObjectURL(url.current);
    };
  }, []);

  const ready = !!ctx.aiStatus?.configured && !ctx.aiStatus.paused;
  const busy = ai.busy || painting || saving;
  const handWalls = listWalls(pub, scene.id).filter((w) => !w.auto).length;

  async function create() {
    setError(null);
    const context = [buildContext(ctx.client, { sceneId: scene.id }), scene.place && `Lieu de la scène : ${scene.place}`, plan && `Plan précédent, à améliorer :\n${JSON.stringify(plan)}`].filter(Boolean).join('\n');
    const raw = await ai.run({ task: 'carte', text: `Scène : ${scene.name}\n${wish.trim()}`.trim(), context });
    if (raw === null || closed.current) return;
    let next: MapPlan | null = null;
    try {
      next = cleanMapPlan(JSON.parse(raw));
    } catch {
      /* plan illisible */
    }
    if (!next) {
      setError("L'IA n'a pas rendu un plan utilisable. Réessaie.");
      return;
    }
    const layout = layoutMap(next);
    setPainting(true);
    const job = paint(layout);
    cancel.current = job.cancel;
    try {
      const blob = await job.result;
      if (closed.current) return;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      setPlan(next);
      setDrawn({ layout, blob, url: url.current });
      setWish('');
    } catch {
      setError('Le dessin de la carte a échoué. Réessaie.');
    } finally {
      setPainting(false);
    }
  }

  async function use() {
    if (!drawn) return;
    setSaving(true);
    const { layout, blob } = drawn;
    const fileId = await ctx.upload(new File([blob], 'carte.webp', { type: blob.type }), `Carte : ${scene.name}`);
    if (!fileId) {
      setSaving(false);
      return;
    }
    const sid = scene.id;
    const walls = layoutWalls(layout);
    const lights = layoutLights(layout);
    const unit = scene.grid.unit || 1.5;
    pub.transact(() => {
      updateScene(pub, sid, {
        map: { fileId, width: layout.cols * MAP_CELL, height: layout.rows * MAP_CELL },
        grid: { ...scene.grid, type: 'carree', size: MAP_CELL, offsetX: 0, offsetY: 0 },
        ...(walls.length && scene.fogMode === 'aucun' ? { fogMode: 'dynamique' as const } : {}),
      });
      // La carte précédente s'en va avec tout ce qui la suivait : murs, lumières posées par Squelette, zones explorées.
      for (const w of listWalls(pub, sid)) deleteWall(pub, w.id);
      for (const l of listLights(pub, sid)) if (l.name.startsWith(LIGHT_PREFIX)) lightsMap(pub).delete(l.id);
      resetExplored(pub, sid);
      addWalls(pub, walls.map((w) => ({ ...w, sceneId: sid })));
      lights.forEach((l, i) => {
        const half = Math.round(((l.range * unit) / 2) * 10) / 10;
        lightsMap(pub).set(`carte-${sid}-${i}`, { sceneId: sid, name: `${LIGHT_PREFIX}${l.type}`, x: l.x, y: l.y, bright: half, dim: half, color: l.color, flicker: true });
      });
    });
    // Un jeton qui se retrouverait dans la roche est ramené sur une case libre, près de l'arrivée.
    const spots = freeSpots(layout);
    for (const t of listTokens(pub, mj, sid)) {
      if (onFloor(layout, t.x, t.y)) continue;
      const spot = spots.shift();
      if (spot) updateToken(pub, mj, t.id, { ...spot, path: [], moveSeq: t.moveSeq + 1, movedBy: ctx.meId });
    }
    // Les passages secrets n'existent que dans les notes du MJ : pour les joueurs, ce sont des murs.
    const notes = readPrompter(mj, sid);
    const secrets = layout.doors.filter((d) => d.kind === 'secrete').map((d) => `${SECRET_NOTE}entre « ${d.de} » et « ${d.vers} ». S'ils le trouvent, efface le mur avec l'outil Murs.`);
    const si = [...notes.si.filter((n) => !n.startsWith(SECRET_NOTE)), ...secrets];
    if (si.length || notes.si.length) prompterMap(mj).set(sid, { ...notes, si });
    const doors = walls.filter((w) => w.kind === 'porte').length;
    ctx.toast(`Carte posée : ${walls.length - doors} murs, ${doors} portes, ${lights.length} lumières.${secrets.length ? ' Passage secret noté dans ton souffleur.' : ''}`);
    onClose();
  }

  const status = ai.busy ? 'L’IA écrit le plan de la scène…' : painting ? 'Squelette dessine la carte…' : saving ? 'Envoi de la carte…' : null;

  return (
    <Modal title="Créer la carte" onClose={saving ? undefined : onClose} wide>
      <div className="carte-auto" data-testid="carte-auto">
        <AiOff ctx={ctx} />
        {drawn && (
          <div className={`carte-auto-apercu ${painting || ai.busy ? 'en-attente' : ''}`} style={{ aspectRatio: `${drawn.layout.cols} / ${drawn.layout.rows}`, width: `min(100%, calc(52vh / var(--ui) * ${drawn.layout.cols / drawn.layout.rows}))` }}>
            <img src={drawn.url} alt={`Aperçu de la carte : ${drawn.layout.rooms.map((r) => r.nom).join(', ')}`} data-testid="carte-auto-image" />
            <i aria-hidden="true" style={{ backgroundSize: `${100 / drawn.layout.cols}% ${100 / drawn.layout.rows}%` }} />
          </div>
        )}
        {!drawn && (
          <p className="doux">
            L’IA imagine les lieux d’après « {scene.name} » et tes notes, puis Squelette les dessine. La grille, les murs, les portes et les lumières sont posés tout seuls.
          </p>
        )}
        <label className="champ">
          <span>{drawn ? 'Ce que tu veux changer' : 'Ce que tu veux voir (facultatif)'}</span>
          <textarea rows={2} maxLength={1000} value={wish} disabled={busy} placeholder={drawn ? 'une salle de plus au nord, moins de tombes' : 'une crypte inondée, trois salles, un autel au fond'} onChange={(e) => setWish(e.target.value)} data-testid="carte-auto-souhait" />
        </label>
        {(error || ai.error) && !busy && <p className="erreur" role="alert">{error ?? ai.error}</p>}
        {drawn && (scene.map || handWalls > 0) && <p className="doux">La carte actuelle de la scène et ses murs seront remplacés.</p>}
        <div className="carte-auto-actions">
          <span className="doux italique" role="status">{status}</span>
          {drawn ? (
            <>
              <button className="btn" disabled={busy || !ready} onClick={() => void create()}>Refaire</button>
              <button className="btn btn-rouge" disabled={busy} onClick={() => void use()} data-testid="carte-auto-utiliser">Utiliser cette carte</button>
            </>
          ) : (
            <button className="btn btn-rouge" disabled={busy || !ready} onClick={() => void create()} data-testid="carte-auto-creer">Créer la carte</button>
          )}
        </div>
      </div>
    </Modal>
  );
}
