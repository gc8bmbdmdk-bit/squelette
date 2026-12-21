import { useMemo, useState } from 'react';
import { DOC_MJ, DOC_PUBLIC, characterFromMonster, normalizeHomebrew, randomId, type Homebrew, type Point, type SizeCategory, type SrdMonster } from '@squelette/shared';
import { addHomebrew, readHomebrew, removeHomebrew, writeSheet } from '../state/game';
import { addToken, newToken } from '../state/model';
import { T, meters } from '../state/srd';
import type { Ctx } from './Plateau';

const SIZE: Record<string, SizeCategory> = { Tiny: 'TP', Small: 'P', Medium: 'M', Large: 'G', Huge: 'TG', Gargantuan: 'Gig' };
const CATEGORIES: Record<string, string> = { Armor: 'Armure', Weapons: 'Arme', 'Wondrous Items': 'Objet merveilleux', Potions: 'Potion', Rings: 'Anneau', Staffs: 'Bâton', Wands: 'Baguette' };

/** Crée un jeton de créature avec sa fiche (document MJ) et son état public. */
export function spawnMonster(ctx: Ctx, m: SrdMonster, at: Point, sceneId: string, hidden: boolean): string | null {
  const pub = ctx.client.doc(DOC_PUBLIC);
  const mj = ctx.client.doc(DOC_MJ);
  if (!pub || !mj) return null;
  const sheetId = randomId(12);
  const sheet = characterFromMonster(sheetId, m);
  writeSheet(ctx.client, DOC_MJ, sheet);
  const size = SIZE[m.size] ?? 'M';
  const tokenData = newToken(sceneId, { name: m.name, kind: 'ennemi', size, x: at.x, y: at.y, forms: [{ id: 'normale', name: 'Normale', fileId: null }] });
  Object.assign(tokenData, { sheetId, sheetDoc: DOC_MJ, sight: false });
  return addToken(hidden ? mj : pub, tokenData);
}

type Tab = 'creatures' | 'objets' | 'sorts' | 'maison';

export function Library({ ctx, onPlace, ver }: { ctx: Ctx; onPlace: (m: SrdMonster, hidden: boolean) => void; ver: number }) {
  const [tab, setTab] = useState<Tab>('creatures');
  const srd = ctx.srd;
  if (!srd) return <p className="doux italique">Chargement de la bibliothèque…</p>;
  return (
    <div className="bibliotheque" data-testid="bibliotheque">
      <div className="onglets" role="tablist">
        {(
          [
            ['creatures', 'Créatures'],
            ['objets', 'Objets'],
            ['sorts', 'Sorts'],
            ['maison', 'Mes ajouts'],
          ] as [Tab, string][]
        ).map(([id, l]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{l}</button>
        ))}
      </div>
      {tab === 'creatures' && <Creatures ctx={ctx} onPlace={onPlace} />}
      {tab === 'objets' && <Items ctx={ctx} />}
      {tab === 'sorts' && <Spells ctx={ctx} />}
      {tab === 'maison' && <HomebrewTab ctx={ctx} ver={ver} />}
      <p className="doux" style={{ fontSize: 13, marginTop: 12 }}>Contenu : SRD 5.2.1 (CC-BY-4.0). Noms en traduction de travail ; textes détaillés en anglais pour l’instant.</p>
    </div>
  );
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function Creatures({ ctx, onPlace }: { ctx: Ctx; onPlace: (m: SrdMonster, hidden: boolean) => void }) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [crMax, setCrMax] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const list = useMemo(() => {
    const nq = norm(q.trim());
    return ctx
      .srd!.monsters.filter((m) => (!nq || norm(m.name).includes(nq) || norm(m.nameEn ?? '').includes(nq)) && (!type || m.type === type) && (crMax === '' || m.cr <= Number(crMax)))
      .sort((a, b) => a.cr - b.cr || a.name.localeCompare(b.name, 'fr'));
  }, [ctx.srd, q, type, crMax]);
  const types = [...new Set(ctx.srd!.monsters.map((m) => m.type))].sort();
  return (
    <>
      <div className="biblio-filtres">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher : loup, gobelin…" aria-label="Chercher une créature" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
          <option value="">Tous les types</option>
          {types.map((t) => <option key={t} value={t}>{T.creatureTypes[t] ?? t}</option>)}
        </select>
        <select value={crMax} onChange={(e) => setCrMax(e.target.value)} aria-label="Facteur de puissance maximal">
          <option value="">Tout FP</option>
          {[0.25, 0.5, 1, 2, 3, 5, 8, 12, 17].map((n) => <option key={n} value={n}>FP ≤ {n < 1 ? (n === 0.25 ? '1/4' : '1/2') : n}</option>)}
        </select>
      </div>
      <label className="case-a-cocher" style={{ fontSize: 15, margin: '6px 0' }}>
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        Poser caché aux joueurs
      </label>
      <p className="doux" style={{ fontSize: 14 }}>Glisse une créature sur la carte, ou ouvre-la et clique « Poser ».</p>
      <ul className="biblio-liste">
        {list.slice(0, 120).map((m) => (
          <li key={m.id}>
            <div
              className="biblio-ligne"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-squelette', JSON.stringify({ kind: 'monster', id: m.id, hidden }));
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => setOpen(open === m.id ? null : m.id)}
              role="button"
              tabIndex={0}
              aria-expanded={open === m.id}
              data-testid={`creature-${m.id}`}
            >
              <b>{m.name}</b>
              <small>FP {m.crLabel} · {T.creatureTypes[m.type] ?? m.type} · PV {m.hp} · CA {m.ac}{m.custom ? ' · maison' : ''}</small>
            </div>
            {open === m.id && (
              <div className="bloc-stats">
                <p className="doux">{T.sizes[m.size] ?? m.size} · vitesse {meters(m.speed.walk ?? 9)}{m.senses ? ` · ${m.senses}` : ''}</p>
                <p>
                  {(['str', 'dex', 'con', 'int', 'wis', 'cha'] as const).map((a) => `${T.abilitiesShort[a]} ${m.abilities[a]}`).join(' · ')}
                </p>
                {[...m.traits, ...m.actions].slice(0, 8).map((a) => (
                  <p key={a.name}><b>{a.name}.</b> <span className="doux">{a.desc}</span></p>
                ))}
                <button className="btn btn-petit btn-rouge" onClick={() => onPlace(m, hidden)}>Poser sur la carte</button>
              </div>
            )}
          </li>
        ))}
        {list.length > 120 && <li className="doux italique">{list.length - 120} autres : affine la recherche.</li>}
      </ul>
    </>
  );
}

