import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DOC_MJ,
  DOC_PUBLIC,
  gridFromTwoClicks,
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  type Point,
  type TokenKind,
  type SizeCategory,
  type WallKind,
  WALL_LABELS,
} from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { api, ApiError, fileUrl, uploadFile } from '../net/api';
import { Board, type FogConfig, type Tool, type ToolOptions } from '../board/Board';
import { useDocs, useSnapshot } from '../state/hooks';
import {
  activeSceneId,
  addFogShape,
  addToken,
  addWalls,
  deleteWall,
  exploredFor,
  exploredKey,
  exploredMap,
  listFogShapes,
  listWalls,
  updateWall,
  createScene,
  listScenes,
  listTokens,
  newToken,
  updateScene,
  updateToken,
  type TokenView,
} from '../state/model';
import * as model from '../state/model';
import { prefs } from '../state/prefs';
import { errText, fr } from '../i18n/fr';
import { Icon, Losange } from '../ui/icons';
import { Medallion } from '../ui/kit';
import { TokenMenu } from './TokenMenu';
import { ScenePanel, TokenPanel, WallPanel } from './Panels';
import { AddTokenModal, EndSessionModal, MjLinkModal, OptionsModal, ShortcutsModal, WaitingRoom } from './Modals';

export interface Ctx {
  client: SyncClient;
  isMj: boolean;
  meId: string;
  tableId: string;
  key: string;
  readToken: string;
  url: (fileId: string) => string;
  toast: (text: string) => void;
  upload: (file: File, label: string) => Promise<string | null>;
}

const TOOLS: { id: Tool; label: string; key: string; icon: keyof typeof Icon; mjOnly?: boolean }[] = [
  { id: 'select', label: 'Déplacer (V)', key: 'v', icon: 'deplacer' },
  { id: 'measure', label: 'Mesurer (M)', key: 'm', icon: 'mesurer' },
  { id: 'ping', label: 'Pointer pour tous (P, ou Alt + clic)', key: 'p', icon: 'pointer' },
  { id: 'walls', label: 'Murs et portes (W)', key: 'w', icon: 'mur', mjOnly: true },
  { id: 'fog', label: 'Brouillard à la main (B)', key: 'b', icon: 'brouillard', mjOnly: true },
  { id: 'align', label: 'Aligner la grille en deux clics (G)', key: 'g', icon: 'grille', mjOnly: true },
];

const WALL_KINDS: WallKind[] = ['plein', 'fenetre', 'rideau', 'porte'];
const WALL_HINTS: Record<WallKind, string> = {
  plein: 'bloque la vue et le passage',
  fenetre: 'on voit à travers, on ne passe pas',
  rideau: 'on passe, on ne voit pas à travers',
  porte: 'clic pour ouvrir ou fermer',
};

