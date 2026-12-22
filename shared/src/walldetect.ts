/**
 * Détection automatique des murs sur une image de carte (cahier 6.19, bonus).
 * Principe simple et prévisible : on réduit la carte à une grille fine (demi-case),
 * on sépare les zones sombres (murs, vide) des zones claires (sol) par un seuil
 * calculé automatiquement (méthode d'Otsu), on nettoie les taches isolées,
 * puis on trace un mur à chaque frontière sombre / clair, en fusionnant les morceaux alignés.
 */

export interface DetectedWall { x1: number; y1: number; x2: number; y2: number }

export interface DetectOptions {
  /** Taille d'une cellule d'analyse, en pixels de la carte (une demi-case par défaut). */
  cell: number;
  /** Décalage du seuil (−40 à +40) : positif = plus de zones comptées comme murs. */
  bias?: number;
  /** Au-delà, la carte est jugée trop chargée pour une détection fiable. */
  maxWalls?: number;
}

export interface DetectResult {
  walls: DetectedWall[];
  threshold: number;
  /** Part de la carte jugée « mur » (0-1). */
  darkShare: number;
  tooMany: boolean;
}

/** Seuil d'Otsu sur un histogramme de luminance 0-255. */
export function otsu(hist: ArrayLike<number>): number {
  let total = 0;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i];
    sum += i * hist[i];
  }
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Luminance moyenne par cellule à partir de pixels RGBA (ImageData.data).
 * Renvoie une grille cols × rows.
 */
export function cellLuminance(rgba: ArrayLike<number>, width: number, height: number, cols: number, rows: number): Uint8Array {
  const sums = new Float64Array(cols * rows);
  const counts = new Uint32Array(cols * rows);
  for (let y = 0; y < height; y++) {
    const r = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x++) {
      const c = Math.min(cols - 1, Math.floor((x * cols) / width));
      const i = (y * width + x) * 4;
      const a = rgba[i + 3] / 255;
      // Un pixel transparent compte comme du vide (sombre).
      sums[r * cols + c] += (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a;
      counts[r * cols + c]++;
    }
  }
  const out = new Uint8Array(cols * rows);
  for (let k = 0; k < out.length; k++) out[k] = counts[k] ? Math.round(sums[k] / counts[k]) : 0;
  return out;
}

/** Détecte les murs à partir d'une grille de luminance (cols × rows, une valeur par cellule). */
export function detectWalls(lum: Uint8Array, cols: number, rows: number, opts: DetectOptions): DetectResult {
  const hist = new Uint32Array(256);
  for (const v of lum) hist[v]++;
  const threshold = Math.max(0, Math.min(255, otsu(hist) + (opts.bias ?? 0)));
  let dark = new Uint8Array(cols * rows);
  for (let k = 0; k < dark.length; k++) dark[k] = lum[k] <= threshold ? 1 : 0;

  // Nettoyage : une cellule presque entourée de l'autre couleur change (taches, meubles, ombres isolés).
  // Les coins des pièces restent nets (3 voisins de leur couleur suffisent).
  for (let pass = 0; pass < 2; pass++) {
    const next = dark.slice();
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const me = dark[y * cols + x];
        let same = 0;
        let t = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue;
            t++;
            if (dark[yy * cols + xx] === me) same++;
          }
        }
        if (same <= 2 && t - same >= 5) next[y * cols + x] = me ? 0 : 1;
      }
    }
    dark = next;
  }

  let darkCount = 0;
  for (const v of dark) darkCount += v;
  const cell = opts.cell;
  const walls: DetectedWall[] = [];
  const max = opts.maxWalls ?? 1500;

  // Frontières verticales : entre (x−1, y) et (x, y), fusionnées le long de la colonne.
  for (let x = 1; x < cols; x++) {
    let start = -1;
    for (let y = 0; y <= rows; y++) {
      const edge = y < rows && dark[y * cols + x - 1] !== dark[y * cols + x];
      if (edge && start < 0) start = y;
      if (!edge && start >= 0) {
        walls.push({ x1: x * cell, y1: start * cell, x2: x * cell, y2: y * cell });
        start = -1;
      }
    }
  }
  // Frontières horizontales : entre (x, y−1) et (x, y).
  for (let y = 1; y < rows; y++) {
    let start = -1;
    for (let x = 0; x <= cols; x++) {
      const edge = x < cols && dark[(y - 1) * cols + x] !== dark[y * cols + x];
      if (edge && start < 0) start = x;
      if (!edge && start >= 0) {
        walls.push({ x1: start * cell, y1: y * cell, x2: x * cell, y2: y * cell });
        start = -1;
      }
    }
  }
  const darkShare = darkCount / dark.length;
  // Pas de contraste (tout clair ou tout sombre) : rien à détecter.
  if (darkShare < 0.02 || darkShare > 0.98) return { walls: [], threshold, darkShare, tooMany: false };
  return { walls: walls.length > max ? [] : walls, threshold, darkShare, tooMany: walls.length > max };
}
