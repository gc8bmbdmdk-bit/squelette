/**
 * Formules de dés : « 2d6+3 », « 1d20 », « 4d6kh3 », « 2d20kh1 » (avantage), « 2d20kl1 » (désavantage),
 * « d8 », « 1d10+1d6+2 », « 3d6-1 ». Chaque dé tiré est conservé pour l'animation 3D (mêmes faces chez tous).
 */

export interface DiceTerm {
  /** Nombre de dés et de faces (faces = 0 : constante). */
  count: number;
  sides: number;
  sign: 1 | -1;
  keep?: { kind: 'kh' | 'kl'; n: number };
  /** Constante (faces = 0). */
  value?: number;
}

export interface RolledTerm extends DiceTerm {
  results: number[];
  kept: boolean[];
  subtotal: number;
}

export interface RollResult {
  formula: string;
  terms: RolledTerm[];
  total: number;
  /** Jet de d20 naturel (le dé gardé), pour les critiques. */
  natural: number | null;
  crit: boolean;
  fumble: boolean;
}

const TERM = /([+-])?\s*(?:(\d*)d(\d+)(?:(kh|kl)(\d+))?|(\d+))/gy;

export function parseFormula(input: string): DiceTerm[] | null {
  const s = input.replace(/\s+/g, '').toLowerCase().replace(/^\+/, '');
  if (!s || s.length > 80) return null;
  const terms: DiceTerm[] = [];
  TERM.lastIndex = 0;
  let pos = 0;
  while (pos < s.length) {
    TERM.lastIndex = pos;
    const m = TERM.exec(s);
    if (!m || m.index !== pos || m[0] === '') return null;
    if (pos > 0 && !m[1]) return null; // deux termes sans signe
    const sign = m[1] === '-' ? -1 : 1;
    if (m[6] !== undefined) {
      terms.push({ count: 0, sides: 0, sign, value: Number(m[6]) });
    } else {
      const count = m[2] === '' || m[2] === undefined ? 1 : Number(m[2]);
      const sides = Number(m[3]);
      if (count < 1 || count > 50 || ![2, 3, 4, 6, 8, 10, 12, 20, 100].includes(sides)) return null;
      const t: DiceTerm = { count, sides, sign };
      if (m[4]) {
        const n = Number(m[5]);
        if (n < 1 || n > count) return null;
        t.keep = { kind: m[4] as 'kh' | 'kl', n };
      }
      terms.push(t);
    }
    pos = TERM.lastIndex;
  }
  return terms.length ? terms : null;
}

export function formatFormula(terms: DiceTerm[]): string {
  return terms
    .map((t, i) => {
      const sign = t.sign < 0 ? '-' : i > 0 ? '+' : '';
      if (!t.sides) return `${sign}${t.value}`;
      return `${sign}${t.count}d${t.sides}${t.keep ? `${t.keep.kind}${t.keep.n}` : ''}`;
    })
    .join('');
}

/** Nombre entier aléatoire de 1 à n (cryptographique dans le navigateur). */
export function randomDie(n: number): number {
  const c = (globalThis as { crypto?: { getRandomValues(a: Uint32Array): Uint32Array } }).crypto;
  if (c?.getRandomValues) {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x1_0000_0000 / n) * n;
    for (;;) {
      c.getRandomValues(buf);
      if (buf[0] < limit) return (buf[0] % n) + 1;
    }
  }
  return 1 + Math.floor(Math.random() * n);
}

export function rollTerms(terms: DiceTerm[], rng: (sides: number) => number = randomDie, formula = formatFormula(terms)): RollResult {
  const rolled: RolledTerm[] = terms.map((t) => {
    if (!t.sides) return { ...t, results: [], kept: [], subtotal: t.sign * (t.value ?? 0) };
    const results = Array.from({ length: t.count }, () => rng(t.sides));
    let kept = results.map(() => true);
    if (t.keep) {
      const order = results.map((v, i) => ({ v, i })).sort((a, b) => (t.keep!.kind === 'kh' ? b.v - a.v : a.v - b.v));
      const keepIdx = new Set(order.slice(0, t.keep.n).map((x) => x.i));
      kept = results.map((_, i) => keepIdx.has(i));
    }
    const sum = results.reduce((s, v, i) => s + (kept[i] ? v : 0), 0);
    return { ...t, results, kept, subtotal: t.sign * sum };
  });
  const d20 = rolled.find((t) => t.sides === 20 && t.sign > 0 && (t.count === 1 || t.keep?.n === 1));
  const natural = d20 ? d20.results.find((_, i) => d20.kept[i]) ?? null : null;
  return {
    formula,
    terms: rolled,
    total: rolled.reduce((s, t) => s + t.subtotal, 0),
    natural,
    crit: natural === 20,
    fumble: natural === 1,
  };
}

export function roll(formula: string, rng?: (sides: number) => number): RollResult | null {
  const terms = parseFormula(formula);
  return terms ? rollTerms(terms, rng, formula.replace(/\s+/g, '')) : null;
}

/** Formule d'un jet de d20 avec bonus, avantage ou désavantage. */
export function d20Formula(bonus: number, mode: 'normal' | 'avantage' | 'desavantage' = 'normal'): string {
  const die = mode === 'avantage' ? '2d20kh1' : mode === 'desavantage' ? '2d20kl1' : '1d20';
  return bonus ? `${die}${bonus > 0 ? '+' : '-'}${Math.abs(bonus)}` : die;
}

/** Dégâts d'un coup critique : on double les dés, pas le bonus. */
export function critFormula(formula: string): string {
  const terms = parseFormula(formula);
  if (!terms) return formula;
  return formatFormula(terms.map((t) => (t.sides ? { ...t, count: t.count * 2 } : t)));
}

/** Notation de dice-box-threejs : dés prédéterminés, ex. « 2d20+1d6@17,4,3 ». */
export function diceNotation(r: RollResult): string | null {
  const dice = r.terms.filter((t) => t.sides && t.sides !== 2 && t.sides !== 3 && t.sides !== 100);
  if (!dice.length) return null;
  const parts = dice.map((t) => `${t.count}d${t.sides}`);
  const values = dice.flatMap((t) => t.results);
  return `${parts.join('+')}@${values.join(',')}`;
}

export const signed = (n: number) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);
