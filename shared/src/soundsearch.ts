/**
 * Recherche en français dans une bibliothèque de sons dont les titres sont surtout en anglais.
 * Logique pure : chaque mot tapé est étendu par un petit lexique, puis tous les mots doivent être trouvés.
 */

export const foldText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/[’']/g, ' ')
    .toLowerCase();

/** Racine française (sans accent) → mots anglais. La racine vaut pour tous les mots qui commencent ainsi. */
const LEXICON: Record<string, string> = {
  abeille: 'bee bees swarm', abime: 'abyss', acclam: 'cheer crowd', aigle: 'eagle', aile: 'wing wings flap', alarme: 'alarm siren', ambiance: 'ambience ambient atmosphere',
  ame: 'soul', animal: 'animal', animaux: 'animal creature', applaud: 'applause clap clapping', araignee: 'spider bug insect', arbre: 'tree', arc: 'bow arrow', arme: 'weapon', armure: 'armor armour chainmail plate',
  attaque: 'attack', auberge: 'inn tavern restaurant', aventure: 'adventure quest', baille: 'yawn', banquet: 'feast', barde: 'bard', bataille: 'battle war', bateau: 'boat ship', bebe: 'baby',
  bete: 'beast', blizzard: 'blizzard wind storm', bois: 'wood wooden', boire: 'drink', bombe: 'bomb explosion', boue: 'mud', bouclier: 'shield', boule: 'ball', bourse: 'coin purse', bouteille: 'bottle', bris: 'break breaking shatter smash',
  brouhaha: 'murmur crowd', bruit: 'noise sound', bulle: 'bubble bubbles', calme: 'calm peaceful quiet', camp: 'camp campfire', campagne: 'country farm', canon: 'cannon', carte: 'map card', cascade: 'waterfall', cauchemar: 'nightmare', cave: 'cave cellar', caverne: 'cave cavern',
  chaine: 'chain chains', chant: 'chant singing song choir', charrette: 'cart carriage', chat: 'cat meow purr', chateau: 'castle', chaudron: 'cauldron boiling', chauve: 'bat bats', cheminee: 'fireplace', cheval: 'horse', chevaux: 'horse horses', chien: 'dog bark', choeur: 'choir', chouette: 'owl', chute: 'fall falling drop', cimetiere: 'graveyard cemetery', cle: 'key keys', clef: 'key keys', cloche: 'bell bells', clochette: 'bell chime', cochon: 'pig', coeur: 'heart heartbeat', coffre: 'chest', colere: 'angry', combat: 'battle fight combat boss', coq: 'rooster', corbeau: 'crow raven', corne: 'horn', coup: 'hit punch impact', cour: 'run running', couteau: 'knife', crapaud: 'frog toad', creature: 'creature monster', cri: 'scream shout yell', cristal: 'crystal', crypte: 'crypt tomb', cuisine: 'kitchen cooking',
  danse: 'dance', demon: 'demon evil', des: 'dice', desert: 'desert', deverrou: 'unlock', donjon: 'dungeon', douleur: 'pain hurt', douche: 'shower', dragon: 'dragon roar', duel: 'duel',
  eau: 'water', ecrire: 'writing', ecriture: 'writing pencil', eglise: 'church', elfe: 'elf', enclume: 'anvil hammer', enfant: 'child children', enfer: 'hell', epee: 'sword swords blade', epique: 'epic', escalier: 'stairs', esprit: 'spirit ghost', eternu: 'sneeze', exploration: 'exploration explore', explosion: 'explosion explode',
  fantome: 'ghost', fee: 'fairy', femme: 'female woman', fenetre: 'window', fer: 'iron metal', ferme: 'farm', fete: 'festival party celebration', feu: 'fire campfire flame', feuille: 'leaves leaf', feux: 'fire fireworks', fleche: 'arrow', fleuve: 'river', flute: 'flute', foret: 'forest woods woodland', forge: 'anvil blacksmith hammer', foudre: 'lightning thunder', foule: 'crowd', fouet: 'whip', fracas: 'crash smash', fuite: 'chase escape',
  galop: 'gallop galloping', geant: 'giant', gemiss: 'moan groan', glace: 'ice frozen', gobelin: 'goblin', gong: 'gong', goutte: 'drip dripping drops', grenouille: 'frog frogs', grillon: 'cricket crickets', grince: 'creak creaking squeak squeaky', grogne: 'growl', grotte: 'cave', guerre: 'war', guerrier: 'warrior', guitare: 'guitar',
  hache: 'axe chop', hante: 'haunted', harpe: 'harp', hero: 'hero heroic', hibou: 'owl', hiver: 'winter snow', homme: 'male man', horloge: 'clock', horreur: 'horror creepy', hurle: 'howl scream', incendie: 'fire', insecte: 'insect insects bug', invoc: 'summon', jungle: 'jungle', lac: 'lake', lame: 'blade sword', loup: 'wolf howl', luth: 'lute',
  machine: 'machine', magie: 'magic spell', magique: 'magic magical spell', maison: 'house home', malefi: 'evil', marais: 'swamp', marche: 'market walk walking march', marteau: 'hammer', medieval: 'medieval', menace: 'menace threat', mer: 'sea ocean', metal: 'metal metallic', meute: 'pack wolf', monstre: 'monster', montagne: 'mountain', mort: 'death dead die', mouche: 'fly flies', mouette: 'seagull gull', mouton: 'sheep', moulin: 'mill', mur: 'wall', murmure: 'whisper murmur', musique: 'music theme', mystere: 'mystery', mysteri: 'mysterious mystery',
  naufrage: 'sinking ship', navire: 'ship', neige: 'snow', noir: 'dark', nuit: 'night', oiseau: 'bird birds', ombre: 'shadow shade', orage: 'thunder storm thunderstorm', orc: 'orc', orgue: 'organ', os: 'bone bones', ours: 'bear',
  paix: 'peaceful', papier: 'paper', parchemin: 'paper scroll', pas: 'footstep footsteps steps', peur: 'fear scary horror', piano: 'piano', piece: 'coin coins', piege: 'trap', pierre: 'stone rock', pirate: 'pirate', plage: 'beach', pluie: 'rain', plonge: 'splash dive', poing: 'punch', pont: 'bridge', port: 'harbor harbour port', porte: 'door', portail: 'portal gate', potion: 'potion bottle bubble', poulet: 'chicken', poule: 'chicken hen', poursuite: 'chase pursuit', prairie: 'grassland meadow', pretre: 'priest',
  rat: 'rat mouse', repos: 'rest sleep', respir: 'breath breathing', rire: 'laugh laughter laughing cackle', riviere: 'river', roi: 'king', rocher: 'boulder rock', roue: 'wheel', rouet: 'wheel', rugi: 'roar', ruine: 'ruins', ruisseau: 'stream creek brook', sable: 'sand', sang: 'blood', serpent: 'snake hiss', serrure: 'lock', siffle: 'whistle whoosh', silence: 'silence quiet', singe: 'monkey', soin: 'heal healing cure', sombre: 'dark', sorcier: 'witch wizard cackle', sort: 'spell magic', souffle: 'breath blow whoosh', souterrain: 'underground', spectre: 'ghost shade', squelette: 'skeleton bones',
  tambour: 'drum drums', taverne: 'tavern inn pub', tempete: 'storm', temple: 'temple', tenebr: 'darkness dark', tension: 'tension suspense', terreur: 'terror horror', tir: 'shot shoot', tombe: 'tomb fall', tonnerre: 'thunder', torche: 'torch', toux: 'cough coughing', tousse: 'cough', train: 'train', tremble: 'earthquake rumble', triste: 'sad', tristesse: 'sad sadness', troll: 'troll', trompette: 'trumpet horn', vache: 'cow', vague: 'wave waves', vaisseau: 'spaceship ship', vampire: 'vampire', vent: 'wind', verre: 'glass', verrou: 'lock', victoire: 'victory fanfare', viking: 'viking', village: 'village town', ville: 'town city', violon: 'violin', voix: 'voice', voyage: 'travel journey', zombie: 'zombie',
};

const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'et', 'a', 'au', 'aux', 'en', 'dans', 'sur', 'l', 'd', 'qui', 'the', 'of', 'son', 'sons']);

