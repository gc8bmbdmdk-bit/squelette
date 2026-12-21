import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { IndexeddbPersistence, clearDocument } from 'y-indexeddb';
import {
  BIN_SYNC,
  CLOSE_BAD_KEY,
  CLOSE_KICKED,
  CLOSE_ROLE_CHANGED,
  type ClientMessage,
  type EphemeralData,
  type Participant,
  type ServerMessage,
} from '@squelette/shared';
import { WS_URL } from '../config';
import { prefs } from '../state/prefs';

export type ConnState = 'connexion' | 'en-ligne' | 'hors-ligne';

export interface SyncSnapshot {
  conn: ConnState;
  me: Participant | null;
  participants: Participant[];
  sessionActive: boolean;
  readToken: string;
  tableName: string;
  docs: string[];
  /** Documents reçus en entier du serveur au moins une fois depuis l'ouverture. */
  synced: string[];
  /** Raison d'un arrêt définitif (clé refusée, exclusion). */
  fatal: 'cle-invalide' | 'exclu' | null;
}

type Listener = () => void;
type EphemeralListener = (from: string, data: EphemeralData) => void;

/**
 * Connexion d'un navigateur à une table.
 * Chaque document Yjs autorisé est synchronisé par le même WebSocket, et gardé en cache dans IndexedDB :
 * l'appli continue de fonctionner pendant une coupure, puis se resynchronise toute seule.
 */
export class SyncClient {
  readonly docs = new Map<string, Y.Doc>();
  private persist = new Map<string, IndexeddbPersistence>();
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private ephemeralListeners = new Set<EphemeralListener>();
  private retry = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private destroyed = false;
  snapshot: SyncSnapshot;

  constructor(readonly tableId: string, private key: string) {
    this.snapshot = {
      conn: 'connexion',
      me: null,
      participants: [],
      sessionActive: false,
      readToken: prefs.getReadToken(tableId) ?? '',
      tableName: '',
      docs: [],
      synced: [],
      fatal: null,
    };
    // Hors ligne dès le départ : on ouvre les documents déjà en cache.
    for (const name of prefs.knownDocs(tableId)) this.ensureDoc(name);
    this.connect();
    window.addEventListener('online', this.onOnline);
    (window as unknown as { __squelette?: unknown }).__squelette = this;
  }

  get keyValue() {
    return this.key;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  onEphemeral(fn: EphemeralListener): () => void {
    this.ephemeralListeners.add(fn);
    return () => this.ephemeralListeners.delete(fn);
  }
  private emit(patch: Partial<SyncSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const fn of this.listeners) fn();
  }

  doc(name: string): Y.Doc | undefined {
    return this.docs.get(name);
  }

