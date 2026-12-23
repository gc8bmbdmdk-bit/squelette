import { Application, Container, Graphics, Sprite, Text, Texture, type FederatedPointerEvent } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import {
  blocksMove,
  blocksSight,
  clampMove,
  distSqToSegment,
  toSegment,
  visibilityPolygon,
  type FogMode,
  type FogShape,
  cellDistance,
  pathMeters,
  formatMeters,
  hexRadius,
  hexToPixel,
  pathLength,
  pointAlong,
  simplifyPath,
  SIZE_CELLS,
  snapToGrid,
  type GridSettings,
  type Point,
  type SceneData,
  NIGHT_THRESHOLD,
  type LitSource,
  type Weather,
} from '@squelette/shared';
import type { LightView, TokenView, WallView, ZoneView } from '../state/model';
import { Fog, drawShape, type Vision } from './Fog';
import { Lighting, WeatherFx, type LightSource } from './Lighting';

export type Tool = 'select' | 'measure' | 'ping' | 'align' | 'walls' | 'fog' | 'light' | 'zone';

export interface LightingConfig {
  darkness: number;
  /** 1 pour les joueurs ; le MJ voit la nuit atténuée. */
  strength: number;
  weather: Weather;
}

export interface FogConfig {
  mode: FogMode;
  opacity: number;
  /** Participants dont les jetons donnent la vue ; « owned » = tous les jetons confiés à un joueur. */
  viewers: string[] | 'owned';
  explored: string[];
  /** Enregistrer les zones explorées (le joueur, pour lui-même). */
  record: boolean;
  showWalls: boolean;
  /** Cacher les jetons hors de vue (vue d'un joueur). */
  hideUnseen: boolean;
  shapes: FogShape[];
  /** Part du brouillard qui reste sur les zones déjà vues. */
  exploredFog: number;
  /** Brume animée, bords doux. */
  mist: boolean;
}

export interface ToolOptions {
  fogOp: 'reveler' | 'cacher';
  fogShape: 'pinceau' | 'rect' | 'poly';
  brushRadius: number;
}

export interface BoardCallbacks {
  canControl(t: TokenView): boolean;
  onSelect(id: string | null): void;
  onContextMenu(id: string, clientX: number, clientY: number): void;
  /** Fin d'un déplacement ; meters = distance comptée en cases (règles 2024 : diagonale = 1 case). */
  onMoveEnd(id: string, path: Point[], final: Point, meters: number): void;
  /** Mouvement restant en mètres pour ce jeton (null : illimité). */
  moveBudget?(t: TokenView): number | null;
  /** Élément de la bibliothèque glissé sur la carte. */
  onDropData?(data: string, p: Point): void;
  onPing(p: Point): void;
  onMeasure(points: Point[] | null): void;
  onAlign(a: Point, b: Point): void;
  onDropFile(file: File, p: Point): void;
  fileUrl(fileId: string): string;
  canPassWalls(): boolean;
  onExplored(b64: string): void;
  onDoorClick(id: string): void;
  onWallSegment(a: Point, b: Point): void;
  onWallSelect(id: string | null): void;
  onFogShape(shape: Pick<FogShape, 'op' | 'shape' | 'points' | 'radius'>): void;
  onLightAdd?(p: Point): void;
  onLightMove?(id: string, p: Point): void;
  onLightSelect?(id: string | null): void;
  onZoneCircle?(center: Point, radius: number): void;
  onZoneSelect?(id: string | null): void;
}

const C = {
  fond: 0x09090b,
  metal: 0x6c6f76,
  argent: 0xd3d6db,
  rouge: 0xc8143a,
  rougeSombre: 0x5e0819,
  texte: 0xe9eaec,
  bleu: 0x7fa7c9,
};
const KIND_RING: Record<string, number> = { pj: C.argent, allie: C.bleu, ennemi: C.rouge, neutre: C.metal };
const KIND_FILL: Record<string, number> = { pj: 0x1d1e22, allie: 0x14202b, ennemi: 0x2a0a12, neutre: 0x1d1e22 };

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Anim { path: Point[]; length: number; start: number; duration: number; lastTrail: number }
interface Fx { kind: 'fumee' | 'eclat'; start: number; swapped: boolean; particles: Graphics[] }

class TokenSprite {
  root = new Container();
  glow = new Graphics();
  body = new Container();
  ring = new Graphics();
  portrait = new Container();
  mask = new Graphics();
  label: Text;
  hiddenMark = new Graphics();
  data!: TokenView;
  radius = 30;
  shownFormKey = '';
  lastMoveSeq = -1;
  lastFormSeq = -1;
  anim: Anim | null = null;
  fx: Fx | null = null;
  pendingFormKey: string | null = null;
  dragging = false;
  turnRing = new Graphics();
  condText: Text;
  noteDot = new Graphics();

  constructor() {
    this.condText = new Text({ text: '', style: { fontFamily: 'Crimson Pro', fontStyle: 'italic', fontSize: 13, fill: 0xff6f8a, stroke: { color: 0x000000, width: 4 } } });
    this.condText.anchor.set(0.5, 0);
    this.label = new Text({ text: '', style: { fontFamily: 'Crimson Pro', fontStyle: 'italic', fontSize: 16, fill: C.texte, stroke: { color: 0x000000, width: 4 } } });
    this.label.anchor.set(0.5, 0);
    this.body.addChild(this.ring, this.portrait, this.mask);
    this.portrait.mask = this.mask;
    this.root.addChild(this.turnRing, this.glow, this.body, this.hiddenMark, this.label, this.condText, this.noteDot);
    this.root.eventMode = 'static';
    this.root.cursor = 'pointer';
  }
}

/**
 * Le plateau : carte, grille, jetons, mesures et pointeurs, dessinés avec PixiJS
 * dans une vue déplaçable et zoomable (molette, pincement, glisser).
 */
export class Board {
  app = new Application();
  viewport!: Viewport;
  private mapLayer = new Container();
  private gridLayer = new Graphics();
  private tokenLayer = new Container();
  private fxLayer = new Container();
  private overlay = new Container();
  private measureG = new Graphics();
  private measureText: Text;
  private remoteMeasures = new Map<string, { g: Graphics; t: Text }>();
  private mapSprite: Sprite | null = null;
  private mapKey = '';
  private tokens = new Map<string, TokenSprite>();
  private textures = new Map<string, Promise<Texture>>();
  private scene: SceneData | null = null;
  private tool: Tool = 'select';
  private selected: string | null = null;
  private ready: Promise<void>;
  private destroyed = false;
  private measuring: Point[] | null = null;
  private alignFirst: Point | null = null;
  private alignG = new Graphics();
  private dragState: { sprite: TokenSprite; points: Point[]; offset: Point; lastValid: Point; cells: Point[]; used: number; budget: number | null } | null = null;
  private moveText!: Text;
  private turnId: string | null = null;
  // Étape 2 : murs, portes, brouillard
  private walls: WallView[] = [];
  private wallsVer = 0;
  private visCache = new Map<string, { x: number; y: number; range: number; ver: number; w: number; h: number; poly: Point[] }>();
  private fogTimes: number[] = [];
  private fog = new Fog();
  private fogCfg: FogConfig | null = null;
  private exploredKey = '';
  private wallLayer = new Graphics();
  private doorLayer = new Container();
  private previewG = new Graphics();
  private chain: Point[] | null = null;
  private lastClick = { t: 0, x: 0, y: 0 };
  private selectedWall: string | null = null;
  private toolOpts: ToolOptions = { fogOp: 'reveler', fogShape: 'pinceau', brushRadius: 60 };
  private fogDraft: Point[] | null = null;
  private fogPending = false;
  private lastFogAt = 0;
  private lastRecordAt = 0;
  private fogMoving = false;
  private longPress: ReturnType<typeof setTimeout> | null = null;
  private pressAt: Point = { x: 0, y: 0 };
  private resizeObs: ResizeObserver;
  private firstFit = true;
  // Étape 5 : lumières, nuit, météo, zones sonores
  private lighting = new Lighting();
  private weather = new WeatherFx();
  private lightCfg: LightingConfig = { darkness: 0, strength: 1, weather: 'aucune' };
  private darkCur = 0;
  private mapLights: LightView[] = [];
  private lightPolyCache = new Map<string, { x: number; y: number; r: number; ver: number; poly: Point[] }>();
  private lightDirty = true;
  private lastLightDraw = 0;
  private lastTick = performance.now();
  private markLayer = new Container();
  private markG = new Graphics();
  private zones: ZoneView[] = [];
  private showMarks = false;
  private selectedMark: string | null = null;
  private markDrag: { kind: 'light'; id: string; p: Point } | { kind: 'zone'; c: Point; r: number } | null = null;
  private noteMarks = new Set<string>();

