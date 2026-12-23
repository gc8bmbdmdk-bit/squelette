/**
 * Fabrique la bibliothèque de sons.
 *   node scripts/build-sounds.mjs sons       → app/public/sons/*.mp3 et data/sounds/pack.json (sélection livrée avec le site)
 *   node scripts/build-sounds.mjs catalogue  → app/public/sons/catalogue.json (catalogue en ligne, tout en CC0)
 * Entrées : data/sounds/selection.tsv (id, nom, catégorie, type, source, nombre de répétitions) et data/sounds/sources.json (dépôts et versions figées).
 * Il faut ffmpeg et le réseau. Les originaux sont gardés dans le dossier SONS_CACHE (défaut : /tmp/squelette-sons).
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = process.env.SONS_CACHE ?? '/tmp/squelette-sons';
const OUT = path.join(ROOT, 'app/public/sons');
const SOURCES = JSON.parse(await readFile(path.join(ROOT, 'data/sounds/sources.json'), 'utf8'));
const BLANKET_AUTHORS = {
  birds: ['kvgarlic', 'https://freesound.org/s/156826/', 'CC0'],
  boat: ['Falcet', 'https://freesound.org/s/439365/', 'CC0'],
  fireplace: ['ezwa', 'https://soundbible.com/1543-Fireplace.html', 'Domaine public'],
  'summer-night': ['Lisa Redfern', 'https://soundbible.com/2083-Crickets-Chirping-At-Night.html', 'Domaine public'],
  stream: ['gluckose', 'https://freesound.org/s/333987/', 'CC0'],
  wind: ['felix.blume', 'https://freesound.org/s/217506/', 'CC0'],
};

const rawUrl = (key, file) => `https://raw.githubusercontent.com/${SOURCES[key][0]}/${SOURCES[key][1]}/${file.split('/').map(encodeURIComponent).join('/')}`;

async function download(url) {
  await mkdir(CACHE, { recursive: true });
  const dest = path.join(CACHE, createHash('sha1').update(url).digest('hex') + path.extname(new URL(url).pathname));
  if (existsSync(dest)) return dest;
  for (let i = 0; ; i++) {
    try {
      await run('curl', ['-sSfL', '--max-time', '180', '-o', `${dest}.tmp`, url]);
      break;
    } catch (e) {
      if (i >= 3) throw new Error(`Téléchargement impossible : ${url} (${e.message})`);
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  await rename(`${dest}.tmp`, dest);
  return dest;
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const readText = async (key, file) => readFile(await download(rawUrl(key, file)), 'utf8');
const unescapeHtml = (s) => s.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Dépôts miroirs d'OpenGameArt (entrées CC0) : liste des fichiers, titres et auteurs. */
async function loadOga() {
  const keys = Object.keys(SOURCES).filter((k) => k.startsWith('opengameart-'));
  const lists = await pool(keys, 8, async (key) => {
    const [manifest, readme] = await Promise.all([readText(key, 'MANIFEST.tsv'), readText(key, 'README.md')]);
    const pages = new Map();
    for (const m of readme.matchAll(/<b><a href="([^"]+)">(.*?)<\/a><\/b><br><sub>by (.*?) · <a href="([^"]+)">/g)) {
      pages.set(m[1], { title: unescapeHtml(m[2]), author: unescapeHtml(m[3]), url: m[4] });
    }
    return manifest
      .split('\n')
      .slice(1)
      .filter(Boolean)
      .map((l) => {
        const [file, bytes] = l.split('\t');
        return { key, file, bytes: Number(bytes), page: pages.get(file.split('/')[0]) ?? null };
      });
  });
  return lists.flat();
}

async function loadRez(pack) {
  const d = JSON.parse(await readText('rez', `packs/${pack}/index.json`));
  const packs = new Map(d.packs.map((p) => [p.id, p]));
  return d.sounds.map((s) => ({ ...s, key: 'rez', path: `packs/${pack}/${s.file}`, author: s.creator ?? packs.get(s.pack)?.creator ?? '?', url: s.sourceUrl ?? packs.get(s.pack)?.url ?? '', license: s.license ?? packs.get(s.pack)?.license }));
}

