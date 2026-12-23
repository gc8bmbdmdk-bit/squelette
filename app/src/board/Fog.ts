import { Sprite, Texture } from 'pixi.js';
import { decodeExplored, encodeExplored, exploredGrid, pointInPolygon, seesAtNight, type FogShape, type LitSource, type Point } from '@squelette/shared';

/** Vision d'un jeton : son champ (murs) et sa vision dans le noir (en pixels). */
export interface Vision {
  x: number;
  y: number;
  poly: Point[];
  darkvision: number;
}

export interface FogInput {
  /** Champs de vision actuels (un par jeton qui voit). Vide en mode manuel. */
  visions: Vision[];
  shapes: FogShape[];
  opacity: number;
  dynamic: boolean;
  /** La nuit : on ne voit que ce qui est éclairé, ou à portée de vision dans le noir. */
  night: boolean;
  lights: LitSource[];
  /** Part du brouillard qui reste sur les zones déjà vues (0-1). */
  exploredFog: number;
  /** Brume animée et bords doux. */
  mist: boolean;
  /** Sans flou des bords (calcul rapide, à chaque changement) ; la brume animée redessine ensuite en doux. */
  quick?: boolean;
}

/**
 * Texture de brume : bruit fractal qui se répète sans couture (256 px), calculé une fois.
 * Blanc, l'opacité porte le motif.
 */
let mistTile: HTMLCanvasElement | null = null;
function getMistTile(): HTMLCanvasElement {
  if (mistTile) return mistTile;
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const img = g.createImageData(N, N);
  // Bruit de valeurs, périodique, sur plusieurs octaves.
  let seed = 1337;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const octaves = [8, 16, 32, 64].map((p) => ({ p, v: Array.from({ length: p * p }, rand) }));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      let amp = 0.55;
      let total = 0;
      for (const o of octaves) {
        const fx = (x / N) * o.p;
        const fy = (y / N) * o.p;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const tx = smooth(fx - x0);
        const ty = smooth(fy - y0);
        const at = (i: number, j: number) => o.v[((j % o.p) * o.p) + (i % o.p)];
        const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
        const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
        v += (a + (b - a) * ty) * amp;
        total += amp;
        amp *= 0.5;
      }
      v /= total;
      // Contraste : des volutes nettes, du vide entre elles.
      const k = Math.max(0, Math.min(1, (v - 0.35) / 0.4));
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(k * k * 255);
    }
  }
  g.putImageData(img, 0, 0);
  mistTile = c;
  return c;
}

/** Les navigateurs qui savent flouter un dessin de canvas (bords doux de la vision). */
const canBlur = (() => {
  try {
    const c = document.createElement('canvas').getContext('2d');
    return !!c && 'filter' in c;
  } catch {
    return false;
  }
})();

