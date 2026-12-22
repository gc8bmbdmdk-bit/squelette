import { useMemo, useState } from 'react';
import { DOC_MJ, DOC_PUBLIC, nextStep, scenePosition, type SceneData } from '@squelette/shared';
import { currentAct, npcNotesMap, prompterMap, readPrompter, readProgress, type PrompterNotes } from '../state/campaign';
import { pushChat } from '../state/game';
import { listScenes, type TokenView } from '../state/model';
import { Icon } from '../ui/icons';
import type { Ctx } from './Plateau';
import { useAiRun } from '../ai/client';
import { buildContext } from '../state/atelier';
import { AiOff } from './Atelier';

type Tab = 'lire' | 'pnj' | 'si';

/**
 * Souffleur du MJ (touche S) : notes préparées pour la scène, ce que sait le PNJ ciblé,
 * réactions prévues. Il n'existe que dans le document MJ ; les joueurs ne le voient jamais.
 */
export function Prompter({ ctx, scene, target, ver, onClose }: { ctx: Ctx; scene: SceneData | null; target: TokenView | null; ver: number; onClose: () => void }) {
  const pub = ctx.client.doc(DOC_PUBLIC)!;
  const mj = ctx.client.doc(DOC_MJ)!;
  const [tab, setTab] = useState<Tab>('lire');
  const [index, setIndex] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<'ajouter' | 'modifier'>('ajouter');
  const notes = useMemo(() => readPrompter(mj, scene?.id ?? null), [mj, scene?.id, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const npc = useMemo(() => (target ? npcNotesMap(mj).get(target.id) ?? [] : []), [mj, target, ver]); // eslint-disable-line react-hooks/exhaustive-deps

  // Bandeau : « Scène 2 sur 4 · Embuscade · Suivante : le marché »
  const banner = useMemo(() => {
    if (!scene) return '';
    const act = currentAct(mj);
    const pos = scenePosition(act, scene.id);
    const scenes = listScenes(pub);
    let next = '';
    if (act) {
      const step = nextStep(act, { ...readProgress(pub, mj), activeSceneId: scene.id });
      if (step.kind === 'scene') next = scenes.find((s) => s.id === step.sceneId)?.name ?? '';
      else if (step.kind === 'branches') next = step.options.map((o) => o.placeName).join(' ou ');
    }
    if (!pos) {
      const i = scenes.findIndex((s) => s.id === scene.id);
      return `Scène ${i + 1} sur ${scenes.length} · ${scene.name}${scenes[i + 1] ? ` · Suivante : ${scenes[i + 1].name}` : ''}`;
    }
    return `Scène ${pos.index} sur ${pos.total} · ${scene.name}${next ? ` · Suivante : ${next}` : ''}`;
  }, [pub, mj, scene, ver]); // eslint-disable-line react-hooks/exhaustive-deps

  const ai = useAiRun(ctx.tableId, ctx.key, ctx.refreshAi);
  const [aiOpen, setAiOpen] = useState(false);
  const list = tab === 'pnj' ? npc : notes[tab];
  const i = Math.min(index, Math.max(0, list.length - 1));
  const current = list[i] ?? '';

  function write(next: string[]) {
    if (tab === 'pnj') {
      if (target) npcNotesMap(mj).set(target.id, next);
      return;
    }
    if (!scene) return;
    const cur: PrompterNotes = readPrompter(mj, scene.id);
    prompterMap(mj).set(scene.id, { ...cur, [tab]: next });
  }

  const aiReady = !!ctx.aiStatus?.configured && !ctx.aiStatus.paused;
  function otherIdea() {
    setAiOpen(true);
    if (!aiReady) return;
    const label = tab === 'lire' ? '« À lire »' : tab === 'si' ? '« Si les joueurs… »' : `« Ce que sait le PNJ » (${target?.name ?? 'PNJ'})`;
    void ai.run({ task: 'souffleur', kind: label, text: current, context: buildContext(ctx.client, { sceneId: scene?.id ?? null, tokenName: tab === 'pnj' ? target?.name : undefined }) });
  }

  const tabs: [Tab, string][] = [
    ['lire', 'À lire'],
    ['pnj', target ? `${target.name} sait` : 'Le PNJ ciblé sait'],
    ['si', 'Si les joueurs…'],
  ];

  return (
    <section className="ui cadre souffleur" aria-label="Souffleur" data-testid="souffleur">
      <header className="souffleur-tete">
        <span style={{ width: 18, height: 18, display: 'block' }}>{Icon.souffleur()}</span>
        <span className="souffleur-bandeau" data-testid="souffleur-bandeau">{banner || 'Aucune scène'}</span>
        <button className="btn btn-petit" onClick={onClose} aria-label="Fermer le souffleur (S)" title="Fermer (S)">
          <span style={{ width: 12, height: 12, display: 'block' }}>{Icon.fermer()}</span>
        </button>
      </header>
      <div className="onglets onglets-panneau" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setIndex(0); setEditing(null); setAiOpen(false); ai.reset(); }}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'pnj' && !target ? (
        <p className="doux italique">Clique un jeton (un PNJ) pour voir ou écrire ce qu’il sait.</p>
      ) : editing !== null ? (
        <div>
          <textarea rows={5} value={editing} onChange={(e) => setEditing(e.target.value)} aria-label="Texte de la note" autoFocus />
          <div className="fiche-actions">
            <button
              className="btn btn-petit btn-rouge"
              onClick={() => {
                const text = editing.trim();
                if (text) {
                  const next = [...list];
                  if (i < list.length && current && editMode === 'modifier') next[i] = text;
                  else next.push(text);
                  write(next);
                  setIndex(editMode === 'modifier' ? i : next.length - 1);
                }
                setEditing(null);
              }}
            >
              Enregistrer
            </button>
            <button className="btn btn-petit" onClick={() => setEditing(null)}>Annuler</button>
          </div>
        </div>
      ) : (
        <>
          <div className="souffleur-texte" data-testid="souffleur-texte">
            {current ? current : <span className="doux italique">Aucune note. Prépare ce que tu veux lire ou te rappeler.</span>}
          </div>
          <div className="souffleur-actions">
            <button className="btn btn-petit" disabled={i <= 0} onClick={() => setIndex(i - 1)} aria-label="Note précédente">‹</button>
            <span className="doux">{list.length ? `${i + 1} / ${list.length}` : '0 / 0'}</span>
            <button className="btn btn-petit" disabled={i >= list.length - 1} onClick={() => setIndex(i + 1)} aria-label="Note suivante">›</button>
            <div style={{ flex: 1 }} />
            <button className="btn btn-petit" onClick={() => { setEditMode('ajouter'); setEditing(''); }}>Ajouter</button>
            {current && (
              <>
                <button className="btn btn-petit" onClick={() => { setEditMode('modifier'); setEditing(current); }}>Modifier</button>
                <button className="btn btn-petit" aria-label="Supprimer la note" onClick={() => { write(list.filter((_, k) => k !== i)); setIndex(Math.max(0, i - 1)); }}>
                  <span style={{ width: 12, height: 12, display: 'block' }}>{Icon.corbeille()}</span>
                </button>
              </>
            )}
          </div>
          <div className="fiche-actions">
            <button
              className="btn btn-rouge"
              style={{ flex: 1 }}
              disabled={!current}
              onClick={() => {
                pushChat(ctx.client, { text: current, narrator: true });
                ctx.toast('Montré aux joueurs, en texte de narrateur.');
              }}
              data-testid="montrer-aux-joueurs"
            >
              Montrer aux joueurs
            </button>
            <button className="btn" onClick={otherIdea} disabled={ai.busy || (tab === 'pnj' && !target)} data-testid="autre-idee" title="L’IA propose une variante adaptée à la scène">
              Autre idée
            </button>
          </div>
          {aiOpen && (
            <div className="souffleur-ia" data-testid="souffleur-ia">
              {!aiReady && <AiOff ctx={ctx} />}
              {ai.busy && <p className="doux italique">L’IA cherche une variante…</p>}
              {ai.error && <p className="erreur" role="alert">{ai.error}</p>}
              {ai.text && (
                <div className="brouillon cadre-fin">
                  <span className="etiquette-brouillon">Brouillon</span>
                  <div className="brouillon-corps" data-testid="variante">{ai.text}</div>
                </div>
              )}
              <div className="fiche-actions">
                {ai.result && (
                  <button
                    className="btn btn-petit btn-rouge"
                    onClick={() => {
                      const next = [...list, ai.result!.trim()];
                      write(next);
                      setIndex(next.length - 1);
                      setAiOpen(false);
                      ai.reset();
                    }}
                  >
                    Garder cette note
                  </button>
                )}
                {aiReady && !ai.busy && ai.result && <button className="btn btn-petit" onClick={otherIdea}>Refaire</button>}
                <button className="btn btn-petit" onClick={() => { ai.stop(); ai.reset(); setAiOpen(false); }}>Fermer</button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
