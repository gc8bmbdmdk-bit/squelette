/**
 * Bibliothèque de sons de départ, fabriqués dans le navigateur (synthèse Web Audio).
 * Aucun fichier, aucune licence tierce : ces sons sont créés par le code de Squelette.
 */
import type { TrackKind } from '@squelette/shared';

export interface BuiltinSound {
  id: string;
  name: string;
  kind: TrackKind;
  /** Durée en secondes (les boucles se raccordent à cette longueur). */
  duration: number;
  render: (ctx: OfflineAudioContext) => void;
}

const RATE = 22050;

function noiseBuffer(ctx: BaseAudioContext, seconds: number, color: 'blanc' | 'brun' = 'blanc'): AudioBuffer {
  const b = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (color === 'brun') {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else d[i] = w;
  }
  return b;
}

function noise(ctx: BaseAudioContext, seconds: number, color: 'blanc' | 'brun' = 'blanc', at = 0): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx, seconds, color);
  s.start(at);
  return s;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function gain(ctx: BaseAudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

function chain(...nodes: (AudioNode | AudioParam)[]) {
  for (let i = 0; i < nodes.length - 1; i++) {
    const next = nodes[i + 1];
    if (next instanceof AudioParam) (nodes[i] as AudioNode).connect(next);
    else (nodes[i] as AudioNode).connect(next);
  }
}

/** Note pincée (luth, harpe) : triangle filtré, attaque rapide. */
function pluck(ctx: BaseAudioContext, out: AudioNode, freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'triangle') {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = gain(ctx, 0);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0005, at + dur);
  const f = filter(ctx, 'lowpass', Math.min(5000, freq * 6));
  chain(o, f, g, out);
  o.start(at);
  o.stop(at + dur + 0.05);
}

