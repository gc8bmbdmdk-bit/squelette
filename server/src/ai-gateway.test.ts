import { afterEach, describe, expect, it, vi } from 'vitest';
import { modelById, resolveAiModels, SCHEMAS } from '@squelette/shared';
import { matchesSchema, runGateway, textCleaner } from './ai-gateway';

const enc = new TextEncoder();
/** Réponse en flux, coupée en petits morceaux pour vérifier la lecture au fil de l'eau. */
function sse(parts: string[], finish: string | null = 'stop', usage = true) {
  let s = ': heartbeat\n\n';
  for (const p of parts) s += `data: ${JSON.stringify({ choices: [{ delta: { content: p }, finish_reason: null }] })}\n\n`;
  if (finish) s += `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finish }] })}\n\n`;
  if (usage) s += `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 2000 } })}\n\n`;
  s += 'data: [DONE]\n\n';
  const bytes = enc.encode(s);
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
        c.close();
      },
    }),
  );
}
const refuse = (status: number, error: object) => new Response(JSON.stringify({ error }), { status });

function call(responses: Response[], schema: Record<string, unknown> | null = null) {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_u: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)));
    return responses.shift()!;
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let text = '';
  const run = runGateway({
    apiKey: 'k',
    model: modelById('deepseek/deepseek-v4.1-flash-1214'),
    system: 's',
    user: 'u',
    maxTokens: 100,
    schema,
    signal: new AbortController().signal,
    onText: (d) => (text += d),
    onRestart: () => (text = ''),
  });
  return { run, bodies, text: () => text };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const IDEE = JSON.stringify({ idees: [{ titre: 'La sœur {perdue}', texte: 'É "là"' }] });

describe('Vercel AI Gateway', () => {
  it('lit le flux, compte les jetons et le coût', async () => {
    const c = call([sse(['Bonjour ', 'été'])]);
    const r = await c.run;
    expect(c.text()).toBe('Bonjour été');
    expect(r).toMatchObject({ input: 1000, output: 2000, model: 'deepseek/deepseek-v4.1-flash-1214' });
    expect(r.usd).toBeCloseTo(0.00225, 6);
    expect(c.bodies[0]).toMatchObject({ stream: true, providerOptions: { gateway: { disallowPromptTraining: true } } });
  });

  it('modèle sorti de l’offre gratuite ou saturé : passe au suivant', async () => {
    const c = call([refuse(403, { message: 'Free tier users do not have access to this model.' }), refuse(429, { type: 'rate_limit_exceeded' }), sse(['ok'])]);
    const r = await c.run;
    expect(c.bodies.map((b) => b.model)).toEqual(['deepseek/deepseek-v4.1-flash-1214', 'mistral/mistral-5-nano', 'openai/gpt-oss-120b']);
    expect(r.model).toBe('openai/gpt-oss-120b');
  });

  it('JSON mal formé ou flux coupé : un autre modèle reprend de zéro, et tout est compté', async () => {
    const c = call([sse(['{"idees":[{"titre":"x"}]}']), sse(['{"idees":['], null), sse(['Voici :\n```json\n', IDEE, '\n```'])], SCHEMAS.idees);
    const r = await c.run;
    expect(c.text()).toBe(IDEE);
    expect(r.input).toBe(3000);
  });

  it('clé refusée, crédit épuisé, carte demandée : message clair, sans insister', async () => {
    for (const [status, error, msg] of [
      [401, { type: 'authentication_error' }, /clé Vercel/],
      [402, { type: 'insufficient_funds' }, /crédit Vercel du mois/],
      [403, { type: 'customer_verification_required' }, /carte bancaire/],
    ] as const) {
      const c = call([refuse(status, error)]);
      await expect(c.run).rejects.toThrow(msg);
      expect(c.bodies).toHaveLength(1);
    }
  });

  it('réponse coupée par la longueur : erreur, avec la consommation', async () => {
    const c = call([sse(['abc'], 'length')]);
    await expect(c.run).rejects.toMatchObject({ message: expect.stringMatching(/trop longue/), result: { output: 2000 } });
  });

  it('aucun modèle ne répond : message clair', async () => {
    const c = call(Array.from({ length: 5 }, () => refuse(503, {})));
    await expect(c.run).rejects.toThrow(/Aucun modèle gratuit/);
  });
});

describe('nettoyage et formats', () => {
  it('retire la réflexion en tête, même en petits morceaux', () => {
    const f = textCleaner(false);
    expect([...'<think>hum {</think>\nOui < non'].map(f).join('')).toBe('Oui < non');
    const g = textCleaner(true);
    expect([...`<think>{"a":1}</think>${IDEE} fin`].map(g).join('')).toBe(IDEE);
  });
  it('vérifie types, champs et valeurs permises', () => {
    expect(matchesSchema(JSON.parse(IDEE), SCHEMAS.idees)).toBe(true);
    expect(matchesSchema({ nom: 'a', description: 'b', creatures: [{ id: 'wolf', nombre: '4' }] }, SCHEMAS.rencontre)).toBe(false);
    expect(matchesSchema({ nom: 'a', type: 'planète', description: '', scenes: [] }, SCHEMAS.lieu)).toBe(false);
  });
});

describe('choix des modèles selon les clés posées', () => {
  it('ignore un choix dont le fournisseur n’a plus de clé', () => {
    expect(resolveAiModels({ big: 'claude-opus-5-6' }, ['vercel']).big).toBe('deepseek/deepseek-v4.1-flash-1214');
    expect(resolveAiModels({ big: 'claude-opus-5-6' }, ['vercel', 'claude']).big).toBe('claude-opus-5-6');
    expect(resolveAiModels({}, ['claude']).small).toBe('claude-sonnet-5-6');
  });
});
