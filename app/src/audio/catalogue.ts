import { parseQuery, scoreText, type TrackKind } from '@squelette/shared';
import type { SoundCredit } from './pack';

/**
 * Catalogue en ligne : des milliers de sons CC0 hébergés dans leurs dépôts publics d'origine.
 * On écoute à distance ; importer copie le fichier dans la table (il ne dépend plus de personne ensuite).
 */
interface CatalogueFile {
  /** [dépôt, version figée] */
  repos: [string, string][];
  authors: string[];
  pages: string[];
  /** [titre, type, secondes (0 = inconnu), dépôt, fichier, auteur, page, mots-clés] */
  sounds: [string, number, number, number, string, number, number, string][];
}

export interface CatalogueSound {
  key: string;
  title: string;
  kind: TrackKind;
  seconds: number;
  /** Adresses possibles : version figée, puis version courante si la première a disparu. */
  urls: [string, string];
  ext: string;
  credit: SoundCredit;
}

const KINDS: TrackKind[] = ['musique', 'ambiance', 'ponctuel'];
const MIME: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav' };

let loading: Promise<CatalogueFile> | null = null;

export function loadCatalogue(): Promise<CatalogueFile> {
  loading ??= fetch(`${import.meta.env.BASE_URL}sons/catalogue.json`)
    .then((r) => {
      if (!r.ok) throw new Error('catalogue indisponible');
      return r.json() as Promise<CatalogueFile>;
    })
    .catch((e) => {
      loading = null; // nouvel essai possible
      throw e;
    });
  return loading;
}

export function searchCatalogue(data: CatalogueFile, query: string, kind: TrackKind | '', limit: number): { total: number; items: CatalogueSound[] } {
  const groups = parseQuery(query);
  if (!groups.length) return { total: 0, items: [] };
  const k = kind ? KINDS.indexOf(kind) : -1;
  const hits: { i: number; score: number }[] = [];
  data.sounds.forEach((s, i) => {
    if (k >= 0 && s[1] !== k) return;
    const score = scoreText(groups, s[0], s[7]);
    if (score) hits.push({ i, score });
  });
  // À score égal, les enregistrements documentés (avec mots-clés) d'abord, puis les titres courts.
  hits.sort((a, b) => b.score - a.score || Number(!!data.sounds[b.i][7]) - Number(!!data.sounds[a.i][7]) || data.sounds[a.i][0].length - data.sounds[b.i][0].length);
  return { total: hits.length, items: hits.slice(0, limit).map((h) => toSound(data, h.i)) };
}

function toSound(data: CatalogueFile, i: number): CatalogueSound {
  const [title, kind, seconds, repo, file, author, page] = data.sounds[i];
  const [name, version] = data.repos[repo];
  const path = file.split('/').map(encodeURIComponent).join('/');
  const url = (v: string) => `https://raw.githubusercontent.com/${name}/${v}/${path}`;
  return {
    key: `${repo}/${file}`,
    title,
    kind: KINDS[kind],
    seconds,
    urls: [url(version), url('HEAD')],
    ext: file.split('.').pop()!.toLowerCase(),
    credit: { by: data.authors[author], url: data.pages[page], title, license: 'CC0' },
  };
}

/** Télécharge un son du catalogue, prêt à être envoyé dans la table. */
export async function fetchCatalogueSound(s: CatalogueSound): Promise<File> {
  for (const url of s.urls) {
    const res = await fetch(url).catch(() => null);
    if (!res?.ok) continue;
    return new File([await res.arrayBuffer()], `${s.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60)}.${s.ext}`, { type: MIME[s.ext] });
  }
  throw new Error('son indisponible');
}
