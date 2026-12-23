export interface AiResult {
  input: number;
  output: number;
  usd: number;
  model: string;
}

/** Erreur dont le message peut être montré au MJ. */
export class AiError extends Error {}
