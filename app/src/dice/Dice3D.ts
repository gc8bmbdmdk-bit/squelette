import { diceNotation, type RollResult } from '@squelette/shared';

/**
 * Dés en 3D (dice-box-threejs, MIT) dans un calque transparent au-dessus de tout.
 * Les résultats sont tirés avant l'animation et imposés aux dés (« 1d20+1d8@17,5 ») :
 * tout le monde voit les mêmes faces. Chargé seulement au premier jet.
 */

interface Box {
  initialize(): Promise<void>;
  roll(notation: string): Promise<unknown>;
  clearDice(): void;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let layer: HTMLDivElement | null = null;
let boxPromise: Promise<Box | null> | null = null;
let queue: Promise<void> = Promise.resolve();
let hideTimer: number | null = null;
let enabled = true;
/** Pour les tests : nombre d'animations lancées. */
export const diceStats = { started: 0, failed: 0 };

export function setDiceEnabled(on: boolean) {
  enabled = on;
}

function ensureLayer(): HTMLDivElement {
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'des-3d';
    layer.className = 'des-3d';
    layer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(layer);
  }
  return layer;
}

async function getBox(): Promise<Box | null> {
  if (!boxPromise) {
    boxPromise = (async () => {
      try {
        ensureLayer();
        const mod = (await import('@3d-dice/dice-box-threejs')) as unknown as { default: new (sel: string, cfg: object) => Box };
        const box = new mod.default('#des-3d', {
          sounds: false,
          shadows: true,
          theme_surface: 'default',
          theme_material: 'metal',
          theme_customColorset: {
            name: 'sang-et-argent',
            foreground: '#f2f2f4',
            background: ['#5e0819', '#7a0b22', '#2a2b30'],
            outline: '#09090b',
            texture: 'none',
            material: 'metal',
          },
          light_intensity: 0.9,
          gravity_multiplier: 400,
          baseScale: 90,
          strength: 1.3,
        });
        await box.initialize();
        return box;
      } catch (e) {
        console.warn('Dés 3D indisponibles', e);
        diceStats.failed++;
        return null;
      }
    })();
  }
  return boxPromise;
}

/** Lance l'animation d'un jet (résultats déjà connus). Les jets se suivent dans une file. */
export function animateRoll(results: RollResult[]) {
  if (!enabled || reducedMotion()) return;
  const parts = results.map(diceNotation).filter((n): n is string => !!n);
  if (!parts.length) return;
  // Un seul lancer : « 1d20+1d8@17,5 » (les dés et les valeurs dans l'ordre).
  const dice = parts.map((p) => p.split('@')[0]).join('+');
  const values = parts.map((p) => p.split('@')[1]).join(',');
  const count = values.split(',').length;
  if (count > 30) return; // au-delà, l'animation n'apporte rien
  queue = queue.then(async () => {
    const box = await getBox();
    if (!box || !layer) return;
    if (hideTimer) clearTimeout(hideTimer);
    layer.classList.add('visible');
    diceStats.started++;
    try {
      box.clearDice();
      await Promise.race([box.roll(`${dice}@${values}`), new Promise((r) => setTimeout(r, 3500))]);
    } catch (e) {
      diceStats.failed++;
      console.warn('Animation des dés impossible', e);
    }
    // Les dés restent un instant posés, puis s'effacent.
    hideTimer = window.setTimeout(() => {
      layer?.classList.remove('visible');
      hideTimer = window.setTimeout(() => box.clearDice(), 400);
    }, 1400);
  });
}
