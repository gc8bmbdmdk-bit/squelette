import { isTableId, randomId, TABLE_ID_LENGTH } from '@squelette/shared';
export { TableRoom } from './room';

export interface Env {
  TABLES: DurableObjectNamespace;
  ALLOWED_ORIGINS: string;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') ?? '';
  const allowed = (env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim());
  const ok = allowed.includes('*') || allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin || '*' : 'null',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Squelette-Key',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function withCors(res: Response, cors: Record<string, string>): Response {
  if (res.status === 101) return res; // WebSocket
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      if (parts[0] !== 'api') {
        if (url.pathname === '/') return withCors(new Response('Squelette : serveur de tables en ligne.'), cors);
        return withCors(new Response('Introuvable', { status: 404 }), cors);
      }
      // POST /api/tables : créer une table ; POST /api/tables/import : créer une table à partir d'un export
      if (parts[1] === 'tables' && parts.length === 2 && request.method === 'POST') {
        return withCors(await forwardNew(env, request, 'create'), cors);
      }
      if (parts[1] === 'tables' && parts[2] === 'import' && parts.length === 3 && request.method === 'POST') {
        return withCors(await forwardNew(env, request, 'import'), cors);
      }
      if (parts[1] === 'tables' && parts[2] && isTableId(parts[2])) {
        const stub = env.TABLES.get(env.TABLES.idFromName(parts[2]));
        const inner = new URL(request.url);
        inner.pathname = '/' + parts.slice(3).join('/');
        inner.searchParams.set('table', parts[2]);
        const res = await stub.fetch(new Request(inner.toString(), request));
        return withCors(res, cors);
      }
      return withCors(Response.json({ error: 'introuvable' }, { status: 404 }), cors);
    } catch (err) {
      console.error(err);
      return withCors(Response.json({ error: 'erreur-serveur' }, { status: 500 }), cors);
    }
  },
};

async function forwardNew(env: Env, request: Request, kind: 'create' | 'import'): Promise<Response> {
  const tableId = randomId(TABLE_ID_LENGTH);
  const stub = env.TABLES.get(env.TABLES.idFromName(tableId));
  const body = await request.text();
  if (body.length > 20 * 1024 * 1024) return Response.json({ error: 'trop-gros' }, { status: 413 });
  return stub.fetch(`https://table/${kind}?table=${tableId}`, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
}
