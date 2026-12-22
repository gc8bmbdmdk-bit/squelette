import { useEffect, useMemo, useRef, useState } from 'react';
import { DOC_MJ } from '@squelette/shared';
import { bundledModules, callModule, checkManifest, installModule, moduleSrcDoc, modulesMap, PERMISSION_LABELS, watchModuleEvents, type InstalledModule, type Manifest } from '../modules/host';
import { Icon } from '../ui/icons';
import { Modal, Sep } from '../ui/kit';
import type { Ctx } from './Plateau';

/** Fenêtre « Modules » du MJ : installer, activer, désactiver. */
export function ModulesModal({ ctx, ver, onClose }: { ctx: Ctx; ver: number; onClose: () => void }) {
  const mj = ctx.client.doc(DOC_MJ)!;
  const installed = useMemo(() => [...modulesMap(mj).values()].sort((a, b) => a.manifest.nom.localeCompare(b.manifest.nom)), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const examples = useMemo(() => bundledModules(), []);
  const [pending, setPending] = useState<{ manifest: Manifest; code: string } | null>(null);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function fromFiles(files: FileList) {
    setError('');
    const list = [...files];
    const mf = list.find((f) => f.name.toLowerCase() === 'manifest.json') ?? list.find((f) => f.name.endsWith('.json'));
    if (!mf) return setError('Choisis le fichier manifest.json et le script du module (les deux ensemble).');
    let m: Manifest | string;
    try {
      m = checkManifest(JSON.parse(await mf.text()));
    } catch {
      m = 'Le manifeste n’est pas du JSON valide.';
    }
    if (typeof m === 'string') return setError(m);
    const script = list.find((f) => f.name === (m as Manifest).script);
    if (!script) return setError(`Il manque le script « ${m.script} » (choisis-le avec le manifeste).`);
    if (script.size > 300_000) return setError('Script trop gros (300 Ko au plus).');
    setPending({ manifest: m, code: await script.text() });
  }

  if (pending) {
    const m = pending.manifest;
    return (
      <Modal title={`Installer « ${m.nom} »`} onClose={() => setPending(null)}>
        <p>{m.description}</p>
        <p className="doux" style={{ fontSize: 15 }}>Version {m.version}{m.auteur ? ` · ${m.auteur}` : ''}</p>
        <Sep />
        <div className="titre petit-titre">Ce module pourra :</div>
        {m.permissions.length ? (
          <ul className="permissions" data-testid="permissions">
            {m.permissions.map((p) => (
              <li key={p}>{PERMISSION_LABELS[p]}</li>
            ))}
          </ul>
        ) : (
          <p className="doux">Rien d’autre que garder ses propres réglages.</p>
        )}
        <p className="doux" style={{ fontSize: 14 }}>Il tourne dans un cadre isolé : il ne voit ni tes clés, ni le réseau, ni les données que tu ne lui accordes pas.</p>
        <div className="fiche-actions">
          <button className="btn btn-rouge" style={{ flex: 1 }} onClick={() => { installModule(mj, pending.manifest, pending.code); setPending(null); ctx.toast(`Module installé : ${m.nom}`); }}>
            Installer
          </button>
          <button className="btn" style={{ flex: 1 }} onClick={() => setPending(null)}>Annuler</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Modules" onClose={onClose} wide>
      <div className="titre petit-titre">Installés</div>
      {!installed.length && <p className="doux italique">Aucun module pour l’instant.</p>}
      <ul className="liste-modules">
        {installed.map((x) => (
          <li key={x.manifest.id} className="dalle module-ligne" data-testid={`module-${x.manifest.id}`}>
            <span style={{ flex: 1 }}>
              <span className="titre">{x.manifest.nom}</span> <span className="doux">v{x.manifest.version}</span>
              <br />
              <span className="doux" style={{ fontSize: 14 }}>{x.manifest.permissions.map((p) => PERMISSION_LABELS[p].toLowerCase()).join(' · ') || 'aucune permission'}</span>
            </span>
            <label className="case-a-cocher">
              <input type="checkbox" checked={x.enabled} onChange={(e) => modulesMap(mj).set(x.manifest.id, { ...x, enabled: e.target.checked })} aria-label={`Activer ${x.manifest.nom}`} />
              <span>Activé</span>
            </label>
            <button className="btn btn-petit" onClick={() => modulesMap(mj).delete(x.manifest.id)}>Désinstaller</button>
          </li>
        ))}
      </ul>
      <Sep />
      <div className="titre petit-titre">Modules d’exemple</div>
      <ul className="liste-modules">
        {examples.map((x) => (
          <li key={x.manifest.id} className="dalle module-ligne">
            <span style={{ flex: 1 }}>
              <span className="titre">{x.manifest.nom}</span>
              <br />
              <span className="doux" style={{ fontSize: 14 }}>{x.manifest.description}</span>
            </span>
            <button className="btn btn-petit" onClick={() => setPending(x)} data-testid={`installer-${x.manifest.id}`}>
              {installed.some((i) => i.manifest.id === x.manifest.id) ? 'Réinstaller' : 'Installer'}
            </button>
          </li>
        ))}
      </ul>
      <Sep />
      <button className="btn" onClick={() => fileRef.current?.click()}>Installer depuis des fichiers…</button>
      <p className="doux" style={{ fontSize: 14, marginTop: 6 }}>Choisis ensemble le manifest.json et le script. Comment écrire un module : docs/modules.md dans le dépôt.</p>
      {error && <p className="rouge-doux">{error}</p>}
      <input ref={fileRef} type="file" multiple accept=".json,.js,application/json,text/javascript" hidden onChange={(e) => { if (e.target.files) void fromFiles(e.target.files); e.target.value = ''; }} />
    </Modal>
  );
}

/** Les modules activés, chacun dans son cadre isolé (en bas à gauche de la carte). */
export function ModulesDock({ ctx, ver }: { ctx: Ctx; ver: number }) {
  const mj = ctx.client.doc(DOC_MJ);
  const enabled = useMemo(() => (mj ? [...modulesMap(mj).values()].filter((m) => m.enabled) : []), [mj, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!enabled.length) return null;
  return (
    <div className="ui dock-modules">
      {enabled.map((m) => (
        <ModuleFrame key={`${m.manifest.id}:${m.installedAt}`} ctx={ctx} mod={m} />
      ))}
    </div>
  );
}

function ModuleFrame({ ctx, mod }: { ctx: Ctx; mod: InstalledModule }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [open, setOpen] = useState(true);
  const modRef = useRef(mod);
  modRef.current = mod;
  const srcDoc = useMemo(() => moduleSrcDoc(mod.code), [mod.code]);

  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      const win = frame.current?.contentWindow;
      if (!win || e.source !== win) return;
      const m = e.data as { type?: string; id?: number; methode?: string; args?: unknown[] };
      if (m?.type !== 'appel' || typeof m.id !== 'number' || typeof m.methode !== 'string') return;
      try {
        const resultat = await callModule(ctx.client, modRef.current, m.methode, Array.isArray(m.args) ? m.args : []);
        win.postMessage({ type: 'reponse', id: m.id, resultat }, '*');
      } catch (err) {
        win.postMessage({ type: 'reponse', id: m.id, erreur: err instanceof Error ? err.message : String(err) }, '*');
      }
    };
    window.addEventListener('message', onMessage);
    const off = watchModuleEvents(ctx.client, (nom, donnees) => frame.current?.contentWindow?.postMessage({ type: 'evenement', nom, donnees }, '*'));
    return () => {
      window.removeEventListener('message', onMessage);
      off();
    };
  }, [ctx.client]);

  return (
    <section className="cadre module-cadre" data-testid={`dock-${mod.manifest.id}`}>
      <header>
        <span style={{ width: 16, height: 16, display: 'block' }}>{Icon.module()}</span>
        <span className="titre" style={{ flex: 1 }}>{mod.manifest.nom}</span>
        <button className="btn btn-petit" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? 'Replier' : 'Déplier'}>
          {open ? '–' : '+'}
        </button>
      </header>
      <iframe ref={frame} title={mod.manifest.nom} sandbox="allow-scripts" srcDoc={srcDoc} style={{ height: open ? mod.manifest.hauteur ?? 220 : 0 }} />
    </section>
  );
}
