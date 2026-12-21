import { Application, Container, Graphics, Sprite, Text, Texture, type FederatedPointerEvent } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import {
  cellDistance,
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
} from '@squelette/shared';
import type { TokenView } from '../state/model';

export type Tool = 'select' | 'measure' | 'ping' | 'align';

export interface BoardCallbacks {
  canControl(t: TokenView): boolean;
  onSelect(id: string | null): void;
  onContextMenu(id: string, clientX: number, clientY: number): void;
  onMoveEnd(id: string, path: Point[], final: Point): void;
  onPing(p: Point): void;
  onMeasure(points: Point[] | null): void;
  onAlign(a: Point, b: Point): void;
  onDropFile(file: File, p: Point): void;
  fileUrl(fileId: string): string;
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

  constructor() {
    this.label = new Text({ text: '', style: { fontFamily: 'Crimson Pro', fontStyle: 'italic', fontSize: 16, fill: C.texte, stroke: { color: 0x000000, width: 4 } } });
    this.label.anchor.set(0.5, 0);
    this.body.addChild(this.ring, this.portrait, this.mask);
    this.portrait.mask = this.mask;
    this.root.addChild(this.glow, this.body, this.hiddenMark, this.label);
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
  private dragState: { sprite: TokenSprite; points: Point[]; offset: Point } | null = null;
  private longPress: ReturnType<typeof setTimeout> | null = null;
  private resizeObs: ResizeObserver;
  private firstFit = true;

  constructor(private el: HTMLElement, private cb: BoardCallbacks, private myId: string) {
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
    this.viewport.addChild(this.mapLayer, this.gridLayer, this.tokenLayer, this.fxLayer, this.overlay);
    this.overlay.addChild(this.measureG, this.measureText, this.alignG);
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
    this.drawGrid();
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
        this.longPress = setTimeout(() => {
          this.longPress = null;
          if (!this.dragState || this.dragState.points.length < 3) {
            this.cancelDrag();
            this.cb.onContextMenu(t.id, clientX, clientY);
          }
        }, 550);
      }
      if (!this.cb.canControl(t) || t.locked) return;
      const w = this.viewport.toWorld(e.global);
      s.anim = null;
      s.dragging = true;
      this.dragState = { sprite: s, points: [{ x: s.root.x, y: s.root.y }], offset: { x: s.root.x - w.x, y: s.root.y - w.y } };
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
    if (this.dragState) {
      const d = this.dragState;
      const w = this.viewport.toWorld(e.global);
      const p = { x: w.x + d.offset.x, y: w.y + d.offset.y };
      d.sprite.root.position.set(p.x, p.y);
      const last = d.points[d.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 4) d.points.push(p);
      if (this.longPress && d.points.length > 3) {
        clearTimeout(this.longPress);
        this.longPress = null;
      }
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
      const final = g ? snapToGrid(end, g, SIZE_CELLS[s.data.size]) : end;
      const moved = Math.hypot(final.x - s.data.x, final.y - s.data.y) > 1;
      if (!moved) {
        s.root.position.set(s.data.x, s.data.y);
        return;
      }
      d.points.push(final);
      const path = simplifyPath(d.points, 5);
      // Petit glissement local jusqu'au centre de la case
      s.anim = { path: [end, final], length: Math.hypot(final.x - end.x, final.y - end.y), start: performance.now(), duration: 120, lastTrail: Infinity };
      this.cb.onMoveEnd(s.data.id, path, final);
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

  private onDrop = (e: DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (!file || !this.viewport) return;
    const rect = this.el.getBoundingClientRect();
    const w = this.viewport.toWorld(e.clientX - rect.left, e.clientY - rect.top);
    this.cb.onDropFile(file, { x: w.x, y: w.y });
  };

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
    this.resizeObs.disconnect();
    this.el.removeEventListener('drop', this.onDrop);
    if (this.viewport) {
      this.app.ticker.remove(this.tick);
      this.app.destroy(true, { children: true });
    }
  }
}
