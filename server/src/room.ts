import { DurableObject } from 'cloudflare:workers';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import {
  allowedDocs,
  applyRoleChange,
  BIN_SYNC,
  canWrite,
  CLOSE_BAD_KEY,
  CLOSE_KICKED,
  CLOSE_ROLE_CHANGED,
  IMAGE_TYPES,
  isFileId,
  KEY_LENGTH,
  MAX_IMAGE_BYTES,
  MAX_PARTICIPANTS,
  MAX_SOUND_BYTES,
  randomId,
  SOUND_TYPES,
  type AdminAction,
  type ClientMessage,
  type ImportRequest,
  type Participant,
  type ServerMessage,
} from '@squelette/shared';
import { sniffType } from './sniff';
import { AiError, aiProviders, cleanRequest, runAi, type AiEnv } from './ai';
import { DEFAULT_AI_CAP_USD, AI_MODELS, resolveAiModels, type AiEvent, type AiModels, type AiStatus, type AiUsage } from '@squelette/shared';

/** Participant tel que stocké côté serveur (avec l'empreinte de sa clé). */
interface StoredParticipant extends Participant {
  keyHash: string | null;
}

interface Attachment {
  pid: string;
}

const CHUNK = 1024 * 1024; // 1 Mo par ligne SQLite (limite : 2 Mo)
const COMPACT_AFTER = 80; // lignes de mises à jour avant compaction
const FLUSH_MS = 800;
const MAX_TABLE_BYTES = 800 * 1024 * 1024;
const UPLOADS_PER_10_MIN = 80;

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const json = (data: unknown, status = 200) => Response.json(data, { status });

function publicParticipant(p: StoredParticipant, online: boolean): Participant {
  const { keyHash: _k, ...rest } = p;
  return { ...rest, online };
}

/**
 * Une table de jeu. Garde l'état (documents Yjs, participants, fichiers) dans son stockage SQLite,
 * et relaie la synchro entre les navigateurs connectés. Utilise l'hibernation des WebSockets :
 * l'objet peut être déchargé de la mémoire entre deux messages, et tout est relu depuis le stockage.
 */
