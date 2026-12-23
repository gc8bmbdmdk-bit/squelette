import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  balanceEncounter,
  DANGER_LABELS,
  DOC_MJ,
  DOC_PUBLIC,
  encounterDanger,
  encounterXp,
  DEFAULT_AI_MODELS,
  estimateUsd,
  formatMoney,
  MENTOR_ADVICE,
  MENTOR_KEYS,
  MENTOR_LABELS,
  mentorChecklist,
  parsePartialJson,
  partyBudget,
  PLACE_TYPES,
  randomId,
  readyCount,
  TARGET_KINDS,
  type AtelierFields,
  type Brief,
  type GenAct,
  type GenArc,
  type GenIdeas,
  type GenNpc,
  type GenPlace,
  type GenTargetEncounter,
  type MentorKey,
  type SrdMonster,
  type TargetKind,
} from '@squelette/shared';
import { useAiRun } from '../ai/client';
import {
  actScenes,
  applyAct,
  applyTarget,
  ATELIER_MODES,
  buildContext,
  creatureList,
  draftsMap,
  encountersMap,
  listEncounters,
  patchAtelier,
  placeEncounter,
  readAtelier,
  saveEncounter,
  toMonsters,
  type Encounter,
} from '../state/atelier';
import { currentAct } from '../state/campaign';
import { listScenes } from '../state/model';
import { spawnMonster } from './Library';
import type { Ctx } from './Plateau';

/** Explication affichée quand l'IA n'est pas activée (l'appli marche sans). */
export function AiOff({ ctx }: { ctx: Ctx }) {
  const s = ctx.aiStatus;
  if (s?.configured && !s.paused) return null;
  return (
    <div className="ia-off" role="note" data-testid="ia-off">
      {s?.paused ? (
        <>
          <strong>L’IA est en pause.</strong> Le plafond mensuel ({formatMoney(s.capUsd)}) est atteint. Tu peux le relever dans Options, onglet IA. Tout le reste de l’appli fonctionne.
        </>
      ) : (
        <>
          <strong>L’IA n’est pas encore activée.</strong> Tout le reste de l’appli fonctionne sans elle. Pour l’activer, crée une clé gratuite chez Vercel, puis colle-la dans les secrets GitHub du dépôt sous le nom <code>AI_GATEWAY_API_KEY</code> : le guide pas à pas est dans{' '}
          <a href="https://github.com/gc8bmbdmdk-bit/squelette/blob/main/docs/ia.md" target="_blank" rel="noreferrer">docs/ia.md</a>.
        </>
      )}
    </div>
  );
}

const aiReady = (ctx: Ctx) => !!ctx.aiStatus?.configured && !ctx.aiStatus.paused;

function Brouillon({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="brouillon cadre-fin" data-testid="brouillon">
      <span className="etiquette-brouillon">Brouillon</span>
      <div className="brouillon-corps">{children}</div>
      {actions && <div className="fiche-actions">{actions}</div>}
    </div>
  );
}

function AiProgress({ busy, error, onStop }: { busy: boolean; error: string | null; onStop: () => void }) {
  if (error) return <p className="erreur" role="alert">{error}</p>;
  if (!busy) return null;
  return (
    <p className="doux italique ia-attente" data-testid="ia-en-cours">
      L’IA écrit… <button className="btn btn-petit" onClick={onStop}>Arrêter</button>
    </p>
  );
}

// ---------- Atelier ----------

const FIELD_OF: Partial<Record<MentorKey, keyof AtelierFields>> = {
  accroche: 'accroche',
  enjeu: 'enjeu',
  antagoniste: 'antagonisteMotivation',
  recompenses: 'recompenses',
  fin: 'fin',
};