  constructor(private el: HTMLElement, private cb: BoardCallbacks, private myId: string) {
    this.moveText = new Text({ text: '', style: { fontFamily: 'Cinzel', fontWeight: '700', fontSize: 16, fill: C.argent, stroke: { color: 0x000000, width: 5 } } });
    this.moveText.anchor.set(0.5, 1);
    this.measureText = new Text({ text: '', style: { fontFamily: 'Cinzel', fontWeight: '700', fontSize: 18, fill: C.argent, stroke: { color: 0x000000, width: 5 } } });
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.ready = this.init();
  }

  private async init() {
    await this.app.init({ background: C.fond, antialias: true, resizeTo: this.el, autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2) });
    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }
    this.el.appendChild(this.app.canvas);
    this.app.canvas.style.display = 'block';
    this.app.canvas.style.touchAction = 'none';
    this.app.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.viewport = new Viewport({
      screenWidth: this.el.clientWidth,
      screenHeight: this.el.clientHeight,
      worldWidth: 3000,
      worldHeight: 3000,
      events: this.app.renderer.events,
      passiveWheel: false,
      disableOnContextMenu: true,
    });
    this.viewport.drag({ mouseButtons: 'all' }).pinch().wheel({ smooth: 4 }).decelerate({ friction: 0.9 }).clampZoom({ minScale: 0.04, maxScale: 8 });
    this.app.stage.addChild(this.viewport);
    this.viewport.addChild(this.mapLayer, this.gridLayer, this.tokenLayer, this.fxLayer, this.lighting.dark, this.lighting.glow, this.fog.sprite, this.wallLayer, this.doorLayer, this.markLayer, this.overlay);
    this.markLayer.addChild(this.markG);
    this.markLayer.eventMode = 'none';
    this.app.stage.addChild(this.weather.root);
    this.overlay.addChild(this.previewG, this.measureG, this.measureText, this.alignG, this.moveText);
    this.fog.sprite.visible = false;
    this.viewport.on('zoomed', () => {
      this.drawWalls();
      this.layoutDoors();
      this.drawMarks();
    });
    this.measureText.anchor.set(0.5, 1.2);

    this.viewport.on('pointerdown', this.onBgDown);
    this.viewport.on('globalpointermove', this.onMove);
    this.viewport.on('pointerup', this.onUp);
    this.viewport.on('pointerupoutside', this.onUp);
    this.app.ticker.add(this.tick);
    this.resizeObs.observe(this.el);

    this.el.addEventListener('dragover', (e) => e.preventDefault());
    this.el.addEventListener('drop', this.onDrop);
    await document.fonts.load('700 18px Cinzel').catch(() => undefined);
    await document.fonts.load('italic 16px "Crimson Pro"').catch(() => undefined);
  }

  private resize() {
    if (!this.viewport) return;
    this.viewport.resize(this.el.clientWidth, this.el.clientHeight);
  }

  // ---------- Textures ----------

  private texture(fileId: string): Promise<Texture> {
    let p = this.textures.get(fileId);
    if (!p) {
      p = (async () => {
        const res = await fetch(this.cb.fileUrl(fileId));
        if (!res.ok) throw new Error('image introuvable');
        const blob = await res.blob();
        let bmp: ImageBitmap = await createImageBitmap(blob);
        const max = (this.app.renderer as unknown as { gl?: WebGLRenderingContext }).gl?.getParameter(0x0d33 /* MAX_TEXTURE_SIZE */) ?? 8192;
        if (bmp.width > max || bmp.height > max) {
          const s = max / Math.max(bmp.width, bmp.height);
          bmp = await createImageBitmap(bmp, { resizeWidth: Math.floor(bmp.width * s), resizeHeight: Math.floor(bmp.height * s), resizeQuality: 'high' });
        }
        return Texture.from(bmp);
      })();
      p.catch(() => this.textures.delete(fileId));
      this.textures.set(fileId, p);
    }
    return p;
  }

  // ---------- Scène ----------

  async setScene(scene: SceneData | null) {
    await this.ready;
    if (this.destroyed) return;
    const prevId = this.scene?.id;
    this.scene = scene;
    const key = scene?.map ? `${scene.map.fileId}` : '';
    if (key !== this.mapKey) {
      this.mapKey = key;
      this.mapSprite?.destroy();
      this.mapSprite = null;
      if (scene?.map) {
        const map = scene.map;
        try {
          const tex = await this.texture(map.fileId);
          if (this.mapKey !== key || this.destroyed) return;
          const s = new Sprite(tex);
          s.width = map.width;
          s.height = map.height;
          s.alpha = 0;
          this.mapSprite = s;
          this.mapLayer.addChild(s);
          this.fadeIn(s);
          this.el.dataset.carte = 'chargee';
          this.viewport.worldWidth = map.width;
          this.viewport.worldHeight = map.height;
          this.fit();
        } catch (e) {
          console.error(e);
        }
      } else {
        this.el.dataset.carte = 'aucune';
      }
    }
    const w = scene?.map?.width ?? 3000;
    const h = scene?.map?.height ?? 3000;
    this.viewport.worldWidth = w;
    this.viewport.worldHeight = h;
    if (prevId !== scene?.id) this.exploredKey = '\u0000';
    this.fog.resize(w, h);
    this.lighting.resize(w, h);
    this.lightDirty = true;
    this.drawGrid();
    this.scheduleFog();
    if (prevId !== scene?.id || this.firstFit) {
      this.firstFit = false;
      this.fit();
    }
  }

  fit() {
    if (!this.viewport) return;
    const w = this.scene?.map?.width ?? 1600;
    const h = this.scene?.map?.height ?? 1000;
    this.viewport.fit(true, w * 1.05, h * 1.05);
    this.viewport.moveCenter(w / 2, h / 2);
  }

  zoomBy(f: number) {
    this.viewport?.zoomPercent(f, true);
  }

  private fadeIn(s: Container) {
    if (reducedMotion()) {
      s.alpha = 1;
      return;
    }
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / 400);
      s.alpha = t;
      if (t < 1 && !s.destroyed) requestAnimationFrame(step);
    };
    step();
  }

  private drawGrid() {
    const g = this.gridLayer;
    g.clear();
    const grid = this.scene?.grid;
    if (!grid || grid.type === 'aucune') return;
    const w = this.scene?.map?.width ?? 3000;
    const h = this.scene?.map?.height ?? 3000;
    if (grid.type === 'carree') {
      for (let x = grid.offsetX % grid.size; x <= w; x += grid.size) g.moveTo(x, 0).lineTo(x, h);
      for (let y = grid.offsetY % grid.size; y <= h; y += grid.size) g.moveTo(0, y).lineTo(w, y);
    } else {
      const R = hexRadius(grid);
      const rows = Math.ceil(h / (R * 1.5)) + 2;
      const cols = Math.ceil(w / grid.size) + 2;
      for (let r = -1; r < rows; r++) {
        for (let c = -1; c < cols; c++) {
          const q = c - Math.floor(r / 2);
          const p = hexToPixel({ q, r }, { ...grid, offsetX: grid.offsetX % grid.size, offsetY: grid.offsetY % (R * 3) });
          if (p.x < -grid.size || p.y < -grid.size || p.x > w + grid.size || p.y > h + grid.size) continue;
          for (let i = 0; i < 6; i++) {
            const a = (Math.PI / 3) * i + Math.PI / 6;
            const x = p.x + R * Math.cos(a);
            const y = p.y + R * Math.sin(a);
            if (i === 0) g.moveTo(x, y);
            else g.lineTo(x, y);
          }
          g.closePath();
        }
      }
    }
    g.stroke({ width: 1.2, color: 0xffffff, alpha: 0.12 });
  }

  // ---------- Jetons ----------

  async setTokens(list: TokenView[]) {
    this.lightDirty = true;
    await this.ready;
    if (this.destroyed) return;
    const seen = new Set<string>();
    for (const t of list) {
      seen.add(t.id);
      let s = this.tokens.get(t.id);
      const isNew = !s;
      if (!s) {
        s = new TokenSprite();
        this.bindToken(s);
        this.tokens.set(t.id, s);
        this.tokenLayer.addChild(s.root);
        s.root.position.set(t.x, t.y);
        s.lastMoveSeq = t.moveSeq;
        s.lastFormSeq = t.formSeq;
        s.root.alpha = 0;
        this.fadeIn(s.root);
      }
      const prev = s.data;
      s.data = t;
      this.layoutToken(s, prev);
      // Déplacement fait par quelqu'un d'autre : on rejoue le trajet.
      if (!isNew && t.moveSeq !== s.lastMoveSeq) {
        s.lastMoveSeq = t.moveSeq;
        if (!s.dragging) {
          if (t.movedBy !== this.myId && t.path.length >= 2 && !reducedMotion()) this.startAnim(s, t.path);
          else {
            s.anim = null;
            s.root.position.set(t.x, t.y);
          }
        }
      } else if (!s.anim && !s.dragging && (s.root.x !== t.x || s.root.y !== t.y)) {
        s.root.position.set(t.x, t.y);
      }
      // Changement de forme : effet visuel chez tous.
      const formKey = this.formKey(t);
      if (!isNew && t.formSeq !== s.lastFormSeq) {
        s.lastFormSeq = t.formSeq;
        if (t.formFx === 'aucun' || reducedMotion()) void this.applyForm(s, formKey);
        else this.startFx(s, t.formFx, formKey);
      } else if (formKey !== s.shownFormKey && !s.fx) {
        void this.applyForm(s, formKey);
      }
    }
    for (const [id, s] of this.tokens) {
      if (!seen.has(id)) {
        s.root.destroy({ children: true });
        this.tokens.delete(id);
      }
    }
    this.updateSelection();
    this.scheduleFog();
  }

  private formKey(t: TokenView) {
    const f = t.forms.find((x) => x.id === t.formId) ?? t.forms[0];
    return `${f?.fileId ?? ''}|${t.name.slice(0, 1)}|${t.kind}|${t.size}|${this.scene?.grid.size}`;
  }

  private layoutToken(s: TokenSprite, prev?: TokenView) {
    const t = s.data;
    const cell = this.scene?.grid.size ?? 70;
    const r = Math.max(10, (SIZE_CELLS[t.size] * cell) / 2 - 3);
    const changed = !prev || prev.kind !== t.kind || prev.size !== t.size || r !== s.radius || prev.hidden !== t.hidden;
    s.radius = r;
    if (changed) {
      s.ring.clear();
      s.ring.circle(0, 0, r).fill({ color: 0x000000, alpha: 0.5 });
      s.ring.circle(0, 2, r).fill({ color: 0x000000, alpha: 0.35 });
      s.ring.circle(0, 0, r).fill(C.fond).stroke({ width: Math.max(2, r * 0.08), color: t.kind === 'ennemi' ? C.rougeSombre : C.metal });
      s.ring.circle(0, 0, r * 0.84).fill(KIND_FILL[t.kind]).stroke({ width: Math.max(1.5, r * 0.04), color: KIND_RING[t.kind] });
      s.mask.clear();
      s.mask.circle(0, 0, r * 0.8).fill(0xffffff);
      s.hiddenMark.clear();
      if (t.hidden) {
        // Hachures rouges : « caché aux joueurs »
        const n = 16;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2;
          const a1 = a0 + Math.PI / n;
          s.hiddenMark.arc(0, 0, r + 5, a0, a1).stroke({ width: 2, color: C.rouge, alpha: 0.9 });
        }
      }
    }
    s.ring.alpha = t.hidden ? 0.6 : 1;
    s.portrait.alpha = t.hidden ? 0.55 : 1;
    s.body.rotation = (t.rotation * Math.PI) / 180;
    s.label.text = t.name;
    s.label.position.set(0, r + 6);
    s.label.style.fontSize = Math.max(12, Math.min(20, r * 0.45));
    const conds = (t.conditions ?? []).map((c) => c.label + (c.rounds != null ? ` ${c.rounds}` : '')).join(' · ');
    s.condText.text = conds;
    s.condText.position.set(0, r + 8 + s.label.style.fontSize * 1.2);
    s.condText.style.fontSize = Math.max(11, Math.min(15, r * 0.34));
    this.drawTurnRing(s);
    this.drawNoteDot(s);
    s.root.cursor = this.cb.canControl(t) && !t.locked ? 'grab' : 'pointer';
  }

  private async applyForm(s: TokenSprite, key: string) {
    s.shownFormKey = key;
    const t = s.data;
    const f = t.forms.find((x) => x.id === t.formId) ?? t.forms[0];
    const r = s.radius;
    let child: Container;
    if (f?.fileId) {
      try {
        const tex = await this.texture(f.fileId);
        if (s.shownFormKey !== key || s.root.destroyed) return;
        const sp = new Sprite(tex);
        sp.anchor.set(0.5);
        const scale = (r * 1.6) / Math.min(tex.width, tex.height);
        sp.scale.set(scale);
        child = sp;
      } catch {
        child = this.letter(t, r);
      }
    } else {
      child = this.letter(t, r);
    }
    if (s.root.destroyed) return;
    s.portrait.removeChildren().forEach((c) => c.destroy());
    s.portrait.addChild(child);
  }

  private letter(t: TokenView, r: number): Text {
    const txt = new Text({ text: (t.name.trim()[0] ?? '?').toUpperCase(), style: { fontFamily: 'Cinzel', fontWeight: '700', fontSize: Math.max(10, r * 0.8), fill: C.texte } });
    txt.anchor.set(0.5);
    return txt;
  }

  private bindToken(s: TokenSprite) {
    s.root.on('pointerdown', (e: FederatedPointerEvent) => {
      if (this.tool !== 'select') return;
      e.stopPropagation();
      const t = s.data;
      if (e.button === 2) {
        this.select(t.id);
        this.cb.onContextMenu(t.id, e.clientX, e.clientY);
        return;
      }
      this.select(t.id);
      if (e.pointerType === 'touch') {
        if (this.longPress) clearTimeout(this.longPress);
        const { clientX, clientY } = e;
        this.pressAt = { x: clientX, y: clientY };
        const press = setTimeout(() => {
          // Une image de plus : sur un appareil lent, le mouvement du doigt peut être encore en attente.
          requestAnimationFrame(() => {
            if (this.longPress !== press) return; // doigt levé ou jeton déplacé entre-temps
            this.longPress = null;
            this.cancelDrag();
            this.cb.onContextMenu(t.id, clientX, clientY);
          });
        }, 550);
        this.longPress = press;
      }
      if (!this.cb.canControl(t) || t.locked) return;
      const w = this.viewport.toWorld(e.global);
      s.anim = null;
      s.dragging = true;
      const budget = this.cb.moveBudget ? this.cb.moveBudget(t) : null;
      this.dragState = { sprite: s, points: [{ x: s.root.x, y: s.root.y }], offset: { x: s.root.x - w.x, y: s.root.y - w.y }, lastValid: { x: s.root.x, y: s.root.y }, cells: [{ x: t.x, y: t.y }], used: 0, budget };
      this.showMoveText();
      this.viewport.plugins.pause('drag');
      this.viewport.plugins.pause('decelerate');
      s.root.cursor = 'grabbing';
      this.tokenLayer.addChild(s.root); // au premier plan
    });
  }

  private cancelDrag() {
    const d = this.dragState;
    if (!d) return;
    d.sprite.dragging = false;
    d.sprite.root.position.set(d.sprite.data.x, d.sprite.data.y);
    this.dragState = null;
    this.moveText.text = '';
    this.viewport.plugins.resume('drag');
    this.viewport.plugins.resume('decelerate');
  }

  private select(id: string | null) {
    this.selected = id;
    this.updateSelection();
    this.cb.onSelect(id);
  }

  setSelected(id: string | null) {
    this.selected = id;
    this.updateSelection();
  }

  private updateSelection() {
    for (const [id, s] of this.tokens) {
      s.glow.clear();
      if (id === this.selected) {
        s.glow.circle(0, 0, s.radius + 4).stroke({ width: 3, color: C.rouge, alpha: 0.95 });
        s.glow.circle(0, 0, s.radius + 9).stroke({ width: 6, color: C.rouge, alpha: 0.18 });
      }
    }
  }

  // ---------- Animations ----------

  private startAnim(s: TokenSprite, path: Point[]) {
    const from = { x: s.root.x, y: s.root.y };
    const full = [from, ...path.slice(1)];
    const length = pathLength(full);
    const cell = this.scene?.grid.size ?? 70;
    const duration = Math.min(2200, Math.max(280, (length / (cell * 7)) * 1000));
    s.anim = { path: full, length, start: performance.now(), duration, lastTrail: 0 };
  }

  private startFx(s: TokenSprite, kind: 'fumee' | 'eclat', key: string) {
    if (s.fx) for (const p of s.fx.particles) p.destroy();
    const particles: Graphics[] = [];
    const n = kind === 'fumee' ? 16 : 2;
    for (let i = 0; i < n; i++) {
      const g = new Graphics();
      if (kind === 'fumee') g.circle(0, 0, s.radius * (0.35 + Math.random() * 0.3)).fill({ color: 0x9a9ca3, alpha: 0.55 });
      else g.circle(0, 0, s.radius).stroke({ width: i ? 3 : 8, color: i ? C.argent : C.rouge, alpha: 0.9 });
      g.position.set(s.root.x, s.root.y);
      (g as Graphics & { seed?: number }).seed = Math.random() * Math.PI * 2;
      this.fxLayer.addChild(g);
      particles.push(g);
    }
    s.fx = { kind, start: performance.now(), swapped: false, particles };
    s.pendingFormKey = key;
  }

  private tick = () => {
    const now = performance.now();
    const dt = now - this.lastTick;
    this.lastTick = now;
    this.tickLighting(now, dt);
    if (this.fog.sprite.visible) this.fog.animate(now);
    for (const s of this.tokens.values()) {
      if (s.anim) {
        const a = s.anim;
        const t = Math.min(1, (now - a.start) / a.duration);
        const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        const p = pointAlong(a.path, e * a.length);
        s.root.position.set(p.x, p.y);
        if (now - a.lastTrail > 35 && t < 1) {
          a.lastTrail = now;
          this.trail(p, s.radius);
        }
        if (t >= 1) {
          s.anim = null;
          s.root.position.set(s.data.x, s.data.y);
        }
      }
      if (s.fx) {
        const f = s.fx;
        const el = now - f.start;
        const total = f.kind === 'fumee' ? 900 : 520;
        const t = Math.min(1, el / total);
        const swapAt = f.kind === 'fumee' ? 0.35 : 0.2;
        if (!f.swapped && t >= swapAt && s.pendingFormKey) {
          f.swapped = true;
          void this.applyForm(s, s.pendingFormKey);
        }
        if (f.kind === 'fumee') {
          f.particles.forEach((g) => {
            const seed = (g as Graphics & { seed?: number }).seed ?? 0;
            const d = s.radius * (0.2 + 1.1 * t);
            g.position.set(s.root.x + Math.cos(seed) * d, s.root.y + Math.sin(seed) * d - t * s.radius * 0.6);
            g.scale.set(0.6 + t * 1.2);
            g.alpha = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
          });
          s.body.alpha = t < swapAt ? 1 - (t / swapAt) * 0.7 : 0.3 + ((t - swapAt) / (1 - swapAt)) * 0.7;
        } else {
          f.particles.forEach((g, i) => {
            g.position.set(s.root.x, s.root.y);
            g.scale.set(1 + t * (i ? 1.6 : 0.9));
            g.alpha = 1 - t;
          });
          const bump = t < 0.25 ? 1 + t * 0.6 : 1.15 - (t - 0.25) * 0.2;
          s.body.scale.set(Math.max(1, bump));
        }
        if (t >= 1) {
          for (const g of f.particles) g.destroy();
          s.fx = null;
          s.body.alpha = 1;
          s.body.scale.set(1);
        }
      }
    }
    const moving = !!this.dragState || [...this.tokens.values()].some((s) => s.anim);
    if (this.fogCfg && this.fogCfg.mode === 'dynamique' && moving) {
      if (now - this.lastFogAt > 33) this.computeFog();
    }
    // Fin d'un mouvement : un dernier calcul complet (zones explorées comprises).
    if (this.fogMoving && !moving) this.scheduleFog();
    this.fogMoving = moving;
    // Les traînées s'estompent
    for (const c of [...this.fxLayer.children]) {
      const g = c as Graphics & { born?: number };
      if (g.born !== undefined) {
        const t = (now - g.born) / 450;
        if (t >= 1) g.destroy();
        else g.alpha = 0.35 * (1 - t);
      }
    }
  };

  private trail(p: Point, r: number) {
    const g = new Graphics() as Graphics & { born?: number };
    g.circle(0, 0, r * 0.55).fill({ color: C.argent, alpha: 1 });
    g.position.set(p.x, p.y);
    g.born = performance.now();
    g.alpha = 0.35;
    this.fxLayer.addChildAt(g, 0);
  }

  // ---------- Outils ----------

  async setTool(tool: Tool) {
    await this.ready;
    this.tool = tool;
    this.alignFirst = null;
    this.endChain();
    this.cancelDraft();
    this.alignG.clear();
    this.tokenLayer.eventMode = tool === 'select' ? 'passive' : 'none';
    if (tool === 'select') this.viewport.plugins.resume('drag');
    else this.viewport.plugins.pause('drag');
    this.app.canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
  }

  private onBgDown = (e: FederatedPointerEvent) => {
    const w = this.viewport.toWorld(e.global);
    const p = { x: w.x, y: w.y };
    if (e.altKey || this.tool === 'ping') {
      this.cb.onPing(p);
      this.showPing(p, '#c8143a', '');
      return;
    }
    if (this.tool === 'select' && e.button === 0) {
      if (this.selected) this.select(null);
      return;
    }
    if (this.tool === 'walls') return this.wallDown(p, e);
    if (this.tool === 'light' && e.button === 0) return this.lightDown(p);
    if (this.tool === 'zone' && e.button === 0) {
      this.markDrag = { kind: 'zone', c: p, r: 0 };
      return;
    }
    if (this.tool === 'fog' && e.button === 0) return this.fogDown(p);
    if (this.tool === 'measure' && e.button === 0) {
      const g = this.scene?.grid;
      const start = g && g.type !== 'aucune' ? snapToGrid(p, g) : p;
      this.measuring = [start, start];
      this.drawMeasure();
      return;
    }
    if (this.tool === 'align' && e.button === 0) {
      if (!this.alignFirst) {
        this.alignFirst = p;
        this.alignG.clear().circle(p.x, p.y, 5).fill(C.rouge);
      } else {
        const a = this.alignFirst;
        this.alignFirst = null;
        this.alignG.clear();
        this.cb.onAlign(a, p);
      }
    }
  };

  private onMove = (e: FederatedPointerEvent) => {
    if (this.markDrag) {
      const w = this.viewport.toWorld(e.global);
      if (this.markDrag.kind === 'light') this.markDrag.p = { x: w.x, y: w.y };
      else this.markDrag.r = Math.hypot(w.x - this.markDrag.c.x, w.y - this.markDrag.c.y);
      this.drawMarks();
      return;
    }
    if (this.dragState) {
      const d = this.dragState;
      const w = this.viewport.toWorld(e.global);
      let p = { x: w.x + d.offset.x, y: w.y + d.offset.y };
      if (!this.cb.canPassWalls()) p = clampMove(d.lastValid, p, this.moveSegments()).point;
      // Mouvement compté case par case ; au-delà du mouvement restant, le jeton s'arrête.
      const g = this.scene?.grid;
      if (g && g.type !== 'aucune') {
        const cell = snapToGrid(p, g, SIZE_CELLS[d.sprite.data.size]);
        const last = d.cells[d.cells.length - 1];
        if (cell.x !== last.x || cell.y !== last.y) {
          const back = d.cells.length > 1 ? d.cells[d.cells.length - 2] : null;
          if (back && back.x === cell.x && back.y === cell.y) {
            // Retour sur ses pas : on rend le mouvement.
            d.used -= cellDistance(back, last, g) * g.unit;
            d.cells.pop();
          } else {
            const add = cellDistance(last, cell, g) * g.unit;
            if (d.budget != null && d.used + add > d.budget + 1e-6) {
              this.showMoveText(true);
              return;
            }
            d.used += add;
            d.cells.push(cell);
          }
          this.showMoveText();
        }
      }
      d.lastValid = p;
      d.sprite.root.position.set(p.x, p.y);
      const last = d.points[d.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 4) d.points.push(p);
      if (this.longPress && Math.hypot(e.clientX - this.pressAt.x, e.clientY - this.pressAt.y) > 10) {
        clearTimeout(this.longPress);
        this.longPress = null;
      }
      return;
    }
    if (this.tool === 'walls' && this.chain) {
      const w = this.viewport.toWorld(e.global);
      const p = this.snapWallPoint({ x: w.x, y: w.y }, e.shiftKey, e.ctrlKey || e.metaKey);
      this.drawChainPreview(p);
      return;
    }
    if (this.tool === 'fog' && this.fogDraft) {
      const w = this.viewport.toWorld(e.global);
      this.fogMove({ x: w.x, y: w.y });
      return;
    }
    if (this.measuring) {
      const w = this.viewport.toWorld(e.global);
      const g = this.scene?.grid;
      const p = g && g.type !== 'aucune' ? snapToGrid({ x: w.x, y: w.y }, g) : { x: w.x, y: w.y };
      this.measuring[this.measuring.length - 1] = p;
      this.drawMeasure();
      this.cb.onMeasure(this.measuring);
    }
  };

  private onUp = () => {
    if (this.longPress) {
      clearTimeout(this.longPress);
      this.longPress = null;
    }
    if (this.markDrag) {
      const m = this.markDrag;
      this.markDrag = null;
      if (m.kind === 'light') {
        const l = this.mapLights.find((x) => x.id === m.id);
        if (l && Math.hypot(l.x - m.p.x, l.y - m.p.y) > 2) this.cb.onLightMove?.(m.id, m.p);
      } else if (m.r > 12) {
        this.cb.onZoneCircle?.(m.c, Math.round(m.r));
      } else {
        const hit = this.zones.filter((z) => Math.hypot(z.x - m.c.x, z.y - m.c.y) <= z.radius).sort((a, b) => a.radius - b.radius)[0];
        this.selectedMark = hit?.id ?? null;
        this.cb.onZoneSelect?.(hit?.id ?? null);
      }
      this.drawMarks();
      return;
    }
    if (this.dragState) {
      const d = this.dragState;
      this.dragState = null;
      this.viewport.plugins.resume('drag');
      this.viewport.plugins.resume('decelerate');
      const s = d.sprite;
      s.dragging = false;
      s.root.cursor = 'grab';
      const end = { x: s.root.x, y: s.root.y };
      const g = this.scene?.grid;
      let final = g ? snapToGrid(end, g, SIZE_CELLS[s.data.size]) : end;
      if (!this.cb.canPassWalls() && clampMove(end, final, this.moveSegments(), 0).blocked) final = end;
      this.moveText.text = '';
      const moved = Math.hypot(final.x - s.data.x, final.y - s.data.y) > 1;
      if (!moved) {
        s.root.position.set(s.data.x, s.data.y);
        return;
      }
      d.points.push(final);
      const path = simplifyPath(d.points, 5);
      // Petit glissement local jusqu'au centre de la case
      s.anim = { path: [end, final], length: Math.hypot(final.x - end.x, final.y - end.y), start: performance.now(), duration: 120, lastTrail: Infinity };
      const gr = this.scene?.grid;
      const meters = gr && gr.type !== 'aucune' ? Math.round(d.used * 10) / 10 : Math.round((pathMeters(path, gr ?? { type: 'aucune', size: 70, offsetX: 0, offsetY: 0, unit: 1.5 })) * 10) / 10;
      this.cb.onMoveEnd(s.data.id, path, final, meters);
      return;
    }
    if (this.tool === 'fog' && this.fogDraft && this.toolOpts.fogShape !== 'poly') {
      this.commitFog();
      return;
    }
    if (this.measuring) {
      this.measuring = null;
      this.measureG.clear();
      this.measureText.text = '';
      this.cb.onMeasure(null);
    }
  };

  private drawMeasure() {
    const pts = this.measuring;
    this.measureG.clear();
    if (!pts || !this.scene) return;
    this.drawRuler(this.measureG, this.measureText, pts, C.argent);
  }

  private drawRuler(g: Graphics, t: Text, pts: Point[], color: number) {
    const grid = this.scene!.grid;
    const a = pts[0];
    const b = pts[pts.length - 1];
    const sc = 1 / this.viewport.scale.x;
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 3 * sc, color, alpha: 0.9 });
    g.circle(a.x, a.y, 5 * sc).fill(color);
    g.circle(b.x, b.y, 5 * sc).fill(color);
    const meters = cellDistance(a, b, grid) * grid.unit;
    t.text = formatMeters(meters);
    t.scale.set(sc);
    t.position.set(b.x, b.y);
  }

  showRemoteMeasure(from: string, pts: Point[] | null, color: string) {
    if (!this.viewport) return;
    let m = this.remoteMeasures.get(from);
    if (!pts) {
      if (m) {
        m.g.destroy();
        m.t.destroy();
        this.remoteMeasures.delete(from);
      }
      return;
    }
    if (!m) {
      m = { g: new Graphics(), t: new Text({ text: '', style: { fontFamily: 'Cinzel', fontWeight: '700', fontSize: 18, fill: color, stroke: { color: 0x000000, width: 5 } } }) };
      m.t.anchor.set(0.5, 1.2);
      this.overlay.addChild(m.g, m.t);
      this.remoteMeasures.set(from, m);
    }
    m.g.clear();
    this.drawRuler(m.g, m.t, pts, parseInt(color.slice(1), 16) || C.argent);
  }

  showPing(p: Point, color: string, pseudo: string) {
    if (!this.viewport) return;
    const c = parseInt(color.slice(1), 16) || C.rouge;
    const g = new Graphics();
    const sc = 1 / this.viewport.scale.x;
    const label = pseudo
      ? new Text({ text: pseudo, style: { fontFamily: 'Crimson Pro', fontStyle: 'italic', fontSize: 18, fill: C.texte, stroke: { color: 0, width: 4 } } })
      : null;
    if (label) {
      label.anchor.set(0.5, 0);
      label.scale.set(sc);
      label.position.set(p.x, p.y + 26 * sc);
      this.overlay.addChild(label);
    }
    this.overlay.addChild(g);
    const start = performance.now();
    const step = () => {
      const t = (performance.now() - start) / 1600;
      if (t >= 1 || g.destroyed) {
        g.destroy();
        label?.destroy();
        return;
      }
      g.clear();
      for (let i = 0; i < 3; i++) {
        const k = (t * 1.6 + i * 0.25) % 1;
        g.circle(p.x, p.y, (10 + k * 60) * sc).stroke({ width: 3 * sc, color: c, alpha: (1 - k) * (1 - t) });
      }
      g.moveTo(p.x, p.y - 8 * sc).lineTo(p.x + 8 * sc, p.y).lineTo(p.x, p.y + 8 * sc).lineTo(p.x - 8 * sc, p.y).closePath().fill({ color: c, alpha: 1 - t });
      if (label) label.alpha = 1 - t;
      requestAnimationFrame(step);
    };
    step();
  }


  // ---------- Murs et portes ----------

  setWalls(walls: WallView[]) {
    this.walls = walls;
    this.wallsVer++;
    this.visCache.clear();
    if (!this.viewport) return;
    this.drawWalls();
    this.buildDoors();
    this.scheduleFog();
  }

  setSelectedWall(id: string | null) {
    this.selectedWall = id;
    this.drawWalls();
  }

  setToolOptions(o: ToolOptions) {
    this.toolOpts = o;
  }

  private moveSegments() {
    return this.walls.filter(blocksMove).map(toSegment);
  }

  /** Accroche aux extrémités de murs, puis à la grille ; Maj : angles droits ; Ctrl : sans grille. */
  private snapWallPoint(p: Point, shift: boolean, free: boolean): Point {
    const tol = 12 / this.viewport.scale.x;
    let best: Point | null = null;
    let bestD = tol * tol;
    const cands: Point[] = [];
    for (const w of this.walls) cands.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
    if (this.chain) cands.push(...this.chain);
    for (const c of cands) {
      const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) return { ...best };
    let q = { ...p };
    const last = this.chain?.[this.chain.length - 1];
    if (shift && last) {
      if (Math.abs(q.x - last.x) > Math.abs(q.y - last.y)) q.y = last.y;
      else q.x = last.x;
    }
    const g = this.scene?.grid;
    if (g && g.type === 'carree' && !free) {
      const sx = Math.round((q.x - g.offsetX) / g.size) * g.size + g.offsetX;
      const sy = Math.round((q.y - g.offsetY) / g.size) * g.size + g.offsetY;
      q = shift && last ? (q.y === last.y ? { x: sx, y: q.y } : { x: q.x, y: sy }) : { x: sx, y: sy };
    }
    return q;
  }

  private wallDown(p: Point, e: FederatedPointerEvent) {
    if (e.button === 2) {
      this.endChain();
      return;
    }
    if (e.button !== 0) return;
    const now = performance.now();
    const dbl = now - this.lastClick.t < 320 && Math.hypot(e.global.x - this.lastClick.x, e.global.y - this.lastClick.y) < 6;
    this.lastClick = { t: now, x: e.global.x, y: e.global.y };
    if (dbl) {
      this.endChain();
      return;
    }
    if (!this.chain) {
      // Clic sur un mur existant (hors extrémités) : on le sélectionne.
      const tol = 7 / this.viewport.scale.x;
      const endTol = 12 / this.viewport.scale.x;
      const hit = this.walls.find((w) => {
        const a = { x: w.x1, y: w.y1 };
        const b = { x: w.x2, y: w.y2 };
        return distSqToSegment(p, a, b) < tol * tol && Math.hypot(p.x - a.x, p.y - a.y) > endTol && Math.hypot(p.x - b.x, p.y - b.y) > endTol;
      });
      if (hit) {
        this.selectedWall = hit.id;
        this.cb.onWallSelect(hit.id);
        this.drawWalls();
        return;
      }
      if (this.selectedWall) {
        this.selectedWall = null;
        this.cb.onWallSelect(null);
        this.drawWalls();
      }
      this.chain = [this.snapWallPoint(p, false, e.ctrlKey || e.metaKey)];
      this.drawChainPreview(this.chain[0]);
      return;
    }
    const q = this.snapWallPoint(p, e.shiftKey, e.ctrlKey || e.metaKey);
    const last = this.chain[this.chain.length - 1];
    if (Math.hypot(q.x - last.x, q.y - last.y) < 2) return;
    this.cb.onWallSegment(last, q);
    this.chain.push(q);
    this.drawChainPreview(q);
  }

  /** Un tracé (mur ou brouillard) est-il en cours ? */
  hasDraft(): boolean {
    return !!this.chain || !!this.fogDraft;
  }

  endChain() {
    this.chain = null;
    this.previewG.clear();
  }

  private drawChainPreview(cursor: Point) {
    const g = this.previewG;
    g.clear();
    if (!this.chain) return;
    const sc = 1 / this.viewport.scale.x;
    const last = this.chain[this.chain.length - 1];
    g.moveTo(last.x, last.y).lineTo(cursor.x, cursor.y).stroke({ width: 3 * sc, color: C.rouge, alpha: 0.9 });
    g.circle(cursor.x, cursor.y, 5 * sc).fill(C.argent);
    g.circle(last.x, last.y, 4 * sc).fill(C.rouge);
  }

  private drawWalls() {
    const g = this.wallLayer;
    g.clear();
    if (!this.viewport || !this.fogCfg?.showWalls) return;
    const sc = 1 / this.viewport.scale.x;
    for (const w of this.walls) {
      const a = { x: w.x1, y: w.y1 };
      const b = { x: w.x2, y: w.y2 };
      const sel = w.id === this.selectedWall;
      const width = (sel ? 6 : 4) * sc;
      if (w.kind === 'plein') {
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: width + 3 * sc, color: 0x000000, alpha: 0.7 });
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color: sel ? C.rouge : C.argent });
      } else if (w.kind === 'fenetre') {
        dashed(g, a, b, 10 * sc, 6 * sc);
        g.stroke({ width, color: sel ? C.rouge : C.bleu });
      } else if (w.kind === 'rideau') {
        dashed(g, a, b, 4 * sc, 6 * sc);
        g.stroke({ width, color: sel ? C.rouge : 0x8fbf7a });
      } else {
        if (w.open) {
          dashed(g, a, b, 3 * sc, 5 * sc);
          g.stroke({ width: 2.5 * sc, color: C.rouge, alpha: 0.8 });
        } else {
          g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: width + 3 * sc, color: 0x000000, alpha: 0.7 });
          g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: width + 1 * sc, color: sel ? C.argent : C.rouge });
        }
      }
      g.rect(a.x - 3 * sc, a.y - 3 * sc, 6 * sc, 6 * sc).fill(C.metal);
      g.rect(b.x - 3 * sc, b.y - 3 * sc, 6 * sc, 6 * sc).fill(C.metal);
    }
  }

  /** Icônes de porte, cliquables, au milieu de chaque porte. */
  private buildDoors() {
    this.doorLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    for (const w of this.walls) {
      if (w.kind !== 'porte') continue;
      const c = new Container();
      const g = new Graphics();
      const label = w.locked ? 'verrouillée' : w.open ? 'ouverte' : 'fermée';
      g.rect(-11, -11, 22, 22).fill({ color: C.fond }).stroke({ width: 2, color: w.open ? C.metal : C.rouge });
      if (w.open) g.moveTo(-6, 6).lineTo(-6, -6).lineTo(4, -8).lineTo(4, 8).closePath().stroke({ width: 1.6, color: C.argent });
      else g.rect(-6, -7, 12, 14).fill({ color: C.rougeSombre }).stroke({ width: 1.6, color: C.argent });
      if (w.locked) g.circle(0, 0, 2.2).fill(C.argent);
      g.rotation = Math.PI / 4;
      c.addChild(g);
      c.position.set((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2);
      c.eventMode = 'static';
      c.cursor = 'pointer';
      (c as Container & { wallId?: string; doorLabel?: string }).wallId = w.id;
      (c as Container & { doorLabel?: string }).doorLabel = label;
      c.on('pointerdown', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        if (this.tool === 'walls') {
          this.selectedWall = w.id;
          this.cb.onWallSelect(w.id);
          this.drawWalls();
          return;
        }
        this.cb.onDoorClick(w.id);
      });
      this.doorLayer.addChild(c);
    }
    this.layoutDoors();
  }

  private layoutDoors() {
    if (!this.viewport) return;
    const sc = 1 / this.viewport.scale.x;
    for (const c of this.doorLayer.children) c.scale.set(Math.max(sc, 0.5));
  }

  /** Position d'une porte à l'écran (tests). */
  doorScreen(id: string): Point | null {
    const c = this.doorLayer.children.find((x) => (x as Container & { wallId?: string }).wallId === id);
    if (!c || !this.viewport || !c.visible) return null;
    const p = this.viewport.toScreen(c.x, c.y);
    return { x: p.x, y: p.y };
  }

  // ---------- Brouillard ----------

  setFogConfig(cfg: FogConfig) {
    const prev = this.fogCfg;
    this.fogCfg = cfg;
    const key = cfg.explored.join(',') + (cfg.record ? '|r' : '');
    if (key !== this.exploredKey) {
      this.exploredKey = key;
      this.fog.setExplored(cfg.explored, cfg.record && cfg.explored.length > 0);
    }
    if (!this.viewport) return;
    if (!prev || prev.showWalls !== cfg.showWalls) this.drawWalls();
    this.scheduleFog();
  }

  private scheduleFog() {
    if (this.fogPending) return;
    this.fogPending = true;
    requestAnimationFrame(() => {
      this.fogPending = false;
      this.computeFog();
    });
  }

  private computeFog() {
    if (!this.viewport || this.destroyed) return;
    const t0 = performance.now();
    this.computeFogInner();
    this.fogTimes.push(performance.now() - t0);
    if (this.fogTimes.length > 120) this.fogTimes.shift();
  }

  private computeFogInner() {
    this.lastFogAt = performance.now();
    const cfg = this.fogCfg;
    const showAll = () => {
      this.fog.sprite.visible = false;
      for (const s of this.tokens.values()) s.root.visible = true;
      for (const c of this.doorLayer.children) c.visible = true;
    };
    if (!cfg || !this.scene || cfg.mode === 'aucun') return showAll();
    const w = this.scene.map?.width ?? 3000;
    const h = this.scene.map?.height ?? 3000;
    const bounds = { x: 0, y: 0, w, h };
    const sight = this.walls.filter(blocksSight).map(toSegment);
    const isViewer = (t: TokenView) => (cfg.viewers === 'owned' ? t.owners.length > 0 : t.owners.some((o) => (cfg.viewers as string[]).includes(o)));
    const grid = this.scene.grid;
    const pxPerMeter = grid.size / grid.unit;
    const visions: Vision[] = [];
    if (cfg.mode === 'dynamique') {
      for (const s of this.tokens.values()) {
        if (!s.data.sight || s.data.hidden || !isViewer(s.data)) continue;
        const range = s.data.sightRange > 0 ? s.data.sightRange * pxPerMeter : Infinity;
        const dv = (s.data.darkvision ?? 0) * pxPerMeter;
        const c = this.visCache.get(s.data.id);
        if (c && c.x === s.root.x && c.y === s.root.y && c.range === range && c.ver === this.wallsVer && c.w === w && c.h === h) {
          visions.push({ x: s.root.x, y: s.root.y, poly: c.poly, darkvision: dv });
          continue;
        }
        const poly = visibilityPolygon({ x: s.root.x, y: s.root.y }, sight, bounds, range);
        this.visCache.set(s.data.id, { x: s.root.x, y: s.root.y, range, ver: this.wallsVer, w, h, poly });
        visions.push({ x: s.root.x, y: s.root.y, poly, darkvision: dv });
      }
    }
    const night = cfg.mode === 'dynamique' && this.lightCfg.darkness >= NIGHT_THRESHOLD;
    const lights: LitSource[] = night ? this.lightSources().map((l) => ({ x: l.x, y: l.y, radius: l.bright + l.dim, poly: l.poly })) : [];
    this.fog.sprite.visible = true;
    this.fog.draw({ visions, shapes: cfg.shapes, opacity: cfg.opacity, dynamic: cfg.mode === 'dynamique', night, lights, exploredFog: cfg.exploredFog, mist: cfg.mist && !reducedMotion(), quick: true });
    // Version douce (flou des bords) : dessinée par la brume animée, au plus tard 80 ms après.
    // Zones explorées : pendant un mouvement, cinq fois par seconde suffit.
    if (cfg.record && cfg.mode === 'dynamique' && (!this.fogMoving || performance.now() - this.lastRecordAt > 200)) {
      this.lastRecordAt = performance.now();
      const b = this.fog.recordExplored();
      if (b) this.cb.onExplored(b);
    }
    for (const s of this.tokens.values()) {
      s.root.visible = !cfg.hideUnseen || isViewer(s.data) || this.fog.sees({ x: s.root.x, y: s.root.y });
      s.root.eventMode = s.root.visible ? 'static' : 'none';
    }
    for (const c of this.doorLayer.children) {
      if (cfg.showWalls) {
        c.visible = true;
        continue;
      }
      const wall = this.walls.find((x) => x.id === (c as Container & { wallId?: string }).wallId);
      if (!wall) continue;
      const nx = -(wall.y2 - wall.y1);
      const ny = wall.x2 - wall.x1;
      const len = Math.hypot(nx, ny) || 1;
      const off = 8;
      c.visible =
        this.fog.sees({ x: c.x + (nx / len) * off, y: c.y + (ny / len) * off }) || this.fog.sees({ x: c.x - (nx / len) * off, y: c.y - (ny / len) * off });
    }
  }

  // ---------- Lumières, nuit, météo (étape 5) ----------

  setLighting(cfg: LightingConfig) {
    const prev = this.lightCfg;
    this.lightCfg = cfg;
    if (!this.viewport) return;
    if (prev.weather !== cfg.weather) this.weather.set(cfg.weather, reducedMotion());
    this.lightDirty = true;
    if (prev.darkness !== cfg.darkness) this.scheduleFog();
  }

  setLights(list: LightView[]) {
    this.mapLights = list;
    this.lightDirty = true;
    this.drawMarks();
    this.scheduleFog();
  }

  /** Toutes les lumières de la scène : posées sur la carte ou portées par un jeton (elles le suivent). */
  private lightSources(): LightSource[] {
    const sc = this.scene;
    if (!sc) return [];
    const ppm = sc.grid.size / sc.grid.unit;
    const w = sc.map?.width ?? 3000;
    const h = sc.map?.height ?? 3000;
    const sight = this.walls.filter(blocksSight).map(toSegment);
    const out: LightSource[] = [];
    const add = (key: string, x: number, y: number, l: { bright: number; dim: number; color: string; flicker: boolean }) => {
      const r = (l.bright + l.dim) * ppm;
      if (r <= 0) return;
      let c = this.lightPolyCache.get(key);
      if (!c || c.x !== x || c.y !== y || c.r !== r || c.ver !== this.wallsVer) {
        c = { x, y, r, ver: this.wallsVer, poly: visibilityPolygon({ x, y }, sight, { x: 0, y: 0, w, h }, r) };
        this.lightPolyCache.set(key, c);
      }
      out.push({ key, x, y, bright: l.bright * ppm, dim: l.dim * ppm, color: l.color, flicker: l.flicker, poly: c.poly });
    };
    for (const l of this.mapLights) add(`l:${l.id}`, l.x, l.y, l);
    for (const s of this.tokens.values()) if (s.data.light) add(`t:${s.data.id}`, s.root.x, s.root.y, s.data.light);
    return out;
  }

  private tickLighting(now: number, dt: number) {
    if (!this.viewport) return;
    const target = this.lightCfg.darkness;
    if (Math.abs(this.darkCur - target) > 0.0005) {
      const step = reducedMotion() ? 1 : dt / 1400;
      const diff = target - this.darkCur;
      this.darkCur += Math.max(-step, Math.min(step, diff));
      this.lightDirty = true;
    }
    if (this.weather.current !== 'aucune') this.weather.update(dt, this.el.clientWidth, this.el.clientHeight);
    const moving = !!this.dragState || [...this.tokens.values()].some((s) => s.anim);
    const flicker = (this.darkCur > 0.05 && this.mapLights.some((l) => l.flicker)) || [...this.tokens.values()].some((s) => s.data.light?.flicker);
    if (this.lightDirty || ((moving || (flicker && !reducedMotion())) && now - this.lastLightDraw > 60)) {
      this.lightDirty = false;
      this.lastLightDraw = now;
      const sources = this.darkCur > 0.01 ? this.lightSources() : [];
      this.lighting.draw(sources, this.darkCur, this.lightCfg.strength, now);
    }
  }

  // ---------- Repères du MJ : lumières posées, zones sonores ----------

  setSoundZones(zones: ZoneView[]) {
    this.zones = zones;
    this.drawMarks();
  }

  setMarksVisible(v: boolean) {
    this.showMarks = v;
    this.drawMarks();
  }

  setSelectedMark(id: string | null) {
    this.selectedMark = id;
    this.drawMarks();
  }

  private lightDown(p: Point) {
    const k = 1 / (this.viewport?.scale.x || 1);
    const hit = this.mapLights.find((l) => Math.hypot(l.x - p.x, l.y - p.y) <= 16 * k);
    if (hit) {
      this.selectedMark = hit.id;
      this.cb.onLightSelect?.(hit.id);
      this.markDrag = { kind: 'light', id: hit.id, p: { x: hit.x, y: hit.y } };
    } else {
      this.cb.onLightAdd?.(p);
    }
    this.drawMarks();
  }

  private drawMarks() {
    const g = this.markG;
    g.clear();
    if (!this.viewport || !this.showMarks) return;
    const k = 1 / (this.viewport.scale.x || 1);
    for (const z of this.zones) {
      const sel = z.id === this.selectedMark;
      const color = z.mode === 'distance' ? C.bleu : C.rouge;
      g.circle(z.x, z.y, z.radius).fill({ color, alpha: sel ? 0.12 : 0.06 }).stroke({ width: (sel ? 3 : 1.5) * k, color, alpha: 0.8 });
      g.circle(z.x, z.y, 5 * k).fill({ color, alpha: 0.9 });
    }
    for (const l of this.mapLights) {
      const pos = this.markDrag?.kind === 'light' && this.markDrag.id === l.id ? this.markDrag.p : l;
      const sel = l.id === this.selectedMark;
      const col = parseInt(l.color.replace('#', ''), 16) || 0xffc46b;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.moveTo(pos.x + Math.cos(a) * 9 * k, pos.y + Math.sin(a) * 9 * k).lineTo(pos.x + Math.cos(a) * 14 * k, pos.y + Math.sin(a) * 14 * k);
      }
      g.stroke({ width: 1.6 * k, color: col });
      g.circle(pos.x, pos.y, 6 * k).fill(col).stroke({ width: (sel ? 3 : 1.5) * k, color: sel ? C.rouge : 0x000000 });
    }
    if (this.markDrag?.kind === 'zone' && this.markDrag.r > 0) {
      const d = this.markDrag;
      g.circle(d.c.x, d.c.y, d.r).fill({ color: C.argent, alpha: 0.08 }).stroke({ width: 2 * k, color: C.argent });
    }
  }

  /** Pastilles « note du souffleur » sur les jetons (MJ). */
  setNoteMarks(ids: Set<string>) {
    this.noteMarks = ids;
    for (const s of this.tokens.values()) this.drawNoteDot(s);
  }

  private drawNoteDot(s: TokenSprite) {
    s.noteDot.clear();
    if (!this.noteMarks.has(s.data.id)) return;
    const r = s.radius;
    s.noteDot.circle(r * 0.74, -r * 0.74, Math.max(5, r * 0.17)).fill(C.argent).stroke({ width: 2, color: C.rouge });
  }

  /** État de la lumière (tests). */
  lightInfo() {
    return { darkness: this.darkCur, target: this.lightCfg.darkness, weather: this.weather.current, sources: this.lightSources().map((l) => ({ key: l.key, x: Math.round(l.x), y: Math.round(l.y), radius: Math.round(l.bright + l.dim), poly: l.poly.length })) };
  }

  /** Ce point est-il visible pour la vue actuelle (tests) ? */
  seesPoint(x: number, y: number): boolean {
    return !this.fog.sprite.visible || this.fog.sees({ x, y });
  }

  /** Point de la carte vers l'écran (coordonnées dans l'élément du plateau). */
  worldToScreen(p: Point): Point {
    const q = this.viewport.toScreen(p.x, p.y);
    return { x: q.x, y: q.y };
  }

  /** État du brouillard (tests). */
  fogInfo() {
    return { visible: this.fog.sprite.visible, opacity: this.fogCfg?.opacity ?? null, mode: this.fogCfg?.mode ?? null, walls: this.walls.length };
  }

  /** Temps moyen du calcul du brouillard, en ms (tests de performance). */
  fogStats(reset = false) {
    const t = this.fogTimes;
    if (reset) {
      this.fogTimes = [];
      return { n: 0, avg: 0 };
    }
    return { n: t.length, avg: t.length ? t.reduce((x, y) => x + y, 0) / t.length : 0 };
  }

  /** Le jeton est-il affiché (tests de la vue joueur) ? */
  tokenShown(id: string): boolean {
    return !!this.tokens.get(id)?.root.visible;
  }

  // ---------- Brouillard manuel ----------

  private fogDown(p: Point) {
    const o = this.toolOpts;
    if (o.fogShape === 'poly') {
      const now = performance.now();
      const dbl = now - this.lastClick.t < 320;
      this.lastClick = { t: now, x: p.x, y: p.y };
      if (!this.fogDraft) this.fogDraft = [p];
      else {
        const first = this.fogDraft[0];
        const tol = 12 / this.viewport.scale.x;
        if ((dbl || Math.hypot(p.x - first.x, p.y - first.y) < tol) && this.fogDraft.length >= 3) {
          this.commitFog();
          return;
        }
        this.fogDraft.push(p);
      }
      this.drawFogDraft(p);
      return;
    }
    this.fogDraft = [p];
    if (o.fogShape === 'rect') this.fogDraft.push(p);
    this.drawFogDraft(p);
  }

  private fogMove(p: Point) {
    const d = this.fogDraft!;
    const o = this.toolOpts;
    if (o.fogShape === 'rect') d[1] = p;
    else if (o.fogShape === 'pinceau') {
      const last = d[d.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > o.brushRadius / 4) d.push(p);
    }
    this.drawFogDraft(p);
  }

  private drawFogDraft(cursor: Point) {
    const g = this.previewG;
    g.clear();
    const d = this.fogDraft;
    if (!d) return;
    const o = this.toolOpts;
    const color = o.fogOp === 'reveler' ? C.argent : C.rouge;
    const sc = 1 / this.viewport.scale.x;
    if (o.fogShape === 'rect' && d.length >= 2) {
      const [a, b] = d;
      g.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)).fill({ color, alpha: 0.2 }).stroke({ width: 2 * sc, color });
    } else if (o.fogShape === 'pinceau') {
      for (const p of d) g.circle(p.x, p.y, o.brushRadius).fill({ color, alpha: 0.12 });
    } else {
      g.moveTo(d[0].x, d[0].y);
      for (const p of d) g.lineTo(p.x, p.y);
      g.lineTo(cursor.x, cursor.y).stroke({ width: 2 * sc, color });
      g.circle(d[0].x, d[0].y, 6 * sc).fill(color);
    }
  }

  private commitFog() {
    const d = this.fogDraft;
    this.fogDraft = null;
    this.previewG.clear();
    if (!d) return;
    const o = this.toolOpts;
    if (o.fogShape === 'rect' && (d.length < 2 || Math.abs(d[1].x - d[0].x) < 4 || Math.abs(d[1].y - d[0].y) < 4)) return;
    const points = o.fogShape === 'pinceau' ? simplifyPath(d, o.brushRadius / 5) : d.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
    this.cb.onFogShape({ op: o.fogOp, shape: o.fogShape, points, radius: o.fogShape === 'pinceau' ? o.brushRadius : undefined });
  }

  cancelDraft() {
    this.fogDraft = null;
    this.previewG.clear();
  }

  /** Aperçu pour la page des composants et les tests : dessin d'une forme. */
  static drawShapePreview = drawShape;

  private onDrop = (e: DragEvent) => {
    e.preventDefault();
    if (!this.viewport) return;
    const rect = this.el.getBoundingClientRect();
    const w = this.viewport.toWorld(e.clientX - rect.left, e.clientY - rect.top);
    const data = e.dataTransfer?.getData('application/x-squelette');
    if (data) return this.cb.onDropData?.(data, { x: w.x, y: w.y });
    const file = e.dataTransfer?.files?.[0];
    if (file) this.cb.onDropFile(file, { x: w.x, y: w.y });
  };

  /** « reste X m » au-dessus du jeton qu'on déplace. */
  private showMoveText(blocked = false) {
    const d = this.dragState;
    if (!d || d.budget == null) {
      this.moveText.text = '';
      return;
    }
    const left = Math.max(0, d.budget - d.used);
    this.moveText.text = blocked ? `plus de mouvement · ${formatMeters(d.used)}` : `reste ${formatMeters(left)}`;
    this.moveText.style.fill = blocked || left <= 0 ? C.rouge : C.argent;
    const s = d.sprite;
    this.moveText.position.set(s.root.x, s.root.y - s.radius - 8);
    this.moveText.scale.set(1 / Math.max(0.3, this.viewport.scale.x));
  }

  /** Mouvement pendant un glisser (pour les tests) : mètres utilisés et budget. */
  dragInfo(): { used: number; budget: number | null; text: string } | null {
    const d = this.dragState;
    return d ? { used: d.used, budget: d.budget, text: this.moveText.text } : null;
  }

  /** Jeton dont c'est le tour : anneau rouge. */
  setTurn(id: string | null) {
    if (this.turnId === id) return;
    const prev = this.turnId;
    this.turnId = id;
    for (const tid of [prev, id]) {
      const s = tid ? this.tokens.get(tid) : undefined;
      if (s) this.drawTurnRing(s);
    }
  }

  private drawTurnRing(s: TokenSprite) {
    s.turnRing.clear();
    if (!s.data || s.data.id !== this.turnId) return;
    const r = s.radius;
    s.turnRing.circle(0, 0, r + 9).stroke({ width: 3, color: C.rouge, alpha: 0.95 });
    s.turnRing.circle(0, 0, r + 14).stroke({ width: 1.5, color: C.rouge, alpha: 0.45 });
  }

  /** Centre de l'écran, en coordonnées de la carte (pour poser un nouveau jeton). */
  center(): Point {
    if (!this.viewport) return { x: 500, y: 500 };
    const c = this.viewport.center;
    return { x: c.x, y: c.y };
  }

  snap(p: Point, size: keyof typeof SIZE_CELLS = 'M'): Point {
    const g: GridSettings | undefined = this.scene?.grid;
    return g ? snapToGrid(p, g, SIZE_CELLS[size]) : p;
  }

  /** Position affichée d'un jeton à l'écran (pour les tests et les menus). */
  screenPosition(id: string): Point | null {
    const s = this.tokens.get(id);
    if (!s || !this.viewport) return null;
    const p = this.viewport.toScreen(s.root.x, s.root.y);
    return { x: p.x, y: p.y };
  }

  /** Image de forme affichée (pour les tests). */
  shownForm(id: string): string | null {
    return this.tokens.get(id)?.shownFormKey ?? null;
  }

  displayedPosition(id: string): Point | null {
    const s = this.tokens.get(id);
    return s ? { x: s.root.x, y: s.root.y } : null;
  }

  destroy() {
    this.destroyed = true;
    this.fog.destroy();
    this.lighting.destroy();
    this.weather.destroy();
    this.resizeObs.disconnect();
    this.el.removeEventListener('drop', this.onDrop);
    if (this.viewport) {
      this.app.ticker.remove(this.tick);
      this.app.destroy(true, { children: true });
    }
  }
}

function dashed(g: Graphics, a: Point, b: Point, dash: number, gap: number) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len === 0) return;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  for (let d = 0; d < len; d += dash + gap) {
    const e = Math.min(len, d + dash);
    g.moveTo(a.x + ux * d, a.y + uy * d).lineTo(a.x + ux * e, a.y + uy * e);
  }
}