function Items({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const nq = norm(q.trim());
  const list = ctx.srd!.items.filter((i) => !nq || norm(i.name).includes(nq));
  return (
    <>
      <div className="biblio-filtres">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un objet" aria-label="Chercher un objet" />
      </div>
      <ul className="biblio-liste">
        {list.slice(0, 120).map((i) => (
          <li key={i.id}>
            <div className="biblio-ligne" role="button" tabIndex={0} onClick={() => setOpen(open === i.id ? null : i.id)}>
              <b>{i.name}</b>
              <small>{CATEGORIES[i.category] ?? i.category} · {i.rarity}{i.custom ? ' · maison' : ''}</small>
            </div>
            {open === i.id && <p className="bloc-stats doux" style={{ whiteSpace: 'pre-wrap' }}>{i.desc}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}

function Spells({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState('');
  const [lvl, setLvl] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const nq = norm(q.trim());
  const list = ctx.srd!.spells.filter((s) => (!nq || norm(s.name).includes(nq)) && (lvl === '' || s.level === Number(lvl)));
  return (
    <>
      <div className="biblio-filtres">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un sort" aria-label="Chercher un sort" />
        <select value={lvl} onChange={(e) => setLvl(e.target.value)} aria-label="Niveau">
          <option value="">Tous niveaux</option>
          {Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>{i === 0 ? 'Tours de magie' : `Niveau ${i}`}</option>)}
        </select>
      </div>
      <ul className="biblio-liste">
        {list.slice(0, 120).map((s) => (
          <li key={s.id}>
            <div className="biblio-ligne" role="button" tabIndex={0} onClick={() => setOpen(open === s.id ? null : s.id)}>
              <b>{s.name}</b>
              <small>{s.level === 0 ? 'tour de magie' : `niveau ${s.level}`} · {T.schools[s.school] ?? s.school}</small>
            </div>
            {open === s.id && (
              <div className="bloc-stats">
                <p className="doux">{s.time} · {s.range} · {s.components} · {s.duration}</p>
                <p className="doux">{s.desc}</p>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

const KINDS: [keyof Homebrew, string][] = [
  ['species', 'Espèce'],
  ['backgrounds', 'Historique'],
  ['monsters', 'Créature'],
  ['items', 'Objet'],
  ['spells', 'Sort'],
];

const EXAMPLE = `{
  "name": "Sylphe",
  "speed": 10.5,
  "darkvision": 18,
  "traits": [{ "name": "Pas du vent", "desc": "Tu ne laisses aucune trace." }]
}`;

/** Contenu maison : un fichier ou un texte JSON au format du SRD. */
function HomebrewTab({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ);
  const [kind, setKind] = useState<keyof Homebrew>('species');
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const hb = useMemo(() => readHomebrew(pub, mj), [pub, mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  // Créatures maison : secrètes (document MJ). Le reste sert aussi aux joueurs (création de personnage).
  const target = (k: keyof Homebrew) => (k === 'monsters' && mj ? mj : pub);
  function add(raw: string) {
    setErr('');
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return setErr('Ce texte n’est pas du JSON valide.');
    }
    const items = Array.isArray(data) ? data : [data];
    let n = 0;
    for (const it of items) {
      const r = normalizeHomebrew(kind, it);
      if (!r.ok) return setErr(r.error);
      addHomebrew(target(kind), kind, r.value);
      n++;
    }
    setText('');
    ctx.toast(`${n} ajout${n > 1 ? 's' : ''} enregistré${n > 1 ? 's' : ''}.`);
  }
  if (!ctx.isMj) return <p className="doux italique">Seul le MJ ajoute du contenu maison.</p>;
  return (
    <div className="maison">
      <label className="champ">
        <span>Type d’ajout</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as keyof Homebrew)}>
          {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </label>
      <label className="champ" style={{ marginTop: 8 }}>
        <span>JSON (au format du SRD, un objet ou une liste)</span>
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} aria-label="JSON du contenu maison" spellCheck={false} style={{ fontFamily: 'monospace', fontSize: 14 }} />
      </label>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button className="btn btn-petit btn-rouge" disabled={!text.trim()} onClick={() => add(text)}>Ajouter</button>
        <label className="btn btn-petit">
          Importer un fichier
          <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) add(await f.text());
          }} />
        </label>
      </div>
      {err && <p className="erreur">{err}</p>}
      <ul className="biblio-liste" style={{ marginTop: 10 }}>
        {KINDS.flatMap(([k, l]) =>
          ((hb[k] ?? []) as { id: string; name: string }[]).map((x) => (
            <li key={`${k}:${x.id}`} className="biblio-ligne">
              <b>{x.name}</b>
              <small>{l}</small>
              <button className="btn-lien" onClick={() => removeHomebrew(target(k), k, x.id)}>Retirer</button>
            </li>
          )),
        )}
      </ul>
    </div>
  );
}
