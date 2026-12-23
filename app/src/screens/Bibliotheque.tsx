import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { DOC_MJ, DOC_PUBLIC, parseQuery, randomId, scoreText, type Ambiance, type SoundRef, type TrackKind } from '@squelette/shared';
import { audio } from '../audio/engine';
import { fetchCatalogueSound, loadCatalogue, searchCatalogue, type CatalogueSound } from '../audio/catalogue';
import { packSound, SOUND_CATS, type SoundCredit } from '../audio/pack';
import { ambiancesMap, newTrack, setBoardSlot, soundsMap, type LibrarySound } from '../state/ambiance';
import { Icon } from '../ui/icons';
import type { Ctx } from './Plateau';

type Source = 'livree' | 'enligne' | 'mes';
const KIND_NAMES: Record<TrackKind, string> = { musique: 'Musiques', ambiance: 'Ambiances', ponctuel: 'Bruitages' };
const PAGE = 40;

const seconds = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.max(1, Math.round(s))} s`);
const keyOf = (r: SoundRef) => r.fileId ?? r.soundId;

function Listen({ id, name, onPlay }: { id: string; name: string; onPlay: () => void }) {
  const current = useSyncExternalStore(
    (fn) => audio.subscribe(fn),
    () => audio.previewing,
  );
  const on = current === id;
  return (
    <button className="btn btn-petit" aria-pressed={on} aria-label={`${on ? 'Arrêter' : 'Écouter'} ${name}`} title={on ? 'Arrêter' : 'Écouter (toi seul)'} onClick={onPlay}>
      <span style={{ width: 14, height: 14, display: 'block' }}>{on ? Icon.fermer() : Icon.son()}</span>
    </button>
  );
}

function Credit({ credit }: { credit: SoundCredit | null }) {
  if (!credit) return null;
  return (
    <a className="son-auteur" href={credit.url} target="_blank" rel="noreferrer" title={`${credit.title} (${credit.license})`}>
      {credit.by}
    </a>
  );
}

/** Bibliothèque de sons : sélection livrée, catalogue en ligne, sons du MJ. */
export function SoundLibrary({ ctx, sounds, ambiances, board, onImport }: { ctx: Ctx; sounds: LibrarySound[]; ambiances: Ambiance[]; board: (SoundRef | null)[]; onImport: () => void }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const [source, setSource] = useState<Source>('livree');
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('');
  const [kind, setKind] = useState<TrackKind | ''>('');
  const [limit, setLimit] = useState(PAGE);
  const [catalogue, setCatalogue] = useState<Awaited<ReturnType<typeof loadCatalogue>> | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => setLimit(PAGE), [query, cat, kind, source]);
  useEffect(() => () => audio.stopPreview(), []);
  useEffect(() => {
    if (source !== 'enligne' || catalogue || failed) return;
    let alive = true;
    loadCatalogue().then(
      (c) => alive && setCatalogue(c),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [source, catalogue, failed]);

  const mine = useMemo(() => sounds.filter((s) => s.fileId), [sounds]);
  const local = useMemo(() => {
    const groups = parseQuery(query);
    const base = source === 'mes' ? mine : sounds.filter((s) => !s.fileId && (!cat || s.cat === cat));
    if (!groups.length) return base;
    return base
      .map((s) => ({ s, score: scoreText(groups, s.name, `${s.cat ? SOUND_CATS[s.cat] : ''} ${s.credit?.title ?? ''}`) }))
      .filter((x) => x.score)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.s);
  }, [sounds, mine, source, cat, query]);
  const online = useMemo(() => (catalogue && source === 'enligne' ? searchCatalogue(catalogue, query, kind, limit) : null), [catalogue, source, query, kind, limit]);

  /** « touche:3 » ou « ambiance:<id> ». */
  function use(s: SoundRef & { kind: TrackKind }, where: string) {
    const [what, id] = where.split(':');
    const ref: SoundRef = { soundId: s.soundId, fileId: s.fileId, name: s.name };
    if (what === 'touche') {
      setBoardSlot(pub, Number(id), ref);
      ctx.toast(`${s.name} : touche ${Number(id) + 1}`);
    } else if (what === 'ambiance') {
      const a = ambiancesMap(mj).get(id);
      if (!a) return;
      ambiancesMap(mj).set(id, { ...a, tracks: [...a.tracks, newTrack(ref, s.kind)] });
      ctx.toast(`${s.name} ajouté à « ${a.name} »`);
    }
  }

  async function importOnline(s: CatalogueSound) {
    setBusy(s.key);
    try {
      const fileId = await ctx.upload(await fetchCatalogueSound(s), `Son : ${s.title}`, 'son');
      if (!fileId) return;
      const id = `son:${randomId(8)}`;
      soundsMap(mj).set(id, { id, name: s.title.slice(0, 60), fileId, kind: s.kind, credit: s.credit });
      ctx.toast(`Ajouté à « Mes sons » : ${s.title}`);
    } catch {
      ctx.toast('Ce son est introuvable pour le moment. Essaie-en un autre.');
    } finally {
      setBusy(null);
    }
  }

  const taken = useMemo(() => new Set(mine.map((s) => s.credit && `${s.credit.url}|${s.credit.title}`)), [mine]);
  const shown = local.slice(0, limit);
  const total = source === 'enligne' ? (online?.total ?? 0) : local.length;

  return (
    <section data-testid="bibliotheque-sons">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <div className="titre petit-titre">Bibliothèque de sons</div>
        <button className="btn btn-petit" onClick={onImport}>Importer un son</button>
      </div>
      <div className="onglets sons-onglets" role="tablist" aria-label="Bibliothèques de sons">
        {([['livree', 'Sélection'], ['enligne', 'Catalogue en ligne'], ['mes', `Mes sons (${mine.length})`]] as [Source, string][]).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={source === id} onClick={() => setSource(id)}>{label}</button>
        ))}
      </div>
      <div className="sons-recherche">
        <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher : épée, taverne, orage…" aria-label="Chercher un son" />
        {source === 'livree' && (
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Catégorie de sons">
            <option value="">Tout</option>
            {Object.entries(SOUND_CATS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        )}
        {source === 'enligne' && (
          <select value={kind} onChange={(e) => setKind(e.target.value as TrackKind | '')} aria-label="Type de sons">
            <option value="">Tout</option>
            {Object.entries(KIND_NAMES).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        )}
      </div>

      {source === 'enligne' && (
        <p className="doux" style={{ fontSize: 14 }}>
          {failed ? (
            <>Le catalogue ne répond pas. <button className="btn btn-petit" onClick={() => setFailed(false)}>Réessayer</button></>
          ) : !catalogue ? (
            'Ouverture du catalogue…'
          ) : !query.trim() ? (
            `${catalogue.sounds.length.toLocaleString('fr-FR')} sons libres de droits. Tape un mot en français ; les titres sont en anglais.`
          ) : (
            `${total.toLocaleString('fr-FR')} résultat${total > 1 ? 's' : ''}. « Ajouter » copie le son dans ta table.`
          )}
        </p>
      )}
      {source === 'mes' && !mine.length && <p className="doux italique" style={{ fontSize: 15 }}>Rien ici pour l’instant. Importe un fichier (MP3, OGG ou WAV, 20 Mo au plus) ou ajoute un son du catalogue en ligne.</p>}
      {source !== 'enligne' && !!query.trim() && !local.length && (
        <p className="doux" style={{ fontSize: 15 }}>
          Aucun son ici. {source === 'livree' && <button className="btn btn-petit" onClick={() => setSource('enligne')}>Chercher dans le catalogue en ligne</button>}
        </p>
      )}

      <ul className="liste-sons" data-testid="liste-sons">
        {source !== 'enligne' &&
          shown.map((s) => (
            <li key={keyOf(s)} className="son-ligne">
              <Listen id={keyOf(s)} name={s.name} onPlay={() => audio.preview(s)} />
              <span className="son-nom">
                {s.name}
                <Credit credit={s.credit} />
              </span>
              {!s.fileId && <span className="doux son-duree">{seconds(packSound(s.soundId)?.duration ?? 0)}</span>}
              <select className="son-utiliser" value="" onChange={(e) => use(s, e.target.value)} aria-label={`Utiliser ${s.name}`}>
                <option value="">Utiliser…</option>
                <optgroup label="Bruitage, touche">
                  {board.map((b, i) => (
                    <option key={i} value={`touche:${i}`}>{`${i + 1} · ${b ? b.name : 'libre'}`}</option>
                  ))}
                </optgroup>
                <optgroup label="Ajouter à l’ambiance">
                  {ambiances.map((a) => (
                    <option key={a.id} value={`ambiance:${a.id}`}>{a.name}</option>
                  ))}
                </optgroup>
              </select>
              {s.fileId && (
                <button className="btn btn-petit" aria-label={`Supprimer ${s.name}`} onClick={() => soundsMap(mj).delete(s.soundId)}>
                  <span style={{ width: 14, height: 14, display: 'block' }}>{Icon.corbeille()}</span>
                </button>
              )}
            </li>
          ))}
        {source === 'enligne' &&
          online?.items.map((s) => {
            const have = taken.has(`${s.credit.url}|${s.credit.title}`);
            return (
              <li key={s.key} className="son-ligne">
                <Listen id={s.key} name={s.title} onPlay={() => audio.previewUrls(s.key, s.urls, () => ctx.toast('Ce son est introuvable pour le moment.'))} />
                <span className="son-nom">
                  {s.title}
                  <Credit credit={s.credit} />
                </span>
                {s.seconds > 0 && <span className="doux son-duree">{seconds(s.seconds)}</span>}
                <button className="btn btn-petit" disabled={have || busy !== null} onClick={() => void importOnline(s)} aria-label={`Ajouter ${s.title}`}>
                  {have ? 'Ajouté' : busy === s.key ? 'Copie…' : 'Ajouter'}
                </button>
              </li>
            );
          })}
      </ul>
      {total > limit && (
        <button className="btn btn-petit" style={{ marginTop: 8 }} onClick={() => setLimit(limit + PAGE)}>
          Voir plus ({(total - limit).toLocaleString('fr-FR')})
        </button>
      )}
    </section>
  );
}
