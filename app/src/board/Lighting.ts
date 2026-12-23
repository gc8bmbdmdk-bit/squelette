import { BLEND_MODES, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { darknessTint, type Point, type Weather } from '@squelette/shared';

export interface LightSource {
  key: string;
  x: number;
  y: number;
  /** Rayons en pixels de la carte. */
  bright: number;
  dim: number;
  color: string;
  flicker: boolean;
  /** Zone atteinte (ombres portées par les murs). */
  poly: Point[];
}

/**
 * Nuit et lumières : un voile sombre teinté dessiné dans un canvas 2D (512 px au plus),
 * percé par chaque lumière (dégradé vive → pénombre, limité par ses ombres),
 * et une lueur colorée ajoutée par-dessus.
 */
export class Lighting {
  dark: Sprite;
  glow: Sprite;
  private dc = document.createElement('canvas');
  private gc = document.createElement('canvas');
  private dctx = this.dc.getContext('2d')!;
  private gctx = this.gc.getContext('2d')!;
  private dtex: Texture;
  private gtex: Texture;
  private scale = 1;

  constructor() {
    this.dc.width = this.dc.height = this.gc.width = this.gc.height = 4;
    this.dtex = Texture.from(this.dc);
    this.gtex = Texture.from(this.gc);
    this.dtex.dynamic = this.gtex.dynamic = true; // suit les changements de taille (voir Fog.ts)
    this.dark = new Sprite(this.dtex);
    this.glow = new Sprite(this.gtex);
    this.glow.blendMode = 'add' as unknown as BLEND_MODES;
    this.dark.eventMode = this.glow.eventMode = 'none';
    this.dark.visible = this.glow.visible = false;
  }

  resize(w: number, h: number) {
    this.scale = Math.min(1, 512 / Math.max(w, h, 1));
    for (const c of [this.dc, this.gc]) {
      c.width = Math.ceil(w * this.scale);
      c.height = Math.ceil(h * this.scale);
    }
    this.dtex.source.resize(this.dc.width, this.dc.height);
    this.gtex.source.resize(this.gc.width, this.gc.height);
    this.dark.scale.set(1 / this.scale);
    this.glow.scale.set(1 / this.scale);
  }

  /** darkness : 0 (jour) à 1 (nuit) ; strength : 1 pour les joueurs, moins pour le MJ qui doit voir sa carte. */
  draw(lights: LightSource[], darkness: number, strength: number, time: number) {
    const s = this.scale;
    const d = darkness * strength;
    this.dark.visible = d > 0.01;
    this.glow.visible = lights.length > 0 && darkness > 0.05;
    const c = this.dctx;
    c.save();
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, this.dc.width, this.dc.height);
    if (this.dark.visible) {
      const t = darknessTint(darkness);
      c.fillStyle = `rgba(${t.r}, ${t.g}, ${t.b}, ${t.a * strength})`;
      c.fillRect(0, 0, this.dc.width, this.dc.height);
      c.globalCompositeOperation = 'destination-out';
      for (const l of lights) this.paintLight(c, l, s, time, 'trou');
    }
    c.restore();
    this.dtex.source.update();

    const g = this.gctx;
    g.save();
    g.clearRect(0, 0, this.gc.width, this.gc.height);
    if (this.glow.visible) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, 0.25 + darkness * 0.6) * (0.6 + 0.4 * strength);
      for (const l of lights) this.paintLight(g, l, s, time, 'lueur');
    }
    g.restore();
    this.gtex.source.update();
  }

  private paintLight(c: CanvasRenderingContext2D, l: LightSource, s: number, time: number, mode: 'trou' | 'lueur') {
    let k = 1;
    if (l.flicker) {
      const seed = l.key.length * 7.13 + l.key.charCodeAt(0);
      k = 1 + 0.035 * Math.sin(time * 0.013 + seed) + 0.02 * Math.sin(time * 0.0071 + seed * 2.1);
    }
    const total = (l.bright + l.dim) * k * s;
    if (total <= 0) return;
    const x = l.x * s;
    const y = l.y * s;
    c.save();
    if (l.poly.length > 2) {
      c.beginPath();
      c.moveTo(l.poly[0].x * s, l.poly[0].y * s);
      for (const p of l.poly) c.lineTo(p.x * s, p.y * s);
      c.closePath();
      c.clip();
    }
    const gr = c.createRadialGradient(x, y, 0, x, y, total);
    const brightStop = Math.min(0.98, (l.bright * k * s) / total);
    if (mode === 'trou') {
      gr.addColorStop(0, 'rgba(0,0,0,1)');
      gr.addColorStop(brightStop, 'rgba(0,0,0,0.97)');
      gr.addColorStop(Math.min(0.99, brightStop + 0.02), 'rgba(0,0,0,0.6)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      const { r, g, b } = hex(l.color);
      gr.addColorStop(0, `rgba(${r},${g},${b},0.32)`);
      gr.addColorStop(brightStop, `rgba(${r},${g},${b},0.14)`);
      gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    }
    c.fillStyle = gr;
    c.fillRect(x - total, y - total, total * 2, total * 2);
    c.restore();
  }

  destroy() {
    this.dark.destroy();
    this.glow.destroy();
    this.dtex.destroy(true);
    this.gtex.destroy(true);
  }
}

