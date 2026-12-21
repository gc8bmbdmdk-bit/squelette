import type { AdminAction, CreateTableResponse, ImportRequest, JoinResponse } from '@squelette/shared';
import { SERVER_URL } from '../config';

export class ApiError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(SERVER_URL + path, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  } catch {
    throw new ApiError('hors-ligne', 0);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? 'erreur', res.status);
  return data;
}

export const api = {
  createTable: (name: string, pseudo: string, color: string) =>
    call<CreateTableResponse>('/api/tables', { method: 'POST', body: JSON.stringify({ name, pseudo, color }) }),
  importTable: (req: ImportRequest) => call<CreateTableResponse>('/api/tables/import', { method: 'POST', body: JSON.stringify(req) }),
  info: (tableId: string) => call<{ tableName: string; participants: { pseudo: string; role: string; unclaimed?: boolean }[] }>(`/api/tables/${tableId}/info`),
  join: (tableId: string, pseudo: string, color: string, key?: string | null) =>
    call<JoinResponse>(`/api/tables/${tableId}/join`, {
      method: 'POST',
      body: JSON.stringify({ pseudo, color }),
      headers: key ? { 'X-Squelette-Key': key } : {},
    }),
  admin: <T = { ok: true }>(tableId: string, key: string, action: AdminAction) =>
    call<T>(`/api/tables/${tableId}/admin`, { method: 'POST', body: JSON.stringify(action), headers: { 'X-Squelette-Key': key } }),
};

export function fileUrl(tableId: string, fileId: string, readToken: string): string {
  return `${SERVER_URL}/api/tables/${tableId}/files/${fileId}?t=${encodeURIComponent(readToken)}`;
}

/** Envoie un fichier au serveur, avec suivi de la progression. Renvoie l'identifiant du fichier. */
export function uploadFile(
  tableId: string,
  key: string,
  file: Blob,
  onProgress?: (fraction: number) => void,
  wantedId?: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const path = `/api/tables/${tableId}/files${wantedId ? '/' + wantedId : ''}`;
    xhr.open(wantedId ? 'PUT' : 'POST', SERVER_URL + path);
    xhr.setRequestHeader('X-Squelette-Key', key);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data: { id?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* ignore */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.id) resolve(data.id);
      else reject(new ApiError(data.error ?? 'envoi-echoue', xhr.status));
    };
    xhr.onerror = () => reject(new ApiError('hors-ligne', 0));
    xhr.send(file);
  });
}
