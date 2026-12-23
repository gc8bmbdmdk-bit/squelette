/**
 * IA simulée, pour les tests et le développement (variable AI_MOCK=1, jamais en ligne).
 * Renvoie des réponses fixes, au fil de l'eau, avec une consommation fictive.
 */
import { costUsd, type AiRequest, type GenAct, type MapPlan } from '@squelette/shared';
import type { AiResult } from './ai-types';

const scene = (nom: string, aLire: string, combat?: { nom: string; creatures: { id: string; nombre: number }[] }) => ({
  nom,
  aLire,
  siLesJoueurs: `Si les joueurs fouillent : ils trouvent une trace fraîche.\nSi les joueurs attendent : la situation s'aggrave.`,
  rencontre: combat ?? { nom: '', creatures: [] },
});

const ACTE: GenAct = {
  titre: 'Les cendres de Corne-Noire',
  accroche: "Une cloche sonne seule au milieu de la nuit : la gardienne du beffroi a disparu, et c'est aux personnages qu'on vient demander de l'aide.",
  enjeu: "Si personne n'agit, le culte rallume le brasier ancien à la prochaine lune et Corne-Noire brûle.",
  antagoniste: {
    nom: 'Ossian le Cendreux',
    description: 'Un ancien prêtre au visage marqué par le feu.',
    motivation: 'Il croit que seul le feu purifiera la ville qui a laissé mourir sa sœur.',
    secret: "Sa sœur est vivante : c'est la gardienne disparue.",
  },
  lieux: [
    { nom: 'Corne-Noire', type: 'ville', description: 'Une ville de pierre noire sous la pluie.', scenes: [scene('Le beffroi muet', 'La pluie ruisselle sur les pierres noires. Là-haut, la cloche se balance encore, sans personne pour la tirer.')] },
    {
      nom: 'La route des Saules',
      type: 'voyage',
      description: 'Un chemin boueux entre des saules pleureurs.',
      scenes: [scene('Embuscade sous les saules', 'Les branches frémissent sans vent. Des yeux brillent dans les fourrés.', { nom: 'Loups affamés', creatures: [{ id: 'wolf', nombre: 4 }] })],
    },
    { nom: 'Le marché aux cendres', type: 'quartier', description: 'Un marché nocturne où tout se vend.', scenes: [scene('La marchande de secrets', "Entre deux étals de lanternes, une femme voilée vous fait signe d'approcher.")] },
    {
      nom: 'La crypte du brasier',
      type: 'donjon',
      description: 'Une crypte sous la ville, chaude comme un four.',
      scenes: [
        scene('Les gardiens de la crypte', "L'air brûle vos poumons. Des silhouettes se lèvent entre les tombeaux.", { nom: 'Goules de la crypte', creatures: [{ id: 'ghoul', nombre: 3 }] }),
        scene('Le brasier ancien', 'Au centre de la salle, un feu sans bois rugit. Ossian lève les bras.', { nom: 'Les géants du brasier', creatures: [{ id: 'hill-giant', nombre: 3 }] }),
      ],
    },
  ],
  liens: [
    { de: 'Corne-Noire', vers: 'La route des Saules', condition: '' },
    { de: 'La route des Saules', vers: 'Le marché aux cendres', condition: 'si les joueurs suivent la marchande' },
    { de: 'La route des Saules', vers: 'La crypte du brasier', condition: 'si les joueurs suivent les traces de cendre' },
    { de: 'Le marché aux cendres', vers: 'La crypte du brasier', condition: '' },
  ],
  pnj: [
    { nom: 'Vesna', role: 'Marchande de secrets', apparence: 'Voilée de gris, des bagues à chaque doigt.', motivation: 'Survivre et vendre cher.', secret: 'Elle renseigne le culte.', sait: "L'entrée de la crypte est sous le puits du marché.", lieu: 'Le marché aux cendres' },
    { nom: 'Corvin', role: 'Sonneur de cloche', apparence: 'Un vieil homme aux mains tremblantes.', motivation: 'Retrouver la gardienne.', secret: 'Il a vu Ossian la nuit de la disparition.', sait: 'Le culte se réunit à la nouvelle lune.', lieu: 'Corne-Noire' },
    { nom: 'Ossian le Cendreux', role: 'Antagoniste', apparence: 'Visage brûlé, voix douce.', motivation: 'Purifier la ville par le feu.', secret: 'Il épargne sa sœur.', sait: 'Tout du rituel.', lieu: 'La crypte du brasier' },
  ],
  recompenses: '300 pièces d’or, une potion de soins supérieure et la reconnaissance du conseil de Corne-Noire.',
  fin: "Si le brasier est éteint, la gardienne est libérée et révèle que d'autres cultes attendent. Sinon, la ville brûle et l'acte suivant commence dans les ruines.",
};

