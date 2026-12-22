import * as Y from 'yjs';
import { DOC_MJ, DOC_PUBLIC, normalizeHomebrew, type Homebrew } from '@squelette/shared';
import type { SyncClient } from '../net/sync';
import { addHomebrew, allSheets, pushChat, readCombat, rollsArray, type RollRecord } from '../state/game';
import { performRoll } from '../state/rolling';
import { activeSceneId, listScenes, listTokens, tokensMap, updateScene, updateToken } from '../state/model';

/**
 * Modules (plugins) : un manifeste JSON et un script, exécutés dans un cadre isolé
 * (iframe « sandbox » sans accès au site, aux clés ni au réseau). Ils ne parlent à l'appli que par messages,
 * et seulement pour les permissions que le MJ a acceptées. API détaillée : docs/modules.md.
 */

export type Permission = 'jetons' | 'fiches' | 'chat' | 'des' | 'scene' | 'bibliotheque' | 'mj';

export const PERMISSION_LABELS: Record<Permission, string> = {
  jetons: 'Lire et déplacer les jetons visibles',
  fiches: 'Lire le nom et les points de vie des personnages',
  chat: 'Écrire dans le fil de la table',
  des: 'Lancer des dés pour toute la table',
  scene: 'Changer la nuit et la météo de la scène',
  bibliotheque: 'Ajouter du contenu à la bibliothèque',
  mj: 'Voir les jetons cachés (données du MJ)',
};

export interface Manifest {
  id: string;
  nom: string;
  version: string;
  description: string;
  auteur?: string;
  permissions: Permission[];
  script: string;
  hauteur?: number;
}

export interface InstalledModule {
  manifest: Manifest;
  code: string;
  enabled: boolean;
  data: unknown;
  installedAt: number;
}

export const modulesMap = (mj: Y.Doc) => mj.getMap<InstalledModule>('modules');

const ALL_PERMS = Object.keys(PERMISSION_LABELS) as Permission[];

/** Vérifie un manifeste (les modules viennent de fichiers : on ne fait confiance à rien). */
export function checkManifest(raw: unknown): Manifest | string {
  if (!raw || typeof raw !== 'object') return 'Le manifeste n’est pas un objet JSON.';
  const m = raw as Record<string, unknown>;
  if (typeof m.id !== 'string' || !/^[a-z0-9-]{2,40}$/.test(m.id)) return 'Identifiant manquant ou invalide (lettres minuscules, chiffres, tirets).';
  if (typeof m.nom !== 'string' || !m.nom.trim()) return 'Nom manquant.';
  if (typeof m.script !== 'string') return 'Script manquant (champ « script »).';
  const perms = Array.isArray(m.permissions) ? m.permissions : [];
  const bad = perms.find((p) => !ALL_PERMS.includes(p as Permission));
  if (bad) return `Permission inconnue : ${String(bad)}.`;
  return {
    id: m.id,
    nom: m.nom.slice(0, 60),
    version: typeof m.version === 'string' ? m.version.slice(0, 20) : '1.0.0',
    description: typeof m.description === 'string' ? m.description.slice(0, 400) : '',
    auteur: typeof m.auteur === 'string' ? m.auteur.slice(0, 60) : undefined,
    permissions: perms as Permission[],
    script: m.script,
    hauteur: typeof m.hauteur === 'number' ? Math.max(80, Math.min(600, m.hauteur)) : 220,
  };
}