export function Atelier({ ctx, ver, onDeroule }: { ctx: Ctx; ver: number; onDeroule: () => void }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const act = useMemo(() => currentAct(mj), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = useMemo(() => readAtelier(mj, act?.id ?? null), [mj, act?.id, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const encounters = useMemo(() => listEncounters(mj, act?.id ?? null), [mj, act?.id, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const sceneCount = act ? act.places.reduce((s, p) => s + p.scenes.length, 0) : 0;
  const checklist = mentorChecklist({ fields: data.fields, places: act?.places.length ?? 0, scenes: sceneCount, encounters: encounters.length });
  const ready = readyCount(checklist);
  const [focus, setFocus] = useState<MentorKey | null>(null);
  const ideas = useAiRun(ctx.tableId, ctx.key, ctx.refreshAi);
  const [ideasFor, setIdeasFor] = useState<MentorKey | null>(null);
  const mode = data.mode;

  const setFields = (fieldsPatch: Partial<AtelierFields>) => act && patchAtelier(mj, act.id, { fieldsPatch });
  const setBrief = (b: Partial<Brief>) => act && patchAtelier(mj, act.id, { brief: { ...data.brief, ...b } });

  function askIdeas(k: MentorKey) {
    setIdeasFor(k);
    void ideas.run({ task: 'idees', kind: MENTOR_LABELS[k], context: buildContext(ctx.client), brief: data.brief });
  }

  const missing = MENTOR_KEYS.find((k) => !checklist[k]) ?? null;
  const parsedIdeas = (parsePartialJson(ideas.text) as Partial<GenIdeas> | undefined)?.idees ?? [];

  function applyIdea(k: MentorKey, text: string) {
    if (k === 'antagoniste') {
      if (!data.fields.antagonisteNom) setFields({ antagonisteMotivation: text, antagonisteNom: 'Antagoniste' });
      else setFields({ antagonisteMotivation: text });
    } else if (FIELD_OF[k]) setFields({ [FIELD_OF[k]!]: text });
    else if (k === 'lieux' || k === 'scenes') ctx.toast('Idée notée : ajoute-la dans le Déroulé.');
    ideas.reset();
    setIdeasFor(null);
  }

  const pouce = (k: MentorKey) =>
    mode !== 'tout' && (
      <button className="btn btn-petit" onClick={() => askIdeas(k)} disabled={!aiReady(ctx) || ideas.busy} aria-label={`Coup de pouce : ${MENTOR_LABELS[k]}`} title="L’IA propose 3 idées">
        Coup de pouce
      </button>
    );

  const field = (k: MentorKey, f: keyof AtelierFields, label: string, rows = 2) => (
    <label className={`atelier-champ ${focus === k ? 'champ-vise' : ''}`}>
      <span className="atelier-etiquette">
        <i className={checklist[k] ? 'pret' : ''} aria-hidden="true" />
        {label}
        {pouce(k)}
      </span>
      <textarea rows={rows} value={data.fields[f]} onChange={(e) => setFields({ [f]: e.target.value })} aria-label={label} id={`atelier-${f}`} />
    </label>
  );

  if (!act) {
    return (
      <div className="atelier">
        <div className="atelier-col">
          <AiOff ctx={ctx} />
          <p className="doux italique">Commence par un acte : l’IA peut l’écrire en entier pour toi.</p>
          <GenerateAll ctx={ctx} brief={data.brief} onBrief={() => {}} />
        </div>
      </div>
    );
  }

  return (
    <div className="atelier" data-testid="atelier">
      <div className="atelier-tete">
        <div className="segments" role="group" aria-label="Mode de l’atelier">
          {ATELIER_MODES.map(([id, label]) => (
            <button key={id} aria-pressed={mode === id} onClick={() => patchAtelier(mj, act.id, { mode: id })} data-testid={`mode-${id}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="jauge" data-testid="jauge-mentor" aria-label={`${ready} sur 8 prêts`}>
          {MENTOR_KEYS.map((k) => (
            <i key={k} className={checklist[k] ? 'pret' : ''} title={MENTOR_LABELS[k]} />
          ))}
          <span>{ready} sur 8 prêts</span>
        </div>
      </div>
      <AiOff ctx={ctx} />
      <div className="atelier-cols">
        <div className="atelier-col atelier-form">
          <h3 className="titre">{act.name}</h3>
          {field('accroche', 'accroche', 'Accroche')}
          {field('enjeu', 'enjeu', 'Enjeu')}
          <div className={`atelier-champ ${focus === 'antagoniste' ? 'champ-vise' : ''}`}>
            <span className="atelier-etiquette">
              <i className={checklist.antagoniste ? 'pret' : ''} aria-hidden="true" />
              Antagoniste
              {pouce('antagoniste')}
            </span>
            <input type="text" value={data.fields.antagonisteNom} onChange={(e) => setFields({ antagonisteNom: e.target.value })} aria-label="Nom de l’antagoniste" placeholder="Nom" maxLength={60} />
            <textarea rows={2} value={data.fields.antagonisteMotivation} onChange={(e) => setFields({ antagonisteMotivation: e.target.value })} aria-label="Motivation de l’antagoniste" placeholder="Pourquoi agit-il ?" id="atelier-antagonisteMotivation" />
            <textarea rows={2} value={data.fields.antagonisteSecret} onChange={(e) => setFields({ antagonisteSecret: e.target.value })} aria-label="Secret de l’antagoniste" placeholder="Son secret (pour toi seul)" />
          </div>
          <div className="atelier-champ">
            <span className="atelier-etiquette">
              <i className={checklist.lieux ? 'pret' : ''} aria-hidden="true" />
              Lieux et
              <i className={checklist.scenes ? 'pret' : ''} aria-hidden="true" />
              scènes
            </span>
            <p className="doux">
              {act.places.length} lieu{act.places.length > 1 ? 'x' : ''}, {sceneCount} scène{sceneCount > 1 ? 's' : ''}.{' '}
              <button className="lien" onClick={onDeroule}>Ouvrir le déroulé</button>
            </p>
          </div>
          <Encounters ctx={ctx} ver={ver} actId={act.id} brief={data.brief} onBrief={setBrief} checklistOk={checklist.rencontres} />
          {field('recompenses', 'recompenses', 'Récompenses')}
          {field('fin', 'fin', 'Fin')}
        </div>

        <div className="atelier-col atelier-aide">
          {mode === 'tout' && <GenerateAll ctx={ctx} brief={data.brief} onBrief={setBrief} />}
          {mode === 'ecris' && (
            <div className="mentor" data-testid="mentor">
              <h3 className="titre">Le mentor</h3>
              {missing ? (
                <>
                  <p className="mentor-manque">
                    Il manque : <strong>{MENTOR_LABELS[missing]}</strong>
                  </p>
                  <p>{MENTOR_ADVICE[missing]}</p>
                  <div className="fiche-actions">
                    <button className="btn btn-petit btn-rouge" onClick={() => askIdeas(missing)} disabled={!aiReady(ctx) || ideas.busy}>
                      Propose-moi 3 idées
                    </button>
                    <button
                      className="btn btn-petit"
                      onClick={() => {
                        setFocus(missing);
                        if (missing === 'lieux' || missing === 'scenes') return onDeroule();
                        const f = FIELD_OF[missing];
                        if (f) document.getElementById(`atelier-${f}`)?.focus();
                      }}
                    >
                      Je l’écris
                    </button>
                  </div>
                </>
              ) : (
                <p>Les 8 éléments sont prêts. Relis tes scènes dans le déroulé, et prépare tes notes de souffleur.</p>
              )}
              <MentorQuestion ctx={ctx} />
            </div>
          )}
          {mode === 'pouce' && <p className="doux italique">L’IA n’intervient que si tu cliques « Coup de pouce » à côté d’un élément.</p>}
          {(ideas.busy || ideas.text || ideas.error) && ideasFor && (
            <div className="idees" data-testid="idees">
              <h4>Idées pour : {MENTOR_LABELS[ideasFor]}</h4>
              <AiProgress busy={ideas.busy} error={ideas.error} onStop={ideas.stop} />
              {parsedIdeas.map((i, n) =>
                i?.titre ? (
                  <div key={n} className="idee">
                    <strong>{i.titre}</strong>
                    <p>{i.texte}</p>
                    {!ideas.busy && (
                      <button className="btn btn-petit" onClick={() => applyIdea(ideasFor, `${i.texte ?? ''}`)}>
                        Utiliser
                      </button>
                    )}
                  </div>
                ) : null,
              )}
              {!ideas.busy && (
                <button className="btn btn-petit" onClick={() => askIdeas(ideasFor)} disabled={!aiReady(ctx)}>
                  Refaire
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function MentorQuestion({ ctx }: { ctx: Ctx }) {
  const [q, setQ] = useState('');
  const ai = useAiRun(ctx.tableId, ctx.key, ctx.refreshAi);
  return (
    <div className="mentor-question">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!q.trim()) return;
          void ai.run({ task: 'mentor', text: q.trim(), context: buildContext(ctx.client) });
        }}
      >
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Poser une question au mentor…" aria-label="Poser une question au mentor" maxLength={600} />
        <button className="btn btn-petit" disabled={!aiReady(ctx) || ai.busy || !q.trim()}>Demander</button>
      </form>
      <AiProgress busy={ai.busy} error={ai.error} onStop={ai.stop} />
      {ai.text && <p className="mentor-reponse" data-testid="mentor-reponse">{ai.text}</p>}
    </div>
  );
}

// ---------- Génère tout ----------

function GenerateAll({ ctx, brief, onBrief }: { ctx: Ctx; brief: Brief; onBrief: (b: Partial<Brief>) => void }) {
  const mj = ctx.client.doc(DOC_MJ)!;
  const [local, setLocal] = useState<Brief>(brief);
  useEffect(() => setLocal(brief), [brief]);
  const b = local;
  const set = (p: Partial<Brief>) => {
    setLocal({ ...local, ...p });
    onBrief(p);
  };
  const ai = useAiRun(ctx.tableId, ctx.key, ctx.refreshAi);
  const saved = draftsMap(mj).get('acte');
  const raw = ai.busy || ai.text ? ai.text : saved?.raw ?? '';
  const draft = parsePartialJson(raw) as Partial<GenAct> | undefined;
  const monsters = ctx.srd?.monsters ?? [];
  const creatures = useMemo(() => creatureList(monsters, b.niveau), [monsters, b.niveau]);
  const context = useMemo(() => buildContext(ctx.client), [ctx.client, ai.busy]); // eslint-disable-line react-hooks/exhaustive-deps
  const model = ctx.aiStatus?.models.big ?? DEFAULT_AI_MODELS.vercel.big;
  const est = estimateUsd(model, context.length + creatures.length + b.idee.length + 6000, 9000);

  async function generate() {
    const text = await ai.run({ task: 'acte', brief: b, context, creatures });
    if (text) draftsMap(mj).set('acte', { kind: 'acte', raw: text, at: Date.now() });
  }

  function add() {
    const g = parsePartialJson(saved?.raw ?? '') as GenAct | undefined;
    if (!g?.lieux) return;
    const act = applyAct(ctx.client, g, monsters, b);
    draftsMap(mj).delete('acte');
    ai.reset();
    ctx.toast(`« ${act.name} » est ajouté à la campagne. Rien n’est visible des joueurs tant que tu ne le montres pas.`);
  }

  return (
    <div className="genere-tout" data-testid="genere-tout">
      <h3 className="titre">Génère tout</h3>
      <p className="doux">Réponds à quelques questions : l’IA écrit l’acte entier (lieux, scènes, PNJ, rencontres). Tu relis, tu modifies, puis tu l’ajoutes.</p>
      <div className="grille-2">
        <label>
          <span>Personnages</span>
          <input type="number" min={1} max={8} value={b.joueurs} onChange={(e) => set({ joueurs: Number(e.target.value) || 1 })} aria-label="Nombre de personnages" />
        </label>
        <label>
          <span>Niveau</span>
          <input type="number" min={1} max={20} value={b.niveau} onChange={(e) => set({ niveau: Number(e.target.value) || 1 })} aria-label="Niveau des personnages" />
        </label>
        <label>
          <span>Ton</span>
          <input type="text" value={b.ton} onChange={(e) => set({ ton: e.target.value })} aria-label="Ton" maxLength={200} />
        </label>
        <label>
          <span>Durée</span>
          <input type="text" value={b.duree} onChange={(e) => set({ duree: e.target.value })} aria-label="Durée" maxLength={100} />
        </label>
      </div>
      <label>
        <span>Idée de départ (facultatif)</span>
        <textarea rows={3} value={b.idee} onChange={(e) => set({ idee: e.target.value })} aria-label="Idée de départ" maxLength={3000} />
      </label>
      <p className="doux" data-testid="estimation">
        Coût estimé : entre {formatMoney(est.low)} et {formatMoney(est.high)} ({ctx.aiStatus ? labelModel(model) : 'modèle par défaut'}).
      </p>
      <div className="fiche-actions">
        <button className="btn btn-rouge" onClick={() => void generate()} disabled={!aiReady(ctx) || ai.busy || !ctx.srd} data-testid="generer-acte">
          Générer l’acte
        </button>
      </div>
      <AiProgress busy={ai.busy} error={ai.error} onStop={ai.stop} />
      {draft && (
        <Brouillon
          actions={
            !ai.busy && saved ? (
              <>
                <button className="btn btn-rouge" onClick={add}>Ajouter à la campagne</button>
                <button className="btn" onClick={() => void generate()} disabled={!aiReady(ctx)}>Refaire</button>
                <button className="btn" onClick={() => { draftsMap(mj).delete('acte'); ai.reset(); }}>Jeter</button>
              </>
            ) : null
          }
        >
          <ActPreview g={draft} monsters={monsters} brief={b} />
        </Brouillon>
      )}
    </div>
  );
}

const labelModel = (id: string) => (id.includes('opus') ? 'Opus' : id.includes('sonnet') ? 'Sonnet' : id.includes('haiku') ? 'Haiku' : id);

function DangerPill({ list, monsters, brief }: { list: { id: string; nombre?: number; count?: number }[]; monsters: SrdMonster[]; brief: Brief }) {
  const ms = toMonsters({ creatures: list.map((c) => ({ id: c.id, count: c.count ?? c.nombre ?? 0 })) }, monsters);
  if (!ms.length) return null;
  const d = encounterDanger(ms, { players: brief.joueurs, level: brief.niveau });
  return <span className={`danger danger-${d}`}>{DANGER_LABELS[d]}</span>;
}

function ActPreview({ g, monsters, brief }: { g: Partial<GenAct>; monsters: SrdMonster[]; brief: Brief }) {
  const name = (id: string) => monsters.find((m) => m.id === id)?.name ?? id;
  return (
    <div className="apercu-acte">
      {g.titre && <h4>{g.titre}</h4>}
      {g.accroche && <p><strong>Accroche.</strong> {g.accroche}</p>}
      {g.enjeu && <p><strong>Enjeu.</strong> {g.enjeu}</p>}
      {g.antagoniste?.nom && (
        <p>
          <strong>Antagoniste : {g.antagoniste.nom}.</strong> {g.antagoniste.description} {g.antagoniste.motivation && <em>Motivation : {g.antagoniste.motivation}</em>}
        </p>
      )}
      {g.lieux?.map((p, i) =>
        p ? (
          <div key={i} className="apercu-lieu">
            <strong>{p.nom}</strong> {p.type && <span className="doux">({PLACE_TYPES[p.type as keyof typeof PLACE_TYPES] ?? p.type})</span>}
            <ul>
              {p.scenes?.map((s, k) =>
                s?.nom ? (
                  <li key={k}>
                    {s.nom}
                    {s.rencontre?.creatures?.length ? (
                      <>
                        {' · '}
                        {s.rencontre.creatures.map((c) => (c ? `${c.nombre} × ${name(c.id)}` : '')).join(', ')} <DangerPill list={s.rencontre.creatures.filter(Boolean)} monsters={monsters} brief={brief} />
                      </>
                    ) : null}
                  </li>
                ) : null,
              )}
            </ul>
          </div>
        ) : null,
      )}
      {!!g.liens?.length && (
        <p className="doux">
          Chemins : {g.liens.filter((l) => l?.vers).map((l) => `${l.de} → ${l.vers}${l.condition ? ` (${l.condition})` : ''}`).join(' ; ')}
        </p>
      )}
      {!!g.pnj?.length && <p><strong>PNJ.</strong> {g.pnj.filter((n) => n?.nom).map((n) => `${n.nom} (${n.role ?? ''})`).join(', ')}</p>}
      {g.recompenses && <p><strong>Récompenses.</strong> {g.recompenses}</p>}
      {g.fin && <p><strong>Fin.</strong> {g.fin}</p>}
    </div>
  );
}

// ---------- Rencontres et difficulté ----------

function Encounters({ ctx, ver, actId, brief, onBrief, checklistOk }: { ctx: Ctx; ver: number; actId: string; brief: Brief; onBrief: (b: Partial<Brief>) => void; checklistOk: boolean }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const monsters = ctx.srd?.monsters ?? [];
  const list = useMemo(() => listEncounters(mj, actId), [mj, actId, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const scenes = useMemo(() => listScenes(pub), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const actSceneIds = useMemo(() => actScenes(mj, actId), [mj, actId, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState<string | null>(null);
  const party = { players: brief.joueurs, level: brief.niveau };
  const budget = partyBudget(party);

  function add() {
    const e: Encounter = { id: randomId(8), name: `Rencontre ${list.length + 1}`, actId, sceneId: actSceneIds[0] ?? null, creatures: [], accepted: false };
    saveEncounter(mj, e);
    setOpen(e.id);
  }

  return (
    <div className="atelier-champ">
      <span className="atelier-etiquette">
        <i className={checklistOk ? 'pret' : ''} aria-hidden="true" />
        Rencontres
      </span>
      <div className="groupe-ligne">
        Groupe :
        <input type="number" min={1} max={8} value={brief.joueurs} onChange={(e) => onBrief({ joueurs: Number(e.target.value) || 1 })} aria-label="Personnages du groupe" style={{ width: 56 }} />
        personnages de niveau
        <input type="number" min={1} max={20} value={brief.niveau} onChange={(e) => onBrief({ niveau: Number(e.target.value) || 1 })} aria-label="Niveau du groupe" style={{ width: 56 }} />
        <span className="doux" title="Budget d’XP (règles 2024)">
          (budgets : faible {budget.faible}, modéré {budget.modere}, élevé {budget.eleve} XP)
        </span>
      </div>
      {list.map((e) => (
        <EncounterRow key={e.id} ctx={ctx} e={e} monsters={monsters} scenes={scenes} party={party} open={open === e.id} onToggle={() => setOpen(open === e.id ? null : e.id)} />
      ))}
      <button className="btn btn-petit" onClick={add} data-testid="nouvelle-rencontre">Nouvelle rencontre</button>
    </div>
  );
}

function EncounterRow({
  ctx,
  e,
  monsters,
  scenes,
  party,
  open,
  onToggle,
}: {
  ctx: Ctx;
  e: Encounter;
  monsters: SrdMonster[];
  scenes: { id: string; name: string }[];
  party: { players: number; level: number };
  open: boolean;
  onToggle: () => void;
}) {
  const mj = ctx.client.doc(DOC_MJ)!;
  const ms = toMonsters(e, monsters);
  const danger = encounterDanger(ms, party);
  const [proposal, setProposal] = useState<ReturnType<typeof balanceEncounter> | null>(null);
  const [pick, setPick] = useState('');
  const [count, setCount] = useState(1);
  const [q, setQ] = useState('');
  const save = (patch: Partial<Encounter>) => saveEncounter(mj, { ...e, ...patch });
  const choices = useMemo(() => {
    const n = q.trim().toLowerCase();
    return monsters.filter((m) => !n || m.name.toLowerCase().includes(n) || (m.nameEn ?? '').toLowerCase().includes(n)).slice(0, 60);
  }, [monsters, q]);
  const tooHard = danger === 'mortel' && !e.accepted;

  return (
    <div className={`rencontre ${tooHard ? 'rencontre-alerte' : ''}`} data-testid={`rencontre-${e.name}`}>
      <div className="rencontre-tete">
        <button className="lien" onClick={onToggle} aria-expanded={open}>{e.name}</button>
        <span className="doux">{ms.map((m) => `${m.count} × ${m.name}`).join(', ') || 'aucune créature'}</span>
        <span className="doux">{encounterXp(ms)} XP</span>
        {ms.length > 0 && (
          <span className={`danger danger-${danger}`} data-testid={`danger-${e.name}`}>
            {DANGER_LABELS[danger]}
          </span>
        )}
      </div>
      {tooHard && (
        <div className="rencontre-conseil">
          <p>
            Danger mortel pour {party.players} personnages de niveau {party.level} : ils risquent tous d’y rester.
          </p>
          <div className="fiche-actions">
            <button className="btn btn-petit btn-rouge" onClick={() => setProposal(balanceEncounter(ms, party))}>Équilibrer</button>
            <button className="btn btn-petit" onClick={() => save({ accepted: true })}>C’est voulu</button>
          </div>
        </div>
      )}
      {proposal && (
        <div className="rencontre-proposition" data-testid="proposition-equilibre">
          <p>
            Proposition : {proposal.map((m) => `${m.count} × ${m.name}`).join(', ')} ({encounterXp(proposal)} XP, {DANGER_LABELS[encounterDanger(proposal, party)]}).
          </p>
          <div className="fiche-actions">
            <button className="btn btn-petit btn-rouge" onClick={() => { save({ creatures: proposal.map((m) => ({ id: m.id, count: m.count })) }); setProposal(null); }}>
              Appliquer
            </button>
            <button className="btn btn-petit" onClick={() => setProposal(null)}>Annuler</button>
          </div>
        </div>
      )}
      {open && (
        <div className="rencontre-edition">
          <label>
            <span>Nom</span>
            <input type="text" value={e.name} onChange={(x) => save({ name: x.target.value })} aria-label="Nom de la rencontre" maxLength={60} />
          </label>
          <label>
            <span>Scène</span>
            <select value={e.sceneId ?? ''} onChange={(x) => save({ sceneId: x.target.value || null })} aria-label="Scène de la rencontre">
              <option value="">Aucune</option>
              {scenes.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          {e.creatures.map((c, i) => (
            <div key={c.id} className="ligne-creature">
              <span>{monsters.find((m) => m.id === c.id)?.name ?? c.id}</span>
              <input type="number" min={0} max={20} value={c.count} aria-label={`Nombre : ${monsters.find((m) => m.id === c.id)?.name ?? c.id}`} onChange={(x) => save({ creatures: e.creatures.map((y, k) => (k === i ? { ...y, count: Number(x.target.value) || 0 } : y)).filter((y) => y.count > 0) })} style={{ width: 60 }} />
            </div>
          ))}
          <div className="ligne-creature">
            <input type="search" value={q} onChange={(x) => setQ(x.target.value)} placeholder="Chercher une créature" aria-label="Chercher une créature" />
            <select value={pick} onChange={(x) => setPick(x.target.value)} aria-label="Créature à ajouter">
              <option value="">Choisir…</option>
              {choices.map((m) => (
                <option key={m.id} value={m.id}>{m.name} (FP {m.crLabel})</option>
              ))}
            </select>
            <input type="number" min={1} max={20} value={count} onChange={(x) => setCount(Number(x.target.value) || 1)} aria-label="Nombre de créatures" style={{ width: 60 }} />
            <button
              className="btn btn-petit"
              disabled={!pick}
              onClick={() => {
                const has = e.creatures.find((c) => c.id === pick);
                save({ accepted: false, creatures: has ? e.creatures.map((c) => (c.id === pick ? { ...c, count: c.count + count } : c)) : [...e.creatures, { id: pick, count }] });
                setPick('');
              }}
            >
              Ajouter la créature
            </button>
          </div>
          <div className="fiche-actions">
            <button
              className="btn btn-petit"
              disabled={!e.sceneId || !e.creatures.length}
              onClick={() => {
                placeEncounter(e, monsters, (m, at, sceneId) => spawnMonster(ctx, m, at, sceneId, true), e.sceneId!, { x: 400, y: 300 });
                ctx.toast('Créatures posées, cachées, sur la scène. Révèle-les au bon moment.');
              }}
            >
              Placer sur la scène (cachées)
            </button>
            <button className="btn btn-petit" onClick={() => encountersMap(mj).delete(e.id)}>Supprimer</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Génération ciblée ----------

export function Generer({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const [kind, setKind] = useState<TargetKind>('pnj');
  const [idea, setIdea] = useState('');
  const [sceneId, setSceneId] = useState('');
  const ai = useAiRun(ctx.tableId, ctx.key, ctx.refreshAi);
  const saved = draftsMap(mj).get('cible');
  const raw = ai.busy || ai.text ? ai.text : saved?.raw ?? '';
  const draftKind = (ai.busy || ai.text ? kind : (saved?.kind as TargetKind | undefined)) ?? kind;
  const draft = parsePartialJson(raw) as Record<string, unknown> | undefined;
  const scenes = useMemo(() => listScenes(pub), [pub, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const monsters = ctx.srd?.monsters ?? [];
  const brief = readAtelier(mj, currentAct(mj)?.id ?? null).brief;

  async function generate() {
    const text = await ai.run({
      task: 'cible',
      kind,
      text: idea.trim(),
      brief,
      context: buildContext(ctx.client),
      creatures: kind === 'rencontre' || kind === 'lieu' ? creatureList(monsters, brief.niveau) : undefined,
    });
    if (text) draftsMap(mj).set('cible', { kind, raw: text, at: Date.now() });
  }

  function add() {
    if (!saved) return;
    const data = parsePartialJson(saved.raw);
    if (!data) return;
    const msg = applyTarget(ctx.client, saved.kind, data, monsters, sceneId || null);
    draftsMap(mj).delete('cible');
    ai.reset();
    ctx.toast(msg);
  }

  return (
    <div className="generer" data-testid="generer">
      <AiOff ctx={ctx} />
      <p className="doux">Une idée en une phrase : l’IA crée l’élément en tenant compte de ton univers, de tes factions et des arcs en cours.</p>
      <div className="grille-2">
        <label>
          <span>Type d’élément</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as TargetKind)} aria-label="Type d’élément">
            {(Object.keys(TARGET_KINDS) as TargetKind[]).map((k) => (
              <option key={k} value={k}>{TARGET_KINDS[k]}</option>
            ))}
          </select>
        </label>
        <label>
          <span>Scène liée (facultatif)</span>
          <select value={sceneId} onChange={(e) => setSceneId(e.target.value)} aria-label="Scène liée">
            <option value="">Aucune</option>
            {scenes.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span>Ton idée</span>
        <textarea rows={3} value={idea} onChange={(e) => setIdea(e.target.value)} aria-label="Ton idée" maxLength={2000} placeholder="Un aubergiste qui cache un fugitif…" />
      </label>
      <div className="fiche-actions">
        <button className="btn btn-rouge" onClick={() => void generate()} disabled={!aiReady(ctx) || ai.busy || !ctx.srd} data-testid="generer-cible">
          Générer
        </button>
      </div>
      <AiProgress busy={ai.busy} error={ai.error} onStop={ai.stop} />
      {draft && (
        <Brouillon
          actions={
            !ai.busy && saved ? (
              <>
                <button className="btn btn-rouge" onClick={add}>Ajouter à la campagne</button>
                <button className="btn" onClick={() => void generate()} disabled={!aiReady(ctx)}>Refaire</button>
                <button className="btn" onClick={() => { draftsMap(mj).delete('cible'); ai.reset(); }}>Jeter</button>
              </>
            ) : null
          }
        >
          <TargetPreview kind={draftKind} d={draft} monsters={monsters} brief={brief} />
        </Brouillon>
      )}
    </div>
  );
}

function TargetPreview({ kind, d, monsters, brief }: { kind: string; d: Record<string, unknown>; monsters: SrdMonster[]; brief: Brief }) {
  if (kind === 'pnj') {
    const n = d as Partial<GenNpc>;
    return (
      <div>
        <h4>{n.nom}</h4>
        {n.role && <p><strong>Rôle.</strong> {n.role}</p>}
        {n.apparence && <p>{n.apparence}</p>}
        {n.motivation && <p><strong>Motivation.</strong> {n.motivation}</p>}
        {n.secret && <p><strong>Secret.</strong> {n.secret}</p>}
        {n.sait && <p><strong>Sait.</strong> {n.sait}</p>}
      </div>
    );
  }
  if (kind === 'lieu') return <ActPreview g={{ lieux: [d as unknown as GenPlace] }} monsters={monsters} brief={brief} />;
  if (kind === 'rencontre') {
    const r = d as Partial<GenTargetEncounter>;
    const name = (id: string) => monsters.find((m) => m.id === id)?.name ?? id;
    return (
      <div>
        <h4>{r.nom}</h4>
        {r.description && <p>{r.description}</p>}
        {!!r.creatures?.length && (
          <p>
            {r.creatures.filter((c) => c?.id).map((c) => `${c.nombre} × ${name(c.id)}`).join(', ')} <DangerPill list={r.creatures.filter((c) => c?.id)} monsters={monsters} brief={brief} />
          </p>
        )}
      </div>
    );
  }
  const a = d as Partial<GenArc>;
  return (
    <div>
      <h4>{a.nom}</h4>
      {a.resume && <p>{a.resume}</p>}
      <ol>{a.etapes?.map((s, i) => (s?.titre ? <li key={i}><strong>{s.titre}.</strong> {s.texte}</li> : null))}</ol>
      {a.secret && <p><strong>Secret.</strong> {a.secret}</p>}
    </div>
  );
}