/** Mot tapé → formes à chercher (le mot lui-même et ses traductions). */
export function expandWord(word: string): string[] {
  const w = foldText(word);
  const singular = w.length > 3 ? w.replace(/[sx]$/, '') : w;
  // Toujours deux formes en tête (même identiques) : le rang de la première traduction est alors fixe.
  const out = [w, singular];
  for (const [root, en] of Object.entries(LEXICON)) {
    // Racine courte : mot exact, pour que « mer » ne trouve pas « merci ».
    if (singular === root || w === root || (root.length >= 5 && w.startsWith(root))) out.push(...en.split(' ').filter((x, i) => i === 0 || !out.includes(x)));
  }
  return out;
}

export function parseQuery(query: string): string[][] {
  const words = foldText(query).split(/[^a-z0-9]+/).filter(Boolean);
  const useful = words.filter((w) => !STOP.has(w));
  // « dés » tout seul est une vraie recherche.
  return (useful.length ? useful : words).map(expandWord);
}

/** 0 = pas trouvé. Le titre compte plus que les mots-clés, un mot entier plus qu'un morceau. */
export function scoreText(groups: string[][], title: string, extra = ''): number {
  const t = ` ${foldText(title).replace(/[^a-z0-9]+/g, ' ')} `;
  const e = ` ${foldText(extra).replace(/[^a-z0-9]+/g, ' ')} `;
  let total = 0;
  for (const g of groups) {
    let best = 0;
    // Le mot tapé et sa première traduction passent avant les mots voisins (« dragon » avant « roar »).
    g.forEach((w, rank) => {
      if (t.includes(` ${w} `)) best = Math.max(best, rank < 3 ? 10 : 7);
      else if (e.includes(` ${w} `)) best = Math.max(best, 5);
      else if (w.length > 3 && t.includes(` ${w}`)) best = Math.max(best, 4);
      else if (w.length > 3 && e.includes(` ${w}`)) best = Math.max(best, 2);
    });
    if (!best) return 0;
    total += best;
  }
  return total;
}