export function Plateau({ client, isNew }: { client: SyncClient; isNew: boolean }) {
  const snap = useSnapshot(client);
  const me = snap.me;
  const isMj = me?.role === 'mj';
  const isSpectator = me?.role === 'spectateur';
  const pub = client.doc(DOC_PUBLIC);
  const mj = isMj ? client.doc(DOC_MJ) : undefined;
  const ver = useDocs([pub, mj]);

  const boardEl = useRef<HTMLDivElement>(null);
  const boardRef = useRef<Board | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [viewSceneId, setViewSceneId] = useState<string | null>(null);
  const [modal, setModal] = useState<null | 'options' | 'add' | 'fin' | 'raccourcis'>(null);
  const [showBackup, setShowBackup] = useState(false);
  const [waitingDismissed, setWaitingDismissed] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [uploads, setUploads] = useState<{ id: number; label: string; f: number }[]>([]);
  const [wallKind, setWallKind] = useState<WallKind>('plein');
  const wallKindRef = useRef(wallKind);
  wallKindRef.current = wallKind;
  const [toolOpts, setToolOpts] = useState<ToolOptions>({ fogOp: 'reveler', fogShape: 'pinceau', brushRadius: 60 });
  const [selectedWall, setSelectedWall] = useState<string | null>(null);
  /** Vue joueurs du MJ : '' = sa propre vue, 'tous' = tous les joueurs, sinon l'id d'un joueur. */
  const [viewAs, setViewAs] = useState<string>('');

  const toast = useCallback((text: string) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const url = useCallback((fileId: string) => fileUrl(client.tableId, fileId, client.snapshot.readToken), [client]);

  const upload = useCallback(
    async (file: File, label: string): Promise<string | null> => {
      if (!IMAGE_TYPES.includes(file.type)) {
        toast(errText('type-non-gere'));
        return null;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        toast(errText('fichier-trop-gros'));
        return null;
      }
      const id = Math.random();
      setUploads((u) => [...u, { id, label, f: 0 }]);
      try {
        return await uploadFile(client.tableId, client.keyValue, file, (f) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, f } : x))));
      } catch (e) {
        toast(errText(e instanceof ApiError ? e.code : 'erreur'));
        return null;
      } finally {
        setUploads((u) => u.filter((x) => x.id !== id));
      }
    },
    [client, toast],
  );

  const ctx: Ctx = { client, isMj, meId: me?.id ?? '', tableId: client.tableId, key: client.keyValue, readToken: snap.readToken, url, toast, upload };

  // ----- Scènes -----
  const scenes = pub ? listScenes(pub) : [];
  const active = pub ? activeSceneId(pub) : null;
  const sceneId = isMj ? (viewSceneId && scenes.some((s) => s.id === viewSceneId) ? viewSceneId : active) : active;
  const scene = scenes.find((s) => s.id === sceneId) ?? null;
  const activeScene = scenes.find((s) => s.id === active) ?? null;
  const tokens = useMemo(() => (pub && sceneId ? listTokens(pub, mj, sceneId) : []), [pub, mj, sceneId, ver]);
  const tokensRef = useRef<TokenView[]>([]);
  tokensRef.current = tokens;
  const walls = useMemo(() => (pub && sceneId ? listWalls(pub, sceneId) : []), [pub, sceneId, ver]);
  const fogShapes = useMemo(() => (pub && sceneId ? listFogShapes(pub, sceneId) : []), [pub, sceneId, ver]);
  const players = snap.participants.filter((p) => p.role === 'joueur');
  const viewAsValid = isMj && viewAs && (viewAs === 'tous' || players.some((p) => p.id === viewAs)) ? viewAs : '';
  const shownTokens = useMemo(() => (viewAsValid ? tokens.filter((t) => !t.hidden) : tokens), [tokens, viewAsValid]);
  const selectedWallView = walls.find((w) => w.id === selectedWall) ?? null;
  const selectedToken = tokens.find((t) => t.id === selected) ?? null;

  // Le MJ suit la scène active quand elle change (scène suivante).
  const lastActive = useRef(active);
  useEffect(() => {
    if (active !== lastActive.current) {
      lastActive.current = active;
      setViewSceneId(null);
      setSelected(null);
    }
  }, [active]);

  // Première ouverture d'une table vide : une scène de départ.
  const pubSynced = snap.synced.includes(DOC_PUBLIC);
  useEffect(() => {
    if (isMj && pub && pubSynced && listScenes(pub).length === 0) createScene(pub, 'Première scène', '');
  }, [isMj, pub, pubSynced]);

  // Rappel de sauvegarde du lien MJ
  useEffect(() => {
    if (isMj && isNew && !prefs.backupConfirmed(client.tableId)) setShowBackup(true);
  }, [isMj, isNew, client.tableId]);
  const backupPending = isMj && !prefs.backupConfirmed(client.tableId);

  const canControl = useCallback(
    (t: TokenView) => {
      const m = client.snapshot.me;
      if (!m || m.role === 'spectateur') return false;
      return m.role === 'mj' || t.owners.includes(m.id);
    },
    [client],
  );

  // ----- Brouillard : zones explorées (enregistrées par le joueur, regroupées) -----
  const exploredPending = useRef<string | null>(null);
  const exploredTimer = useRef<number | null>(null);
  const flushExplored = () => {
    exploredTimer.current = null;
    const b64 = exploredPending.current;
    exploredPending.current = null;
    const p = client.doc(DOC_PUBLIC);
    const sc = boardScene.current;
    const m = client.snapshot.me;
    if (!b64 || !p || !sc || !m || m.role !== 'joueur') return;
    const k = exploredKey(sc.id, m.id);
    if (exploredMap(p).get(k) !== b64) exploredMap(p).set(k, b64);
  };
  useEffect(() => () => {
    if (exploredTimer.current) {
      clearTimeout(exploredTimer.current);
      flushExplored();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ----- Portes -----
  const doorClick = useRef((_id: string) => {});
  doorClick.current = (id: string) => {
    const p = client.doc(DOC_PUBLIC);
    // Lu dans le document (et non dans le dernier rendu) : deux clics rapides font bien ouvrir puis fermer.
    const w = p ? model.wallsMap(p).get(id) : undefined;
    const m = client.snapshot.me;
    if (!p || !w || !m || !scene) return;
    if (m.role === 'mj') {
      updateWall(p, id, { open: !w.open });
      return;
    }
    if (m.role !== 'joueur') return;
    if (w.locked) return toast('Cette porte est verrouillée.');
    if (!scene.playersOpenDoors) return toast('Seul le MJ ouvre les portes ici.');
    const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
    const reach = scene.grid.size * 2;
    const near = tokensRef.current.some((t) => t.owners.includes(m.id) && Math.hypot(t.x - mid.x, t.y - mid.y) <= reach);
    if (!near) return toast('Approche un de tes jetons de la porte pour l’ouvrir.');
    updateWall(p, id, { open: !w.open });
  };

  // ----- Plateau Pixi -----
  useEffect(() => {
    if (!boardEl.current || !me) return;
    const board = new Board(
      boardEl.current,
      {
        canControl,
        onSelect: (id) => {
          setSelected(id);
          setMenu(null);
          if (id) setPanelOpen(true);
        },
        onContextMenu: (id, x, y) => setMenu({ id, x, y }),
        onMoveEnd: (id, path, final) => {
          const p = client.doc(DOC_PUBLIC);
          if (!p) return;
          const t = tokensRef.current.find((x) => x.id === id);
          updateToken(p, client.doc(DOC_MJ), id, { x: final.x, y: final.y, path, moveSeq: (t?.moveSeq ?? 0) + 1, movedBy: client.snapshot.me?.id ?? '' });
        },
        onPing: (p) => client.sendEphemeral({ kind: 'ping', x: p.x, y: p.y, color: client.snapshot.me?.color ?? '#c8143a', pseudo: client.snapshot.me?.pseudo ?? '' }),
        onMeasure: (points) => client.sendEphemeral({ kind: 'measure', points, color: client.snapshot.me?.color ?? '#d3d6db' }),
        onAlign: (a, b) => {
          const p = client.doc(DOC_PUBLIC);
          const sc = boardScene.current;
          if (p && sc) {
            updateScene(p, sc.id, { grid: gridFromTwoClicks(a, b, sc.grid) });
            toast('Grille alignée sur la case choisie.');
          }
          setTool('select');
        },
        onDropFile: (file, pt) => void dropFile.current(file, pt),
        fileUrl: (id) => fileUrl(client.tableId, id, client.snapshot.readToken),
        canPassWalls: () => client.snapshot.me?.role === 'mj',
        onExplored: (b64) => {
          exploredPending.current = b64;
          if (exploredTimer.current) return;
          exploredTimer.current = window.setTimeout(flushExplored, 1500);
        },
        onDoorClick: (id) => doorClick.current(id),
        onWallSegment: (a, b) => {
          const p = client.doc(DOC_PUBLIC);
          const sc = boardScene.current;
          if (!p || !sc) return;
          const r = (n: number) => Math.round(n * 10) / 10;
          addWalls(p, [{ sceneId: sc.id, x1: r(a.x), y1: r(a.y), x2: r(b.x), y2: r(b.y), kind: wallKindRef.current, open: false, locked: false }]);
          if (sc.fogMode === 'aucun') {
            updateScene(p, sc.id, { fogMode: 'dynamique' });
            toast('Brouillard activé : les joueurs ne voient plus que ce que voient leurs jetons.');
          }
        },
        onWallSelect: (id) => {
          setSelectedWall(id);
          if (id) {
            setSelected(null);
            setPanelOpen(true);
          }
        },
        onFogShape: (shape) => {
          const p = client.doc(DOC_PUBLIC);
          const sc = boardScene.current;
          if (p && sc) addFogShape(p, { ...shape, sceneId: sc.id });
        },
      },
      me.id,
    );
    boardRef.current = board;
    (window as unknown as { __board?: Board }).__board = board;
    (window as unknown as { __model?: unknown }).__model = model;
    const off = client.onEphemeral((from, data) => {
      const who = client.snapshot.participants.find((p) => p.id === from);
      if (data.kind === 'ping') board.showPing({ x: data.x, y: data.y }, data.color, data.pseudo || who?.pseudo || '');
      if (data.kind === 'measure') board.showRemoteMeasure(from, data.points, data.color);
    });
    return () => {
      off();
      board.destroy();
      boardRef.current = null;
    };
  }, [me?.id, client, canControl, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  const boardScene = useRef(scene);
  boardScene.current = scene;
  useEffect(() => {
    void boardRef.current?.setScene(scene);
  }, [scene?.id, scene?.map?.fileId, JSON.stringify(scene?.grid), me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    void boardRef.current?.setTokens(shownTokens);
  }, [shownTokens, me?.id]);
  useEffect(() => {
    boardRef.current?.setWalls(walls);
  }, [walls, me?.id]);
  useEffect(() => {
    boardRef.current?.setSelectedWall(selectedWall);
  }, [selectedWall, me?.id]);
  useEffect(() => {
    boardRef.current?.setToolOptions(toolOpts);
  }, [toolOpts, me?.id]);
  useEffect(() => {
    if (tool !== 'walls') {
      boardRef.current?.endChain();
      setSelectedWall(null);
    }
    if (tool !== 'fog') boardRef.current?.cancelDraft();
  }, [tool]);

  // Configuration du brouillard selon qui regarde.
  const fogCfg = useMemo((): FogConfig | null => {
    if (!pub || !scene || !me) return null;
    const base = { mode: scene.fogMode, shapes: fogShapes };
    if (!isMj) {
      return { ...base, opacity: scene.fogOpacity, viewers: [me.id], explored: exploredFor(pub, scene.id, [me.id]), record: me.role === 'joueur', showWalls: false, hideUnseen: true };
    }
    if (viewAsValid) {
      const ids = viewAsValid === 'tous' ? players.map((p) => p.id) : [viewAsValid];
      return { ...base, opacity: scene.fogOpacity, viewers: ids, explored: exploredFor(pub, scene.id, ids), record: false, showWalls: false, hideUnseen: true };
    }
    return { ...base, opacity: scene.mjFogOpacity, viewers: 'owned', explored: exploredFor(pub, scene.id, players.map((p) => p.id)), record: false, showWalls: true, hideUnseen: false };
  }, [pub, scene, me, isMj, viewAsValid, fogShapes, ver, players.map((p) => p.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (fogCfg) boardRef.current?.setFogConfig(fogCfg);
  }, [fogCfg, me?.id]);
  useEffect(() => {
    void boardRef.current?.setTool(tool);
  }, [tool, me?.id]);
  useEffect(() => {
    boardRef.current?.setSelected(selected);
  }, [selected]);

  // ----- Fichiers déposés sur la carte : un jeton avec cette image -----
  const dropFile = useRef(async (_f: File, _p: Point) => {});
  dropFile.current = async (file: File, p: Point) => {
    if (!isMj || !pub || !scene) return;
    const fileId = await upload(file, file.name);
    if (!fileId) return;
    const name = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ').slice(0, 40) || 'Jeton';
    const at = boardRef.current?.snap(p) ?? p;
    const id = addToken(pub, newToken(scene.id, { name, x: at.x, y: at.y, forms: [{ id: 'normale', name: 'Normale', fileId }] }));
    setSelected(id);
  };

  async function importMap(file: File) {
    if (!pub) return;
    let sc = scene;
    if (!sc) {
      const id = createScene(pub, 'Première scène');
      sc = listScenes(pub).find((s) => s.id === id) ?? null;
    }
    if (!sc) return;
    let dims: { width: number; height: number };
    try {
      const bmp = await createImageBitmap(file);
      dims = { width: bmp.width, height: bmp.height };
      bmp.close();
    } catch {
      toast(errText('type-non-gere'));
      return;
    }
    const fileId = await upload(file, `Carte : ${file.name}`);
    if (!fileId) return;
    updateScene(pub, sc.id, { map: { fileId, ...dims } });
    toast(`Carte importée (${dims.width} × ${dims.height} px).`);
  }
  const mapInput = useRef<HTMLInputElement>(null);

  function addTokenFromModal(data: { name: string; kind: TokenKind; size: SizeCategory; fileId: string | null; hidden: boolean }) {
    if (!pub || !scene) return;
    const c = boardRef.current?.snap(boardRef.current.center(), data.size) ?? { x: 300, y: 300 };
    const doc = data.hidden && mj ? mj : pub;
    const id = addToken(doc, newToken(scene.id, { name: data.name, kind: data.kind, size: data.size, x: c.x, y: c.y, forms: [{ id: 'normale', name: 'Normale', fileId: data.fileId }] }));
    setSelected(id);
    setModal(null);
  }

  function nextScene() {
    if (!pub || scenes.length < 2) return;
    const i = scenes.findIndex((s) => s.id === active);
    const next = scenes[(i + 1) % scenes.length];
    pub.transact(() => pub.getMap('table').set('activeSceneId', next.id));
    toast(`Scène suivante : ${next.name}`);
  }

  async function setSession(activeSession: boolean) {
    try {
      await api.admin(client.tableId, client.keyValue, { action: 'session', active: activeSession });
      if (!activeSession) setModal('fin');
      else setWaitingDismissed(true);
    } catch (e) {
      toast(errText(e instanceof ApiError ? e.code : 'erreur'));
    }
  }

  // ----- Clavier -----
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const selectedWallRef = useRef(selectedWall);
  selectedWallRef.current = selectedWall;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (modal) return;
      if (e.key === 'Escape') {
        setMenu(null);
        setSelected(null);
        setSelectedWall(null);
        if (toolRef.current === 'walls' || toolRef.current === 'fog') {
          // Premier Échap : on termine le tracé en cours ; l'outil reste actif.
          if (boardRef.current?.hasDraft()) {
            boardRef.current.endChain();
            boardRef.current.cancelDraft();
            return;
          }
        }
        setTool('select');
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedWallRef.current && isMj) {
        const p = client.doc(DOC_PUBLIC);
        if (p) deleteWall(p, selectedWallRef.current);
        setSelectedWall(null);
        return;
      }
      if (e.key === '?') return setModal('raccourcis');
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase() && (!x.mjOnly || isMj));
      if (t && !isSpectator) setTool(t.id);
      if (e.key === 'f') boardRef.current?.fit();
      if (e.key === '+' || e.key === '=') boardRef.current?.zoomBy(0.25);
      if (e.key === '-') boardRef.current?.zoomBy(-0.2);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, isMj, isSpectator]);

  const sessionActive = snap.sessionActive;
  const showWaiting = !sessionActive && !waitingDismissed && !!me && !showBackup;
  const preparing = isMj && scene && active && scene.id !== active;

  return (
    <div className="plateau">
      <header className="ui barre-haut">
        <a href="#/" className="marque" title="Accueil">
          Squelette
        </a>
        <Losange />
        <div className="scene-titre">
          <div className="titre" data-testid="nom-scene">{scene?.name ?? '…'}</div>
          <div className="doux italique">{[scene?.place, snap.tableName].filter(Boolean).join(' · ')}</div>
        </div>
        <div style={{ flex: 1 }} />
        {preparing && (
          <div className="bandeau" style={{ fontSize: 15 }}>
            Tu prépares cette scène. Les joueurs voient « {activeScene?.name} ».
          </div>
        )}
        {isMj && (
          <label className="vue-joueurs" title="Voir exactement ce que voit un joueur">
            <span style={{ width: 20, height: 20, display: 'block' }}>{Icon.oeil()}</span>
            <select value={viewAsValid} onChange={(e) => setViewAs(e.target.value)} aria-label="Vue joueurs" data-testid="vue-joueurs">
              <option value="">Ma vue de MJ</option>
              <option value="tous">Vue de tous les joueurs</option>
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  Vue de {p.pseudo}
                </option>
              ))}
            </select>
          </label>
        )}
        {isMj && (
          <button className="btn btn-rouge" onClick={nextScene} disabled={scenes.length < 2} title="Montrer la scène suivante à tout le monde">
            Scène suivante
          </button>
        )}
        <button className="btn" onClick={() => setModal('options')} aria-label="Options">
          <span style={{ width: 20, height: 20, display: 'block' }}>{Icon.options()}</span>
          Options
        </button>
      </header>

      {backupPending && !showBackup && (
        <button className="ui rappel-lien" onClick={() => setShowBackup(true)}>
          Ton lien MJ n’est pas encore mis de côté. <u>Le sauvegarder maintenant</u>
        </button>
      )}

      <div className="plateau-milieu">
        {!isSpectator && (
          <nav className="ui barre-outils" aria-label="Outils">
            {TOOLS.filter((t) => !t.mjOnly || isMj).map((t) => (
              <button key={t.id} className="outil" aria-pressed={tool === t.id} aria-label={t.label} title={t.label} onClick={() => setTool(t.id)}>
                {Icon[t.icon]()}
              </button>
            ))}
            {isMj && (
              <>
                <div style={{ height: 10 }} />
                <button className="outil" aria-label="Ajouter un jeton" title="Ajouter un jeton" onClick={() => setModal('add')} disabled={!scene}>
                  {Icon.jeton()}
                </button>
                <button className="outil" aria-label="Importer une carte" title="Importer une carte (PNG, JPG, WebP, 25 Mo au plus)" onClick={() => mapInput.current?.click()}>
                  {Icon.carte()}
                </button>
                <input
                  ref={mapInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  data-testid="import-carte"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void importMap(f);
                  }}
                />
              </>
            )}
          </nav>
        )}

        <div className="cadre-carte">
          <div ref={boardEl} className="carte" data-testid="carte" />
          {scene && !scene.map && (
            <div className="carte-vide ui">
              {isMj ? (
                <>
                  <p className="titre" style={{ fontSize: 22 }}>Aucune carte pour cette scène</p>
                  <p className="doux italique">Importe une image (PNG, JPG ou WebP, 25 Mo au plus). Tu peux aussi glisser une image sur le plateau pour créer un jeton.</p>
                  <button className="btn btn-rouge" onClick={() => mapInput.current?.click()} style={{ pointerEvents: 'auto' }}>
                    Importer une carte
                  </button>
                </>
              ) : (
                <p className="doux italique">Le MJ n’a pas encore posé de carte.</p>
              )}
            </div>
          )}
          <div className="ui zoom-ctrl">
            <button className="outil outil-petit" aria-label="Zoomer" title="Zoomer (+)" onClick={() => boardRef.current?.zoomBy(0.25)}>
              {Icon.zoomPlus()}
            </button>
            <button className="outil outil-petit" aria-label="Dézoomer" title="Dézoomer (−)" onClick={() => boardRef.current?.zoomBy(-0.2)}>
              {Icon.zoomMoins()}
            </button>
            <button className="outil outil-petit" aria-label="Voir toute la carte" title="Voir toute la carte (F)" onClick={() => boardRef.current?.fit()}>
              {Icon.cadrer()}
            </button>
          </div>
          {viewAsValid && (
            <div className="ui bandeau-vue" data-testid="bandeau-vue">
              Tu vois ce que {viewAsValid === 'tous' ? 'voient tous les joueurs' : `voit ${players.find((p) => p.id === viewAsValid)?.pseudo}`}.
              <button className="btn btn-petit" onClick={() => setViewAs('')}>
                Revenir à ma vue
              </button>
            </div>
          )}
          {tool === 'walls' && (
            <div className="ui sous-outils" role="toolbar" aria-label="Type de mur">
              {WALL_KINDS.map((k) => (
                <button key={k} className="btn btn-petit" aria-pressed={wallKind === k} title={WALL_HINTS[k]} onClick={() => setWallKind(k)}>
                  <i className={`echantillon-mur mur-${k}`} aria-hidden="true" />
                  {WALL_LABELS[k]}
                </button>
              ))}
              <span className="doux italique sous-outils-aide">Clic après clic pour tracer. Double-clic, clic droit ou Échap pour finir. Maj : angle droit. Ctrl : sans grille.</span>
            </div>
          )}
          {tool === 'fog' && (
            <div className="ui sous-outils" role="toolbar" aria-label="Brouillard à la main">
              <button className="btn btn-petit" aria-pressed={toolOpts.fogOp === 'reveler'} onClick={() => setToolOpts({ ...toolOpts, fogOp: 'reveler' })}>Révéler</button>
              <button className="btn btn-petit" aria-pressed={toolOpts.fogOp === 'cacher'} onClick={() => setToolOpts({ ...toolOpts, fogOp: 'cacher' })}>Cacher</button>
              <span className="sous-outils-sep" />
              <button className="btn btn-petit" aria-pressed={toolOpts.fogShape === 'pinceau'} onClick={() => setToolOpts({ ...toolOpts, fogShape: 'pinceau' })}>Pinceau</button>
              <button className="btn btn-petit" aria-pressed={toolOpts.fogShape === 'rect'} onClick={() => setToolOpts({ ...toolOpts, fogShape: 'rect' })}>Rectangle</button>
              <button className="btn btn-petit" aria-pressed={toolOpts.fogShape === 'poly'} onClick={() => setToolOpts({ ...toolOpts, fogShape: 'poly' })}>Polygone</button>
              {toolOpts.fogShape === 'pinceau' && (
                <label className="champ-ligne">
                  <span>Taille</span>
                  <input type="range" min={15} max={250} value={toolOpts.brushRadius} onChange={(e) => setToolOpts({ ...toolOpts, brushRadius: Number(e.target.value) })} />
                </label>
              )}
              {scene && scene.fogMode === 'aucun' && <span className="rouge-doux italique">Le brouillard est désactivé pour cette scène (panneau de droite).</span>}
            </div>
          )}
          {tool === 'align' && <div className="ui consigne">Clique deux coins opposés d’une case de la carte.</div>}
          {tool === 'measure' && <div className="ui consigne">Glisse pour mesurer. Les autres voient ta règle.</div>}
          {tool === 'ping' && <div className="ui consigne">Clique pour attirer l’attention de tous sur un point.</div>}
        </div>

        <aside className={`ui panneau-droit ${panelOpen ? '' : 'replie'}`}>
          <button className="replier" onClick={() => setPanelOpen(!panelOpen)} aria-label={panelOpen ? 'Replier le panneau' : 'Déplier le panneau'} title={panelOpen ? 'Replier' : 'Déplier'}>
            <svg viewBox="0 0 10 20" width="10" height="20" aria-hidden="true">
              <path d={panelOpen ? 'M2 2l6 8-6 8' : 'M8 2l-6 8 6 8'} stroke="currentColor" fill="none" strokeWidth="1.6" />
            </svg>
          </button>
          {panelOpen && (
            <div className="cadre panneau-contenu">
              {selectedWallView && pub && isMj ? (
                <WallPanel
                  wall={selectedWallView}
                  onChange={(patch) => updateWall(pub, selectedWallView.id, patch)}
                  onDelete={() => {
                    deleteWall(pub, selectedWallView.id);
                    setSelectedWall(null);
                  }}
                  onClose={() => setSelectedWall(null)}
                />
              ) : selectedToken && pub ? (
                <TokenPanel ctx={ctx} token={selectedToken} participants={snap.participants} canControl={canControl(selectedToken)} onClose={() => setSelected(null)} />
              ) : pub ? (
                <ScenePanel
                  ctx={ctx}
                  scenes={scenes}
                  activeId={active}
                  viewId={sceneId}
                  tokens={tokens}
                  onView={(id) => setViewSceneId(id)}
                  onImportMap={() => mapInput.current?.click()}
                  onAlign={() => setTool('align')}
                  onSelectToken={(id) => setSelected(id)}
                  wallCount={walls.length}
                  fogShapeCount={fogShapes.length}
                />
              ) : null}
            </div>
          )}
        </aside>
      </div>

      <footer className="ui barre-bas">
        <ul className="participants" aria-label="Participants">
          {snap.participants.map((p) => (
            <li key={p.id} className={`participant ${p.online ? 'en-ligne' : ''}`} title={`${p.pseudo} · ${fr.roles[p.role]}${p.online ? ' · en ligne' : ''}`}>
              <Medallion letter={p.pseudo} kind={p.role === 'mj' ? 'ennemi' : 'pj'} size={36} />
              <span>
                <span className="participant-nom" style={{ color: p.color }}>
                  {p.pseudo}
                  {p.id === me?.id ? ' (toi)' : ''}
                </span>
                <span className="doux">{fr.roles[p.role]}</span>
              </span>
              <i className="point-presence" aria-hidden="true" />
            </li>
          ))}
        </ul>
        <div style={{ flex: 1 }} />
        <span className={`etat-connexion ${snap.conn}`} data-testid="connexion" title={fr.connexion[snap.conn]}>
          <i aria-hidden="true" />
          {fr.connexion[snap.conn]}
        </span>
        {isMj && (
          <button className={`btn ${sessionActive ? '' : 'btn-rouge'}`} onClick={() => void setSession(!sessionActive)}>
            {sessionActive ? 'Finir la séance' : 'Commencer la séance'}
          </button>
        )}
        {!isMj && <span className="doux italique">{sessionActive ? 'Séance en cours' : 'Séance pas encore commencée'}</span>}
      </footer>

      {menu && pub && (
        <TokenMenu
          ctx={ctx}
          token={tokens.find((t) => t.id === menu.id)}
          participants={snap.participants}
          x={menu.x}
          y={menu.y}
          canControl={canControl}
          onClose={() => setMenu(null)}
          onOpenSheet={() => {
            setSelected(menu.id);
            setPanelOpen(true);
            setMenu(null);
          }}
        />
      )}

      {showWaiting && (
        <WaitingRoom
          isMj={isMj}
          participants={snap.participants}
          meId={me!.id}
          tableName={snap.tableName}
          onStart={() => void setSession(true)}
          onDismiss={() => setWaitingDismissed(true)}
        />
      )}
      {showBackup && (
        <MjLinkModal
          tableId={client.tableId}
          tableName={snap.tableName}
          mjKey={client.keyValue}
          onDone={() => {
            prefs.setBackupConfirmed(client.tableId);
            setShowBackup(false);
          }}
        />
      )}
      {modal === 'options' && <OptionsModal ctx={ctx} snap={snap} onClose={() => setModal(null)} onShowBackup={() => { setModal(null); setShowBackup(true); }} />}
      {modal === 'add' && <AddTokenModal ctx={ctx} onAdd={addTokenFromModal} onClose={() => setModal(null)} />}
      {modal === 'fin' && <EndSessionModal ctx={ctx} onClose={() => setModal(null)} />}
      {modal === 'raccourcis' && <ShortcutsModal isMj={isMj} onClose={() => setModal(null)} />}

      <div className="ui notifications" aria-live="polite">
        {uploads.map((u) => (
          <div key={u.id} className="cadre notif">
            <span>{u.label}</span>
            <div className="barre-progres"><div style={{ width: `${Math.round(u.f * 100)}%` }} /></div>
          </div>
        ))}
        {toasts.map((t) => (
          <div key={t.id} className="cadre notif">{t.text}</div>
        ))}
      </div>
    </div>
  );
}