export class TableRoom extends DurableObject {
  private sql: SqlStorage;
  private docs = new Map<string, Y.Doc>();
  private pending = new Map<string, Uint8Array[]>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ysnap (doc TEXT, part INTEGER, data BLOB, PRIMARY KEY (doc, part))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS yupd (doc TEXT, seq INTEGER, data BLOB, PRIMARY KEY (doc, seq))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, type TEXT, size INTEGER, created INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS chunks (id TEXT, n INTEGER, data BLOB, PRIMARY KEY (id, n))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ai_usage (day TEXT PRIMARY KEY, calls INTEGER, input INTEGER, output INTEGER, usd REAL)`);
  }

  // ---------- Métadonnées ----------

  private getMeta<T>(k: string, fallback: T): T {
    const row = this.sql.exec<{ v: string }>(`SELECT v FROM meta WHERE k = ?`, k).toArray()[0];
    return row ? (JSON.parse(row.v) as T) : fallback;
  }
  private setMeta(k: string, v: unknown) {
    this.sql.exec(`INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)`, k, JSON.stringify(v));
  }
  private get initialized() {
    return this.getMeta<boolean>('initialized', false);
  }
  private participants(): StoredParticipant[] {
    return this.getMeta<StoredParticipant[]>('participants', []);
  }
  private sessionActive(): boolean {
    return this.getMeta<boolean>('sessionActive', false);
  }

  private async findByKey(key: string | null): Promise<StoredParticipant | null> {
    if (!key || key.length < 16) return null;
    const h = await sha256(key);
    return this.participants().find((p) => p.keyHash === h) ?? null;
  }

  private onlineIds(): Set<string> {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a) ids.add(a.pid);
    }
    return ids;
  }

  private publicList(): Participant[] {
    const online = this.onlineIds();
    return this.participants().map((p) => publicParticipant(p, online.has(p.id)));
  }

  // ---------- Documents Yjs ----------

  private getDoc(name: string): Y.Doc {
    let doc = this.docs.get(name);
    if (doc) return doc;
    doc = new Y.Doc({ gc: true });
    const snap = this.sql.exec<{ data: ArrayBuffer }>(`SELECT data FROM ysnap WHERE doc = ? ORDER BY part`, name).toArray();
    if (snap.length) {
      const total = snap.reduce((n, r) => n + r.data.byteLength, 0);
      const buf = new Uint8Array(total);
      let off = 0;
      for (const r of snap) {
        buf.set(new Uint8Array(r.data), off);
        off += r.data.byteLength;
      }
      Y.applyUpdate(doc, buf);
    }
    for (const r of this.sql.exec<{ data: ArrayBuffer }>(`SELECT data FROM yupd WHERE doc = ? ORDER BY seq`, name)) {
      Y.applyUpdate(doc, new Uint8Array(r.data));
    }
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.queuePersist(name, update);
      this.broadcastUpdate(name, update, origin as WebSocket | null);
    });
    this.docs.set(name, doc);
    return doc;
  }

  private queuePersist(name: string, update: Uint8Array) {
    const list = this.pending.get(name) ?? [];
    list.push(update);
    this.pending.set(name, list);
    if (!this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), FLUSH_MS);
  }

  private flush() {
    this.flushTimer = null;
    for (const [name, updates] of this.pending) {
      if (!updates.length) continue;
      const merged = updates.length === 1 ? updates[0] : Y.mergeUpdates(updates);
      const row = this.sql.exec<{ n: number; m: number | null }>(`SELECT COUNT(*) AS n, MAX(seq) AS m FROM yupd WHERE doc = ?`, name).toArray()[0];
      if (row.n >= COMPACT_AFTER || merged.byteLength > CHUNK) {
        this.compact(name);
      } else {
        this.sql.exec(`INSERT INTO yupd (doc, seq, data) VALUES (?, ?, ?)`, name, (row.m ?? 0) + 1, merged);
      }
    }
    this.pending.clear();
  }

  /** Remplace toutes les mises à jour d'un document par un seul instantané. */
  private compact(name: string) {
    const doc = this.getDoc(name);
    const state = Y.encodeStateAsUpdate(doc);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec(`DELETE FROM ysnap WHERE doc = ?`, name);
      this.sql.exec(`DELETE FROM yupd WHERE doc = ?`, name);
      for (let i = 0, part = 0; i < state.byteLength; i += CHUNK, part++) {
        this.sql.exec(`INSERT INTO ysnap (doc, part, data) VALUES (?, ?, ?)`, name, part, state.slice(i, i + CHUNK));
      }
    });
  }

  private socketsFor(doc: string): WebSocket[] {
    const all = this.participants();
    return this.ctx.getWebSockets().filter((ws) => {
      const a = ws.deserializeAttachment() as Attachment | null;
      const me = a && all.find((p) => p.id === a.pid);
      return !!me && allowedDocs(me, all).includes(doc);
    });
  }

  private broadcastUpdate(name: string, update: Uint8Array, origin: WebSocket | null) {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, BIN_SYNC);
    encoding.writeVarString(enc, name);
    syncProtocol.writeUpdate(enc, update);
    const msg = encoding.toUint8Array(enc);
    for (const ws of this.socketsFor(name)) {
      if (ws !== origin) this.safeSend(ws, msg);
    }
  }

  private safeSend(ws: WebSocket, msg: string | Uint8Array) {
    try {
      ws.send(msg);
    } catch {
      /* socket déjà fermé */
    }
  }

  private sendJson(ws: WebSocket, msg: ServerMessage) {
    this.safeSend(ws, JSON.stringify(msg));
  }

  // ---------- HTTP ----------

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.split('/').filter(Boolean);
    const key = url.searchParams.get('k') ?? request.headers.get('X-Squelette-Key');
    const tableId = url.searchParams.get('table') ?? '';

    if (path[0] === 'create' && request.method === 'POST') return this.handleCreate(request, tableId);
    if (path[0] === 'import' && request.method === 'POST') return this.handleImport(request, tableId);
    if (!this.initialized) return json({ error: 'table-inconnue' }, 404);

    if (path[0] === 'ws') return this.handleWs(request, key);
    if (path[0] === 'join' && request.method === 'POST') return this.handleJoin(request, key);
    if (path[0] === 'me' && request.method === 'GET') {
      const me = await this.findByKey(key);
      if (!me) return json({ error: 'cle-invalide' }, 403);
      return json({ me: publicParticipant(me, true), tableName: this.getMeta('name', 'Table') });
    }
    if (path[0] === 'info' && request.method === 'GET') {
      return json({ tableName: this.getMeta('name', 'Table'), participants: this.publicList().map((p) => ({ pseudo: p.pseudo, role: p.role, unclaimed: p.unclaimed })) });
    }
    if (path[0] === 'admin' && request.method === 'POST') return this.handleAdmin(request, key);
    if (path[0] === 'ai') {
      const me = await this.findByKey(key);
      // L'IA est réservée au MJ : un joueur ou un spectateur est refusé, quoi qu'il envoie.
      if (!me || me.role !== 'mj') return json({ error: 'reserve-au-mj' }, 403);
      if (!path[1] && request.method === 'POST') return this.handleAi(request);
      if (path[1] === 'status' && request.method === 'GET') return json(this.aiStatus());
      if (path[1] === 'settings' && request.method === 'POST') return this.handleAiSettings(request);
    }
    if (path[0] === 'files') {
      if (request.method === 'POST' && !path[1]) return this.handleUpload(request, key, null);
      if (request.method === 'PUT' && path[1]) return this.handleUpload(request, key, path[1]);
      if (request.method === 'GET' && path[1]) return this.handleFile(path[1], url.searchParams.get('t'));
      if (request.method === 'GET' && !path[1]) return this.handleFileList(key);
    }
    return json({ error: 'introuvable' }, 404);
  }

  // ---------- IA (étape 7) ----------

  private get aiEnv(): AiEnv {
    return this.env as unknown as AiEnv;
  }

  private aiModels(): AiModels {
    return resolveAiModels(this.getMeta<Partial<AiModels>>('aiModels', {}), aiProviders(this.aiEnv));
  }

  private usageSince(from: string, to: string): AiUsage {
    const r = this.sql
      .exec<{ calls: number; input: number; output: number; usd: number }>(
        `SELECT COALESCE(SUM(calls),0) AS calls, COALESCE(SUM(input),0) AS input, COALESCE(SUM(output),0) AS output, COALESCE(SUM(usd),0) AS usd FROM ai_usage WHERE day >= ? AND day <= ?`,
        from,
        to,
      )
      .toArray()[0];
    return { calls: r.calls, input: r.input, output: r.output, usd: r.usd };
  }

  private aiStatus(): AiStatus {
    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);
    const capUsd = this.getMeta<number>('aiCapUsd', DEFAULT_AI_CAP_USD);
    const m = this.usageSince(`${month}-01`, `${month}-31`);
    const providers = aiProviders(this.aiEnv);
    return {
      configured: providers.length > 0,
      providers,
      mock: this.aiEnv.AI_MOCK === '1',
      models: this.aiModels(),
      capUsd,
      today: this.usageSince(today, today),
      month: m,
      paused: m.usd >= capUsd,
    };
  }

  private recordAi(usd: number, input: number, output: number) {
    const day = new Date().toISOString().slice(0, 10);
    this.sql.exec(
      `INSERT INTO ai_usage (day, calls, input, output, usd) VALUES (?, 1, ?, ?, ?)
       ON CONFLICT(day) DO UPDATE SET calls = calls + 1, input = input + excluded.input, output = output + excluded.output, usd = usd + excluded.usd`,
      day,
      Math.round(input),
      Math.round(output),
      usd,
    );
  }

  private async handleAiSettings(request: Request): Promise<Response> {
    const body = (await request.json().catch(() => ({}))) as { capUsd?: number; models?: Partial<AiModels> };
    if (typeof body.capUsd === 'number' && Number.isFinite(body.capUsd)) this.setMeta('aiCapUsd', Math.min(1000, Math.max(0, body.capUsd)));
    if (body.models) {
      const ok = (id: unknown) => typeof id === 'string' && AI_MODELS.some((m) => m.id === id);
      const cur = this.aiModels();
      this.setMeta('aiModels', { big: ok(body.models.big) ? body.models.big : cur.big, small: ok(body.models.small) ? body.models.small : cur.small });
    }
    return json(this.aiStatus());
  }

  private async handleAi(request: Request): Promise<Response> {
    const status = this.aiStatus();
    if (!status.configured) return json({ error: 'ia-non-configuree' }, 503);
    if (status.paused) return json({ error: 'plafond' }, 402);
    const req = cleanRequest(await request.json().catch(() => null));
    if (!req) return json({ error: 'demande-invalide' }, 400);
    if (this.aiRunning >= 3) return json({ error: 'trop-de-demandes' }, 429);

    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const enc = new TextEncoder();
    const send = (e: AiEvent) => writer.write(enc.encode(JSON.stringify(e) + '\n')).catch(() => {});
    const abort = new AbortController();
    this.aiRunning++;
    const task = (async () => {
      try {
        const res = await runAi(this.aiEnv, this.aiModels(), req, (d) => void send({ t: 'texte', d }), () => void send({ t: 'reprise' }), abort.signal);
        this.recordAi(res.usd, res.input, res.output);
        await send({ t: 'fin', usd: res.usd, input: res.input, output: res.output, model: res.model });
      } catch (err) {
        const partial = (err as { result?: { usd: number; input: number; output: number } }).result;
        if (partial) this.recordAi(partial.usd, partial.input, partial.output);
        if (!(err instanceof AiError)) console.error(err);
        await send({ t: 'erreur', message: err instanceof AiError ? err.message : "L'IA n'a pas pu répondre. Réessaie." });
      } finally {
        this.aiRunning--;
        await writer.close().catch(() => {});
      }
    })();
    this.ctx.waitUntil(task);
    return new Response(readable, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  private aiRunning = 0;

  private async handleCreate(request: Request, tableId: string): Promise<Response> {
    if (this.initialized) return json({ error: 'existe-deja' }, 409);
    const body = (await request.json().catch(() => ({}))) as { name?: string; pseudo?: string; color?: string };
    const key = randomId(KEY_LENGTH);
    const mj: StoredParticipant = {
      id: randomId(10),
      pseudo: clean(body.pseudo, 24) || 'MJ',
      color: body.color || '#c8143a',
      role: 'mj',
      keyHash: await sha256(key),
    };
    this.setMeta('name', clean(body.name, 60) || 'Nouvelle table');
    this.setMeta('participants', [mj]);
    this.setMeta('sessionActive', false);
    this.setMeta('readToken', randomId(24));
    this.setMeta('created', Date.now());
    this.setMeta('initialized', true);
    return json({ tableId, key, participantId: mj.id });
  }

  private async handleImport(request: Request, tableId: string): Promise<Response> {
    if (this.initialized) return json({ error: 'existe-deja' }, 409);
    const body = (await request.json().catch(() => null)) as ImportRequest | null;
    if (!body || !Array.isArray(body.participants) || typeof body.docs !== 'object') return json({ error: 'fichier-invalide' }, 400);
    const key = randomId(KEY_LENGTH);
    const keyHash = await sha256(key);
    const list: StoredParticipant[] = body.participants.slice(0, MAX_PARTICIPANTS).map((p) => ({
      id: String(p.id).slice(0, 20),
      pseudo: clean(p.pseudo, 24) || 'Joueur',
      color: typeof p.color === 'string' ? p.color.slice(0, 9) : '#d3d6db',
      role: p.id === body.mjParticipantId ? 'mj' : p.role === 'mj' ? 'joueur' : p.role === 'spectateur' ? 'spectateur' : 'joueur',
      keyHash: p.id === body.mjParticipantId ? keyHash : null,
      unclaimed: p.id === body.mjParticipantId ? undefined : true,
    }));
    if (!list.some((p) => p.role === 'mj')) {
      list.unshift({ id: randomId(10), pseudo: 'MJ', color: '#c8143a', role: 'mj', keyHash });
    }
    const allowed = new Set(allowedDocs(list.find((p) => p.role === 'mj')!, list));
    for (const [name, b64] of Object.entries(body.docs)) {
      if (!allowed.has(name) || typeof b64 !== 'string') continue;
      const doc = this.getDoc(name);
      Y.applyUpdate(doc, base64ToBytes(b64));
    }
    this.flush();
    for (const name of this.docs.keys()) this.compact(name);
    this.setMeta('name', clean(body.tableName, 60) || 'Table importée');
    this.setMeta('participants', list);
    this.setMeta('sessionActive', false);
    this.setMeta('readToken', randomId(24));
    this.setMeta('created', Date.now());
    this.setMeta('initialized', true);
    const mj = list.find((p) => p.role === 'mj')!;
    return json({ tableId, key, participantId: mj.id });
  }

  private async handleJoin(request: Request, key: string | null): Promise<Response> {
    const body = (await request.json().catch(() => ({}))) as { pseudo?: string; color?: string };
    const existing = await this.findByKey(key);
    if (existing) return json({ key, participantId: existing.id });
    const pseudo = clean(body.pseudo, 24);
    if (!pseudo) return json({ error: 'pseudo-vide' }, 400);
    const list = this.participants();
    const same = list.find((p) => p.pseudo.toLocaleLowerCase('fr') === pseudo.toLocaleLowerCase('fr'));
    const newKey = randomId(KEY_LENGTH);
    if (same) {
      if (!same.unclaimed) return json({ error: 'pseudo-pris' }, 409);
      same.unclaimed = undefined;
      same.keyHash = await sha256(newKey);
      if (body.color) same.color = body.color.slice(0, 9);
      this.setMeta('participants', list);
      this.broadcastParticipants();
      return json({ key: newKey, participantId: same.id });
    }
    if (list.length >= MAX_PARTICIPANTS) return json({ error: 'table-pleine' }, 403);
    const p: StoredParticipant = {
      id: randomId(10),
      pseudo,
      color: (body.color || '#d3d6db').slice(0, 9),
      role: 'joueur',
      keyHash: await sha256(newKey),
    };
    list.push(p);
    this.setMeta('participants', list);
    this.broadcastParticipants();
    return json({ key: newKey, participantId: p.id });
  }

  private async handleAdmin(request: Request, key: string | null): Promise<Response> {
    const me = await this.findByKey(key);
    if (!me || me.role !== 'mj') return json({ error: 'reserve-au-mj' }, 403);
    const body = (await request.json().catch(() => null)) as AdminAction | null;
    if (!body) return json({ error: 'requete-invalide' }, 400);
    let list = this.participants();

    switch (body.action) {
      case 'session': {
        this.setMeta('sessionActive', !!body.active);
        this.broadcastParticipants();
        return json({ ok: true });
      }
      case 'rename': {
        this.setMeta('name', clean(body.name, 60) || 'Table');
        return json({ ok: true });
      }
      case 'role': {
        const res = applyRoleChange(list, this.sessionActive(), body.participantId, body.role);
        if (!res.ok) return json({ error: res.error }, res.error === 'session' ? 423 : 400);
        const changed = new Set(res.participants.filter((p, i) => p.role !== list[i].role).map((p) => p.id));
        list = res.participants as StoredParticipant[];
        this.setMeta('participants', list);
        // Les personnes dont le rôle change sont déconnectées : elles se reconnectent avec leurs nouveaux droits.
        for (const ws of this.ctx.getWebSockets()) {
          const a = ws.deserializeAttachment() as Attachment | null;
          if (a && changed.has(a.pid)) ws.close(CLOSE_ROLE_CHANGED, 'role');
        }
        this.broadcastParticipants();
        return json({ ok: true });
      }
      case 'kick': {
        if (body.participantId === me.id) return json({ error: 'soi-meme' }, 400);
        list = list.filter((p) => p.id !== body.participantId);
        this.setMeta('participants', list);
        for (const ws of this.ctx.getWebSockets()) {
          const a = ws.deserializeAttachment() as Attachment | null;
          if (a && a.pid === body.participantId) ws.close(CLOSE_KICKED, 'exclu');
        }
        this.broadcastParticipants();
        return json({ ok: true });
      }
      case 'seatLink': {
        const target = list.find((p) => p.id === body.participantId);
        if (!target || target.role === 'mj') return json({ error: 'inconnu' }, 400);
        const newKey = randomId(KEY_LENGTH);
        target.keyHash = await sha256(newKey);
        target.unclaimed = undefined;
        this.setMeta('participants', list);
        for (const ws of this.ctx.getWebSockets()) {
          const a = ws.deserializeAttachment() as Attachment | null;
          if (a && a.pid === target.id) ws.close(CLOSE_BAD_KEY, 'siege-reattribue');
        }
        return json({ key: newKey });
      }
    }
    return json({ error: 'action-inconnue' }, 400);
  }

  // ---------- Fichiers ----------

  private async handleUpload(request: Request, key: string | null, wantedId: string | null): Promise<Response> {
    const me = await this.findByKey(key);
    if (!me || me.role === 'spectateur') return json({ error: 'interdit' }, 403);
    if (wantedId && (me.role !== 'mj' || !isFileId(wantedId))) return json({ error: 'interdit' }, 403);
    // Limite de débit
    const now = Date.now();
    const recent = this.getMeta<number[]>('uploads', []).filter((t) => now - t < 10 * 60_000);
    if (recent.length >= UPLOADS_PER_10_MIN) return json({ error: 'trop-d-envois' }, 429);
    const len = Number(request.headers.get('Content-Length') ?? '0');
    if (len > MAX_IMAGE_BYTES) return json({ error: 'fichier-trop-gros' }, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    const type = sniffType(bytes);
    if (!type || (!IMAGE_TYPES.includes(type) && !SOUND_TYPES.includes(type))) return json({ error: 'type-non-gere' }, 415);
    const max = IMAGE_TYPES.includes(type) ? MAX_IMAGE_BYTES : MAX_SOUND_BYTES;
    if (bytes.byteLength > max) return json({ error: 'fichier-trop-gros' }, 413);
    const used = this.sql.exec<{ s: number | null }>(`SELECT SUM(size) AS s FROM files`).toArray()[0].s ?? 0;
    if (used + bytes.byteLength > MAX_TABLE_BYTES) return json({ error: 'stockage-plein' }, 507);
    const id = wantedId ?? randomId(20);
    if (this.sql.exec(`SELECT id FROM files WHERE id = ?`, id).toArray().length) return json({ id, type });
    this.ctx.storage.transactionSync(() => {
      for (let i = 0, n = 0; i < bytes.byteLength; i += CHUNK, n++) {
        this.sql.exec(`INSERT INTO chunks (id, n, data) VALUES (?, ?, ?)`, id, n, bytes.slice(i, i + CHUNK));
      }
      this.sql.exec(`INSERT INTO files (id, type, size, created) VALUES (?, ?, ?, ?)`, id, type, bytes.byteLength, now);
    });
    recent.push(now);
    this.setMeta('uploads', recent);
    return json({ id, type });
  }

  private handleFile(id: string, token: string | null): Response {
    if (!token || token !== this.getMeta('readToken', '')) return json({ error: 'interdit' }, 403);
    const file = this.sql.exec<{ type: string; size: number }>(`SELECT type, size FROM files WHERE id = ?`, id).toArray()[0];
    if (!file) return json({ error: 'introuvable' }, 404);
    const sql = this.sql;
    let n = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        const row = sql.exec<{ data: ArrayBuffer }>(`SELECT data FROM chunks WHERE id = ? AND n = ?`, id, n++).toArray()[0];
        if (!row) controller.close();
        else controller.enqueue(new Uint8Array(row.data));
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': file.type,
        'Content-Length': String(file.size),
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    });
  }

  private async handleFileList(key: string | null): Promise<Response> {
    const me = await this.findByKey(key);
    if (!me || me.role !== 'mj') return json({ error: 'reserve-au-mj' }, 403);
    const files = this.sql.exec<{ id: string; type: string; size: number }>(`SELECT id, type, size FROM files`).toArray();
    return json({ files });
  }

  // ---------- WebSocket ----------

  private async handleWs(request: Request, key: string | null): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket-attendu' }, 426);
    const me = await this.findByKey(key);
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    if (!me) {
      server.close(CLOSE_BAD_KEY, 'cle-invalide');
      return new Response(null, { status: 101, webSocket: client });
    }
    server.serializeAttachment({ pid: me.id } satisfies Attachment);
    const all = this.participants();
    const docs = allowedDocs(me, all);
    this.sendJson(server, {
      t: 'hello',
      me: publicParticipant(me, true),
      participants: this.publicList(),
      docs,
      sessionActive: this.sessionActive(),
      readToken: this.getMeta('readToken', ''),
      tableName: this.getMeta('name', 'Table'),
    });
    // Le serveur envoie son « étape 1 » pour chaque document : le navigateur répond avec ce qui manque
    // au serveur (modifications faites hors ligne).
    for (const name of docs) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, BIN_SYNC);
      encoding.writeVarString(enc, name);
      syncProtocol.writeSyncStep1(enc, this.getDoc(name));
      server.send(encoding.toUint8Array(enc));
    }
    this.broadcastParticipants(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  private broadcastParticipants(except?: WebSocket) {
    const all = this.participants();
    const list = this.publicList();
    const sessionActive = this.sessionActive();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const a = ws.deserializeAttachment() as Attachment | null;
      const me = a && all.find((p) => p.id === a.pid);
      if (!me) continue;
      this.sendJson(ws, { t: 'participants', participants: list, sessionActive, docs: allowedDocs(me, all) });
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    const all = this.participants();
    const me = a && all.find((p) => p.id === a.pid);
    if (!me) {
      ws.close(CLOSE_BAD_KEY, 'cle-invalide');
      return;
    }
    if (typeof message === 'string') {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(message) as ClientMessage;
      } catch {
        return;
      }
      if (msg.t === 'ephemeral' && me.role !== 'spectateur') {
        const out = JSON.stringify({ t: 'ephemeral', from: me.id, data: msg.data } satisfies ServerMessage);
        if (out.length > 8192) return;
        for (const other of this.ctx.getWebSockets()) if (other !== ws) this.safeSend(other, out);
      }
      return;
    }
    const decoder = decoding.createDecoder(new Uint8Array(message));
    const kind = decoding.readVarUint(decoder);
    if (kind !== BIN_SYNC) return;
    const name = decoding.readVarString(decoder);
    if (!allowedDocs(me, all).includes(name)) return;
    // Lecture seule : on n'accepte que les demandes d'état (étape 1) de qui ne peut pas écrire.
    const syncType = decoding.peekVarUint(decoder);
    if (syncType !== syncProtocol.messageYjsSyncStep1 && !canWrite(me, name)) return;
    const doc = this.getDoc(name);
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, BIN_SYNC);
    encoding.writeVarString(enc, name);
    const before = encoding.length(enc);
    syncProtocol.readSyncMessage(decoder, enc, doc, ws);
    if (encoding.length(enc) > before) ws.send(encoding.toUint8Array(enc));
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'fin');
    } catch {
      /* déjà fermé */
    }
    this.flush();
    this.broadcastParticipants(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.flush();
    this.broadcastParticipants(ws);
  }
}

function clean(s: unknown, max: number): string {
  return typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : '';
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
