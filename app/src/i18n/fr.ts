/**
 * Textes de l'interface, en français. Regroupés ici pour pouvoir ajouter l'anglais plus tard (cahier 7.7).
 * Les textes très locaux à un écran restent pour l'instant dans leur composant ; on les déplacera ici
 * au fur et à mesure.
 */
export const fr = {
  appName: 'Squelette',
  accroche: 'Une table de jeu de rôle en ligne, compatible 5e.',
  creerTable: 'Créer une table',
  rejoindreTable: 'Rejoindre une table',
  importer: 'Importer une campagne',
  tablesRecentes: 'Tables récentes de ce navigateur',
  entrer: 'Entrer',
  pseudo: 'Ton pseudo',
  couleur: 'Couleur de ton pseudo',
  nomTable: 'Nom de la table',
  lienInvitation: "Lien d'invitation, à envoyer aux joueurs",
  lienMJ: 'Ton lien MJ',
  nePasPartager: 'Ne partage pas ce lien : il donne les droits de MJ.',
  roles: { mj: 'MJ', joueur: 'Joueur', spectateur: 'Spectateur' } as Record<string, string>,
  camps: { pj: 'Personnage joueur', allie: 'Allié', ennemi: 'Ennemi', neutre: 'PNJ neutre' } as Record<string, string>,
  effets: { fumee: 'Fumée', eclat: 'Éclat', aucun: 'Aucun' } as Record<string, string>,
  connexion: { 'en-ligne': 'En ligne', connexion: 'Connexion…', 'hors-ligne': 'Hors ligne, les changements seront envoyés au retour' } as Record<string, string>,
  erreurs: {
    'hors-ligne': "Le serveur ne répond pas. Vérifie ta connexion, puis réessaie.",
    'pseudo-pris': "Ce pseudo est déjà pris à cette table. Si c'est bien toi sur un autre appareil, demande au MJ ton lien de siège. Sinon, choisis un autre pseudo.",
    'pseudo-vide': 'Choisis un pseudo.',
    'table-pleine': 'Cette table est complète (8 participants au plus).',
    'table-inconnue': "Cette table n'existe pas, ou le lien est incomplet.",
    'reserve-au-mj': 'Seul le MJ peut faire cela.',
    session: 'Les rôles sont verrouillés pendant la séance. Finis la séance pour les changer.',
    'fichier-trop-gros': 'Fichier trop lourd : 25 Mo au plus pour une image.',
    'type-non-gere': 'Format non reconnu. Images : PNG, JPG ou WebP.',
    'trop-d-envois': "Trop d'envois en peu de temps. Attends quelques minutes.",
    'stockage-plein': "L'espace de cette table est plein.",
    'fichier-invalide': "Ce fichier n'est pas une campagne Squelette valide.",
  } as Record<string, string>,
};

export function errText(code: string): string {
  return fr.erreurs[code] ?? `Une erreur est survenue (${code}).`;
}
