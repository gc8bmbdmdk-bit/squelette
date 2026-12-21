const ALPHABET = '0123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';

/** Identifiant aléatoire (crypto), impossible à deviner pour une longueur ≥ 20. */
export function randomId(length = 12): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export const TABLE_ID_LENGTH = 22;
export const KEY_LENGTH = 32;

export function isTableId(s: string): boolean {
  return new RegExp(`^[${ALPHABET}]{${TABLE_ID_LENGTH}}$`).test(s);
}
export function isFileId(s: string): boolean {
  return /^[0-9a-zA-Z]{16,40}$/.test(s);
}
