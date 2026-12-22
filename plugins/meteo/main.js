// Module d'exemple : météo aléatoire.
// Il change la météo de la scène (permission « scene ») et la décrit en texte de narrateur (permission « chat »).
const TEMPS = [
  { meteo: 'aucune', poids: 4, texte: 'Le ciel est dégagé, l’air est calme.' },
  { meteo: 'pluie', poids: 3, texte: 'Le ciel se couvre : une pluie froide se met à tomber.' },
  { meteo: 'brume', poids: 2, texte: 'Une brume épaisse monte du sol et avale les distances.' },
  { meteo: 'neige', poids: 1, texte: 'De gros flocons tombent sans bruit.' },
  { meteo: 'braises', poids: 1, texte: 'Le vent porte des braises et une odeur de fumée.' },
];
const NOMS = { aucune: 'Temps clair', pluie: 'Pluie', brume: 'Brume', neige: 'Neige', braises: 'Braises' };

const app = document.getElementById('app');
const etat = document.createElement('p');
const bouton = document.createElement('button');
bouton.className = 'principal';
bouton.textContent = 'Tirer la météo';
app.append(etat, bouton);

async function afficher() {
  const s = await squelette.appeler('scene.lire');
  etat.textContent = s ? `${s.nom} : ${NOMS[s.meteo] || s.meteo}` : 'Aucune scène.';
}

bouton.onclick = async () => {
  const total = TEMPS.reduce((n, t) => n + t.poids, 0);
  let r = Math.random() * total;
  let choix = TEMPS[0];
  for (const t of TEMPS) {
    r -= t.poids;
    if (r <= 0) { choix = t; break; }
  }
  const avant = await squelette.appeler('scene.lire');
  // On évite de retomber sur le même temps deux fois de suite.
  if (avant && choix.meteo === avant.meteo) choix = TEMPS[(TEMPS.indexOf(choix) + 1) % TEMPS.length];
  await squelette.appeler('scene.modifier', { meteo: choix.meteo });
  await squelette.appeler('chat.envoyer', choix.texte, { narrateur: true });
  afficher();
};

squelette.sur('scene', afficher);
afficher();
