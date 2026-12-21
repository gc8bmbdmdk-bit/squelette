import * as Y from 'yjs';
import { strToU8, strFromU8, unzip, zip } from 'fflate';
import type { ExportManifest } from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { api, fileUrl, uploadFile } from '../net/api';
import { referencedFiles } from './model';
import { prefs } from './prefs';

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function mjLink(tableId: string, key: string): string {
  return `${location.origin}${location.pathname}#/t/${tableId}?k=${key}`;
}
export function inviteLink(tableId: string): string {
  return `${location.origin}${location.pathname}#/t/${tableId}`;
}

/** Fabrique le fichier .squelette (archive ZIP : manifest.json + fichiers) de toute la campagne. */
export async function exportCampaign(client: SyncClient, onProgress?: (f: number) => void): Promise<Blob> {
  const snap = client.snapshot;
  const docs: Record<string, string> = {};
  for (const [name, doc] of client.docs) docs[name] = toB64(Y.encodeStateAsUpdate(doc));
  const ids = referencedFiles([...client.docs.values()]);
  const files: Record<string, Uint8Array> = {};
  const list: ExportManifest['files'] = [];
  let i = 0;
  for (const id of ids) {
    const res = await fetch(fileUrl(client.tableId, id, snap.readToken));
    if (res.ok) {
      files[`fichiers/${id}`] = new Uint8Array(await res.arrayBuffer());
      list.push({ id, type: res.headers.get('Content-Type') ?? '' });
    }
    onProgress?.(++i / Math.max(1, ids.length));
  }
  const manifest: ExportManifest = {
    format: 'squelette',
    version: 1,
    exportedAt: new Date().toISOString(),
    tableName: snap.tableName,
    mjLink: mjLink(client.tableId, client.keyValue),
    participants: snap.participants.map(({ online: _o, ...p }) => p),
    docs,
    files: list,
  };
  const data = await new Promise<Uint8Array>((resolve, reject) =>
    zip({ 'manifest.json': strToU8(JSON.stringify(manifest)), ...files }, { level: 0 }, (err, out) => (err ? reject(err) : resolve(out))),
  );
  return new Blob([data as BlobPart], { type: 'application/zip' });
}

/** Crée une nouvelle table à partir d'un fichier .squelette. Renvoie l'identifiant de la table. */
export async function importCampaign(file: File, onProgress?: (f: number) => void): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => unzip(buf, (err, out) => (err ? reject(err) : resolve(out))));
  if (!entries['manifest.json']) throw new Error('fichier-invalide');
  const manifest = JSON.parse(strFromU8(entries['manifest.json'])) as ExportManifest;
  if (manifest.format !== 'squelette') throw new Error('fichier-invalide');
  const mj = manifest.participants.find((p) => p.role === 'mj');
  const res = await api.importTable({
    tableName: manifest.tableName,
    participants: manifest.participants,
    docs: manifest.docs,
    mjParticipantId: mj?.id ?? '',
  });
  prefs.setKey(res.tableId, res.key);
  let i = 0;
  for (const f of manifest.files) {
    const bytes = entries[`fichiers/${f.id}`];
    if (bytes) await uploadFile(res.tableId, res.key, new Blob([bytes as BlobPart], { type: f.type }), undefined, f.id);
    onProgress?.(++i / Math.max(1, manifest.files.length));
  }
  prefs.touchRecent({ id: res.tableId, name: manifest.tableName, role: 'mj' });
  return res.tableId;
}