/** Modules d'exemple livrés avec l'appli (dossier /plugins). */
const manifests = import.meta.glob('../../../plugins/*/manifest.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const scripts = import.meta.glob('../../../plugins/*/*.js', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

export function bundledModules(): { manifest: Manifest; code: string }[] {
  const out: { manifest: Manifest; code: string }[] = [];
  for (const [path, raw] of Object.entries(manifests)) {
    const m = checkManifest(raw);
    if (typeof m === 'string') continue;
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const code = scripts[dir + m.script];
    if (code) out.push({ manifest: m, code });
  }
  return out.sort((a, b) => a.manifest.nom.localeCompare(b.manifest.nom));
}

export function installModule(mj: Y.Doc, manifest: Manifest, code: string) {
  const prev = modulesMap(mj).get(manifest.id);
  modulesMap(mj).set(manifest.id, { manifest, code, enabled: true, data: prev?.data ?? null, installedAt: Date.now() });
}

// ---------- Cadre isolé ----------

const BOOT = `(() => {
  let n = 0;
  const attente = new Map();
  const ecoutes = {};
  window.addEventListener('message', (e) => {
    if (e.source !== parent) return;
    const m = e.data || {};
    if (m.type === 'reponse' && attente.has(m.id)) {
      const p = attente.get(m.id);
      attente.delete(m.id);
      if (m.erreur) p.reject(new Error(m.erreur));
      else p.resolve(m.resultat);
    }
    if (m.type === 'evenement') (ecoutes[m.nom] || []).forEach((f) => { try { f(m.donnees); } catch (err) { console.error(err); } });
  });
  window.squelette = {
    appeler(methode, ...args) {
      const id = ++n;
      return new Promise((resolve, reject) => {
        attente.set(id, { resolve, reject });
        parent.postMessage({ type: 'appel', id, methode, args }, '*');
      });
    },
    sur(nom, f) { (ecoutes[nom] = ecoutes[nom] || []).push(f); },
  };
})();`;

const STYLE = `
:root { color-scheme: dark; }
body { margin: 0; padding: 10px 12px; font: 16px/1.35 "Crimson Pro", Georgia, serif; color: #e9eaec; background: #141417; }
button { font: inherit; color: #e9eaec; background: #1d1e22; border: 1px solid #6c6f76; padding: 3px 10px; cursor: pointer; }
button:hover { border-color: #d3d6db; }
button.principal { width: 100%; margin-top: 8px; background: linear-gradient(#8a0e29, #5e0819); border-color: #c8143a; }
.doux { color: #9a9ca3; font-style: italic; }
ul.liste { list-style: none; padding: 0; margin: 0; }
ul.liste li { display: flex; align-items: center; gap: 8px; padding: 3px 0; border-bottom: 1px solid #2a2b30; }
ul.liste .nom { flex: 1; }
ul.liste b { min-width: 2ch; text-align: center; }
p { margin: 4px 0; }
`;

/** Document du cadre : le script du module est mis tel quel, sans accès au réseau (CSP). */
export function moduleSrcDoc(code: string): string {
  const safe = code.replace(/<\/script/gi, '<\\/script');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"><style>${STYLE}</style></head><body><div id="app"></div><script>${BOOT}</script><script>${safe}</script></body></html>`;
}

/** Méthodes offertes aux modules (vérifiées contre les permissions accordées). */
export async function callModule(client: SyncClient, mod: InstalledModule, method: string, args: unknown[]): Promise<unknown> {
  const pub = client.doc(DOC_PUBLIC);
  const mj = client.doc(DOC_MJ);
  if (!pub || !mj) throw new Error('table indisponible');
  const perms = new Set(mod.manifest.permissions);
  const need = (p: Permission) => {
    if (!perms.has(p)) throw new Error(`permission « ${p} » non accordée`);
  };
  const sceneId = activeSceneId(pub);
  switch (method) {
    case 'scene.lire': {
      const s = listScenes(pub).find((x) => x.id === sceneId);
      return s ? { id: s.id, nom: s.name, lieu: s.place, nuit: s.darkness, meteo: s.weather } : null;
    }
    case 'scene.modifier': {
      need('scene');
      const p = (args[0] ?? {}) as { nuit?: unknown; meteo?: unknown };
      if (!sceneId) return false;
      const patch: Record<string, unknown> = {};
      if (typeof p.nuit === 'number') patch.darkness = Math.max(0, Math.min(1, p.nuit));
      if (typeof p.meteo === 'string' && ['aucune', 'pluie', 'brume', 'braises', 'neige'].includes(p.meteo)) patch.weather = p.meteo;
      updateScene(pub, sceneId, patch);
      return true;
    }
    case 'jetons.lister': {
      need('jetons');
      if (!sceneId) return [];
      return listTokens(pub, perms.has('mj') ? mj : undefined, sceneId).map((t) => ({ id: t.id, nom: t.name, camp: t.kind, x: t.x, y: t.y, cache: t.hidden, joueurs: t.owners }));
    }
    case 'jetons.modifier': {
      need('jetons');
      const [id, patch] = args as [string, Record<string, unknown>];
      if (typeof id !== 'string' || !patch) throw new Error('arguments invalides');
      if (!tokensMap(pub).has(id) && !perms.has('mj')) throw new Error('jeton introuvable');
      const ok: Record<string, unknown> = {};
      if (typeof patch.nom === 'string') ok.name = patch.nom.slice(0, 40);
      if (typeof patch.x === 'number' && typeof patch.y === 'number') Object.assign(ok, { x: patch.x, y: patch.y });
      updateToken(pub, perms.has('mj') ? mj : undefined, id, ok);
      return true;
    }
    case 'fiches.lister': {
      need('fiches');
      return allSheets(client)
        .filter((x) => x.sheet.kind === 'pj')
        .map((x) => ({ id: x.sheet.id, nom: x.sheet.name, pv: x.sheet.hp, pvMax: x.sheet.hpMax, niveau: x.sheet.level }));
    }
    case 'chat.envoyer': {
      need('chat');
      const [texte, opts] = args as [unknown, { narrateur?: boolean } | undefined];
      if (typeof texte !== 'string' || !texte.trim()) throw new Error('texte vide');
      pushChat(client, { text: `${texte.slice(0, 1000)}`, narrator: !!opts?.narrateur, system: !opts?.narrateur });
      return true;
    }
    case 'des.lancer': {
      need('des');
      const [formule, libelle] = args as [unknown, unknown];
      if (typeof formule !== 'string') throw new Error('formule manquante');
      const r = performRoll(client, { label: typeof libelle === 'string' ? libelle.slice(0, 80) : `${mod.manifest.nom}`, parts: [{ label: 'Jet', formula: formule }] }, 'public');
      return r ? r.parts.map((p) => p.result.total) : null;
    }
    case 'donnees.lire':
      return modulesMap(mj).get(mod.manifest.id)?.data ?? null;
    case 'donnees.ecrire': {
      const json = JSON.stringify(args[0] ?? null);
      if (json.length > 50_000) throw new Error('données trop grosses (50 Ko au plus)');
      const cur = modulesMap(mj).get(mod.manifest.id);
      if (cur) modulesMap(mj).set(mod.manifest.id, { ...cur, data: JSON.parse(json) });
      return true;
    }
    case 'bibliotheque.ajouter': {
      need('bibliotheque');
      const [genre, valeur] = args as [keyof Homebrew, unknown];
      const r = normalizeHomebrew(genre, valeur);
      if (!r.ok) throw new Error(r.error);
      addHomebrew(genre === 'monsters' ? mj : pub, genre, r.value);
      return true;
    }
    default:
      throw new Error(`méthode inconnue : ${method}`);
  }
}

/** Événements envoyés aux modules : jet, tour, déplacement, scène. */
export function watchModuleEvents(client: SyncClient, emit: (name: string, data: unknown) => void): () => void {
  const pub = client.doc(DOC_PUBLIC);
  if (!pub) return () => {};
  const offs: (() => void)[] = [];
  const rolls = rollsArray(pub);
  const onRoll = (e: Y.YArrayEvent<RollRecord>) => {
    for (const item of e.changes.added)
      for (const r of item.content.getContent() as RollRecord[]) emit('jet', { libelle: r.label, par: r.byName, totaux: r.parts.map((p) => p.result.total) });
  };
  rolls.observe(onRoll);
  offs.push(() => rolls.unobserve(onRoll));
  let lastCurrent = readCombat(pub).current;
  let lastScene = activeSceneId(pub);
  const onPub = () => {
    const c = readCombat(pub);
    if (c.active && c.current !== lastCurrent) emit('tour', { jeton: c.current, round: c.round });
    lastCurrent = c.current;
    const s = activeSceneId(pub);
    if (s !== lastScene) {
      lastScene = s;
      emit('scene', { id: s, nom: listScenes(pub).find((x) => x.id === s)?.name ?? '' });
    }
  };
  pub.on('update', onPub);
  offs.push(() => pub.off('update', onPub));
  const tokens = tokensMap(pub);
  const onTok = (events: Y.YEvent<Y.Map<unknown>>[]) => {
    for (const ev of events) {
      if (ev.target === tokens) continue;
      const m = ev.target as Y.Map<unknown>;
      if ((ev as Y.YMapEvent<unknown>).keysChanged.has('moveSeq')) {
        let id = '';
        tokens.forEach((v, k) => v === m && (id = k));
        emit('deplacement', { jeton: id, x: m.get('x'), y: m.get('y') });
      }
    }
  };
  tokens.observeDeep(onTok);
  offs.push(() => tokens.unobserveDeep(onTok));
  return () => offs.forEach((f) => f());
}
