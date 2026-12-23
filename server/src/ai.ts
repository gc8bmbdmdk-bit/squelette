/**
 * Appels à l'IA (étape 7), toujours depuis le serveur : la clé reste un secret du Worker.
 * Le navigateur du MJ envoie une tâche et du contexte ; le serveur bâtit les instructions
 * (fichiers de `server/prompts/`), appelle l'IA et renvoie le texte au fil de l'eau.
 * Deux fournisseurs selon la clé posée : Vercel AI Gateway (`ai-gateway.ts`) ou l'API Claude (ici).
 */
import Anthropic from '@anthropic-ai/sdk';
import { BIG_TASKS, costUsd, modelById, SCHEMAS, type AiModels, type AiProvider, type AiRequest } from '@squelette/shared';
import COMMUN from '../prompts/commun.txt';
import ACTE from '../prompts/acte.txt';
import IDEES from '../prompts/idees.txt';
import MENTOR from '../prompts/mentor.txt';
import CIBLE from '../prompts/cible.txt';
import SOUFFLEUR from '../prompts/souffleur.txt';
import CARTE from '../prompts/carte.txt';
import { runGateway } from './ai-gateway';
import { mockAnswer } from './ai-mock';
import { AiError, type AiResult } from './ai-types';

export { AiError, type AiResult };

export interface AiEnv {
  /** Clé Vercel AI Gateway (crédit mensuel gratuit sur certains modèles). */
  AI_GATEWAY_API_KEY?: string;
  /** Clé de l'API Claude. */
  ANTHROPIC_API_KEY?: string;
  AI_MOCK?: string;
}

/** Fournisseurs utilisables avec les clés posées sur ce serveur, le préféré en premier. */
export function aiProviders(env: AiEnv): AiProvider[] {
  const mock = env.AI_MOCK === '1';
  const out: AiProvider[] = [];
  if (env.AI_GATEWAY_API_KEY || mock) out.push('vercel');
  if (env.ANTHROPIC_API_KEY || mock) out.push('claude');
  return out;
}

const TASK_PROMPTS = { acte: ACTE, idees: IDEES, mentor: MENTOR, cible: CIBLE, souffleur: SOUFFLEUR, carte: CARTE } as const;
const TARGETS = ['pnj', 'lieu', 'rencontre', 'arc'];

const cut = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : '');

/** Vérifie et borne ce que le navigateur envoie. */
export function cleanRequest(raw: unknown): AiRequest | null {
  const r = raw as Partial<AiRequest> | null;
  if (!r || typeof r !== 'object' || !r.task || !(r.task in TASK_PROMPTS)) return null;
  if (r.task === 'cible' && !TARGETS.includes(String(r.kind))) return null;
  const b = r.brief;
  return {
    task: r.task,
    kind: cut(r.kind, 40),
    brief: b
      ? {
          joueurs: Math.min(8, Math.max(1, Math.round(Number(b.joueurs) || 4))),
          niveau: Math.min(20, Math.max(1, Math.round(Number(b.niveau) || 1))),
          ton: cut(b.ton, 200),
          duree: cut(b.duree, 100),
          idee: cut(b.idee, 3000),
        }
      : undefined,
    text: cut(r.text, 4000),
    context: cut(r.context, 40_000),
    creatures: cut(r.creatures, 30_000),
  };
}

function userMessage(r: AiRequest): string {
  const parts: string[] = [];
  if (r.brief) {
    parts.push(
      `Cadrage du MJ :\n- Groupe : ${r.brief.joueurs} personnages de niveau ${r.brief.niveau}\n- Ton : ${r.brief.ton || 'au choix'}\n- Durée : ${r.brief.duree || 'au choix'}\n- Idée de départ : ${r.brief.idee || 'aucune, propose'}`,
    );
  }
  if (r.task === 'cible') parts.push(`Type d'élément à créer : ${r.kind}`);
  if (r.task === 'idees') parts.push(`Élément à travailler : ${r.kind}`);
  if (r.task === 'souffleur') parts.push(`Note à varier : ${r.kind}`);
  if (r.context) parts.push(`Contexte (univers, campagne, scène) :\n<contexte>\n${r.context}\n</contexte>`);
  if (r.creatures) parts.push(`Créatures disponibles (identifiant : nom, FP, XP) :\n<creatures>\n${r.creatures}\n</creatures>`);
  if (r.text) parts.push(`Texte du MJ :\n<texte_mj>\n${r.text}\n</texte_mj>`);
  return parts.join('\n\n');
}

