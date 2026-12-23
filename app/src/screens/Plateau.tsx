import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DOC_MJ,
  DOC_PUBLIC,
  gridFromTwoClicks,
  IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  MAX_SOUND_BYTES,
  SOUND_TYPES,
  zoneGain,
  type SoundZone,
  type Point,
  type TokenKind,
  type SizeCategory,
  type WallKind,
  WALL_LABELS,
  DEFAULT_GRID,
  randomId,
  parseUvtt,
  isUvttName,
  UvttError,
  type UvttMap,
  cellLuminance,
  detectWalls,
} from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { api, ApiError, fileUrl, uploadFile } from '../net/api';
import { Board, type FogConfig, type Tool, type ToolOptions } from '../board/Board';
import { audio } from '../audio/engine';
import { launchAmbiance, ambiancesMap, readAudio, seedAudio, triggerZones } from '../state/ambiance';
import { SoundsPanel, VolumeButton, playForAll } from './Sons';
import { LightPanel } from './Lumieres';
import { useAiStatus } from '../ai/client';
import { CampaignScreen, NextSceneButtons } from './Campagne';
import { Prompter } from './Souffleur';
import { ModulesDock, ModulesModal } from './Modules';
import { addJournal, currentAct, endSession, goToScene, npcNotesMap, readProgress, startSession } from '../state/campaign';
import { watchJournal } from '../state/journal';
import { nextStep, type AiStatus } from '@squelette/shared';
import { useAllDocs, useDocs, useSnapshot } from '../state/hooks';
import { useSrd, type Srd } from '../state/srd';
import { performRoll, watchRemoteRolls, type RollRequest } from '../state/rolling';
import { linkToken, readCombat, readHomebrew, rollsArray, writeSheet, type RollVisibility } from '../state/game';
import { addMovement, nextTurn, startCombat, tokenStats } from '../state/combat';
import { Feed } from './Feed';
import { InitiativeBar, TurnBanner } from './Initiative';
import { DocsPanel, HandoutArrival } from './Docs';
import { Library, spawnMonster } from './Library';
import { Creation } from './Creation';
import { TokenSide } from './Side';
import { Sheet } from './Sheet';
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
  listLights,
  listZones,
  lightsMap,
  soundZonesMap,
  patchMapValue,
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
import { MapMakerModal } from './CarteAuto';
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
  upload: (file: File, label: string, kind?: 'image' | 'son') => Promise<string | null>;
  /** Données de règles (SRD + contenu maison), null pendant le chargement. */
  srd: Srd | null;
  roll: (req: RollRequest) => void;
  rollVisibility: RollVisibility;
  setRollVisibility: (v: RollVisibility) => void;
  /** État de l'IA (MJ seulement) : activée, consommation, plafond. */
  aiStatus: AiStatus | null;
  refreshAi: () => void;
}

type PanelTab = 'scene' | 'jeton' | 'perso' | 'fil' | 'biblio' | 'docs' | 'sons';