  private ensureDoc(name: string): Y.Doc {
    let doc = this.docs.get(name);
    if (doc) return doc;
    doc = new Y.Doc();
    this.docs.set(name, doc);
    this.persist.set(name, new IndexeddbPersistence(`squelette:${this.tableId}:${name}`, doc));
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === this) return; // venu du serveur
      this.sendBinary(name, (enc) => syncProtocol.writeUpdate(enc, update));
    });
    return doc;
  }

  /** Oublie un document qui n'est plus autorisé (changement de rôle) : mémoire et cache local. */
  private async dropDoc(name: string) {
    const doc = this.docs.get(name);
    this.docs.delete(name);
    const p = this.persist.get(name);
    this.persist.delete(name);
    if (p) await p.destroy();
    doc?.destroy();
    await clearDocument(`squelette:${this.tableId}:${name}`);
  }

  private sendBinary(name: string, write: (enc: encoding.Encoder) => void) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return; // rattrapé à la reconnexion
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, BIN_SYNC);
    encoding.writeVarString(enc, name);
    write(enc);
    this.ws.send(encoding.toUint8Array(enc));
  }

  sendEphemeral(data: EphemeralData) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'ephemeral', data } satisfies ClientMessage));
  }

  private onOnline = () => {
    if (this.snapshot.conn === 'hors-ligne') {
      this.retry = 0;
      this.connect();
    }
  };

  private connect() {
    if (this.destroyed) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = new WebSocket(`${WS_URL}/api/tables/${this.tableId}/ws?k=${encodeURIComponent(this.key)}`);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    if (this.snapshot.conn !== 'connexion' && this.retry === 0) this.emit({ conn: 'connexion' });

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') this.onControl(JSON.parse(ev.data) as ServerMessage);
      else this.onBinary(new Uint8Array(ev.data as ArrayBuffer));
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.heartbeat) clearInterval(this.heartbeat);
      if (ev.code === CLOSE_BAD_KEY) return this.emit({ conn: 'hors-ligne', fatal: 'cle-invalide' });
      if (ev.code === CLOSE_KICKED) return this.emit({ conn: 'hors-ligne', fatal: 'exclu' });
      if (ev.code === CLOSE_ROLE_CHANGED) {
        this.retry = 0;
        return this.connect();
      }
      this.emit({ conn: 'hors-ligne' });
      const delay = Math.min(5000, 500 * 2 ** this.retry++);
      this.retryTimer = setTimeout(() => this.connect(), delay);
    };
    ws.onopen = () => {
      this.retry = 0;
      if (this.heartbeat) clearInterval(this.heartbeat);
      // Petit message régulier : détecte vite une connexion morte.
      this.heartbeat = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'ping' } satisfies ClientMessage));
      }, 25_000);
    };
  }

  private async setDocs(names: string[]) {
    for (const old of [...this.docs.keys()]) if (!names.includes(old)) await this.dropDoc(old);
    for (const name of names) {
      const doc = this.ensureDoc(name);
      this.sendBinary(name, (enc) => syncProtocol.writeSyncStep1(enc, doc));
    }
    prefs.setKnownDocs(this.tableId, names);
  }

  private onControl(msg: ServerMessage) {
    switch (msg.t) {
      case 'hello':
        prefs.setReadToken(this.tableId, msg.readToken);
        void this.setDocs(msg.docs);
        this.emit({
          conn: 'en-ligne',
          me: msg.me,
          participants: msg.participants,
          sessionActive: msg.sessionActive,
          readToken: msg.readToken,
          tableName: msg.tableName,
          docs: msg.docs,
        });
        break;
      case 'participants': {
        const me = msg.participants.find((p) => p.id === this.snapshot.me?.id) ?? this.snapshot.me;
        const newDocs = msg.docs.filter((d) => !this.docs.has(d));
        for (const d of newDocs) {
          const doc = this.ensureDoc(d);
          this.sendBinary(d, (enc) => syncProtocol.writeSyncStep1(enc, doc));
        }
        if (newDocs.length) prefs.setKnownDocs(this.tableId, msg.docs);
        this.emit({ participants: msg.participants, sessionActive: msg.sessionActive, me, docs: msg.docs });
        break;
      }
      case 'ephemeral':
        for (const fn of this.ephemeralListeners) fn(msg.from, msg.data);
        break;
      case 'error':
        console.warn('Serveur :', msg.message);
        break;
    }
  }

  private onBinary(data: Uint8Array) {
    const dec = decoding.createDecoder(data);
    if (decoding.readVarUint(dec) !== BIN_SYNC) return;
    const name = decoding.readVarString(dec);
    const doc = this.docs.get(name);
    if (!doc) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, BIN_SYNC);
    encoding.writeVarString(enc, name);
    const before = encoding.length(enc);
    const type = syncProtocol.readSyncMessage(dec, enc, doc, this);
    if (encoding.length(enc) > before && this.ws?.readyState === WebSocket.OPEN) this.ws.send(encoding.toUint8Array(enc));
    if (type === syncProtocol.messageYjsSyncStep2 && !this.snapshot.synced.includes(name)) this.emit({ synced: [...this.snapshot.synced, name] });
  }

  /** Coupe la connexion volontairement (tests de coupure réseau). */
  simulateOffline(ms: number) {
    this.destroyedSocket();
    this.emit({ conn: 'hors-ligne' });
    this.retryTimer = setTimeout(() => this.connect(), ms);
  }
  private destroyedSocket() {
    const ws = this.ws;
    this.ws = null;
    if (this.heartbeat) clearInterval(this.heartbeat);
    ws?.close();
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('online', this.onOnline);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.destroyedSocket();
    for (const p of this.persist.values()) void p.destroy();
    for (const d of this.docs.values()) d.destroy();
    this.docs.clear();
    this.persist.clear();
  }
}