// ---------- Préparation d'un son ----------

const ff = (args) => run('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...args], { maxBuffer: 1 << 26 });

async function duration(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(stdout);
}

async function loudness(file) {
  const { stderr } = await ff(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const tail = stderr.slice(stderr.lastIndexOf('Summary:'));
  const num = (re) => Number(tail.match(re)?.[1] ?? NaN);
  return { lufs: num(/I:\s+(-?[\d.]+) LUFS/), peak: num(/Peak:\s+(-?[\d.]+) dBFS/) };
}

/** Longueurs visées (secondes) et niveau (LUFS) par type de son. */
const PROFILE = {
  ambiance: { max: 75, lufs: -24, rate: '96k' },
  musique: { max: 170, lufs: -19, rate: '128k' },
  ponctuel: { max: 14, lufs: -18, rate: '96k' },
};

async function prepare(entry, src) {
  const p = PROFILE[entry.kind];
  const tmp = path.join(CACHE, `prep-${entry.slug}`);
  const wav = `${tmp}-1.wav`;
  const wav2 = `${tmp}-2.wav`;
  const base = ['-ar', '44100', '-ac', '2', '-c:a', 'pcm_f32le'];
  // Silences de début et de fin retirés : un bruitage doit partir tout de suite.
  const trim = 'silenceremove=start_periods=1:start_threshold=-55dB,areverse,silenceremove=start_periods=1:start_threshold=-60dB,areverse';
  await ff([...(entry.times > 1 ? ['-stream_loop', String(entry.times - 1)] : []), '-i', src, '-vn', '-af', `aformat=sample_fmts=fltp:channel_layouts=stereo,highpass=f=25,${trim}`, ...base, wav]);
  const len = await duration(wav);
  if (entry.kind === 'ambiance') {
    // Boucle sans coupure : la fin se fond dans le début.
    const use = Math.min(len, p.max);
    const x = Math.min(3, use / 5);
    const at = use - 2 * x; // début du fondu, dans la partie gardée
    const graph =
      `[0:a]asplit[a][b];[a]atrim=${x}:${use},asetpts=PTS-STARTPTS,afade=t=out:st=${at}:d=${x}:curve=qsin[corps];` +
      `[b]atrim=0:${x},asetpts=PTS-STARTPTS,afade=t=in:d=${x}:curve=qsin,adelay=${Math.round(at * 1000)}:all=1[tete];` +
      '[corps][tete]amix=inputs=2:duration=first:normalize=0';
    await ff(['-i', wav, '-filter_complex', graph, ...base, wav2]);
  } else {
    const cut = Math.min(len, p.max);
    const fade = len > p.max ? (entry.kind === 'musique' ? 5 : 1.5) : Math.min(0.03, len / 4);
    await ff(['-i', wav, '-af', `atrim=0:${cut},afade=t=out:st=${Math.max(0, cut - fade)}:d=${fade}`, ...base, wav2]);
  }
  const m = await loudness(wav2);
  // Sons très courts : la mesure LUFS n'a pas de sens, on règle sur la crête.
  let gain = Number.isFinite(m.lufs) && m.lufs > -69 ? p.lufs - m.lufs : -2 - m.peak;
  gain = Math.min(gain, entry.kind === 'ponctuel' ? -1.5 - m.peak + 6 : -1.5 - m.peak + 3, 30);
  const out = path.join(OUT, `${entry.slug}.mp3`);
  await ff(['-i', wav2, '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.84:level=false:attack=2:release=60`, '-map_metadata', '-1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', p.rate, out]);
  await Promise.all([rm(wav, { force: true }), rm(wav2, { force: true })]);
  return { duration: Math.round((await duration(out)) * 10) / 10, bytes: (await stat(out)).size, original: Math.round(len), lufsIn: m.lufs, gain: Math.round(gain) };
}

async function writeCredits(list) {
  const cell = (t) => t.replace(/\|/g, '/').replace(/\s+/g, ' ');
  const rows = list.map((s) => `| ${cell(s.name)} | ${cell(s.credit.by)} | [${cell(s.credit.title)}](${s.credit.url}) | ${s.credit.license} |`);
  const head = '# Crédits des sons livrés avec Squelette\n\nFichier produit par `node scripts/build-sounds.mjs sons` : ne pas modifier à la main.\nChaque son a été raccourci, mis en boucle ou égalisé en volume. Merci à leurs auteurs.\n\n| Son dans l’appli | Auteur | Original | Licence |\n|---|---|---|---|\n';
  await writeFile(path.join(ROOT, 'docs/credits-sons.md'), `${head}${rows.join('\n')}\n`);
}

async function buildPack() {
  await mkdir(OUT, { recursive: true });
  const [field, game, oga] = await Promise.all([loadRez('field'), loadRez('game'), loadOga()]);
  const entries = (await readFile(path.join(ROOT, 'data/sounds/selection.tsv'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [id, name, cat, kind, source, times] = l.split('\t');
      return { id: id.startsWith('int:') ? id : `lib:${id}`, slug: id.replace(/^int:/, ''), name, cat, kind, source, times: Number(times ?? 1) };
    });
  const errors = [];
  // Sons déjà préparés à l'identique : on ne les refait pas.
  const report = path.join(CACHE, 'rapport.json');
  const done = new Map(existsSync(report) ? JSON.parse(await readFile(report, 'utf8')).map((s) => [s.id, s]) : []);
  const pack = await pool(entries, Math.max(2, cpus().length), async (e) => {
    try {
      const ref = e.source.slice(2);
      let url;
      let credit;
      if (e.source[0] === 'f' || e.source[0] === 'g') {
        const s = e.source[0] === 'f' ? field.find((x) => x.id.endsWith(`-${ref}`)) : game.find((x) => x.id === ref);
        if (!s) throw new Error('source introuvable');
        if (s.license && s.license !== 'CC0-1.0') throw new Error(`licence ${s.license}`);
        url = rawUrl('rez', s.path);
        credit = { by: s.author, url: s.url, title: s.original ?? s.title, license: 'CC0' };
      } else if (e.source[0] === 'b') {
        const [by, link, license] = BLANKET_AUTHORS[ref];
        url = rawUrl('blanket', `data/resources/sounds/${ref}.ogg`);
        credit = { by, url: link, title: ref, license };
      } else {
        const wanted = e.source[0] === 'm' ? 'opengameart-music' : 'opengameart-sound';
        const s = oga.find((x) => x.file === ref && x.key.startsWith(wanted));
        if (!s) throw new Error('source introuvable');
        if (!s.page) throw new Error('auteur introuvable');
        url = rawUrl(s.key, s.file);
        credit = { by: s.page.author, url: s.page.url, title: s.page.title, license: 'CC0' };
      }
      const before = done.get(e.id);
      const same = before?.source === `${e.kind} ${e.source} ${e.times}` && existsSync(path.join(OUT, `${e.slug}.mp3`));
      const info = same ? before.info : await prepare(e, await download(url));
      return { source: `${e.kind} ${e.source} ${e.times}`, id: e.id, file: `${e.slug}.mp3`, name: e.name, cat: e.cat, kind: e.kind, duration: info.duration, credit, info };
    } catch (err) {
      errors.push(`${e.id} : ${err.message.split('\n')[0]}`);
      return null;
    }
  });
  const ok = pack.filter(Boolean);
  await writeFile(report, JSON.stringify(ok, null, 1));
  const lines = ok.map(({ info, source, ...s }) => JSON.stringify(s)); // eslint-disable-line no-unused-vars
  await writeFile(path.join(ROOT, 'data/sounds/pack.json'), `[\n${lines.join(',\n')}\n]\n`);
  await writeCredits(ok);
  console.log(`${ok.length} sons, ${Math.round(ok.reduce((n, s) => n + s.info.bytes, 0) / 1e6)} Mo`);
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  }
}

const mode = process.argv[2];
if (mode === 'sons') await buildPack();
else if (mode === 'catalogue') await (await import('./build-sound-catalogue.mjs')).buildCatalogue({ loadRez, loadOga, SOURCES, OUT });
else console.log('Usage : node scripts/build-sounds.mjs sons|catalogue');