const TOOLS: { id: Tool; label: string; key: string; icon: keyof typeof Icon; mjOnly?: boolean }[] = [
  { id: 'select', label: 'Déplacer (V)', key: 'v', icon: 'deplacer' },
  { id: 'measure', label: 'Mesurer (M)', key: 'm', icon: 'mesurer' },
  { id: 'ping', label: 'Pointer pour tous (P, ou Alt + clic)', key: 'p', icon: 'pointer' },
  { id: 'walls', label: 'Murs et portes (W)', key: 'w', icon: 'mur', mjOnly: true },
  { id: 'fog', label: 'Brouillard à la main (B)', key: 'b', icon: 'brouillard', mjOnly: true },
  { id: 'light', label: 'Lumières (L)', key: 'l', icon: 'lumiere', mjOnly: true },
  { id: 'zone', label: 'Zones sonores (Z)', key: 'z', icon: 'zoneSon', mjOnly: true },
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
  const ver0 = useDocs([pub, mj]);
  const verAll = useAllDocs(client, snap.docs);
  const ver = ver0 + verAll * 100000;
  const homebrew = useMemo(() => readHomebrew(pub, mj), [pub, mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const srd = useSrd(homebrew);
  const [rollVisibility, setRollVisibility] = useState<RollVisibility>('public');
  const [panelTab, setPanelTab] = useState<PanelTab>('scene');
  const [creating, setCreating] = useState<null | { tokenId: string | null }>(null);

  const boardEl = useRef<HTMLDivElement>(null);
  const boardRef = useRef<Board | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [viewSceneId, setViewSceneId] = useState<string | null>(null);
  const [modal, setModal] = useState<null | 'options' | 'add' | 'fin' | 'raccourcis' | 'modules' | 'carte'>(null);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [prompterOpen, setPrompterOpen] = useState(false);
  const [branchMenu, setBranchMenu] = useState(false);
  const [veil, setVeil] = useState(0);
  const [showBackup, setShowBackup] = useState(false);
  const [waitingDismissed, setWaitingDismissed] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [uploads, setUploads] = useState<{ id: number; label: string; f: number }[]>([]);
  const [wallKind, setWallKind] = useState<WallKind>('plein');
  const wallKindRef = useRef(wallKind);
  wallKindRef.current = wallKind;
  const [toolOpts, setToolOpts] = useState<ToolOptions>({ fogOp: 'reveler', fogShape: 'pinceau', brushRadius: 60 });
  const [selectedWall, setSelectedWall] = useState<string | null>(null);
  const [selectedLight, setSelectedLight] = useState<string | null>(null);
  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  /** Vue joueurs du MJ : '' = sa propre vue, 'tous' = tous les joueurs, sinon l'id d'un joueur. */
  const [viewAs, setViewAs] = useState<string>('');

  const toast = useCallback((text: string) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const url = useCallback((fileId: string) => fileUrl(client.tableId, fileId, client.snapshot.readToken), [client]);

  const upload = useCallback(
    async (file: File, label: string, kind: 'image' | 'son' = 'image'): Promise<string | null> => {
      const types = kind === 'son' ? SOUND_TYPES : IMAGE_TYPES;
      // Certains systèmes ne donnent pas le type d'un son : l'extension suffit ici, le serveur vérifie les octets.
      const okType = types.includes(file.type) || (kind === 'son' && !file.type && /\.(mp3|ogg|wav)$/i.test(file.name));
      if (!okType) {
        toast(errText('type-non-gere'));
        return null;
      }
      if (file.size > (kind === 'son' ? MAX_SOUND_BYTES : MAX_IMAGE_BYTES)) {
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

  const roll = useCallback((req: RollRequest) => void performRoll(client, req, rollVisibility), [client, rollVisibility]);
  const ai = useAiStatus(client.tableId, client.keyValue, isMj);
  const ctx: Ctx = {
    client,
    isMj,
    meId: me?.id ?? '',
    tableId: client.tableId,
    key: client.keyValue,
    readToken: snap.readToken,
    url,
    toast,
    upload,
    srd,
    roll,
    rollVisibility,
    setRollVisibility,
    aiStatus: ai.status,
    refreshAi: () => void ai.refresh(),
  };
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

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
  const lights = useMemo(() => (pub && sceneId ? listLights(pub, sceneId) : []), [pub, sceneId, ver]);
  const zones = useMemo(() => (pub && sceneId ? listZones(pub, sceneId) : []), [pub, sceneId, ver]);
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const selectedLightView = lights.find((l) => l.id === selectedLight) ?? null;
  const players = snap.participants.filter((p) => p.role === 'joueur');
  const viewAsValid = isMj && viewAs && (viewAs === 'tous' || players.some((p) => p.id === viewAs)) ? viewAs : '';
  const shownTokens = useMemo(() => (viewAsValid ? tokens.filter((t) => !t.hidden) : tokens), [tokens, viewAsValid]);
  const selectedWallView = walls.find((w) => w.id === selectedWall) ?? null;
  const selectedToken = tokens.find((t) => t.id === selected) ?? null;
  // Un jeton sélectionné (clic, ajout, bibliothèque) : on montre sa fiche.
  useEffect(() => {
    if (selected) setPanelTab('jeton');
  }, [selected]);

  // ----- Combat -----
  const combat = useMemo(() => (pub ? readCombat(pub) : null), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const combatRef = useRef(combat);
  combatRef.current = combat;
  const turnToken = combat?.active ? tokens.find((t) => t.id === combat.current) ?? null : null;
  const myTurnToken = turnToken && !isMj && turnToken.owners.includes(me?.id ?? '') ? turnToken : null;
  const turnSpeed = useMemo(() => (turnToken ? tokenStats(client, srd, turnToken).speed : 9), [client, srd, turnToken, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const turnSpeedRef = useRef(turnSpeed);
  turnSpeedRef.current = turnSpeed;
  useEffect(() => {
    boardRef.current?.setTurn(combat?.active ? combat.current || null : null);
  }, [combat?.active, combat?.current, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Un joueur a fini son tour : le navigateur du MJ fait avancer.
  useEffect(() => {
    if (isMj && combat?.active && combat.endRequest && combat.endRequest === combat.current) nextTurn(client);
  }, [isMj, combat?.active, combat?.endRequest, combat?.current, client]);
  // Les jets des autres s'animent chez soi (mêmes faces).
  const docKey = snap.docs.join('|');
  useEffect(() => {
    const docs = snap.docs.map((n) => client.doc(n)).filter(Boolean) as NonNullable<ReturnType<typeof client.doc>>[];
    return watchRemoteRolls(client, docs);
  }, [client, docKey]); // eslint-disable-line react-hooks/exhaustive-deps
  void rollsArray;

  // ----- Sons (étape 5) -----
  useEffect(() => {
    audio.fileUrl = (id) => fileUrl(client.tableId, id, client.snapshot.readToken);
    return () => audio.stopAll();
  }, [client]);
  const audioState = useMemo(() => (pub ? readAudio(pub) : null), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const audioRef = useRef(audioState);
  audioRef.current = audioState;
  useEffect(() => {
    if (!audioState) return;
    audio.setMjMaster(audioState.master);
    audio.setAmbiance(audioState.current);
    audio.preload(audioState.board.filter((x): x is NonNullable<typeof x> => !!x));
  }, [audioState]);
  // Exemples de départ (ambiances, bruitages), une fois par table.
  const mjSynced = snap.synced.includes(DOC_MJ);
  useEffect(() => {
    if (isMj && pub && mj && mjSynced && snap.synced.includes(DOC_PUBLIC)) seedAudio(pub, mj);
  }, [isMj, pub, mj, mjSynced, snap.synced]);
  // Changement de scène : son ambiance part avec elle (navigateur du MJ).
  const lastAmbScene = useRef<string | null>(null);
  useEffect(() => {
    if (!isMj || !pub || !mj || !active) return;
    if (lastAmbScene.current === null) {
      lastAmbScene.current = active;
      return;
    }
    if (lastAmbScene.current === active) return;
    lastAmbScene.current = active;
    const sc = listScenes(pub).find((x) => x.id === active);
    const amb = sc?.ambianceId ? ambiancesMap(mj).get(sc.ambianceId) : undefined;
    if (amb && readAudio(pub).current?.id !== amb.id) launchAmbiance(pub, amb);
  }, [isMj, pub, mj, active]);
  // Zones « à l'entrée » : quand leur compteur monte, chacun joue le son.
  const zoneSeen = useRef(new Map<string, number>());
  useEffect(() => {
    const seen = zoneSeen.current;
    for (const z of zones) {
      const prev = seen.get(z.id);
      seen.set(z.id, z.triggers);
      if (prev !== undefined && z.triggers > prev && z.mode !== 'distance') void audio.playSfx(z, z.volume);
    }
    audio.preload(zones.filter((z) => z.mode !== 'distance'));
  }, [zones]);
  // Zones « selon la distance » : le volume suit la position du jeton de chacun.
  const distKey = zones.filter((z) => z.mode === 'distance').map((z) => `${z.id}:${z.fileId ?? z.soundId}`).join('|');
  useEffect(() => {
    audio.setDistanceZones(zonesRef.current.filter((z) => z.mode === 'distance').map((z) => ({ id: z.id, ref: z })));
    if (!distKey) return;
    const timer = window.setInterval(() => {
      const b = boardRef.current;
      const m = client.snapshot.me;
      if (!b || !m) return;
      const mine = tokensRef.current.filter((t) => !t.hidden && (m.role === 'mj' ? t.owners.length > 0 : t.owners.includes(m.id)));
      const positions = mine.map((t) => b.displayedPosition(t.id)).filter((p): p is Point => !!p);
      for (const z of zonesRef.current) {
        if (z.mode !== 'distance') continue;
        const g = positions.reduce((best, p) => Math.max(best, zoneGain(z, p)), 0);
        audio.setZoneGain(z.id, g);
      }
    }, 120);
    return () => clearInterval(timer);
  }, [distKey, client]);

  // ----- Journal automatique (navigateur du MJ) -----
  useEffect(() => {
    if (!isMj) return;
    const docs = snap.docs.map((n) => client.doc(n)).filter(Boolean) as NonNullable<ReturnType<typeof client.doc>>[];
    return watchJournal(client, docs);
  }, [client, docKey, isMj]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pastilles « note du souffleur » sur les jetons (MJ, dans sa vue).
  useEffect(() => {
    const ids = new Set<string>();
    if (mj && !viewAs) npcNotesMap(mj).forEach((v, k) => v.length && ids.add(k));
    boardRef.current?.setNoteMarks(ids);
  }, [mj, ver, viewAs, me?.id]);
  // Changement de scène : un fondu au noir chez tous.
  const veilScene = useRef(active);
  useEffect(() => {
    if (veilScene.current && active && active !== veilScene.current) setVeil((v) => v + 1);
    veilScene.current = active;
  }, [active]);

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
  /** Pendant un combat, un joueur ne déplace que le jeton dont c'est le tour. */
  const canMove = useCallback(
    (t: TokenView) => {
      if (!canControl(t)) return false;
      const c = combatRef.current;
      if (client.snapshot.me?.role === 'mj' || !c?.active) return true;
      const inCombat = c.order.some((o) => o.id === t.id);
      return !inCombat || c.current === t.id;
    },
    [client, canControl],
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
        canControl: canMove,
        onSelect: (id) => {
          setSelected(id);
          setMenu(null);
          if (id) {
            setPanelOpen(true);
            setPanelTab('jeton');
          }
        },
        moveBudget: (t) => {
          const c = combatRef.current;
          if (!c?.active || client.snapshot.me?.role === 'mj' || c.current !== t.id) return null;
          return Math.max(0, turnSpeedRef.current - c.turn.move);
        },
        onDropData: (raw, p) => dropData.current(raw, p),
        onContextMenu: (id, x, y) => setMenu({ id, x, y }),
        onMoveEnd: (id, path, final, meters) => {
          const p = client.doc(DOC_PUBLIC);
          if (!p) return;
          const t = tokensRef.current.find((x) => x.id === id);
          p.transact(() => {
            updateToken(p, client.doc(DOC_MJ), id, { x: final.x, y: final.y, path, moveSeq: (t?.moveSeq ?? 0) + 1, movedBy: client.snapshot.me?.id ?? '' });
            const c = combatRef.current;
            if (c?.active && c.current === id && meters > 0) addMovement(p, meters);
            // Un jeton caché ne déclenche rien (les joueurs ne doivent pas l'entendre arriver).
            if (t && !t.hidden) triggerZones(p, zonesRef.current, path.length > 1 ? path : [{ x: t.x, y: t.y }, final]);
          });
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
        onLightAdd: (pt) => {
          const p = client.doc(DOC_PUBLIC);
          const sc = boardScene.current;
          if (!p || !sc) return;
          const id = Math.random().toString(36).slice(2, 12);
          lightsMap(p).set(id, { sceneId: sc.id, name: 'Torche', x: Math.round(pt.x), y: Math.round(pt.y), bright: 6, dim: 6, color: '#ff9a3c', flicker: true });
          setSelectedLight(id);
          setSelected(null);
          setPanelOpen(true);
        },
        onLightMove: (id, pt) => {
          const p = client.doc(DOC_PUBLIC);
          if (p) patchMapValue(lightsMap(p), id, { x: Math.round(pt.x), y: Math.round(pt.y) });
        },
        onLightSelect: (id) => {
          setSelectedLight(id);
          if (id) {
            setSelected(null);
            setPanelOpen(true);
          }
        },
        onZoneCircle: (center, radius) => {
          const p = client.doc(DOC_PUBLIC);
          const sc = boardScene.current;
          if (!p || !sc) return;
          const id = Math.random().toString(36).slice(2, 12);
          const zone: SoundZone = { sceneId: sc.id, x: Math.round(center.x), y: Math.round(center.y), radius, soundId: 'int:porte', fileId: null, name: 'Porte qui grince', mode: 'entree', volume: 0.9, triggers: 0 };
          soundZonesMap(p).set(id, zone);
          setSelectedZone(id);
          setPanelOpen(true);
          setPanelTab('sons');
        },
        onZoneSelect: (id) => {
          setSelectedZone(id);
          if (id) {
            setPanelOpen(true);
            setPanelTab('sons');
          }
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
      if (data.kind === 'sfx') void audio.playSfx({ soundId: data.soundId, fileId: data.fileId, name: data.name }, data.volume);
    });
    return () => {
      off();
      board.destroy();
      boardRef.current = null;
    };
  }, [me?.id, client, canMove, toast]); // eslint-disable-line react-hooks/exhaustive-deps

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
    boardRef.current?.setLights(lights);
  }, [lights, me?.id]);
  useEffect(() => {
    boardRef.current?.setSoundZones(zones);
  }, [zones, me?.id]);
  useEffect(() => {
    boardRef.current?.setMarksVisible(isMj && !viewAsValid);
  }, [isMj, viewAsValid, me?.id]);
  useEffect(() => {
    boardRef.current?.setSelectedMark(selectedLight ?? selectedZone);
  }, [selectedLight, selectedZone, me?.id]);
  useEffect(() => {
    if (scene) boardRef.current?.setLighting({ darkness: scene.darkness, strength: isMj && !viewAsValid ? 0.55 : 1, weather: scene.weather });
  }, [scene?.darkness, scene?.weather, isMj, viewAsValid, me?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    boardRef.current?.setToolOptions(toolOpts);
  }, [toolOpts, me?.id]);
  useEffect(() => {
    if (tool !== 'walls') {
      boardRef.current?.endChain();
      setSelectedWall(null);
    }
    if (tool !== 'fog') boardRef.current?.cancelDraft();
    if (tool !== 'light') setSelectedLight(null);
  }, [tool]);

  // Configuration du brouillard selon qui regarde.
  const fogCfg = useMemo((): FogConfig | null => {
    if (!pub || !scene || !me) return null;
    const base = { mode: scene.fogMode, shapes: fogShapes, exploredFog: scene.fogExplored, mist: scene.fogMist };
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

  // ----- Bibliothèque glissée sur la carte : jeton + fiche -----
  const dropData = useRef((_raw: string, _p: Point) => {});
  dropData.current = (raw: string, p: Point) => {
    if (!isMj || !scene || !srd) return;
    try {
      const data = JSON.parse(raw) as { kind: string; id: string; hidden?: boolean };
      const m = data.kind === 'monster' ? srd.monsters.find((x) => x.id === data.id) : undefined;
      if (!m) return;
      const at = boardRef.current?.snap(p) ?? p;
      const id = spawnMonster(ctxRef.current, m, at, scene.id, !!data.hidden);
      if (id) {
        setSelected(id);
        setPanelTab('jeton');
      }
    } catch {
      /* donnée inconnue */
    }
  };
  function placeMonster(m: Parameters<typeof spawnMonster>[1], hidden: boolean) {
    if (!scene) return;
    const at = boardRef.current?.snap(boardRef.current.center()) ?? { x: 300, y: 300 };
    const id = spawnMonster(ctx, m, at, scene.id, hidden);
    if (id) {
      setSelected(id);
      setPanelTab('jeton');
    }
  }

  /** Personnage créé : rangé dans le document du joueur, relié à son jeton (ou un jeton est posé). */
  function onCharacterCreated(c: Parameters<typeof writeSheet>[2]) {
    if (!pub || !me) return;
    const docName = isMj ? DOC_MJ : `joueur:${me.id}`;
    writeSheet(client, docName, c);
    let tokenId = creating?.tokenId ?? null;
    if (!tokenId) tokenId = tokens.find((t) => !t.sheetId && t.owners.includes(me.id))?.id ?? null;
    if (tokenId) linkToken(pub, mj, tokenId, c.id, docName);
    else if (scene) {
      const at = boardRef.current?.snap(boardRef.current.center()) ?? { x: 300, y: 300 };
      tokenId = addToken(pub, { ...newToken(scene.id, { name: c.name, kind: 'pj', x: at.x, y: at.y, forms: [{ id: 'normale', name: 'Normale', fileId: c.portrait }] }), owners: isMj ? [] : [me.id], sheetId: c.id, sheetDoc: docName });
    }
    setCreating(null);
    if (tokenId) {
      setSelected(tokenId);
      setPanelTab('jeton');
    }
    toast(`${c.name} est prêt${c.feminine ? 'e' : ''}.`);
  }

  /** Carte Universal VTT (.uvtt, .dd2vtt, .df2vtt) : image, grille, murs, portes et lumières d'un coup. */
  async function importUvtt(file: File) {
    if (!pub) return;
    let m: UvttMap;
    try {
      m = parseUvtt(await file.text());
    } catch (e) {
      toast(e instanceof UvttError ? e.message : errText('type-non-gere'));
      return;
    }
    const base = file.name.replace(/\.[^.]+$/, '');
    const ext = m.imageType.split('/')[1].replace('jpeg', 'jpg');
    const fileId = await upload(new File([m.image as BlobPart], `${base}.${ext}`, { type: m.imageType }), `Carte : ${file.name}`);
    if (!fileId) return;
    // Scène vide en cours : on la remplit. Sinon, nouvelle scène au nom du fichier.
    const reuse = scene && !scene.map && !listWalls(pub, scene.id).length ? scene : null;
    const sceneId = reuse ? reuse.id : createScene(pub, base || 'Carte importée');
    const unit = (reuse?.grid.unit ?? DEFAULT_GRID.unit) || 1.5;
    pub.transact(() => {
      updateScene(pub, sceneId, {
        map: { fileId, width: m.width, height: m.height },
        grid: { ...(reuse?.grid ?? DEFAULT_GRID), size: m.gridSize, offsetX: 0, offsetY: 0 },
        ...(m.walls.length ? { fogMode: 'dynamique' as const } : {}),
      });
      addWalls(pub, m.walls.map((w) => ({ ...w, sceneId })));
      m.lights.forEach((l, i) => {
        const half = Math.round(((l.range * unit) / 2) * 10) / 10;
        lightsMap(pub).set(randomId(10), { sceneId, name: `Lumière ${i + 1}`, x: l.x, y: l.y, bright: half, dim: half, color: l.color, flicker: false });
      });
    });
    if (!reuse) setViewSceneId(sceneId);
    const portes = m.walls.filter((w) => w.kind === 'porte').length;
    toast(`Carte importée : ${m.walls.length - portes} murs, ${portes} portes, ${m.lights.length} lumières.`);
  }

  /** Détection automatique des murs sur l'image de la carte (zones sombres / sol clair). */
  const [detecting, setDetecting] = useState(false);
  const [detectBias, setDetectBias] = useState(0);
  async function detectMapWalls() {
    if (!pub || !scene?.map) return;
    setDetecting(true);
    try {
      const { width, height, fileId } = scene.map;
      const cell = Math.max(8, (scene.grid.type === 'aucune' ? 70 : scene.grid.size) / 2);
      const ox = ((scene.grid.offsetX % cell) + cell) % cell;
      const oy = ((scene.grid.offsetY % cell) + cell) % cell;
      const cols = Math.ceil((width - ox) / cell);
      const rows = Math.ceil((height - oy) / cell);
      const blob = await (await fetch(url(fileId))).blob();
      const bmp = await createImageBitmap(blob);
      // Quatre pixels par cellule suffisent : la moyenne lisse les détails du dessin.
      const k = 4;
      const canvas = document.createElement('canvas');
      canvas.width = cols * k;
      canvas.height = rows * k;
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      g.imageSmoothingQuality = 'high';
      const sx = k / cell;
      g.drawImage(bmp, -ox * sx, -oy * sx, width * sx, height * sx);
      bmp.close();
      const lum = cellLuminance(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, cols, rows);
      const res = detectWalls(lum, cols, rows, { cell, bias: detectBias });
      if (res.tooMany) {
        toast('Carte trop chargée pour une détection fiable. Essaie « Moins de murs », ou trace-les à la main.');
        return;
      }
      if (!res.walls.length) {
        toast('Aucun mur trouvé : la carte n’a pas assez de contraste entre murs et sol.');
        return;
      }
      const sid = scene.id;
      pub.transact(() => {
        // On remplace une détection précédente, sans toucher aux murs tracés à la main.
        for (const w of listWalls(pub, sid)) if (w.auto) deleteWall(pub, w.id);
        addWalls(
          pub,
          res.walls.map((w) => ({ sceneId: sid, x1: w.x1 + ox, y1: w.y1 + oy, x2: Math.min(width, w.x2 + ox), y2: Math.min(height, w.y2 + oy), kind: 'plein' as const, open: false, locked: false, auto: true })),
        );
        if (scene.fogMode === 'aucun') updateScene(pub, sid, { fogMode: 'dynamique' });
      });
      toast(`${res.walls.length} murs détectés. Vérifie-les et ajoute les portes à la main.`);
    } catch {
      toast('La détection n’a pas pu lire l’image de la carte.');
    } finally {
      setDetecting(false);
    }
  }
  function clearDetectedWalls() {
    if (!pub || !scene) return;
    const sid = scene.id;
    pub.transact(() => {
      for (const w of listWalls(pub, sid)) if (w.auto) deleteWall(pub, w.id);
    });
  }

  async function importMap(file: File) {
    if (!pub) return;
    if (isUvttName(file.name)) return importUvtt(file);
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

  /** Scène suivante : selon le déroulé de l'acte (lieu, branches), sinon dans l'ordre des scènes. */
  const act = useMemo(() => (mj ? currentAct(mj) : null), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = useMemo(() => (act && pub && mj && act.places.some((p) => p.scenes.length) ? nextStep(act, readProgress(pub, mj)) : null), [act, pub, mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  function nextScene() {
    if (!pub || scenes.length < 2) return;
    if (step?.kind === 'branches') return setBranchMenu(!branchMenu);
    const i = scenes.findIndex((s) => s.id === active);
    const target = step?.kind === 'scene' ? scenes.find((s) => s.id === step.sceneId) : scenes[(i + 1) % scenes.length];
    if (!target) return;
    goToScene(client, target.id, step?.kind === 'scene' ? step.linkId : null);
    toast(`Scène suivante : ${target.name}`);
  }

  async function setSession(activeSession: boolean) {
    try {
      await api.admin(client.tableId, client.keyValue, { action: 'session', active: activeSession });
      if (pub && mj) (activeSession ? startSession : endSession)(pub, mj);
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
  const selectedLightRef = useRef(selectedLight);
  selectedLightRef.current = selectedLight;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (modal) return;
      if (e.key === 'Escape') {
        setMenu(null);
        setSelected(null);
        setSelectedWall(null);
        setSelectedLight(null);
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
      if (isMj && e.key.toLowerCase() === 's') {
        setPrompterOpen((o) => !o);
        return;
      }
      if (isMj && /^[1-9]$/.test(e.key)) {
        const slot = audioRef.current?.board[Number(e.key) - 1];
        if (slot) playForAll(ctxRef.current, slot);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && isMj && selectedLightRef.current) {
        const p = client.doc(DOC_PUBLIC);
        if (p) lightsMap(p).delete(selectedLightRef.current);
        setSelectedLight(null);
        return;
      }
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase() && (!x.mjOnly || isMj));
      if (t && !isSpectator) setTool(t.id);
      if (e.key === 'f') boardRef.current?.fit();
      if (e.key === '+' || e.key === '=') boardRef.current?.zoomBy(0.25);
      if (e.key === '-') boardRef.current?.zoomBy(-0.2);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, isMj, isSpectator]);

  const panelTabs: [PanelTab, string][] = isMj
    ? [['scene', 'Scène'], ...(selectedToken ? ([['jeton', 'Fiche']] as [PanelTab, string][]) : []), ['fil', 'Fil'], ['biblio', 'Biblio'], ['docs', 'Docs'], ['sons', 'Sons']]
    : [['perso', 'Personnage'], ...(selectedToken ? ([['jeton', selectedToken.owners.includes(me?.id ?? '') ? 'Jeton' : 'Cible']] as [PanelTab, string][]) : []), ['fil', 'Fil'], ['docs', 'Documents']];
  const currentTab: PanelTab = panelTabs.some(([id]) => id === panelTab) ? panelTab : panelTabs[0][0];
  // Nombre de nouveautés dans le fil (jets et messages) depuis la dernière ouverture de l'onglet.
  const feedCount = useMemo(() => {
    let n = 0;
    for (const [, d] of client.docs) n += d.getArray('rolls').length + d.getArray('chat').length;
    return n;
  }, [client, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const feedSeen = useRef(feedCount);
  if (currentTab === 'fil' && panelOpen) feedSeen.current = feedCount;
  const unreadFeed = Math.max(0, feedCount - feedSeen.current);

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
        <button className="btn" onClick={() => setCampaignOpen(true)} data-testid="ouvrir-campagne" title={isMj ? 'Déroulé, univers et journal' : 'Résumé de séance et univers'}>
          <span style={{ width: 20, height: 20, display: 'block' }}>{Icon.livre()}</span>
          Campagne
        </button>
        {isMj && (
          <span className="suivante-wrap">
            <button className="btn btn-rouge" onClick={nextScene} disabled={scenes.length < 2} title="Montrer la scène suivante à tout le monde" data-testid="scene-suivante">
              Scène suivante
            </button>
            {branchMenu && step?.kind === 'branches' && (
              <div className="cadre menu-branches" onClick={() => setBranchMenu(false)}>
                <NextSceneButtons ctx={ctx} step={step} />
              </div>
            )}
          </span>
        )}
        <VolumeButton />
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
                <button
                  className="outil"
                  aria-label="Lancer l’initiative"
                  title={combat?.active ? 'Un combat est en cours (barre en bas de la carte)' : 'Lancer l’initiative : tous les jetons de la scène, rangés dans l’ordre'}
                  disabled={!scene || !tokens.length || !!combat?.active}
                  onClick={() => scene && startCombat(client, srd, scene.id)}
                >
                  {Icon.epees()}
                </button>
                <button className="outil" aria-label="Importer une carte" title="Importer une carte (PNG, JPG, WebP, ou Universal VTT avec murs et lumières ; 25 Mo au plus)" onClick={() => mapInput.current?.click()}>
                  {Icon.carte()}
                </button>
                <input
                  ref={mapInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,.uvtt,.dd2vtt,.df2vtt"
                  hidden
                  data-testid="import-carte"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void importMap(f);
                  }}
                />
                <div style={{ height: 10 }} />
                <button className="outil" aria-label="Souffleur (S)" title="Souffleur (S) : tes notes pour la scène" aria-pressed={prompterOpen} onClick={() => setPrompterOpen(!prompterOpen)}>
                  {Icon.souffleur()}
                </button>
                <button className="outil" aria-label="Modules" title="Modules" onClick={() => setModal('modules')}>
                  {Icon.module()}
                </button>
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
                  <p className="doux italique">Squelette peut la dessiner pour toi, avec les murs, les portes et les lumières. Ou importe une image (PNG, JPG ou WebP, 25 Mo au plus). Tu peux aussi glisser une image sur le plateau pour créer un jeton.</p>
                  <div style={{ display: 'flex', gap: 10, justifyContent: 'center', pointerEvents: 'auto' }}>
                    <button className="btn btn-rouge" onClick={() => setModal('carte')} data-testid="creer-carte">
                      Créer la carte
                    </button>
                    <button className="btn" onClick={() => mapInput.current?.click()}>
                      Importer une carte
                    </button>
                  </div>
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
              {scene?.map && (
                <>
                <span className="sous-outils-sep" />
                <button className="btn btn-petit" data-testid="detecter-murs" disabled={!scene?.map || detecting} title="Trace les murs tout seul d’après l’image : zones sombres = murs, zones claires = sol" onClick={() => void detectMapWalls()}>
                  {detecting ? 'Détection…' : 'Détecter les murs'}
                </button>
                <select aria-label="Sensibilité de la détection" value={detectBias} onChange={(e) => setDetectBias(Number(e.target.value))}>
                  <option value={-25}>Moins de murs</option>
                  <option value={0}>Normal</option>
                  <option value={25}>Plus de murs</option>
                </select>
                {walls.some((w) => w.auto) && (
                  <button className="btn btn-petit" data-testid="annuler-detection" onClick={clearDetectedWalls}>
                    Effacer les murs détectés
                  </button>
                )}
                </>
              )}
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
          {tool === 'light' && <div className="ui consigne">Clique pour poser une lumière. Glisse une lumière pour la déplacer, Suppr pour l’effacer.</div>}
          {tool === 'zone' && <div className="ui consigne">Glisse pour dessiner une zone sonore. Clique dans une zone pour la régler.</div>}
          {tool === 'measure' && <div className="ui consigne">Glisse pour mesurer. Les autres voient ta règle.</div>}
          {tool === 'ping' && <div className="ui consigne">Clique pour attirer l’attention de tous sur un point.</div>}
          {combat && pub && (
            <InitiativeBar ctx={ctx} combat={combat} tokens={tokens} sceneId={sceneId} selected={selectedToken} onSelect={(id) => { setSelected(id); setPanelOpen(true); setPanelTab('jeton'); }} ver={ver} />
          )}
          {combat && myTurnToken && <TurnBanner ctx={ctx} combat={combat} token={myTurnToken} speed={turnSpeed} />}
          {isMj && prompterOpen && <Prompter ctx={ctx} scene={scene} target={selectedToken} ver={ver} onClose={() => setPrompterOpen(false)} />}
          {isMj && <ModulesDock ctx={ctx} ver={ver} />}
          {veil > 0 && <div key={veil} className="voile-scene" data-testid="voile-scene" aria-hidden="true" />}
        </div>

        <aside className={`ui panneau-droit ${panelOpen ? '' : 'replie'}`}>
          <button className="replier" onClick={() => setPanelOpen(!panelOpen)} aria-label={panelOpen ? 'Replier le panneau' : 'Déplier le panneau'} title={panelOpen ? 'Replier' : 'Déplier'}>
            <svg viewBox="0 0 10 20" width="10" height="20" aria-hidden="true">
              <path d={panelOpen ? 'M2 2l6 8-6 8' : 'M8 2l-6 8 6 8'} stroke="currentColor" fill="none" strokeWidth="1.6" />
            </svg>
          </button>
          {panelOpen && (
            <div className="cadre panneau-contenu">
              <div className="onglets onglets-panneau" role="tablist" aria-label="Panneau">
                {panelTabs.map(([id, label]) => (
                  <button key={id} role="tab" aria-selected={currentTab === id} onClick={() => setPanelTab(id)} data-testid={`onglet-${id}`}>
                    {label}
                    {id === 'fil' && unreadFeed > 0 && currentTab !== 'fil' ? <i className="pastille-nombre">{unreadFeed}</i> : null}
                  </button>
                ))}
              </div>
              {currentTab === 'fil' && pub ? (
                <Feed ctx={ctx} participants={snap.participants} ver={ver} />
              ) : currentTab === 'sons' && isMj ? (
                <SoundsPanel ctx={ctx} scene={scene} zones={zones} selectedZone={selectedZone} onSelectZone={setSelectedZone} onZoneTool={() => setTool('zone')} ver={ver} />
              ) : selectedLightView && pub && isMj ? (
                <LightPanel light={selectedLightView} onChange={(patch) => patchMapValue(lightsMap(pub), selectedLightView.id, patch)} onDelete={() => { lightsMap(pub).delete(selectedLightView.id); setSelectedLight(null); }} onClose={() => setSelectedLight(null)} />
              ) : currentTab === 'biblio' && isMj ? (
                <Library ctx={ctx} onPlace={placeMonster} ver={ver} />
              ) : currentTab === 'docs' ? (
                <DocsPanel ctx={ctx} participants={snap.participants} ver={ver} />
              ) : currentTab === 'perso' && !isMj ? (
                <MyCharacter ctx={ctx} tokens={tokens} ver={ver} onCreate={() => setCreating({ tokenId: null })} onSelectToken={(id) => setSelected(id)} />
              ) : selectedWallView && pub && isMj ? (
                <WallPanel
                  wall={selectedWallView}
                  onChange={(patch) => updateWall(pub, selectedWallView.id, patch)}
                  onDelete={() => {
                    deleteWall(pub, selectedWallView.id);
                    setSelectedWall(null);
                  }}
                  onClose={() => setSelectedWall(null)}
                />
              ) : currentTab === 'jeton' && selectedToken && pub ? (
                <TokenSide
                  ctx={ctx}
                  token={selectedToken}
                  tokens={tokens}
                  scene={scene}
                  participants={snap.participants}
                  canControl={canControl(selectedToken)}
                  onClose={() => setSelected(null)}
                  onCreate={() => setCreating({ tokenId: selectedToken.id })}
                  ver={ver}
                />
              ) : pub ? (
                <ScenePanel
                  ctx={ctx}
                  scenes={scenes}
                  activeId={active}
                  viewId={sceneId}
                  tokens={tokens}
                  onView={(id) => setViewSceneId(id)}
                  onImportMap={() => mapInput.current?.click()}
                  onCreateMap={() => setModal('carte')}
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
      {!isMj && me && <HandoutArrival ctx={ctx} ver={ver} />}
      {creating && <Creation ctx={ctx} universe={snap.tableName} onDone={onCharacterCreated} onClose={() => setCreating(null)} />}
      {modal === 'options' && <OptionsModal ctx={ctx} snap={snap} onClose={() => setModal(null)} onShowBackup={() => { setModal(null); setShowBackup(true); }} />}
      {modal === 'add' && <AddTokenModal ctx={ctx} onAdd={addTokenFromModal} onClose={() => setModal(null)} />}
      {modal === 'fin' && <EndSessionModal ctx={ctx} onClose={() => setModal(null)} />}
      {modal === 'raccourcis' && <ShortcutsModal isMj={isMj} onClose={() => setModal(null)} />}
      {modal === 'carte' && isMj && mj && scene && <MapMakerModal key={scene.id} ctx={ctx} scene={scene} onClose={() => setModal(null)} />}
      {modal === 'modules' && isMj && <ModulesModal ctx={ctx} ver={ver} onClose={() => setModal(null)} />}
      {campaignOpen && (
        <CampaignScreen
          ctx={ctx}
          ver={ver}
          onClose={() => setCampaignOpen(false)}
          onPrepare={(id) => {
            setViewSceneId(id);
            setCampaignOpen(false);
            setPanelTab('scene');
          }}
        />
      )}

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

/** Onglet « Personnage » du joueur : la fiche de son personnage, ou la création. */
function MyCharacter({ ctx, tokens, ver, onCreate, onSelectToken }: { ctx: Ctx; tokens: TokenView[]; ver: number; onCreate: () => void; onSelectToken: (id: string) => void }) {
  const mine = tokens.filter((t) => t.owners.includes(ctx.meId));
  const myTokens = mine.length > 0 && (
    <div style={{ marginTop: 18 }}>
      <div className="titre petit-titre">Tes jetons sur cette scène</div>
      <ul className="liste-formes">
        {mine.map((t) => (
          <li key={t.id} className="dalle" style={{ cursor: 'pointer' }} onClick={() => onSelectToken(t.id)}>
            <Medallion letter={t.name} kind={t.kind} image={t.forms.find((f) => f.id === t.formId)?.fileId ? ctx.url(t.forms.find((f) => f.id === t.formId)!.fileId!) : null} size={34} />
            <span>{t.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
  const doc = ctx.client.doc(`joueur:${ctx.meId}`);
  const sheets = useMemo(() => (doc ? [...doc.getMap<{ id: string; name: string }>('sheets').values()] : []), [doc, ver]);
  const [pick, setPick] = useState<string | null>(null);
  const id = pick && sheets.some((s) => s.id === pick) ? pick : sheets[0]?.id;
  const token = tokens.find((t) => t.sheetId === id) ?? null;
  if (ctx.client.snapshot.me?.role !== 'joueur') return <p className="doux italique">Les spectateurs n’ont pas de personnage.</p>;
  if (!id) {
    return (
      <div className="fiche" data-testid="sans-personnage">
        <h2 style={{ fontSize: 24 }}>Ton personnage</h2>
        <p className="doux" style={{ margin: '8px 0 16px' }}>Tu n’as pas encore de personnage à cette table. L’assistant te guide en sept étapes, ton brouillon est gardé si tu fermes la page.</p>
        <button className="btn btn-rouge btn-grand" onClick={onCreate} data-testid="creer-personnage">Créer mon personnage</button>
        {myTokens}
      </div>
    );
  }
  return (
    <div>
      {sheets.length > 1 && (
        <select value={id} onChange={(e) => setPick(e.target.value)} aria-label="Personnage" style={{ marginBottom: 10, width: '100%' }}>
          {sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}
      <Sheet ctx={ctx} sheetRef={{ id, doc: `joueur:${ctx.meId}` }} token={token} ver={ver} />
      <button className="btn-lien" style={{ marginTop: 12 }} onClick={onCreate}>Créer un autre personnage</button>
      {myTokens}
    </div>
  );
}
