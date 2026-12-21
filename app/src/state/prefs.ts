/** Ce que le navigateur garde : clés de table (MJ ou joueur), tables récentes, réglages d'affichage. */
const K = 'squelette:';

function read<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(K + k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(k: string, v: unknown) {
  localStorage.setItem(K + k, JSON.stringify(v));
}

export interface RecentTable { id: string; name: string; role: string; at: number }

export const prefs = {
  getKey: (tableId: string) => read<string | null>(`cle:${tableId}`, null),
  setKey: (tableId: string, key: string) => write(`cle:${tableId}`, key),
  forgetKey: (tableId: string) => localStorage.removeItem(`${K}cle:${tableId}`),

  recent: () => read<RecentTable[]>('recentes', []).sort((a, b) => b.at - a.at),
  touchRecent(t: Omit<RecentTable, 'at'>) {
    const list = read<RecentTable[]>('recentes', []).filter((r) => r.id !== t.id);
    list.push({ ...t, at: Date.now() });
    write('recentes', list.slice(-20));
  },
  removeRecent(id: string) {
    write('recentes', read<RecentTable[]>('recentes', []).filter((r) => r.id !== id));
  },

  backupConfirmed: (tableId: string) => read<boolean>(`sauvegarde:${tableId}`, false),
  setBackupConfirmed: (tableId: string) => write(`sauvegarde:${tableId}`, true),

  uiScale: () => read<number>('echelle', 0.85),
  setUiScale(v: number) {
    write('echelle', v);
    applyUiScale(v);
  },

  lastPseudo: () => read<string>('pseudo', ''),
  setLastPseudo: (p: string) => write('pseudo', p),
  lastColor: () => read<string>('couleur', '#d3d6db'),
  setLastColor: (c: string) => write('couleur', c),

  getReadToken: (tableId: string) => read<string | null>(`lecture:${tableId}`, null),
  setReadToken: (tableId: string, t: string) => write(`lecture:${tableId}`, t),

  knownDocs: (tableId: string) => read<string[]>(`docs:${tableId}`, []),
  setKnownDocs: (tableId: string, docs: string[]) => write(`docs:${tableId}`, docs),
};

export function applyUiScale(v: number) {
  const clamped = Math.min(1.25, Math.max(0.8, v));
  document.documentElement.style.setProperty('--ui', String(clamped));
}
