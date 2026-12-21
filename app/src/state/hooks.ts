import { useEffect, useReducer, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';
import type { SyncClient, SyncSnapshot } from '../net/sync';

export function useSnapshot(client: SyncClient): SyncSnapshot {
  return useSyncExternalStore(
    (fn) => client.subscribe(fn),
    () => client.snapshot,
  );
}

/** Re-rend le composant à chaque modification d'un des documents (regroupé par image). */
export function useDocs(docs: (Y.Doc | undefined)[]): number {
  const [v, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        bump();
      });
    };
    const list = docs.filter(Boolean) as Y.Doc[];
    list.forEach((d) => d.on('update', on));
    bump();
    return () => {
      list.forEach((d) => d.off('update', on));
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, docs);
  return v;
}

/** Re-rend à chaque modification de n'importe quel document reçu (public, mj, joueurs). */
export function useAllDocs(client: SyncClient, names: string[]): number {
  const [v, bump] = useReducer((x: number) => x + 1, 0);
  const key = names.join('|');
  useEffect(() => {
    let raf = 0;
    const on = () => {
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0;
        bump();
      });
    };
    const list = names.map((n) => client.doc(n)).filter(Boolean) as Y.Doc[];
    list.forEach((d) => d.on('update', on));
    bump();
    return () => {
      list.forEach((d) => d.off('update', on));
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, key]);
  return v;
}
