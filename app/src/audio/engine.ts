import { nextInterval, type AmbiancePlay, type SoundRef, type Track } from '@squelette/shared';
import { builtinSound, renderBuiltin } from './builtin';
import { packSound, packUrl } from './pack';

/**
 * Moteur de son de chaque navigateur.
 *  volume entendu = volume du son × volume général du MJ × volume personnel (réglé par chacun, jamais partagé).
 * Les navigateurs exigent un geste avant de jouer : le premier clic débloque le son.
 */

interface Playing {
  track: Track;
  gain: GainNode;
  source: AudioBufferSourceNode | null;
  timer: number | null;
  stopped: boolean;
}

interface ZonePlaying {
  ref: SoundRef;
  gain: GainNode;
  source: AudioBufferSourceNode | null;
  target: number;
}

const PERSONAL_KEY = 'squelette:volume';
/** Mémoire gardée pour les sons décodés (une musique de 3 minutes pèse environ 60 Mo). */
const MAX_BUFFER_BYTES = 260e6;

class AudioEngine {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private sizes = new Map<string, number>();
  private playing: Playing[] = [];
  private zones = new Map<string, ZonePlaying>();
  private ambSeq = -1;
  private ambName: string | null = null;
  private sfxLog: { name: string; at: number }[] = [];
  personal = readPersonal();
  mjMaster = 1;
  fileUrl: (fileId: string) => string = () => '';
  private listeners = new Set<() => void>();

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    this.ctx = new C();
    this.out = this.ctx.createGain();
    this.out.gain.value = this.personal * this.mjMaster;
    this.out.connect(this.ctx.destination);
    return this.ctx;
  }

  /** Premier geste de l'utilisateur : le son est autorisé. */
  unlock() {
    const c = this.ensure();
    if (c && c.state === 'suspended') void c.resume().then(() => this.emit());
  }

  get unlocked() {
    return this.ctx?.state === 'running';
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    this.listeners.forEach((f) => f());
  }

  setPersonal(v: number) {
    this.personal = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem(PERSONAL_KEY, String(this.personal));
    } catch {
      /* stockage indisponible */
    }
    if (this.previewEl) this.previewEl.volume = 0.8 * this.personal;
    this.applyMaster();
    this.emit();
  }

  setMjMaster(v: number) {
    if (v === this.mjMaster) return;
    this.mjMaster = Math.max(0, Math.min(1, v));
    this.applyMaster();
  }

  private applyMaster() {
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(this.personal * this.mjMaster, this.ctx.currentTime, 0.05);
  }

  /** Adresse d'un son : fichier de la table ou bibliothèque du site. null : son fabriqué par le code. */
  private urlOf(ref: Pick<SoundRef, 'soundId' | 'fileId'>): string | null {
    if (ref.fileId) return this.fileUrl(ref.fileId);
    const p = packSound(ref.soundId);
    return p ? packUrl(p) : null;
  }

  /** Charge un son ; gardé en mémoire pour la suite. */
  load(ref: Pick<SoundRef, 'soundId' | 'fileId'>): Promise<AudioBuffer | null> {
    const key = ref.fileId ? `f:${ref.fileId}` : ref.soundId;
    let p = this.buffers.get(key);
    if (p) {
      // Remis en fin de liste : les plus anciens partent en premier.
      this.buffers.delete(key);
      this.buffers.set(key, p);
      return p;
    }
    p = this.fetchBuffer(ref).then(async (buf) => {
      if (!buf) this.buffers.delete(key); // coupure réseau : on réessaiera
      else {
        this.sizes.set(key, buf.length * buf.numberOfChannels * 4);
        this.trimBuffers(key);
      }
      return buf;
    });
    this.buffers.set(key, p);
    return p;
  }

  private async fetchBuffer(ref: Pick<SoundRef, 'soundId' | 'fileId'>): Promise<AudioBuffer | null> {
    const url = this.urlOf(ref);
    try {
      const c = this.ensure();
      if (url && c) {
        const res = await fetch(url);
        if (res.ok) return await c.decodeAudioData(await res.arrayBuffer());
      }
    } catch {
      /* fichier illisible ou réseau coupé : version de secours ci-dessous */
    }
    try {
      return !ref.fileId && builtinSound(ref.soundId) ? await renderBuiltin(ref.soundId) : null;
    } catch {
      return null;
    }
  }

  /** Oublie les sons les plus anciens au-delà de la limite (ceux en cours continuent de jouer). */
  private trimBuffers(keep: string) {
    let total = 0;
    for (const v of this.sizes.values()) total += v;
    for (const key of [...this.buffers.keys()]) {
      if (total <= MAX_BUFFER_BYTES) return;
      const size = this.sizes.get(key);
      if (key === keep || size === undefined) continue;
      this.buffers.delete(key);
      this.sizes.delete(key);
      total -= size;
    }
  }

  preload(refs: Pick<SoundRef, 'soundId' | 'fileId'>[]) {
    for (const r of refs) void this.load(r);
  }

  // ---------- Ambiance ----------

  /** Ambiance en cours (copiée dans le document public). null : silence, en fondu. */
  setAmbiance(play: AmbiancePlay | null) {
    const seq = play?.seq ?? 0;
    if (seq === this.ambSeq && (play?.name ?? null) === this.ambName) return;
    this.ambSeq = seq;
    this.ambName = play?.name ?? null;
    for (const p of this.playing) this.stopTrack(p);
    this.playing = [];
    if (play) for (const t of play.tracks) this.startTrack(t);
    this.emit();
  }

  private startTrack(track: Track) {
    const c = this.ensure();
    if (!c || !this.out) return;
    const g = c.createGain();
    g.gain.value = 0;
    g.connect(this.out);
    const p: Playing = { track, gain: g, source: null, timer: null, stopped: false };
    this.playing.push(p);
    if (track.kind === 'ponctuel') {
      const schedule = () => {
        if (p.stopped) return;
        p.timer = window.setTimeout(() => {
          void this.load(track).then((buf) => {
            if (!buf || p.stopped || !this.ctx) return;
            const s = this.ctx.createBufferSource();
            s.buffer = buf;
            s.connect(g);
            g.gain.setValueAtTime(track.volume, this.ctx.currentTime);
            s.start();
          });
          schedule();
        }, nextInterval(track.min, track.max) * 1000);
      };
      schedule();
      return;
    }
    void this.load(track).then((buf) => {
      if (!buf || p.stopped || !this.ctx) return;
      const s = this.ctx.createBufferSource();
      s.buffer = buf;
      s.loop = track.loop;
      s.connect(g);
      const now = this.ctx.currentTime;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(track.volume, now + Math.max(0.05, track.fade));
      s.start();
      p.source = s;
    });
  }

  private stopTrack(p: Playing) {
    p.stopped = true;
    if (p.timer) clearTimeout(p.timer);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const fade = Math.max(0.05, p.track.fade);
    p.gain.gain.cancelScheduledValues(now);
    p.gain.gain.setValueAtTime(p.gain.gain.value, now);
    p.gain.gain.linearRampToValueAtTime(0, now + fade);
    const src = p.source;
    window.setTimeout(() => {
      try {
        src?.stop();
      } catch {
        /* déjà arrêté */
      }
      p.gain.disconnect();
    }, fade * 1000 + 100);
  }

  // ---------- Bruitages ----------

  async playSfx(ref: SoundRef, volume = 1) {
    const c = this.ensure();
    if (!c || !this.out) return;
    this.sfxLog.push({ name: ref.name, at: Date.now() });
    if (this.sfxLog.length > 20) this.sfxLog.shift();
    this.emit();
    const buf = await this.load(ref);
    if (!buf) return;
    const s = c.createBufferSource();
    s.buffer = buf;
    const g = c.createGain();
    g.gain.value = volume;
    s.connect(g).connect(this.out);
    s.start();
  }

  // ---------- Écoute dans la bibliothèque (le MJ seul l'entend) ----------

  private previewEl: HTMLAudioElement | null = null;
  /** Son en cours d'écoute (clé donnée à `preview`), null sinon. */
  previewing: string | null = null;

  /** Écoute un son de la bibliothèque ou de la table ; un second appel l'arrête. */
  preview(ref: SoundRef) {
    const url = this.urlOf(ref);
    if (url) this.previewUrls(ref.fileId ?? ref.soundId, [url]);
    else void this.playSfx(ref, 0.8);
  }

  /** Écoute à distance : essaie chaque adresse dans l'ordre. */
  previewUrls(key: string, urls: string[], onError?: () => void) {
    const again = this.previewing === key;
    this.stopPreview();
    if (again) return;
    this.previewing = key;
    const el = new Audio();
    this.previewEl = el;
    el.volume = 0.8 * this.personal;
    let i = 0;
    const next = () => {
      if (this.previewEl !== el) return;
      if (i >= urls.length) {
        this.stopPreview();
        onError?.();
        return;
      }
      el.src = urls[i++];
      el.play().catch(() => undefined); // l'échec de chargement passe par l'événement « error »
    };
    el.addEventListener('error', next);
    el.addEventListener('ended', () => this.previewEl === el && this.stopPreview());
    next();
    this.emit();
  }

  stopPreview() {
    const el = this.previewEl;
    this.previewEl = null;
    this.previewing = null;
    el?.pause();
    this.emit();
  }

  // ---------- Zones « selon la distance » ----------

  setDistanceZones(list: { id: string; ref: SoundRef }[]) {
    const c = this.ensure();
    if (!c || !this.out) return;
    const keep = new Set(list.map((z) => z.id));
    for (const [id, z] of this.zones) {
      const changed = list.find((x) => x.id === id && (x.ref.soundId !== z.ref.soundId || x.ref.fileId !== z.ref.fileId));
      if (!keep.has(id) || changed) {
        z.gain.gain.setTargetAtTime(0, c.currentTime, 0.3);
        const src = z.source;
        window.setTimeout(() => {
          try {
            src?.stop();
          } catch {
            /* déjà arrêté */
          }
        }, 1500);
        this.zones.delete(id);
      }
    }
    for (const z of list) {
      if (this.zones.has(z.id)) continue;
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(this.out);
      const zp: ZonePlaying = { ref: z.ref, gain: g, source: null, target: 0 };
      this.zones.set(z.id, zp);
      void this.load(z.ref).then((buf) => {
        if (!buf || !this.ctx || this.zones.get(z.id) !== zp) return;
        const s = this.ctx.createBufferSource();
        s.buffer = buf;
        s.loop = true;
        s.connect(g);
        s.start();
        zp.source = s;
      });
    }
  }

  setZoneGain(id: string, v: number) {
    const z = this.zones.get(id);
    if (!z || !this.ctx || Math.abs(z.target - v) < 0.005) return;
    z.target = v;
    z.gain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.25);
  }

  /** État lisible (tests et affichage). */
  debug() {
    return {
      unlocked: this.unlocked,
      state: this.ctx?.state ?? 'absent',
      personal: this.personal,
      master: this.mjMaster,
      output: this.out?.gain.value ?? null,
      ambiance: this.ambName,
      tracks: this.playing.map((p) => ({ name: p.track.name, kind: p.track.kind, target: p.track.volume, gain: p.gain.gain.value, started: !!p.source || p.track.kind === 'ponctuel' })),
      sfx: [...this.sfxLog],
      zones: [...this.zones.entries()].map(([id, z]) => ({ id, name: z.ref.name, target: z.target, gain: z.gain.gain.value })),
    };
  }

  /** Quitter la table : tout s'arrête. */
  stopAll() {
    this.stopPreview();
    this.setAmbiance(null);
    this.setDistanceZones([]);
  }
}

function readPersonal(): number {
  try {
    const v = Number(localStorage.getItem(PERSONAL_KEY));
    return localStorage.getItem(PERSONAL_KEY) !== null && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.8;
  } catch {
    return 0.8;
  }
}

export const audio = new AudioEngine();
(window as unknown as { __audio?: AudioEngine }).__audio = audio;
