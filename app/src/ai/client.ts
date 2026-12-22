import { useCallback, useEffect, useRef, useState } from 'react';
import type { AiEvent, AiModels, AiRequest, AiStatus } from '@squelette/shared';
import { SERVER_URL } from '../config';

/** Appels à l'IA : toujours via le serveur de la table, avec la clé du MJ (jamais de clé d'API ici). */

const base = (tableId: string) => `${SERVER_URL}/api/tables/${tableId}/ai`;

export async function fetchAiStatus(tableId: string, key: string): Promise<AiStatus | null> {
  try {
    const res = await fetch(`${base(tableId)}/status`, { headers: { 'X-Squelette-Key': key } });
    return res.ok ? ((await res.json()) as AiStatus) : null;
  } catch {
    return null;
  }
}

export async function saveAiSettings(tableId: string, key: string, s: { capUsd?: number; models?: Partial<AiModels> }): Promise<AiStatus | null> {
  const res = await fetch(`${base(tableId)}/settings`, { method: 'POST', headers: { 'X-Squelette-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(s) });
  return res.ok ? ((await res.json()) as AiStatus) : null;
}

const ERRORS: Record<string, string> = {
  'ia-non-configuree': "L'IA n'est pas encore activée sur ton serveur.",
  plafond: "L'IA est en pause : le plafond mensuel est atteint. Tu peux le relever dans Options, onglet IA.",
  'reserve-au-mj': "L'IA est réservée au MJ.",
  'trop-de-demandes': 'Déjà plusieurs demandes en cours : attends la fin de l’une d’elles.',
  'demande-invalide': 'Demande invalide.',
};

export interface AiDone {
  text: string;
  usd: number;
}

/** Lance une tâche et reçoit le texte au fil de l'eau. */
export async function runAiTask(tableId: string, key: string, req: AiRequest, onText: (full: string) => void, signal?: AbortSignal): Promise<AiDone> {
  let res: Response;
  try {
    res = await fetch(base(tableId), { method: 'POST', headers: { 'X-Squelette-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(req), signal });
  } catch {
    throw new Error('Pas de connexion avec le serveur.');
  }
  if (!res.ok || !res.body) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(ERRORS[data.error ?? ''] ?? "L'IA n'a pas pu répondre.");
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  let text = '';
  let usd = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const e = JSON.parse(line) as AiEvent;
      if (e.t === 'texte') {
        text += e.d;
        onText(text);
      } else if (e.t === 'reprise') {
        text = '';
        onText(text);
      } else if (e.t === 'fin') usd = e.usd;
      else if (e.t === 'erreur') throw new Error(e.message);
    }
  }
  return { text, usd };
}

/** État de l'IA pour le MJ (activée, consommation), relu à la demande. */
export function useAiStatus(tableId: string, key: string, enabled: boolean) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    setStatus(await fetchAiStatus(tableId, key));
  }, [tableId, key, enabled]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { status, refresh, setStatus };
}

export type AiRun<T> = {
  busy: boolean;
  text: string;
  error: string | null;
  run: (req: AiRequest) => Promise<string | null>;
  stop: () => void;
  reset: () => void;
  result: T | null;
};

/** Petit état « une tâche d'IA » pour un écran : texte au fil de l'eau, erreur, arrêt. */
export function useAiRun(tableId: string, key: string, onDone?: () => void): AiRun<string> {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => () => ctl.current?.abort(), []);
  const run = useCallback(
    async (req: AiRequest) => {
      ctl.current?.abort();
      const c = new AbortController();
      ctl.current = c;
      setBusy(true);
      setError(null);
      setText('');
      setResult(null);
      try {
        const done = await runAiTask(tableId, key, req, setText, c.signal);
        setResult(done.text);
        return done.text;
      } catch (err) {
        if (!c.signal.aborted) setError((err as Error).message);
        return null;
      } finally {
        if (ctl.current === c) setBusy(false);
        doneRef.current?.();
      }
    },
    [tableId, key],
  );
  return {
    busy,
    text,
    error,
    result,
    run,
    stop: () => {
      ctl.current?.abort();
      setBusy(false);
    },
    reset: () => {
      setText('');
      setError(null);
      setResult(null);
    },
  };
}
