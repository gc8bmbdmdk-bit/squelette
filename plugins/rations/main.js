// Module d'exemple : compteur de rations.
// Il lit les fiches des personnages, garde ses comptes avec donnees.lire / donnees.ecrire,
// et écrit dans le fil de la table. Aucune autre donnée ne lui est accessible.
const app = document.getElementById('app');
let rations = {};
let pjs = [];

function el(tag, attrs, ...children) {
  const n = document.createElement(tag);
  Object.assign(n, attrs || {});
  for (const c of children) n.append(c);
  return n;
}

async function charger() {
  rations = (await squelette.appeler('donnees.lire')) || {};
  pjs = await squelette.appeler('fiches.lister');
  for (const p of pjs) if (rations[p.id] == null) rations[p.id] = 5;
  dessiner();
}

async function enregistrer() {
  await squelette.appeler('donnees.ecrire', rations);
  dessiner();
}

function dessiner() {
  app.replaceChildren();
  if (!pjs.length) {
    app.append(el('p', { className: 'doux', textContent: 'Aucun personnage pour l’instant.' }));
    return;
  }
  const ul = el('ul', { className: 'liste' });
  for (const p of pjs) {
    const moins = el('button', { textContent: '−', title: 'Une ration de moins' });
    const plus = el('button', { textContent: '+', title: 'Une ration de plus' });
    moins.onclick = () => { rations[p.id] = Math.max(0, rations[p.id] - 1); enregistrer(); };
    plus.onclick = () => { rations[p.id] += 1; enregistrer(); };
    ul.append(el('li', {}, el('span', { className: 'nom', textContent: p.nom }), moins, el('b', { textContent: String(rations[p.id]) }), plus));
  }
  const repos = el('button', { className: 'principal', textContent: 'Repos long : une ration chacun' });
  repos.onclick = async () => {
    const faim = [];
    for (const p of pjs) {
      if (rations[p.id] > 0) rations[p.id] -= 1;
      else faim.push(p.nom);
    }
    await enregistrer();
    const reste = pjs.map((p) => `${p.nom} : ${rations[p.id]}`).join(', ');
    await squelette.appeler('chat.envoyer', `Repos long : chacun mange une ration (${reste}).${faim.length ? ` ${faim.join(' et ')} n’a plus rien à manger.` : ''}`);
  };
  app.append(ul, repos);
}

squelette.sur('scene', charger);
charger();
