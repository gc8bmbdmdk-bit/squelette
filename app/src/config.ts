/**
 * Adresse du serveur de tables (Cloudflare Worker).
 * - en développement : le Worker local lancé par `npm run dev` ;
 * - en ligne : fixée au moment du build par la variable VITE_SERVER_URL (voir .github/workflows/deploy.yml).
 */
export const SERVER_URL: string = (import.meta.env.VITE_SERVER_URL as string | undefined) || 'http://localhost:8787';

export const WS_URL = SERVER_URL.replace(/^http/, 'ws');

/** Site en ligne mais serveur pas encore relié (Cloudflare pas encore configuré). */
export const SERVER_MISSING = SERVER_URL.includes('localhost') && !['localhost', '127.0.0.1'].includes(location.hostname);