function schemaFor(r: AiRequest): Record<string, unknown> | null {
  if (r.task === 'acte') return SCHEMAS.acte;
  if (r.task === 'idees') return SCHEMAS.idees;
  if (r.task === 'carte') return SCHEMAS.carte;
  if (r.task === 'cible') return SCHEMAS[r.kind!] ?? null;
  return null;
}

/** Lance une tâche. `onText` reçoit le texte au fil de l'eau ; `onRestart` si un modèle de repli reprend. */
export async function runAi(
  env: AiEnv,
  models: AiModels,
  r: AiRequest,
  onText: (d: string) => void,
  onRestart: () => void,
  signal: AbortSignal,
): Promise<AiResult> {
  const big = BIG_TASKS.includes(r.task);
  const model = modelById(big ? models.big : models.small);
  if (env.AI_MOCK === '1') return mockAnswer(r, model.id, onText);
  const schema = schemaFor(r);
  const maxTokens = r.task === 'acte' ? 32000 : big || r.task === 'carte' ? 12000 : 4000;
  if (model.provider === 'vercel' && env.AI_GATEWAY_API_KEY) {
    const format = schema ? `\n\nRéponds uniquement par un objet JSON conforme à ce schéma, sans texte autour :\n${JSON.stringify(schema)}` : '';
    return runGateway({ apiKey: env.AI_GATEWAY_API_KEY, model, system: `${COMMUN}\n${TASK_PROMPTS[r.task]}${format}`, user: userMessage(r), maxTokens, schema, signal, onText, onRestart });
  }
  if (!env.ANTHROPIC_API_KEY) throw new AiError("L'IA n'est pas activée sur ce serveur.");

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2 });
  const stream = client.beta.messages.stream(
    {
      model: model.id,
      max_tokens: maxTokens,
      system: [
        { type: 'text', text: COMMUN },
        { type: 'text', text: TASK_PROMPTS[r.task], cache_control: { type: 'ephemeral' } },
      ],
      messages: [{ role: 'user', content: userMessage(r) }],
      output_config: { effort: big ? 'medium' : 'low', ...(schema ? { format: { type: 'json_schema', schema } } : {}) },
      ...(model.fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    },
    { signal },
  );
  stream.on('text', (d) => onText(d));
  stream.on('streamEvent', (e) => {
    if (e.type === 'content_block_start' && e.content_block.type === 'fallback') onRestart();
  });
  let msg;
  try {
    msg = await stream.finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new AiError("La clé d'IA du serveur est refusée : vérifie-la.");
    if (err instanceof Anthropic.RateLimitError) throw new AiError("L'IA est très demandée : réessaie dans une minute.");
    if (err instanceof Anthropic.APIError && err.status === 402) throw new AiError("Le compte de l'API n'a plus de crédit.");
    if (err instanceof Anthropic.APIError) throw new AiError(`L'IA a répondu par une erreur (${err.status ?? 'réseau'}).`);
    throw err;
  }
  const used = modelById(msg.model);
  const u = msg.usage;
  const input = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1;
  const result: AiResult = { input: Math.round(input), output: u.output_tokens ?? 0, usd: costUsd(used.id, input, u.output_tokens ?? 0), model: used.id };
  if (msg.stop_reason === 'refusal') throw Object.assign(new AiError("L'IA a refusé cette demande. Reformule ton idée."), { result });
  if (msg.stop_reason === 'schema_enforcement_failed') throw Object.assign(new AiError("La réponse de l'IA était mal formée. Clique sur « Refaire »."), { result });
  if (msg.stop_reason === 'max_tokens') throw Object.assign(new AiError("La réponse était trop longue et a été coupée. Clique sur « Refaire »."), { result });
  return result;
}
