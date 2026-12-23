/**
 * IA du MJ (étape 7) : modèles et prix, tâches, formats de réponse, liste du mentor.
 * Les appels partent du serveur (Worker) ; la clé n'est jamais dans le navigateur.
 */
import { PLACE_TYPES, type PlaceType } from './campaign';
import { DOOR_KINDS, MAP_KINDS, MAP_OBJECT_TYPES, PLACES, SIDES } from './mapplan';

// ---------- Modèles et prix ----------

/** Par où passe l'appel : l'API Claude, ou Vercel AI Gateway (crédit gratuit). */
export type AiProvider = 'claude' | 'vercel';

export interface AiModel {
  id: string;
  provider: AiProvider;
  label: string;
  /** Dollars par million de jetons. */
  input: number;
  output: number;
  /** Repli automatique côté serveur si le modèle refuse (pas sur Haiku). */
  fallback: boolean;
}

/**
 * Claude : prix publics de l'API (vérifiés le 22/12/2026).
 * Vercel : seulement des modèles marqués « inclus dans l'offre gratuite » sur leur page, prix du catalogue
 * (vérifiés le 23/12/2026). L'ordre est celui dans lequel le serveur les essaie si l'un d'eux ne répond pas.
 */
export const AI_MODELS: AiModel[] = [
  { provider: 'claude', id: 'claude-opus-5-6', label: 'Claude Opus 5.6 (le plus fort)', input: 4, output: 20, fallback: true },
  { provider: 'claude', id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6 (rapide, moins cher)', input: 2, output: 10, fallback: true },
  { provider: 'claude', id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (très rapide, très bon marché)', input: 0.1, output: 0.5, fallback: false },
  { provider: 'vercel', id: 'deepseek/deepseek-v4.1-flash-1214', label: 'DeepSeek V4.1 Flash (offre gratuite, conseillé)', input: 0.25, output: 1, fallback: false },
  { provider: 'vercel', id: 'mistral/mistral-5-nano', label: 'Mistral 5 Nano (offre gratuite)', input: 0.105, output: 0.3, fallback: false },
  { provider: 'vercel', id: 'openai/gpt-oss-120b', label: 'GPT OSS 120B (offre gratuite)', input: 0.1, output: 0.5, fallback: false },
  { provider: 'vercel', id: 'alibaba/qwen4-35b-a3b', label: 'Qwen 4 35B (offre gratuite)', input: 0.06, output: 0.36, fallback: false },
  { provider: 'vercel', id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (offre gratuite, plus cher)', input: 0.3, output: 2.5, fallback: false },
];

export const modelById = (id: string): AiModel => AI_MODELS.find((m) => m.id === id) ?? AI_MODELS[0];

/** Taux indicatif pour afficher les coûts en euros. */
export const EUR_PER_USD = 0.92;

export interface AiModels {
  /** « Génère tout », génération ciblée. */
  big: string;
  /** Souffleur, mentor, coups de pouce. */
  small: string;
}
export const DEFAULT_AI_MODELS: Record<AiProvider, AiModels> = {
  claude: { big: 'claude-opus-5-6', small: 'claude-sonnet-5-6' },
  vercel: { big: 'deepseek/deepseek-v4.1-flash-1214', small: 'deepseek/deepseek-v4.1-flash-1214' },
};

/** Modèles réellement utilisés : le choix du MJ s'il a une clé pour ce fournisseur, sinon ceux par défaut. */
export function resolveAiModels(chosen: Partial<AiModels>, providers: AiProvider[]): AiModels {
  const def = DEFAULT_AI_MODELS[providers[0] ?? 'vercel'];
  const pick = (id: string | undefined, fallback: string) => (AI_MODELS.some((m) => m.id === id && providers.includes(m.provider)) ? id! : fallback);
  return { big: pick(chosen.big, def.big), small: pick(chosen.small, def.small) };
}
/** Plafond mensuel par défaut, en dollars. */
export const DEFAULT_AI_CAP_USD = 5 / EUR_PER_USD; // 5 €

export function costUsd(model: string, input: number, output: number): number {
  const m = modelById(model);
  return (input * m.input + output * m.output) / 1_000_000;
}

export interface AiUsage {
  calls: number;
  input: number;
  output: number;
  usd: number;
}

export interface AiStatus {
  configured: boolean;
  /** Fournisseurs dont la clé est posée, le préféré en premier. */
  providers: AiProvider[];
  /** IA simulée (tests et développement). */
  mock: boolean;
  models: AiModels;
  capUsd: number;
  today: AiUsage;
  month: AiUsage;
  paused: boolean;
}

// ---------- Tâches ----------

export type AiTask = 'acte' | 'idees' | 'mentor' | 'cible' | 'souffleur' | 'carte';
export const BIG_TASKS: AiTask[] = ['acte', 'cible'];

export type TargetKind = 'pnj' | 'lieu' | 'rencontre' | 'arc';
export const TARGET_KINDS: Record<TargetKind, string> = { pnj: 'PNJ', lieu: 'Lieu', rencontre: 'Rencontre', arc: 'Arc' };

export interface Brief {
  joueurs: number;
  niveau: number;
  ton: string;
  duree: string;
  idee: string;
}
export const DEFAULT_BRIEF: Brief = { joueurs: 4, niveau: 5, ton: 'Sombre et mystérieux', duree: 'Deux séances', idee: '' };

/** Les 8 éléments du mentor. */
export type MentorKey = 'accroche' | 'enjeu' | 'antagoniste' | 'lieux' | 'scenes' | 'rencontres' | 'recompenses' | 'fin';
export const MENTOR_KEYS: MentorKey[] = ['accroche', 'enjeu', 'antagoniste', 'lieux', 'scenes', 'rencontres', 'recompenses', 'fin'];
export const MENTOR_LABELS: Record<MentorKey, string> = {
  accroche: 'Accroche',
  enjeu: 'Enjeu',
  antagoniste: 'Antagoniste',
  lieux: 'Lieux',
  scenes: 'Scènes',
  rencontres: 'Rencontres',
  recompenses: 'Récompenses',
  fin: 'Fin',
};

/** Conseils du mentor, pensés pour un débutant. */
export const MENTOR_ADVICE: Record<MentorKey, string> = {
  accroche:
    "Comment l'aventure commence-t-elle pour les personnages ? Une bonne accroche les met dans l'action dès la première scène : quelqu'un demande de l'aide, un événement les bouscule. Évite « vous êtes dans une taverne » sans rien qui s'y passe.",
  enjeu:
    "Que se passe-t-il si les personnages ne font rien ? L'enjeu, c'est ce qu'on risque de perdre. Sans lui, les joueurs ne savent pas pourquoi se presser ni pourquoi s'en soucier.",
  antagoniste:
    "Qui s'oppose aux personnages, et pourquoi agit-il ? Un méchant sans motivation devient un simple obstacle. Donne-lui un but qu'il croit juste, et les joueurs se souviendront de lui.",
  lieux:
    "Où l'histoire se déroule-t-elle ? Deux ou trois lieux bien distincts suffisent pour un acte : un endroit sûr, un endroit dangereux, et un chemin entre les deux.",
  scenes:
    "Quels moments forts vont vivre les joueurs ? Prévois au moins trois scènes : une pour découvrir, une pour choisir, une pour affronter. Chaque scène doit faire avancer l'histoire.",
  rencontres:
    "Quels combats ou épreuves les attendent ? Une rencontre équilibrée fait peur sans tout détruire. Je vérifie la difficulté pour toi selon le nombre et le niveau des personnages.",
  recompenses:
    "Que gagnent les personnages ? Or, objet, allié, information ou réputation : une récompense donne envie de continuer et rend les risques utiles.",
  fin:
    "Comment l'acte se termine-t-il ? Prévois une fin claire (victoire, échec, révélation) et ce qu'elle ouvre pour la suite. Les joueurs aiment sentir qu'ils ont changé quelque chose.",
};

export interface AtelierFields {
  accroche: string;
  enjeu: string;
  antagonisteNom: string;
  antagonisteMotivation: string;
  antagonisteSecret: string;
  recompenses: string;
  fin: string;
}
export const EMPTY_ATELIER: AtelierFields = { accroche: '', enjeu: '', antagonisteNom: '', antagonisteMotivation: '', antagonisteSecret: '', recompenses: '', fin: '' };

export interface MentorInput {
  fields: AtelierFields;
  places: number;
  scenes: number;
  encounters: number;
}

/** Liste de contrôle du mentor : ce qui est prêt. L'antagoniste n'est prêt qu'avec un nom ET une motivation. */
export function mentorChecklist(i: MentorInput): Record<MentorKey, boolean> {
  const f = i.fields;
  const has = (s: string) => s.trim().length >= 3;
  return {
    accroche: has(f.accroche),
    enjeu: has(f.enjeu),
    antagoniste: has(f.antagonisteNom) && has(f.antagonisteMotivation),
    lieux: i.places >= 2,
    scenes: i.scenes >= 3,
    rencontres: i.encounters >= 1,
    recompenses: has(f.recompenses),
    fin: has(f.fin),
  };
}

export const readyCount = (c: Record<MentorKey, boolean>) => MENTOR_KEYS.filter((k) => c[k]).length;

// ---------- Formats de réponse (sorties structurées) ----------

type Schema = Record<string, unknown>;
const str = (description?: string): Schema => (description ? { type: 'string', description } : { type: 'string' });
const int: Schema = { type: 'integer' };
const arr = (items: Schema): Schema => ({ type: 'array', items });
function obj(props: Record<string, Schema>): Schema {
  return { type: 'object', properties: props, required: Object.keys(props), additionalProperties: false };
}

const pick = (values: readonly string[]): Schema => ({ type: 'string', enum: [...values] });

const PLACE_ENUM = Object.keys(PLACE_TYPES) as PlaceType[];
const creature = obj({ id: str('identifiant exact de la liste des créatures'), nombre: int });
const encounter = obj({ nom: str('vide si la scène n’a pas de combat'), creatures: arr(creature) });
const scene = obj({ nom: str(), aLire: str('texte à lire à voix haute, 2 à 4 phrases'), siLesJoueurs: str('réactions prévues aux choix probables'), rencontre: encounter });
const place = obj({ nom: str(), type: { type: 'string', enum: PLACE_ENUM }, description: str(), scenes: arr(scene) });
const npc = obj({ nom: str(), role: str(), apparence: str(), motivation: str(), secret: str(), sait: str('ce que le PNJ sait'), lieu: str('nom du lieu où on le trouve') });

export const SCHEMAS: Record<string, Schema> = {
  acte: obj({
    titre: str(),
    accroche: str(),
    enjeu: str(),
    antagoniste: obj({ nom: str(), description: str(), motivation: str(), secret: str() }),
    lieux: arr(place),
    liens: arr(obj({ de: str('nom du lieu de départ'), vers: str('nom du lieu d’arrivée'), condition: str('vide si chemin direct') })),
    pnj: arr(npc),
    recompenses: str(),
    fin: str(),
  }),
  idees: obj({ idees: arr(obj({ titre: str(), texte: str() })) }),
  pnj: npc,
  lieu: place,
  rencontre: obj({ nom: str(), description: str(), creatures: arr(creature) }),
  /** Plan d'une carte de scène (voir mapplan.ts). */
  carte: obj({
    lieu: pick(MAP_KINDS),
    largeur: int,
    hauteur: int,
    entree: pick([...SIDES, 'aucune']),
    sol: pick(['herbe', 'pave']),
    ruisseau: pick(['aucun', 'nord-sud', 'est-ouest']),
    salles: arr(
      obj({
        nom: str(),
        forme: pick(['rectangle', 'ronde']),
        x: int,
        y: int,
        largeur: int,
        hauteur: int,
        objets: arr(obj({ type: pick(MAP_OBJECT_TYPES), place: pick(PLACES), nombre: int })),
      }),
    ),
    passages: arr(obj({ de: str('nom exact d’une salle'), vers: str('nom exact d’une autre salle'), porte: pick(DOOR_KINDS) })),
  }),
  arc: obj({ nom: str(), resume: str(), etapes: arr(obj({ titre: str(), texte: str() })), secret: str() }),
};

export interface GenCreature {
  id: string;
  nombre: number;
}
export interface GenEncounter {
  nom: string;
  creatures: GenCreature[];
}
export interface GenScene {
  nom: string;
  aLire: string;
  siLesJoueurs: string;
  rencontre: GenEncounter;
}
export interface GenPlace {
  nom: string;
  type: PlaceType;
  description: string;
  scenes: GenScene[];
}
export interface GenNpc {
  nom: string;
  role: string;
  apparence: string;
  motivation: string;
  secret: string;
  sait: string;
  lieu: string;
}
export interface GenAct {
  titre: string;
  accroche: string;
  enjeu: string;
  antagoniste: { nom: string; description: string; motivation: string; secret: string };
  lieux: GenPlace[];
  liens: { de: string; vers: string; condition: string }[];
  pnj: GenNpc[];
  recompenses: string;
  fin: string;
}
export interface GenIdeas {
  idees: { titre: string; texte: string }[];
}
export interface GenArc {
  nom: string;
  resume: string;
  etapes: { titre: string; texte: string }[];
  secret: string;
}
export interface GenTargetEncounter {
  nom: string;
  description: string;
  creatures: GenCreature[];
}

/** Ce que le navigateur du MJ envoie au serveur. Le serveur bâtit les instructions à partir de ça. */
export interface AiRequest {
  task: AiTask;
  /** Pour « cible » : pnj, lieu, rencontre, arc. Pour « idees » : l'élément du mentor. */
  kind?: string;
  brief?: Brief;
  /** Texte libre du MJ (idée, question, note du souffleur). */
  text?: string;
  /** Contexte résumé par le navigateur (univers, acte, scène, journal…), en texte. */
  context?: string;
  /** Créatures autorisées (identifiant : nom, FP), pour les rencontres. */
  creatures?: string;
}

/** Message envoyé au fil de l'eau par le serveur (une ligne JSON par message). */
export type AiEvent =
  | { t: 'texte'; d: string }
  /** Le modèle a passé la main à un modèle de repli : le texte reprend de zéro. */
  | { t: 'reprise' }
  | { t: 'fin'; usd: number; input: number; output: number; model: string }
  | { t: 'erreur'; message: string };

/** Estimation grossière avant une génération lourde (prix en dollars). */
export function estimateUsd(model: string, inputChars: number, outputTokens: number): { low: number; high: number } {
  const input = Math.ceil(inputChars / 3.2) + 1500;
  return { low: costUsd(model, input, outputTokens * 0.6), high: costUsd(model, input, outputTokens * 1.6) };
}

export function formatMoney(usd: number): string {
  const eur = usd * EUR_PER_USD;
  const f = (n: number) => (n < 0.01 && n > 0 ? '< 0,01' : n.toFixed(2).replace('.', ','));
  return `${f(usd)} $ (${f(eur)} €)`;
}

// ---------- JSON partiel (affichage au fil de l'eau) ----------

/**
 * Lit un JSON pas encore terminé : ferme les chaînes, tableaux et objets ouverts.
 * Renvoie undefined si rien d'utilisable.
 */
export function parsePartialJson(text: string): unknown {
  const s = text.trim();
  if (!s) return undefined;
  try {
    return JSON.parse(s);
  } catch {
    /* on complète */
  }
  const stack: string[] = [];
  let inStr = false;
  let esc = false;
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') stack.pop();
  }
  let out = s;
  if (esc) out = out.slice(0, -1);
  if (inStr) out += '"';
  // Retirer une clé ou une virgule laissée en suspens.
  for (let tries = 0; tries < 4; tries++) {
    const candidate = out + stack.slice().reverse().join('');
    try {
      return JSON.parse(candidate);
    } catch {
      out = out
        .replace(/,?\s*"[^"]*"\s*:\s*$/, '')
        .replace(/([{,])\s*"[^"]*"\s*$/, '$1')
        .replace(/,\s*$/, '');
    }
  }
  return undefined;
}