function hex(c: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(c);
  const n = m ? parseInt(m[1], 16) : 0xffc46b;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

interface Particle { x: number; y: number; vx: number; vy: number; life: number; size: number }

/** Effets de météo légers, dessinés par-dessus la vue (pluie, brume, braises, neige). */
export class WeatherFx {
  root = new Container();
  private g = new Graphics();
  private mist: Sprite[] = [];
  private kind: Weather = 'aucune';
  private parts: Particle[] = [];
  private w = 0;
  private h = 0;
  private reduced = false;
  private mistTex: Texture | null = null;

  constructor() {
    this.root.eventMode = 'none';
    this.root.addChild(this.g);
  }

  set(kind: Weather, reduced: boolean) {
    if (kind === this.kind && reduced === this.reduced) return;
    this.kind = kind;
    this.reduced = reduced;
    this.parts = [];
    for (const m of this.mist) m.destroy();
    this.mist = [];
    this.g.clear();
    if (kind === 'brume') {
      this.mistTex ??= mistTexture();
      for (let i = 0; i < 7; i++) {
        const s = new Sprite(this.mistTex);
        s.anchor.set(0.5);
        s.alpha = 0.16 + Math.random() * 0.1;
        s.position.set(Math.random() * Math.max(1, this.w), Math.random() * Math.max(1, this.h));
        s.scale.set(2.5 + Math.random() * 2);
        (s as Sprite & { vx?: number }).vx = 8 + Math.random() * 14;
        this.root.addChildAt(s, 0);
        this.mist.push(s);
      }
    }
  }

  get current() {
    return this.kind;
  }

  update(dtMs: number, w: number, h: number) {
    this.w = w;
    this.h = h;
    if (this.kind === 'aucune') return;
    const dt = Math.min(0.05, dtMs / 1000) * (this.reduced ? 0.3 : 1);
    if (this.kind === 'brume') {
      for (const m of this.mist) {
        m.x += ((m as Sprite & { vx?: number }).vx ?? 10) * dt;
        if (m.x - m.width / 2 > w) m.x = -m.width / 2;
      }
      return;
    }
    const target = this.reduced ? 40 : this.kind === 'pluie' ? 220 : this.kind === 'neige' ? 140 : 70;
    while (this.parts.length < target) this.parts.push(this.spawn(true));
    const g = this.g;
    g.clear();
    for (const p of this.parts) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.y > h + 20 || p.y < -40 || p.x > w + 40 || p.life <= 0) Object.assign(p, this.spawn(false));
      if (this.kind === 'pluie') g.moveTo(p.x, p.y).lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
      else if (this.kind === 'neige') g.circle(p.x, p.y, p.size);
      else g.circle(p.x, p.y, p.size);
    }
    if (this.kind === 'pluie') g.stroke({ color: 0xb8c4d6, alpha: 0.35, width: 1.2 });
    else if (this.kind === 'neige') g.fill({ color: 0xeef2f7, alpha: 0.7 });
    else g.fill({ color: 0xff8a3a, alpha: 0.8 });
  }

  private spawn(anywhere: boolean): Particle {
    const w = Math.max(1, this.w);
    const h = Math.max(1, this.h);
    if (this.kind === 'pluie') return { x: Math.random() * (w + 200) - 100, y: anywhere ? Math.random() * h : -20, vx: 120, vy: 900 + Math.random() * 300, life: 5, size: 1 };
    if (this.kind === 'neige') return { x: Math.random() * w, y: anywhere ? Math.random() * h : -10, vx: 15 + Math.random() * 20, vy: 40 + Math.random() * 50, life: 30, size: 1 + Math.random() * 2 };
    // braises : montent du bas
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : h + 10, vx: -10 + Math.random() * 20, vy: -(30 + Math.random() * 60), life: 3 + Math.random() * 5, size: 1 + Math.random() * 1.6 };
  }

  destroy() {
    this.root.destroy({ children: true });
    this.mistTex?.destroy(true);
  }
}

function mistTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(200,205,215,0.9)');
  g.addColorStop(1, 'rgba(200,205,215,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return Texture.from(c);
}
