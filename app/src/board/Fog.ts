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
}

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

  constructor() {
    this.ctx = this.canvas.getContext('2d')!;
    this.gridCtx = this.gridCanvas.getContext('2d', { willReadFrequently: true })!;
    this.exploredCtx = this.exploredCanvas.getContext('2d')!;
    this.revealCtx = this.revealCanvas.getContext('2d', { willReadFrequently: true })!;
    this.canvas.width = this.canvas.height = 4;
    this.texture = Texture.from(this.canvas);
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

  draw(input: FogInput) {
    const { ctx, canvas } = this;
    const s = this.scale;
    this.visions = input.visions;
    this.night = input.night;
    this.lights = input.lights;
    // Fond (brouillard + zones explorées + tracés à la main) : recalculé seulement s'il change.
    const key = `${canvas.width}x${canvas.height}|${input.opacity}|${input.dynamic}|${this.exploredVersion}`;
    if (key !== this.baseKey || input.shapes !== this.baseShapes) {
      this.baseKey = key;
      this.baseShapes = input.shapes;
      this.drawBase(input);
    }
    ctx.save();
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(this.baseCanvas, 0, 0);
    // Vision actuelle : zones claires (l'étirement de l'image adoucit les bords)
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    paintVision(ctx, input.visions, input.night, input.lights, s);
    ctx.restore();
    this.texture.source.update();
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
    ctx.fillStyle = `rgba(4, 4, 6, ${input.opacity})`;
    ctx.fillRect(0, 0, c.width, c.height);

    // Zones explorées : le brouillard s'éclaircit (gris assombri)
    if (input.dynamic) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 0.5;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.exploredCanvas, 0, 0, this.grid.cols * this.grid.cell * s, this.grid.rows * this.grid.cell * s);
      ctx.globalAlpha = 1;
    }

    // Brouillard manuel, dans l'ordre
    const rc = this.revealCtx;
    const rs = 1 / this.grid.cell;
    rc.clearRect(0, 0, this.grid.cols, this.grid.rows);
    const fogColor = `rgba(4, 4, 6, ${input.opacity})`;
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

  /** Un point est-il visible maintenant (vision ou zone révélée à la main) ? */
  sees(p: Point): boolean {
    for (const v of this.visions) {
      if (v.poly.length < 3) continue;
      if (this.night ? seesAtNight(p, v, this.lights) : pointInPolygon(p, v.poly)) return true;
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