const CARTE: MapPlan = {
  lieu: 'donjon',
  largeur: 26,
  hauteur: 17,
  entree: 'ouest',
  sol: 'pave',
  ruisseau: 'aucun',
  salles: [
    { nom: 'Entrée', forme: 'rectangle', x: 1, y: 7, largeur: 4, hauteur: 4, objets: [{ type: 'torche', place: 'nord', nombre: 1 }, { type: 'gravats', place: 'coins', nombre: 1 }] },
    { nom: 'Nef des gisants', forme: 'rectangle', x: 7, y: 5, largeur: 9, hauteur: 7, objets: [{ type: 'gisant', place: 'centre', nombre: 1 }, { type: 'pilier', place: 'reparti', nombre: 6 }, { type: 'brasero', place: 'reparti', nombre: 2 }, { type: 'tapis', place: 'centre', nombre: 1 }] },
    { nom: 'Ossuaire', forme: 'rectangle', x: 8, y: 1, largeur: 6, hauteur: 3, objets: [{ type: 'os', place: 'reparti', nombre: 4 }, { type: 'torche', place: 'nord', nombre: 1 }] },
    { nom: 'Sanctuaire', forme: 'ronde', x: 18, y: 5, largeur: 7, hauteur: 7, objets: [{ type: 'cercle', place: 'centre', nombre: 1 }, { type: 'autel', place: 'centre', nombre: 1 }, { type: 'bougies', place: 'murs', nombre: 3 }, { type: 'sang', place: 'centre', nombre: 1 }] },
    { nom: 'Trésor', forme: 'rectangle', x: 10, y: 13, largeur: 4, hauteur: 3, objets: [{ type: 'coffre', place: 'sud', nombre: 1 }, { type: 'or', place: 'coins', nombre: 2 }] },
  ],
  passages: [
    { de: 'Entrée', vers: 'Nef des gisants', porte: 'porte' },
    { de: 'Nef des gisants', vers: 'Ossuaire', porte: 'aucune' },
    { de: 'Nef des gisants', vers: 'Sanctuaire', porte: 'verrouillee' },
    { de: 'Nef des gisants', vers: 'Trésor', porte: 'secrete' },
  ],
};

function answer(r: AiRequest): string {
  switch (r.task) {
    case 'acte':
      return JSON.stringify(ACTE, null, 1);
    case 'idees':
      return JSON.stringify({
        idees: [
          { titre: 'La sœur perdue', texte: `Pour « ${r.kind} » : l'antagoniste veut venger une sœur qu'il croit morte.` },
          { titre: 'La dette', texte: "Il doit une dette de sang à une puissance qui l'oblige à agir." },
          { titre: 'La prophétie', texte: 'Il croit sauver la ville en la détruisant, à cause d’une vieille prophétie.' },
        ],
      });
    case 'mentor':
      return "Un bon méchant agit pour une raison qu'il croit juste. Ossian, par exemple, veut purifier la ville qui a laissé mourir sa sœur : les joueurs peuvent le comprendre, et donc hésiter.";
    case 'souffleur':
      return `Variante (${r.kind}) : la pluie redouble, et dans le silence qui suit, vous entendez une cloche sonner une seule fois, très loin.`;
    case 'carte':
      return JSON.stringify(CARTE);
    case 'cible':
      if (r.kind === 'pnj') return JSON.stringify({ nom: 'Maître Aldric', role: 'Aubergiste', apparence: 'Un géant roux au tablier taché.', motivation: 'Protéger sa fille.', secret: 'Il cache un fugitif à la cave.', sait: 'Les cultistes passent par la ruelle des Tanneurs.', lieu: 'Corne-Noire' });
      if (r.kind === 'lieu') return JSON.stringify({ nom: 'Le moulin brûlé', type: 'ruine', description: 'Un moulin noirci au bord de la rivière.', scenes: [scene('Les ailes immobiles', 'Les ailes du moulin ne tournent plus. Une odeur de suie flotte encore.')] });
      if (r.kind === 'rencontre') return JSON.stringify({ nom: 'Les cultistes du pont', description: 'Des cultistes gardent le pont.', creatures: [{ id: 'cultist', nombre: 4 }, { id: 'cultist-fanatic', nombre: 1 }] });
      return JSON.stringify({ nom: 'Le serment des cendres', resume: 'Un ancien serment lie les familles nobles au culte.', etapes: [{ titre: 'La lettre', texte: 'Une lettre scellée de cendre.' }, { titre: 'Le procès', texte: 'Un noble est accusé.' }, { titre: 'La vérité', texte: 'Le conseil entier est lié.' }], secret: 'Le bourgmestre est le premier signataire.' });
  }
  return '';
}

export async function mockAnswer(r: AiRequest, model: string, onText: (d: string) => void): Promise<AiResult> {
  if (r.text?.includes('[erreur-test]')) throw new Error('mock');
  const text = answer(r);
  const step = Math.max(8, Math.ceil(text.length / 30));
  for (let i = 0; i < text.length; i += step) {
    onText(text.slice(i, i + step));
    await new Promise((res) => setTimeout(res, 25));
  }
  const input = 1500 + Math.round(((r.context?.length ?? 0) + (r.creatures?.length ?? 0)) / 3.2);
  const output = Math.round(text.length / 3) + 800;
  return { input, output, usd: costUsd(model, input, output), model };
}