/** Nappe d'accord : trois oscillateurs légèrement désaccordés, montée et descente lentes. */
function pad(ctx: BaseAudioContext, out: AudioNode, freqs: number[], at: number, dur: number, vol: number) {
  const g = gain(ctx, 0);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + dur * 0.3);
  g.gain.linearRampToValueAtTime(vol * 0.8, at + dur * 0.7);
  g.gain.linearRampToValueAtTime(0, at + dur);
  const f = filter(ctx, 'lowpass', 1100);
  chain(f, g, out);
  for (const fr of freqs) {
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = fr;
      o.detune.value = det;
      const og = gain(ctx, 0.18);
      chain(o, og, f);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
  }
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export const BUILTIN_SOUNDS: BuiltinSound[] = [
  {
    id: 'int:musique-veille',
    name: 'La veille (musique)',
    kind: 'musique',
    duration: 16,
    render(ctx) {
      const out = gain(ctx, 0.9);
      out.connect(ctx.destination);
      // La mineur, sombre et lent : Lam – Fa – Rém – Mi
      const chords = [[57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]];
      chords.forEach((c, i) => pad(ctx, out, c.map((m) => hz(m - 12)), i * 4, 4, 0.22));
      const melody = [69, 72, 71, 69, 65, 69, 67, 65, 62, 65, 64, 62, 64, 68, 71, 69];
      melody.forEach((m, i) => {
        if (i % 4 === 3 && i !== 15) return; // respirations
        pluck(ctx, out, hz(m), i + 0.02, 2.2, 0.16);
      });
      chords.forEach((c, i) => pluck(ctx, out, hz(c[0] - 24), i * 4 + 0.01, 3.5, 0.25, 'sine'));
    },
  },
  {
    id: 'int:musique-taverne',
    name: 'Taverne (musique)',
    kind: 'musique',
    duration: 12,
    render(ctx) {
      const out = gain(ctx, 0.85);
      out.connect(ctx.destination);
      // Ré dorien, à trois temps, 120 à la noire : 4 mesures de 1,5 s, deux fois.
      const beat = 0.5;
      const bass = [50, 57, 48, 55, 50, 57, 45, 52];
      const tune = [74, 72, 69, 72, 74, 76, 77, 76, 74, 72, 69, 67, 69, 72, 74, 72, 69, 67, 65, 64, 62, 64, 65, 69];
      for (let bar = 0; bar < 8; bar++) {
        pluck(ctx, out, hz(bass[bar] - 12), bar * 3 * beat, 1.2, 0.3, 'sine');
        for (let k = 1; k < 3; k++) pluck(ctx, out, hz(bass[bar]), (bar * 3 + k) * beat, 0.4, 0.09);
      }
      tune.forEach((m, i) => pluck(ctx, out, hz(m), i * beat, 0.45, 0.14, 'square'));
    },
  },
  {
    id: 'int:pluie',
    name: 'Pluie',
    kind: 'ambiance',
    duration: 8,
    render(ctx) {
      chain(noise(ctx, 8), filter(ctx, 'highpass', 700), filter(ctx, 'lowpass', 7000), gain(ctx, 0.28), ctx.destination);
      chain(noise(ctx, 8, 'brun'), filter(ctx, 'lowpass', 400), gain(ctx, 0.35), ctx.destination);
      // Gouttes
      for (let i = 0; i < 160; i++) {
        const at = Math.random() * 7.9;
        const n = noise(ctx, 0.03, 'blanc', at);
        const g = gain(ctx, 0);
        g.gain.setValueAtTime(0.25 * Math.random(), at);
        g.gain.exponentialRampToValueAtTime(0.001, at + 0.025);
        chain(n, filter(ctx, 'bandpass', 2000 + Math.random() * 3500, 3), g, ctx.destination);
      }
    },
  },
  {
    id: 'int:vent',
    name: 'Vent',
    kind: 'ambiance',
    duration: 8,
    render(ctx) {
      const f = filter(ctx, 'bandpass', 500, 1.2);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.25;
      const depth = gain(ctx, 300);
      chain(lfo, depth, f.frequency);
      lfo.start(0);
      const g = gain(ctx, 0.6);
      const lfo2 = ctx.createOscillator();
      lfo2.frequency.value = 0.125;
      const d2 = gain(ctx, 0.25);
      chain(lfo2, d2, g.gain);
      lfo2.start(0);
      chain(noise(ctx, 8), f, g, ctx.destination);
    },
  },
  {
    id: 'int:feu',
    name: 'Feu de camp',
    kind: 'ambiance',
    duration: 6,
    render(ctx) {
      chain(noise(ctx, 6, 'brun'), filter(ctx, 'lowpass', 600), gain(ctx, 0.5), ctx.destination);
      for (let i = 0; i < 90; i++) {
        const at = Math.random() * 5.95;
        const n = noise(ctx, 0.02, 'blanc', at);
        const g = gain(ctx, 0);
        g.gain.setValueAtTime(0.6 * Math.random() ** 2, at);
        g.gain.exponentialRampToValueAtTime(0.001, at + 0.015);
        chain(n, filter(ctx, 'highpass', 1500 + Math.random() * 2000), g, ctx.destination);
      }
    },
  },
  {
    id: 'int:tonnerre',
    name: 'Tonnerre',
    kind: 'ponctuel',
    duration: 5,
    render(ctx) {
      const crack = noise(ctx, 0.4);
      const cg = gain(ctx, 0);
      cg.gain.setValueAtTime(0.9, 0.02);
      cg.gain.exponentialRampToValueAtTime(0.01, 0.35);
      chain(crack, filter(ctx, 'highpass', 900), cg, ctx.destination);
      const rumble = noise(ctx, 5, 'brun');
      const rg = gain(ctx, 0);
      rg.gain.setValueAtTime(0, 0);
      rg.gain.linearRampToValueAtTime(1.6, 0.15);
      rg.gain.setTargetAtTime(0.8, 0.6, 0.3);
      rg.gain.linearRampToValueAtTime(1.2, 1.3);
      rg.gain.exponentialRampToValueAtTime(0.001, 4.9);
      chain(rumble, filter(ctx, 'lowpass', 260), rg, ctx.destination);
    },
  },
  {
    id: 'int:hurlement',
    name: 'Hurlement',
    kind: 'ponctuel',
    duration: 3.4,
    render(ctx) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f = o.frequency;
      f.setValueAtTime(380, 0);
      f.linearRampToValueAtTime(720, 0.6);
      f.linearRampToValueAtTime(690, 2.2);
      f.linearRampToValueAtTime(470, 3.2);
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.5;
      const vd = gain(ctx, 9);
      chain(vib, vd, o.frequency);
      // Harmonique à l'octave, même glissé.
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.setValueAtTime(760, 0);
      o2.frequency.linearRampToValueAtTime(1440, 0.6);
      o2.frequency.linearRampToValueAtTime(1380, 2.2);
      o2.frequency.linearRampToValueAtTime(940, 3.2);
      const g2 = gain(ctx, 0.12);
      chain(o2, g2);
      const env = gain(ctx, 0);
      env.gain.setValueAtTime(0, 0);
      env.gain.linearRampToValueAtTime(0.55, 0.45);
      env.gain.setValueAtTime(0.55, 2.4);
      env.gain.linearRampToValueAtTime(0, 3.3);
      const lp = filter(ctx, 'lowpass', 2200);
      chain(o, env);
      g2.connect(env);
      chain(env, lp, ctx.destination);
      // Souffle
      const br = noise(ctx, 3.3);
      const bg = gain(ctx, 0);
      bg.gain.linearRampToValueAtTime(0.05, 0.5);
      bg.gain.linearRampToValueAtTime(0, 3.3);
      chain(br, filter(ctx, 'bandpass', 1400, 2), bg, ctx.destination);
      for (const x of [o, vib, o2]) {
        x.start(0);
        x.stop(3.4);
      }
    },
  },
  {
    id: 'int:porte',
    name: 'Porte qui grince',
    kind: 'ponctuel',
    duration: 1.8,
    render(ctx) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(70, 0);
      o.frequency.linearRampToValueAtTime(110, 0.6);
      o.frequency.linearRampToValueAtTime(85, 1.2);
      o.frequency.linearRampToValueAtTime(130, 1.6);
      // Frottement saccadé
      const am = ctx.createOscillator();
      am.type = 'square';
      am.frequency.setValueAtTime(18, 0);
      am.frequency.linearRampToValueAtTime(34, 1.6);
      const amG = gain(ctx, 0.5);
      const g = gain(ctx, 0.5);
      chain(am, amG, g.gain);
      const env = gain(ctx, 0);
      env.gain.linearRampToValueAtTime(0.7, 0.1);
      env.gain.setValueAtTime(0.7, 1.5);
      env.gain.linearRampToValueAtTime(0, 1.75);
      chain(o, filter(ctx, 'bandpass', 900, 6), g, env, ctx.destination);
      const o2 = ctx.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.setValueAtTime(140, 0);
      o2.frequency.linearRampToValueAtTime(230, 1.6);
      chain(o2, filter(ctx, 'bandpass', 1700, 9), gain(ctx, 0.4), g);
      for (const x of [o, am, o2]) {
        x.start(0);
        x.stop(1.8);
      }
    },
  },
  {
    id: 'int:cloche',
    name: 'Cloche',
    kind: 'ponctuel',
    duration: 4.5,
    render(ctx) {
      const base = 196;
      [1, 2, 2.4, 3, 4.2, 5.4].forEach((r, i) => {
        const o = ctx.createOscillator();
        o.frequency.value = base * r;
        const g = gain(ctx, 0);
        g.gain.setValueAtTime(0.3 / (i + 1), 0);
        g.gain.exponentialRampToValueAtTime(0.0005, 4.4 / (1 + i * 0.4));
        chain(o, g, ctx.destination);
        o.start(0);
        o.stop(4.5);
      });
    },
  },
  {
    id: 'int:epees',
    name: 'Choc d’épées',
    kind: 'ponctuel',
    duration: 1.4,
    render(ctx) {
      [2150, 3420, 5230, 6870].forEach((fq, i) => {
        const o = ctx.createOscillator();
        o.frequency.value = fq;
        const g = gain(ctx, 0);
        g.gain.setValueAtTime(0.22 / (i + 1), 0.005);
        g.gain.exponentialRampToValueAtTime(0.0005, 1.2 - i * 0.2);
        chain(o, g, ctx.destination);
        o.start(0);
        o.stop(1.4);
      });
      const n = noise(ctx, 0.2);
      const ng = gain(ctx, 0.5);
      ng.gain.exponentialRampToValueAtTime(0.001, 0.12);
      chain(n, filter(ctx, 'highpass', 2500), ng, ctx.destination);
    },
  },
];

export const builtinSound = (id: string) => BUILTIN_SOUNDS.find((s) => s.id === id) ?? null;

/** Fabrique le son (une seule fois par session). */
export async function renderBuiltin(id: string): Promise<AudioBuffer | null> {
  const s = builtinSound(id);
  if (!s || typeof OfflineAudioContext === 'undefined') return null;
  const ctx = new OfflineAudioContext(1, Math.ceil(s.duration * RATE), RATE);
  s.render(ctx);
  return ctx.startRendering();
}
