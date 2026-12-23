/**
 * Appels à l'IA par Vercel AI Gateway (format « Chat Completions », en flux).
 * L'offre gratuite ne couvre que certains modèles et Vercel peut changer la liste : si un modèle
 * est refusé, saturé ou répond mal, on passe tout seul au modèle gratuit suivant.
 */
import { AI_MODELS, costUsd, type AiModel } from '@squelette/shared';
import { AiError, type AiResult } from './ai-types';

const URL_GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';
const TIMEOUT_MS = 10 * 60_000;

export interface GatewayCall {
  apiKey: string;
  model: AiModel;
  system: string;
  user: string;
  maxTokens: number;
  schema: Record<string, unknown> | null;
  signal: AbortSignal;
  onText: (d: string) => void;
  /** Le texte déjà envoyé est à oublier : un autre modèle reprend de zéro. */
  onRestart: () => void;
}

/** Échec qui vaut la peine d'essayer un autre modèle. */
class Retry extends Error {}

/**
 * Nettoie le texte au fil de l'eau : retire une réflexion `<think>…</think>` en tête et, pour une
 * réponse JSON, tout ce qui entoure l'objet (phrase d'introduction, balises de code).
 */
export function textCleaner(jsonOnly: boolean): (d: string) => string {
  let head: string | null = '';
  let started = !jsonOnly;
  let depth = 0;
  let inStr = false;
  let esc = false;
  let closed = false;
  return (d) => {
    if (head !== null) {
      head += d;
      const t = head.trimStart();
      if ('<think>'.startsWith(t.slice(0, 7))) {
        const end = t.indexOf('</think>');
        // Rien d'utile pour l'instant : on garde seulement ce qui suit la réflexion.
        d = end < 0 ? '' : t.slice(end + 8).trimStart();
        if (!d) {
          if (end >= 0) head = '';
          return '';
        }
      } else d = t;
      head = null;
    }
    if (!jsonOnly) return d;
    if (closed) return '';
    if (!started) {
      const i = d.indexOf('{');
      if (i < 0) return '';
      d = d.slice(i);
      started = true;
    }
    for (let i = 0; i < d.length; i++) {
      const ch = d[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') inStr = true;
      else if (ch === '{' || ch === '[') depth++;
      else if ((ch === '}' || ch === ']') && --depth === 0) {
        closed = true;
        return d.slice(0, i + 1);
      }
    }
    return d;
  };
}

/** Vérifie une réponse contre nos formats (objets, listes, textes, entiers) : tous les modèles ne les respectent pas. */
export function matchesSchema(v: unknown, schema: Record<string, unknown>): boolean {
  switch (schema.type) {
    case 'object': {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
      const props = schema.properties as Record<string, Record<string, unknown>>;
      return Object.entries(props).every(([k, s]) => matchesSchema((v as Record<string, unknown>)[k], s));
    }
    case 'array':
      return Array.isArray(v) && v.every((x) => matchesSchema(x, schema.items as Record<string, unknown>));
    case 'integer':
      return Number.isInteger(v);
    default:
      return typeof v === 'string' && (!schema.enum || (schema.enum as string[]).includes(v));
  }
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** Erreurs du compte Vercel, qu'aucun autre modèle ne réglera ; sinon null. */
function accountError(status: number, body: string): AiError | null {
  if (status === 401) return new AiError("La clé Vercel du serveur est refusée : vérifie-la.");
  if (status === 402) return new AiError("Le crédit Vercel du mois est épuisé (ou la limite de la clé est atteinte). L'IA reviendra quand il sera renouvelé.");
  if (status === 403 && body.includes('customer_verification_required'))
    return new AiError("Vercel demande d'ajouter une carte bancaire à ton compte avant d'utiliser le crédit gratuit (guide docs/ia.md).");
  return null;
}

interface Chunk {
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: unknown;
}

/** Lit les événements d'un flux SSE (les lignes « : heartbeat » sont ignorées). */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Chunk> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += done ? dec.decode() + '\n' : dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') return;
        const chunk = parse(data) as Chunk | undefined;
        if (chunk) yield chunk;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** Consommation cumulée : un essai raté compte aussi, Vercel le facture. */
interface Tally {
  input: number;
  output: number;
  usd: number;
}

async function attempt(c: GatewayCall, model: AiModel, tally: Tally, emit: (d: string) => void): Promise<void> {
  const res = await fetch(URL_GATEWAY, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.any([c.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    body: JSON.stringify({
      model: model.id,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: c.maxTokens,
      reasoning: { effort: 'low', exclude: true },
      messages: [
        { role: 'system', content: c.system },
        { role: 'user', content: c.user },
      ],
      ...(c.schema ? { response_format: { type: 'json_schema', json_schema: { name: 'reponse', strict: true, schema: c.schema } } } : {}),
      // Les textes du MJ ne doivent pas servir à entraîner des modèles (sans surcoût, offre gratuite comprise).
      providerOptions: { gateway: { disallowPromptTraining: true } },
    }),
  });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw accountError(res.status, body) ?? new Retry(`${model.id} : ${res.status} ${body.slice(0, 300)}`);
  }

  const clean = textCleaner(!!c.schema);
  let text = '';
  let finish: string | null = null;
  let usage: Chunk['usage'] = null;
  let failed = false;
  try {
    for await (const e of events(res.body)) {
      if (e.error) {
        failed = true;
        break;
      }
      if (e.usage) usage = e.usage;
      const choice = e.choices?.[0];
      if (choice?.finish_reason) finish = choice.finish_reason;
      const d = choice?.delta?.content ? clean(choice.delta.content) : '';
      if (d) {
        text += d;
        emit(d);
      }
    }
  } finally {
    const input = usage?.prompt_tokens ?? Math.ceil((c.system.length + c.user.length) / 3.2);
    const output = usage?.completion_tokens ?? Math.ceil(text.length / 3.2);
    tally.input += input;
    tally.output += output;
    tally.usd += costUsd(model.id, input, output);
  }
  if (finish === 'length') throw new AiError("La réponse était trop longue et a été coupée. Clique sur « Refaire ».");
  if (finish === 'content_filter') throw new AiError("L'IA a refusé cette demande. Reformule ton idée.");
  // Sans motif de fin, le flux a été coupé en route : le texte reçu est incomplet.
  if (failed || !finish || !text.trim()) throw new Retry(`${model.id} : réponse interrompue ou vide`);
  if (c.schema && !matchesSchema(parse(text), c.schema)) throw new Retry(`${model.id} : réponse mal formée`);
}

export async function runGateway(c: GatewayCall): Promise<AiResult> {
  const chain = [c.model, ...AI_MODELS.filter((m) => m.provider === 'vercel' && m.id !== c.model.id)];
  const tally: Tally = { input: 0, output: 0, usd: 0 };
  let emitted = false;
  const emit = (d: string) => {
    emitted = true;
    c.onText(d);
  };
  for (const model of chain) {
    if (emitted) {
      c.onRestart();
      emitted = false;
    }
    try {
      await attempt(c, model, tally, emit);
      return { ...tally, model: model.id };
    } catch (err) {
      if (err instanceof AiError) throw Object.assign(err, { result: tally.input ? { ...tally, model: model.id } : undefined });
      if (c.signal.aborted) throw err;
      // Coupure réseau ou modèle indisponible : au suivant. Le détail reste dans les journaux du serveur.
      console.warn('IA Vercel :', (err as Error).message);
    }
  }
  throw Object.assign(new AiError("Aucun modèle gratuit de Vercel n'a pu répondre : ils sont peut-être saturés. Réessaie dans une minute."), {
    result: tally.input ? { ...tally, model: c.model.id } : undefined,
  });
}