/** Dessine ce que voient les jetons (s : échelle). Remplit en couleur courante. */
function paintVision(c: CanvasRenderingContext2D, visions: Vision[], night: boolean, lights: LitSource[], s: number) {
  const path = (poly: Point[]) => {
    c.beginPath();
    c.moveTo(poly[0].x * s, poly[0].y * s);
    for (let i = 1; i < poly.length; i++) c.lineTo(poly[i].x * s, poly[i].y * s);
    c.closePath();
  };
  if (!night) {
    c.beginPath();
    for (const v of visions) {
      if (v.poly.length < 3) continue;
      c.moveTo(v.poly[0].x * s, v.poly[0].y * s);
      for (let i = 1; i < v.poly.length; i++) c.lineTo(v.poly[i].x * s, v.poly[i].y * s);
      c.closePath();
    }
    c.fill('nonzero');
    return;
  }
  for (const v of visions) {
    if (v.poly.length < 3) continue;
    c.save();
    path(v.poly);
    c.clip();
    if (v.darkvision > 0) {
      c.beginPath();
      c.arc(v.x * s, v.y * s, v.darkvision * s, 0, Math.PI * 2);
      c.fill();
    }
    for (const l of lights) {
      c.save();
      if (l.poly.length > 2) {
        path(l.poly);
        c.clip();
      }
      c.beginPath();
      c.arc(l.x * s, l.y * s, l.radius * s, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.restore();
  }
}

/**
 * Brouillard dessiné dans un canvas 2D à basse résolution (512 px de côté au plus),
 * puis affiché comme une image étirée sur la carte. Il garde aussi la grille des zones explorées.
 */
export class Fog {
  sprite: Sprite;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private texture: Texture;
  private scale = 1;
  private w = 0;
  private h = 0;
  // Zones explorées
  private grid = { cell: 16, cols: 1, rows: 1 };
  private bits = new Uint8Array(1);
  private gridCanvas = document.createElement('canvas');
  private gridCtx: CanvasRenderingContext2D;
  private exploredCanvas = document.createElement('canvas');
  private exploredCtx: CanvasRenderingContext2D;
  // Zones révélées à la main (pour savoir si un jeton est visible)
  private revealCanvas = document.createElement('canvas');
  private revealCtx: CanvasRenderingContext2D;
  private revealData: Uint8ClampedArray | null = null;
  private visions: Vision[] = [];
  private night = false;
  private lights: LitSource[] = [];
  private exploredList: string[] = [];
  private exploredVersion = 0;
  private baseCanvas = document.createElement('canvas');
  private baseCtx = this.baseCanvas.getContext('2d')!;
  private baseKey = '';
  private baseShapes: FogShape[] | null = null;
  private last: FogInput | null = null;
  private lastAnim = 0;
  private mistLayers: { holes: HTMLCanvasElement; wisps: HTMLCanvasElement } | null = null;
  private mistTinted: HTMLCanvasElement | null = null;
  // Fond + brume déjà mélangés, réutilisés tant que ni l'un ni l'autre ne change.
  private hazeCanvas = document.createElement('canvas');
  private hazeCtx = this.hazeCanvas.getContext('2d')!;
  private hazeStale = true;
  private inViewCache = new WeakMap<Point[], Map<string, boolean>>();

  constructor() {
    this.ctx = this.canvas.getContext('2d')!;
    this.gridCtx = this.gridCanvas.getContext('2d', { willReadFrequently: true })!;
    this.exploredCtx = this.exploredCanvas.getContext('2d')!;
    this.revealCtx = this.revealCanvas.getContext('2d', { willReadFrequently: true })!;
    this.canvas.width = this.canvas.height = 4;
    this.texture = Texture.from(this.canvas);
    // Sans « dynamic », l'image garde ses anciennes proportions quand la carte change de taille : brouillard étiré.
    this.texture.dynamic = true;
    this.sprite = new Sprite(this.texture);
    this.sprite.eventMode = 'none';
  }

  /** Taille de la carte : réinitialise les zones explorées locales. */
  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.scale = Math.min(1, 512 / Math.max(w, h));
    this.canvas.width = Math.ceil(w * this.scale);
    this.canvas.height = Math.ceil(h * this.scale);
    this.texture.source.resize(this.canvas.width, this.canvas.height);
    this.sprite.scale.set(1 / this.scale);
    this.grid = exploredGrid(w, h);
    this.bits = new Uint8Array(Math.ceil((this.grid.cols * this.grid.rows) / 8));
    this.gridCanvas.width = this.exploredCanvas.width = this.revealCanvas.width = this.grid.cols;
    this.gridCanvas.height = this.exploredCanvas.height = this.revealCanvas.height = this.grid.rows;
    // Les zones explorées connues sont réappliquées à la nouvelle taille.
    if (this.exploredList.length) this.setExplored(this.exploredList, false);
  }

  get bitsSize() {
    return this.bits.length;
  }

  /** Remplace les zones explorées connues (union de plusieurs joueurs pour le MJ). */
  setExplored(list: string[], merge: boolean) {
    this.exploredList = list;
    const next = merge ? this.bits.slice() : new Uint8Array(this.bits.length);
    for (const b64 of list) {
      const b = decodeExplored(b64, this.w, this.h);
      for (let i = 0; i < next.length; i++) next[i] |= b[i];
    }
    this.bits = next;
    this.paintExplored();
  }

  /** Ajoute la vision actuelle aux zones explorées. Renvoie la nouvelle grille si elle a changé. */
  recordExplored(): string | null {
    if (!this.w || !this.h) return null; // taille de la carte pas encore connue
    const { cols, rows, cell } = this.grid;
    const g = this.gridCtx;
    g.clearRect(0, 0, cols, rows);
    g.fillStyle = '#fff';
    paintVision(g, this.visions, this.night, this.lights, 1 / cell);
    const data = g.getImageData(0, 0, cols, rows).data;
    let changed = false;
    for (let i = 0; i < cols * rows; i++) {
      if (data[i * 4 + 3] > 100) {
        const byte = i >> 3;
        const bit = 1 << (i & 7);
        if (!(this.bits[byte] & bit)) {
          this.bits[byte] |= bit;
          changed = true;
        }
      }
    }
    if (!changed) return null;
    this.paintExplored();
    return encodeExplored(this.bits, this.w, this.h);
  }

  private paintExplored() {
    const { cols, rows } = this.grid;
    const img = this.exploredCtx.createImageData(cols, rows);
    for (let i = 0; i < cols * rows; i++) {
      if (this.bits[i >> 3] & (1 << (i & 7))) img.data[i * 4 + 3] = 255;
    }
    this.exploredCtx.putImageData(img, 0, 0);
    this.exploredVersion++;
  }

  draw(input: FogInput, now = performance.now(), mistMoves = false) {
    const { ctx, canvas } = this;
    const s = this.scale;
    this.last = input;
    this.visions = input.visions;
    this.night = input.night;
    this.lights = input.lights;
    // Fond (brouillard + zones explorées + tracés à la main) : recalculé seulement s'il change.
    const key = `${canvas.width}x${canvas.height}|${input.opacity}|${input.dynamic}|${input.exploredFog}|${this.exploredVersion}`;
    if (key !== this.baseKey || input.shapes !== this.baseShapes) {
      this.baseKey = key;
      this.baseShapes = input.shapes;
      this.drawBase(input);
      this.hazeStale = true;
    }
    // Fond + brume : gardé tel quel entre deux mouvements de la brume, pour ne redessiner que la vision.
    if (input.mist && (mistMoves || this.hazeStale)) this.paintMist(input, now, mistMoves);
    ctx.save();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(input.mist ? this.hazeCanvas : this.baseCanvas, 0, 0);
    // Vision actuelle : zones claires. Bords adoucis (flou si possible, sinon l'étirement de l'image).
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    const soft = input.mist && canBlur && !input.quick;
    if (soft) ctx.filter = `blur(${Math.max(1.5, 30 * s).toFixed(1)}px)`; // environ une demi-case de fondu
    paintVision(ctx, input.visions, input.night, input.lights, s);
    ctx.filter = 'none';
    // Le flou rogne aussi l'intérieur : une seconde passe nette garde la vision entièrement dégagée au centre.
    if (soft) {
      ctx.save();
      ctx.globalAlpha = 0.6;
      paintVision(ctx, input.visions, input.night, input.lights, s);
      ctx.restore();
    }
    ctx.restore();
    this.texture.source.update();
  }

  /** Brume qui dérive : des trouées et des volutes, deux couches qui glissent en sens contraire. */
  private paintMist(input: FogInput, now: number, refresh: boolean) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    const haze = this.hazeCanvas;
    if (haze.width !== W || haze.height !== H) {
      haze.width = W;
      haze.height = H;
    }
    const ctx = this.hazeCtx;
    this.hazeStale = false;
    ctx.globalCompositeOperation = 'copy';
    ctx.globalAlpha = 1;
    ctx.drawImage(this.baseCanvas, 0, 0);
    // Les deux couches sont préparées à demi-résolution, seulement quand la brume avance (animate).
    const mw = Math.max(1, Math.ceil(W / 2));
    const mh = Math.max(1, Math.ceil(H / 2));
    if (!this.mistLayers || this.mistLayers.holes.width !== mw || this.mistLayers.holes.height !== mh) {
      const mk = () => {
        const c = document.createElement('canvas');
        c.width = mw;
        c.height = mh;
        return c;
      };
      this.mistLayers = { holes: mk(), wisps: mk() };
      refresh = true;
    }
    if (refresh) {
      const tile = getMistTile();
      if (!this.mistTinted) {
        const tinted = document.createElement('canvas');
        tinted.width = tinted.height = tile.width;
        const g = tinted.getContext('2d')!;
        g.fillStyle = 'rgb(150, 156, 170)';
        g.fillRect(0, 0, tile.width, tile.height);
        g.globalCompositeOperation = 'destination-in';
        g.drawImage(tile, 0, 0);
        this.mistTinted = tinted;
      }
      const t = now / 1000;
      // Une volute fait environ 6 cases de 70 px : la taille suit la carte, pas l'écran.
      const k = (this.scale * 1600) / 256 / 2;
      const layer = (c: HTMLCanvasElement, src: HTMLCanvasElement, dx: number, dy: number, scale: number) => {
        const g = c.getContext('2d')!;
        const pat = g.createPattern(src, 'repeat')!;
        pat.setTransform(new DOMMatrix().translate(dx, dy).scale(scale));
        g.clearRect(0, 0, mw, mh);
        g.fillStyle = pat;
        g.fillRect(0, 0, mw, mh);
      };
      layer(this.mistLayers.holes, tile, t * 3.5, t * 1.5, k);
      layer(this.mistLayers.wisps, this.mistTinted, -t * 2.5, t * 2, k * 1.7);
    }
    // Trouées : moins marquées quand le brouillard est très épais (le noir total reste noir).
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 0.08 + 0.4 * (1 - input.opacity);
    ctx.drawImage(this.mistLayers.holes, 0, 0, W, H);
    // Volutes claires, seulement là où il y a du brouillard.
    ctx.globalCompositeOperation = 'source-atop';
    ctx.globalAlpha = 0.16 * input.opacity;
    ctx.drawImage(this.mistLayers.wisps, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }

  /** Fait dériver la brume : redessin environ douze fois par seconde, c'est un mouvement lent. */
  animate(now: number) {
    if (!this.last?.mist || now - this.lastAnim < 80) return;
    this.lastAnim = now;
    this.draw({ ...this.last, quick: false }, now, true);
  }

  private drawBase(input: FogInput) {
    const c = this.baseCanvas;
    if (c.width !== this.canvas.width || c.height !== this.canvas.height) {
      c.width = this.canvas.width;
      c.height = this.canvas.height;
    }
    const ctx = this.baseCtx;
    const s = this.scale;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = `rgba(7, 8, 11, ${input.opacity})`;
    ctx.fillRect(0, 0, c.width, c.height);

    // Zones explorées : le brouillard s'éclaircit (il en reste exploredFog)
    if (input.dynamic) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = Math.max(0, Math.min(1, 1 - input.exploredFog));
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.exploredCanvas, 0, 0, this.grid.cols * this.grid.cell * s, this.grid.rows * this.grid.cell * s);
      ctx.globalAlpha = 1;
    }

    // Brouillard manuel, dans l'ordre
    const rc = this.revealCtx;
    const rs = 1 / this.grid.cell;
    rc.clearRect(0, 0, this.grid.cols, this.grid.rows);
    const fogColor = `rgba(7, 8, 11, ${input.opacity})`;
    for (const sh of input.shapes) {
      ctx.globalCompositeOperation = 'destination-out';
      drawShape(ctx, sh, s, '#000');
      if (sh.op === 'cacher') {
        ctx.globalCompositeOperation = 'source-over';
        drawShape(ctx, sh, s, fogColor);
      }
      rc.globalCompositeOperation = sh.op === 'reveler' ? 'source-over' : 'destination-out';
      drawShape(rc, sh, rs, '#fff');
    }
    this.revealData = input.shapes.length ? rc.getImageData(0, 0, this.grid.cols, this.grid.rows).data : null;
    ctx.restore();
  }

  /** Le point est-il dans cette vision ? Réponse gardée : quand un jeton bouge, les autres n'ont pas à être recalculés. */
  private inView(p: Point, poly: Point[]): boolean {
    let known = this.inViewCache.get(poly);
    if (!known || known.size > 500) this.inViewCache.set(poly, (known = new Map()));
    const key = `${p.x},${p.y}`;
    let r = known.get(key);
    if (r === undefined) known.set(key, (r = pointInPolygon(p, poly)));
    return r;
  }

  /** Un point est-il visible maintenant (vision ou zone révélée à la main) ? */
  sees(p: Point): boolean {
    for (const v of this.visions) {
      if (v.poly.length < 3) continue;
      if (this.night ? seesAtNight(p, v, this.lights) : this.inView(p, v.poly)) return true;
    }
    if (this.revealData) {
      const cx = Math.floor(p.x / this.grid.cell);
      const cy = Math.floor(p.y / this.grid.cell);
      if (cx >= 0 && cy >= 0 && cx < this.grid.cols && cy < this.grid.rows) return this.revealData[(cy * this.grid.cols + cx) * 4 + 3] > 100;
    }
    return false;
  }

  destroy() {
    this.sprite.destroy();
    this.texture.destroy(true);
  }
}

export function drawShape(c: CanvasRenderingContext2D, sh: FogShape, k: number, color: string) {
  c.fillStyle = color;
  c.strokeStyle = color;
  const pts = sh.points;
  if (!pts.length) return;
  if (sh.shape === 'rect' && pts.length >= 2) {
    const [a, b] = pts;
    c.fillRect(Math.min(a.x, b.x) * k, Math.min(a.y, b.y) * k, Math.abs(b.x - a.x) * k, Math.abs(b.y - a.y) * k);
  } else if (sh.shape === 'poly' && pts.length >= 3) {
    c.beginPath();
    c.moveTo(pts[0].x * k, pts[0].y * k);
    for (const p of pts) c.lineTo(p.x * k, p.y * k);
    c.closePath();
    c.fill();
  } else if (sh.shape === 'pinceau') {
    const r = (sh.radius ?? 40) * k;
    c.lineWidth = r * 2;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(pts[0].x * k, pts[0].y * k);
    for (const p of pts) c.lineTo(p.x * k, p.y * k);
    if (pts.length === 1) c.lineTo(pts[0].x * k + 0.1, pts[0].y * k);
    c.stroke();
  }
}
