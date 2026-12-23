/**
 * Catalogue en ligne : liste compacte de milliers de sons CC0, écoutés et importés depuis leur dépôt d'origine.
 * Lancé par `node scripts/build-sounds.mjs catalogue`. Format lu par app/src/audio/catalogue.ts.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

const MAX = { mp3: 15e6, ogg: 15e6, wav: 6e6 };
const RANK = { mp3: 0, ogg: 1, wav: 2 };
/** Insultes et contenus déplacés : pas dans l'appli. */
const BLOCKED = /shit|fuck|swear|vulgar|fart|bitch|porn|sex|nigg|gastric|belch/i;
const AMBIENT_CATS = new Set(['ambience', 'weather', 'water', 'nature', 'fire']);
const TYPES = { musique: 0, ambiance: 1, ponctuel: 2 };

const clean = (s) => {
  let t = s;
  try {
    t = decodeURIComponent(s);
  } catch {
    /* nom gardé tel quel */
  }
  return t.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
};

export async function buildCatalogue({ loadRez, loadOga, SOURCES, OUT }) {
  const [field, game, oga] = await Promise.all([loadRez('field'), loadRez('game'), loadOga()]);
  const repos = Object.keys(SOURCES);
  const authors = [];
  const pages = [];
  const index = (list, v) => {
    const i = list.indexOf(v);
    return i >= 0 ? i : list.push(v) - 1;
  };
  const rows = [];
  const add = (o) => {
    if (BLOCKED.test(`${o.title} ${o.file}`)) return;
    rows.push([o.title.slice(0, 80), TYPES[o.kind], o.seconds ?? 0, repos.indexOf(o.key), o.file, index(authors, o.author), index(pages, o.url), o.tags ?? '']);
  };

  for (const s of [...field, ...game]) {
    if (s.license && s.license !== 'CC0-1.0') continue;
    const seconds = Math.max(1, Math.round(s.durationMs / 1000));
    const words = new Set(s.title.toLowerCase().split(/\W+/));
    const tags = [...new Set([s.category, ...s.tags])].filter((t) => !words.has(t)).slice(0, 8).join(' ');
    add({ title: s.title, kind: seconds >= 12 && AMBIENT_CATS.has(s.category) ? 'ambiance' : 'ponctuel', seconds, key: s.key, file: s.path, author: s.author, url: s.url, tags });
  }

  // OpenGameArt : un même son existe souvent en plusieurs formats, on garde le plus léger à jouer.
  const best = new Map();
  for (const f of oga) {
    const ext = path.extname(f.file).slice(1).toLowerCase();
    if (!f.page || !(ext in RANK) || f.bytes > MAX[ext] || f.bytes < 3000 || f.file.includes('__MACOSX')) continue;
    const slug = f.file.split('/')[0];
    const stem = path.basename(f.file, path.extname(f.file));
    const id = `${slug}|${clean(stem).toLowerCase().replace(/ \d$/, '')}`;
    const old = best.get(id);
    if (!old || RANK[ext] < RANK[old.ext]) best.set(id, { ...f, ext, stem, slug });
  }
  const known = new Set(game.map((s) => s.url));
  const perPage = new Map();
  for (const f of best.values()) perPage.set(f.page.url, (perPage.get(f.page.url) ?? 0) + 1);
  for (const f of best.values()) {
    if (known.has(f.page.url)) continue; // déjà présent avec de meilleurs mots-clés
    const music = f.key.startsWith('opengameart-music');
    const title = perPage.get(f.page.url) > 1 ? `${f.page.title} : ${clean(f.stem)}` : f.page.title;
    const ambient = /ambien|atmos|\bloops?\b|background|environment/i.test(f.page.title) && f.bytes > 150e3;
    add({ title, kind: music ? 'musique' : ambient ? 'ambiance' : 'ponctuel', key: f.key, file: f.file, author: f.page.author, url: f.page.url });
  }
  rows.sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
  const data = { repos: repos.map((r) => SOURCES[r]), authors, pages, sounds: rows };
  const json = JSON.stringify(data);
  await writeFile(path.join(OUT, 'catalogue.json'), json);
  const n = (k) => rows.filter((r) => r[1] === k).length;
  console.log(`${rows.length} sons au catalogue (${n(0)} musiques, ${n(1)} ambiances, ${n(2)} bruitages), ${Math.round(json.length / 1e3)} Ko`);
}
