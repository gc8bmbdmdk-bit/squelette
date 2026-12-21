import { describe, expect, it } from 'vitest';
import { sniffType } from './sniff';

const bytes = (...v: (number | string)[]) => {
  const out: number[] = [];
  for (const x of v) typeof x === 'string' ? out.push(...[...x].map((c) => c.charCodeAt(0))) : out.push(x);
  while (out.length < 16) out.push(0);
  return new Uint8Array(out);
};

describe('type réel des fichiers envoyés', () => {
  it('reconnaît les images', () => {
    expect(sniffType(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffType(bytes('RIFF', 0, 0, 0, 0, 'WEBP'))).toBe('image/webp');
  });
  it('reconnaît les sons', () => {
    expect(sniffType(bytes('OggS'))).toBe('audio/ogg');
    expect(sniffType(bytes('ID3'))).toBe('audio/mpeg');
    expect(sniffType(bytes('RIFF', 0, 0, 0, 0, 'WAVE'))).toBe('audio/wav');
  });
  it('refuse le reste (HTML, script…)', () => {
    expect(sniffType(bytes('<html><script>'))).toBeNull();
  });
});
