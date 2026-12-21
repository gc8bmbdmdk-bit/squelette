# Cahier des charges — « Squelette », table de JDR en ligne

_Version 1.1 · 21 décembre 2026 · à relire par Adam avant toute ligne de code_

Ce document décrit tout ce que Claude Code doit construire. Il réunit les décisions prises avec Adam le 21/12/2026, l'analyse technique ([recherche/analyse-vtt.md](analyse-vtt.md)) et les maquettes validées ([canevas des maquettes](https://claude.ai/artifact/GAn3Bai2hUo3sR59iuporj), ligne « Style retenu — Dark fantasy, Sang et argent », écrans `D-*`).

« Squelette » est le nom de travail affiché dans l'appli. Il pourra changer.

---

## Sommaire

0. Règles de travail pour Claude Code
1. Vision et principes
2. Contraintes décidées
3. Rôles et accès
4. Architecture technique
5. Identité visuelle
6. Fonctionnalités, écran par écran
7. Exigences transverses (performance, sécurité, coûts, langue, légal)
8. Ordre de construction et critères d'acceptation
9. Hors V1 et « à définir plus tard »
10. Questions encore ouvertes

---

## 0. Règles de travail pour Claude Code

1. **Journal obligatoire.** Le dépôt contient un fichier `CLAUDE.md` à la racine. Après chaque petite tâche (une fonction, un correctif, un choix technique), ajouter une ligne horodatée et résumée : ce qui a été fait, ce qui reste, les décisions prises. Ce journal sert à reprendre le travail sans contexte. Il contient aussi, en tête, un résumé court de l'architecture et des commandes utiles (installer, lancer, tester, déployer).
2. **Une étape à la fois.** On suit l'ordre de la section 8. Une étape n'est terminée que quand tous ses critères d'acceptation passent, testés dans un vrai navigateur, avec au moins deux navigateurs connectés à la même table (un MJ et un joueur). On ne commence pas l'étape suivante avant.
3. **Tests automatiques.** Chaque étape ajoute des tests : unitaires pour la logique (règles 5e, vision, dés, calculs), et de bout en bout (Playwright) pour les parcours clés à deux navigateurs.
4. **Pas de copie.** On s'inspire des fonctions d'Owlbear Rodeo, Foundry, Roll20 et PlanarAlly. On ne reprend ni leur code (sauf PlanarAlly, MIT, avec mention), ni leur interface, ni leurs visuels.
5. **Licences.** Seulement des bibliothèques MIT, Apache-2.0, BSD ou ISC. Pas de GSAP. Toute ressource (son, image, police) a une licence notée dans `CREDITS.md`.
6. **Maquettes = référence.** Le plateau MJ (`D-plateau`, et sa version `D-plateau-compact` à 85 %) est la référence visuelle complète. Les autres écrans `D-*` donnent la disposition et le contenu ; on leur applique les cadres ouvragés, médaillons et dalles du plateau MJ.
7. **Questions.** Si une règle de ce document est ambiguë ou impossible, Claude Code le note dans `CLAUDE.md`, choisit l'option la plus simple qui respecte l'esprit du document, et le signale dans le résumé de l'étape.
8. **Secrets.** Aucune clé d'API dans le dépôt ni dans le code envoyé au navigateur. Les clés vivent dans les secrets Cloudflare.

---

## 1. Vision et principes

**En une phrase :** une appli web tout-en-un pour jouer à des jeux de rôle compatibles 5e en ligne, chacun chez soi, avec un plateau vivant (jetons, brouillard, lumières, sons), des fiches qui racontent l'histoire des personnages, et une IA qui aide le MJ à écrire et à mener sa campagne.

**Ce qui la distingue des outils existants :**
- le **récit** est au centre : arcs de personnages avec étapes, secrets du MJ, journal de séance, univers relié (lieux, factions, PNJ) ;
- le **déroulé de campagne** : lieux reliés, scènes enchaînées, et un bouton « scène suivante » qui change d'un coup la carte, le brouillard, la musique et les jetons ;
- l'**IA comme partenaire du MJ** : génération complète, écriture guidée par un mentor, ou simple coup de pouce, et un souffleur pendant la partie ;
- un **débutant complet** doit pouvoir mener une partie.

**Principes de conception :**
- **V1 complète**, pas un produit minimal. Toutes les fonctions de ce document font partie de la V1. Les bugs seront traités après.
- **Simple pour le MJ** : chaque action fréquente se fait en un ou deux clics, au clavier si possible.
- **Plaisant** : animations soignées, sons, transitions en fondu. On doit « kiffer ».
- **Le MJ reste aux commandes** : tout ce que l'IA produit est un brouillon modifiable, rien n'est montré aux joueurs sans action du MJ.

---

## 2. Contraintes décidées

| Sujet | Décision |
|---|---|
| Mode de jeu | **Uniquement en ligne**, chaque joueur chez lui. Jamais de mode « tous autour d'un écran ». Le multijoueur temps réel est donc la base de tout. |
| Appareils | **Ordinateur** en priorité. **Tablette** utilisable (écran tactile, 1024 px de large minimum). **Pas de téléphone** : aucune adaptation pour petit écran. Sous 900 px de large, afficher un message « Squelette se joue sur ordinateur ou tablette ». |
| Navigateurs | Chrome, Edge, Firefox et Safari récents (deux dernières versions). |
| Comptes | **Aucun compte, aucun mot de passe.** Les joueurs entrent un simple pseudo. Voir la section 3 pour l'identification du MJ. |
| Hébergement | Site statique sur **GitHub Pages** + serveur sur **Cloudflare Workers en offre gratuite** (Durable Objects pour la synchro, R2 pour les fichiers). |
| Dépôt | **Nouveau dépôt GitHub** dédié au projet, qui contient tout (site, serveur, données SRD, documentation). |
| Règles | **Règles 2024** de la 5e, via le **SRD 5.2.1** sous licence CC-BY-4.0 (choix d'Adam, 21/12). Jamais la marque « Dungeons & Dragons » ni « D&D » dans l'appli ; on peut écrire « compatible 5e ». |
| Langue | Interface en **français**. Version du SRD et traduction : voir questions ouvertes. |
| Coût | Tout doit tenir dans les offres gratuites, sauf l'IA, payée à l'usage avec la clé d'Adam. |

---

## 3. Rôles et accès

### 3.1 Les rôles
- **MJ** : voit et modifie tout. Il peut y avoir un seul MJ actif par table.
- **Joueur** : contrôle ses propres jetons et sa fiche, voit uniquement ce que ses jetons voient, lance des dés, écrit dans le chat.
- **Spectateur** (optionnel, simple) : voit la vue joueurs commune sans rien contrôler. Utile pour montrer l'appli à quelqu'un.

### 3.2 Rejoindre une table, sans compte
1. Le MJ clique sur « Créer une table ». Le serveur crée une table avec un identifiant long et impossible à deviner.
2. Le navigateur du MJ reçoit une **clé MJ secrète**, gardée dans le stockage local. Ce n'est pas un mot de passe : l'utilisateur ne la tape jamais.
3. L'appli affiche deux liens :
   - le **lien d'invitation** à envoyer aux joueurs ;
   - le **lien MJ** (contient la clé MJ), à garder pour reprendre la table depuis un autre ordinateur ou après avoir vidé le cache du navigateur. Bouton « Copier » et avertissement : « Ne partage pas ce lien. »
   - **Rappel de sauvegarde du lien MJ** : à la création, une fenêtre bloquante demande au MJ de mettre son lien MJ de côté (boutons « Copier le lien », « Télécharger un fichier de secours » contenant le lien, puis case « J'ai mis mon lien MJ en lieu sûr » avant de continuer). Tant que le MJ n'a pas confirmé, un bandeau discret le lui rappelle à chaque ouverture. Le lien MJ reste toujours accessible dans les options.
4. Un joueur ouvre le lien d'invitation, tape un **pseudo**, et entre. Son navigateur garde une clé de joueur locale, pour qu'il retrouve son personnage et son pseudo à la prochaine séance.
5. Si un pseudo est déjà pris à la table, l'appli propose de « reprendre ce siège » (si c'est le même navigateur) ou de choisir un autre pseudo. Le MJ peut réattribuer un siège à quelqu'un (nouvel ordinateur d'un joueur).

### 3.3 Changer le rôle de quelqu'un
- Le MJ peut, depuis la liste des participants, passer un joueur en MJ (et lui-même en joueur), ou un joueur en spectateur. Utile pour faire découvrir le rôle de MJ.
- **Verrou de campagne** : quand une campagne est « en cours de séance » (bouton « Commencer la séance » / « Finir la séance »), les rôles sont verrouillés. On ne peut les changer qu'en dehors d'une séance.
- Un changement de rôle transfère la clé MJ au nouveau MJ. L'ancien MJ perd l'accès aux secrets.
- Le MJ peut exclure un participant.

---

## 4. Architecture technique

### 4.1 Briques (toutes sous licence libre)

| Couche | Choix |
|---|---|
| Langage | TypeScript partout (site et serveur) |
| Build | Vite |
| Interface | React 19 + Zustand (état local de l'interface) |
| Plateau | PixiJS 8 + pixi-viewport |
| Vision | Polygone de visibilité (visibility-polygon, ou code maison inspiré de PlanarAlly, MIT) |
| Données partagées | Yjs, avec y-indexeddb pour le cache local |
| Serveur de synchro | Cloudflare Workers + Durable Objects + y-partyserver |
| Fichiers (cartes, images, sons) | Cloudflare R2, envoyés par le Worker |
| Audio | Howler.js |
| Dés | @3d-dice/dice-box (3D) + @dice-roller/rpg-dice-roller (formules) |
| Animations d'interface | Motion |
| Tests | Vitest + Playwright |

### 4.2 Organisation du dépôt (monorepo)
```
/app        le site (Vite + React + PixiJS)
/server     le Worker Cloudflare (synchro, fichiers, IA)
/shared     types, modèle de données, règles 5e, calculs communs
/data/srd   données du SRD en JSON (classes, espèces, sorts, monstres, objets)
/plugins    modules d'exemple
/docs       ce cahier des charges, notes d'architecture
CLAUDE.md   journal de travail
CREDITS.md  licences des ressources et attribution SRD
```

### 4.3 Déploiement
- **Site** : GitHub Actions construit `/app` et le publie sur GitHub Pages à chaque push sur la branche principale.
- **Serveur** : GitHub Actions déploie `/server` avec Wrangler (jeton Cloudflare dans les secrets GitHub). Un fichier `docs/installation.md` explique pas à pas à Adam comment créer son compte Cloudflare, le bucket R2 et entrer sa clé d'IA.
- Un environnement local de développement (`npm run dev`) lance le site et le Worker ensemble.

### 4.4 Modèle de données et confidentialité
Chaque table est un Durable Object. Les données de la table sont réparties en **plusieurs documents Yjs**, pour que les joueurs ne reçoivent jamais ce qu'ils ne doivent pas voir :

| Document | Qui le reçoit | Contenu |
|---|---|---|
| `public` | tout le monde | scène active, carte, murs, jetons visibles, PV approximatifs des ennemis (« semble blessée »), initiative, chat, jets publics, sons en cours, zones explorées par joueur |
| `mj` | MJ seul | jetons cachés, fiches complètes des ennemis et PNJ, secrets, notes MJ, souffleur, déroulé, atelier, scènes à venir, jets cachés |
| `joueur:<id>` | ce joueur et le MJ | sa fiche complète, ses handouts, ses notes privées |
| `univers` | MJ, et parties « connues des joueurs » copiées dans `public` | lieux, factions, PNJ, objets, chronologie |

Le serveur vérifie la clé de chaque connexion et ne sert que les documents autorisés. Le brouillard est calculé dans le navigateur à partir des murs (publics) ; c'est un compromis acceptable entre amis. En revanche, **un jeton caché par le MJ n'existe que dans `mj`** et n'est jamais envoyé aux joueurs.

Les fichiers lourds (cartes, images, sons) vont sur R2. Yjs ne stocke que leurs liens. Les liens R2 sont signés et liés à la table.

### 4.5 Sauvegarde
- **Les campagnes vivent sur le serveur**, pas dans le navigateur. Le Durable Object garde l'état de la table en continu, et les fichiers sont sur R2. Le cache local (y-indexeddb) n'est qu'une copie pour la vitesse et les coupures réseau.
- **Seule la clé MJ (et la clé de joueur) est stockée dans le navigateur.** Si le MJ vide le cache de son navigateur, il ne perd aucune donnée : il rouvre son lien MJ (ou son fichier de secours) et retrouve tout. Sans lien MJ ni fichier de secours, la table n'est plus accessible en tant que MJ : c'est pourquoi l'appli insiste pour qu'il le sauvegarde (3.2), et propose l'export.
- Même chose pour un joueur : s'il vide son cache, il rouvre le lien d'invitation, retape son pseudo, et le MJ lui réattribue son siège si besoin.
- **Export** d'une campagne complète en un fichier `.squelette` (archive ZIP : JSON + images + sons), et **import** dans une nouvelle table. Bouton « Exporter la campagne » bien visible dans les options du MJ et dans l'onglet Campagne. À la fin de chaque séance (« Finir la séance »), l'appli propose l'export en un clic. Le fichier exporté contient aussi le lien MJ, pour servir de sauvegarde complète.
- Sauvegarde automatique d'un instantané par séance (garder les 10 derniers), restaurable par le MJ.

---

## 5. Identité visuelle

### 5.1 Style retenu : Dark fantasy, palette « Sang et argent »

| Rôle | Couleur |
|---|---|
| Fond | `#09090b` (noir pur) |
| Panneaux | `#141417` |
| Cadres métal | `#6c6f76` |
| Argent (titres, bordures nobles) | `#d3d6db` |
| Rouge vif (action, danger, ennemis) | `#c8143a` |
| Rouge sombre (fonds d'accent) | `#5e0819` |
| Texte | `#e9eaec` |
| Texte secondaire | `#9a9ca3` |

- **Polices** : Cinzel pour les titres et les noms, Crimson Pro pour le texte. Hébergées avec le site (pas d'appel externe en jeu).
- **Composants** : cadres en métal ouvragé avec coins travaillés, boutons biseautés, jetons en **médaillons** (anneau métallique, anneau de couleur selon le camp), dalles pour les listes, barres de PV rouges.
- **Lumière** : clair de lune blanc et lueur de torche sur la carte.
- Tout le texte respecte un contraste d'au moins 4,5:1.

### 5.2 À éviter absolument (le style « généré par IA »)
Dégradés violets, cartes à coins très arrondis partout, emojis, micro-libellés en capitales espacées à chaque coin, boîtes à filet de 1 px autour de tout, mises en page symétriques et sages. Les icônes sont dessinées (SVG), jamais des emojis.

### 5.3 Échelle de l'interface
- Réglage **« Échelle de l'interface »** de 80 à 125 %, séparé du zoom de la carte, avec deux préréglages : **Compact (85 %, par défaut)** et Confort (100 %).
- Le texte n'est jamais affiché sous environ 13 px réels.
- Panneaux repliables : la carte peut occuper presque tout l'écran.

### 5.4 Icônes et images importables
- Le MJ peut **importer son propre jeu d'icônes** (SVG ou PNG) pour les outils, et remplacer chaque icône une à une.
- Chaque jeton utilise une image importée par le MJ ou le joueur (voir 6.4).

### 5.5 Mouvement
- Transitions en fondu (changement de scène, ouverture de panneau) entre 150 et 400 ms.
- Tout effet de mouvement respecte le réglage système « réduire les animations ».

---

## 6. Fonctionnalités, écran par écran

Chaque section indique la maquette de référence. « MJ » ou « joueur » précise qui a accès.

### 6.1 Écran d'entrée et accueil
- **Écran d'entrée animé** avec le nom de l'appli : **à définir plus tard** avec Adam. En attendant, un écran sobre avec le nom en Cinzel et un fondu.
- **Accueil** : « Créer une table » et « Rejoindre une table » (coller un lien), liste des tables récentes de ce navigateur.
- **Rejoindre** : champ pseudo, choix d'une couleur de pseudo, bouton « Entrer ».
- **Salle d'attente** (avant la séance) : liste des participants et de leurs rôles, personnages attribués, bouton du MJ « Commencer la séance ».

### 6.2 Navigation générale
Barre principale (maquettes `D-creation`, `D-campagne`) : **Plateau · Personnages · Campagne · Sons · Bibliothèque**, plus Options. Les joueurs voient seulement Plateau et Personnages (le leur). Raccourcis clavier affichables avec la touche `?`.

### 6.3 Plateau du MJ — maquettes `D-plateau`, `D-plateau-compact`
- **Carte** : import d'une image (PNG, JPG, WebP, jusqu'à 25 Mo), zoom et défilement fluides (molette, pincement sur tablette), recadrage.
- **Grille** : carrée ou hexagonale, ou sans grille ; taille de case réglable ; alignement sur la carte en deux clics ; unité (1 case = 1,5 m par défaut) ; mesure de distance à la règle.
- **Calques** : carte, décors, jetons, effets, MJ seul (notes posées sur la carte).
- **Barre d'en-tête** : nom de la scène et du lieu (« Ruines de la tour de guet · Les Marches de Velmire, nuit et pluie fine »), curseurs rapides des ambiances en cours (Pluie, Feu, Loups), bouton **Vue joueurs** (le MJ voit exactement ce que voit un joueur choisi, ou tous), bouton **Scène suivante**.
- **Panneau de fiche** à droite pour le jeton sélectionné (voir 6.9).
- **Bandeau d'initiative** en bas (voir 6.12).
- **Outils** : sélection, mesure, murs, portes, brouillard manuel, lumières, zones sonores, dessin libre et formes (cercle, cône, ligne pour les zones de sort), pointeur (« ping » visible par tous).
- **Plusieurs scènes** par campagne ; chaque scène a sa carte, ses murs, son brouillard, ses lumières, ses jetons, sa musique.

### 6.4 Jetons et formes
- Types : **PJ**, **allié**, **ennemi**, **PNJ neutre**. Le camp se voit à l'anneau du médaillon.
- Ajout par glisser-déposer : depuis la bibliothèque (crée le jeton et sa fiche), depuis un fichier image, ou depuis la liste des personnages.
- Taille selon la catégorie 5e (TP à Gig), rotation, verrouillage, visibilité (caché du MJ seul / visible).
- Barre de PV sur le jeton : exacte pour le MJ et le propriétaire, approximative pour les autres (« indemne », « blessé », « en sang », « à terre »).
- Étiquette de nom, pastilles d'état (empoisonné, concentré…), pastille « note du souffleur » (MJ seul).
- **Formes** : chaque jeton a plusieurs formes (Normale, Combat, Ours… autant qu'on veut), chacune avec sa propre image. Clic droit sur le jeton → **Changer de forme** : l'image change sur le plateau avec un **effet de transformation** au choix (fumée, éclat, aucun). Option par forme : « Changer aussi la fiche » (PV, CA, vitesse, attaques propres à la forme, par exemple une forme sauvage de druide).
- Clic droit aussi : dupliquer, cacher/révéler, donner le contrôle à un joueur, ouvrir la fiche, supprimer.
- Groupes : déplacer plusieurs jetons ensemble ; « 2 loups (cachés) » gérés comme un groupe.

### 6.5 Déplacement animé
- Le jeton **glisse** le long de son trajet (pas de téléportation), avec une légère traînée et un son de pas optionnel.
- Le trajet suit le chemin tracé (glisser, ou clics successifs pour un chemin en plusieurs segments).
- Le jeton **ne traverse pas les murs** pour les joueurs (le MJ peut passer outre).
- Pendant le combat, affichage du **mouvement restant** (« il lui reste 3 m »), décompté selon la vitesse.
- Tous les participants voient l'animation en même temps (latence cible : moins de 200 ms).

### 6.6 Murs, portes, brouillard et vision
- **Murs** : le MJ trace des segments (clic par clic, accroche aux extrémités, à la grille, touche Maj pour les angles droits). Types : mur plein, **mur transparent** (fenêtre : bloque le passage mais pas la vue), **mur bloquant la vue mais pas le passage** (rideau, végétation dense).
- **Portes** : un segment qui s'ouvre ou se ferme d'un clic (MJ, et joueur adjacent si le MJ le permet). Porte verrouillée. Son de porte optionnel.
- **Vision par jeton** : chaque jeton a une distance de vue (ex. 12 m), une vision dans le noir (5e), et un champ de vision calculé selon les murs, avec ombres portées.
- **Brouillard dynamique** : le joueur voit uniquement l'union de ce que voient ses jetons. Les zones **déjà explorées** restent visibles en gris assombri, sans les jetons qui s'y trouvent.
- **Opacité du brouillard** réglable par scène (de noir total à voile léger), et pour le MJ une opacité séparée (il voit à travers).
- **Brouillard manuel** : le MJ peint ou efface des zones révélées ou cachées (pinceau, rectangle, polygone), pour les cartes sans murs.
- **Réinitialiser** l'exploration d'une scène.
- Option (pas obligatoire en V1, voir 6.19) : import de murs depuis un fichier Universal VTT (`.dd2vtt`, `.uvtt`) et détection automatique des murs.

### 6.7 Lumières, jour et nuit, météo
- **Sources de lumière** posées sur la carte ou attachées à un jeton (la « Lanterne de Brann, 12 m, ombres portées »). Rayon de lumière vive et de pénombre, couleur, scintillement (torche).
- La lumière interagit avec la vision : un jeton sans vision dans le noir ne voit dans le noir que les zones éclairées.
- **Cycle jour-nuit** : curseur « Jour ↔ nuit » qui assombrit et teinte la carte, avec transition animée. Préréglages : aube, jour, crépuscule, nuit.
- **Effets d'ambiance** visuels légers sur la carte : pluie, brouillard qui dérive, braises. Activables par scène.

### 6.8 Vue joueur — maquette `D-joueur`
- Même plateau, avec le brouillard du joueur, **sans** jetons cachés, secrets ni notes MJ.
- Ennemis sans PV exacts (« semble blessée »), avec la distance (« à 16 m · à portée de ton arc »).
- Bandeau **« À toi de jouer »** quand c'est son tour, avec ce qu'il lui reste : mouvement, action, action bonus. Bouton « Finir mon tour ».
- **Mon personnage** à droite : PV, CA, vitesse, onglets Actions · Sorts · Histoire · Arcs. Les actions sont **cliquables** (« Tirer » lance l'attaque et les dégâts), emplacements de sorts cochables.
- **Fil de la table** : jets de dés et chat, messages du MJ (« Un hurlement répond, tout près. »), champ « Écrire à la table… ».
- Volume personnel de la musique et des sons.
- Outils réduits : déplacer ses jetons, mesurer, pointer (ping).

### 6.9 Fiches de personnage et de créature
Valables pour PJ, alliés, ennemis et PNJ. Onglets (maquettes `D-plateau`, `D-mj-outils`, `D-souffleur`) :
- **Combat** : PV actuels / max, PV temporaires, CA, vitesse, initiative, caractéristiques et modificateurs, jets de sauvegarde, compétences, attaques et sorts (avec bouton « Lancer »), capacités à usage limité (« Appel de la meute · 1/jour »), résistances, sens. Boutons rapides **Dégâts** / **Soin** avec un champ numérique.
- **Histoire** : « Ce que les joueurs savent » (visible par les joueurs) et **Secret, visible par le MJ**. Portrait.
- **Arcs** : un ou plusieurs grands arcs, chacun avec ses **étapes** (ex. « La meute ou le frère : Exil → Rencontre → Trahison ? → Sort », étape 2 sur 4), l'étape en cours, et une **évolution possible** (« Alliée si Corvin est épargné : elle rejoint le groupe comme PNJ »). Indicateur « grosse évolution prévue / atteinte ».
- **Notes MJ** : texte libre, jamais visible des joueurs.
- Bouton **Révéler aux joueurs** : choisir quelles parties d'une fiche deviennent visibles.
- Liens vers l'univers : origine, faction, lieu, relations avec d'autres personnages.
- Fiches de PJ : le joueur modifie la sienne (PV, emplacements, inventaire, notes), le MJ voit et modifie tout.
- **Montée de niveau** guidée (choix de la classe, PV, nouvelles capacités et sorts selon le SRD).

### 6.10 Création de personnage — maquette `D-creation`
Assistant en **7 étapes**, avec une colonne d'aperçu du personnage qui se remplit au fur et à mesure :
1. **Univers** : à quelle campagne et quel univers il appartient.
2. **Espèce** (SRD).
3. **Classe** (SRD), avec sa sous-classe au niveau voulu.
4. **Historique** (SRD).
5. **Caractéristiques** : tableau standard (15, 14, 13, 12, 10, 8), achat de points, ou jets 4d6 (en gardant les trois meilleurs, lancés avec les dés 3D). Modificateurs calculés automatiquement, bonus d'historique appliqués. Conseil contextuel (« la Sagesse règle tes sorts… »).
6. **Équipement** de départ (options de la classe et de l'historique).
7. **Histoire et arcs** : portrait, histoire, place dans l'univers (« Né sous la Forge-Basse de Velmire, fidèle au Temple du Houx, doit la vie à Isaure »), premier arc.
- Calcul automatique : PV, CA, DD des sorts, bonus de maîtrise, compétences, sorts connus ou préparés.
- Brouillon enregistré à chaque changement ; on peut revenir à n'importe quelle étape.
- Le MJ peut créer un personnage pour un joueur, ou laisser le joueur le créer depuis sa vue.
- Contenu maison : le MJ peut ajouter ses propres espèces, classes, historiques, sorts (même format JSON que le SRD), voir 6.14.

### 6.11 Campagne, univers et journal — maquette `D-campagne`
- **Univers** : lieux, factions, PNJ, objets et reliques, handouts, arcs. Chaque élément a une fiche (texte, image, liens vers les autres) et un réglage « connu des joueurs » ou « secret ».
- **Campagne** rattachée à un univers : actes, séances (« Séance 12 · La tour de guet »), séance à préparer.
- **Chronologie** des événements marquants (« Incendie de Corne-Noire → Corvin disparaît → Pacte avec la Guilde »).
- **Journal de séance** horodaté : notes du MJ, chacune marquée « connu des joueurs » ou « secret ». Le plateau y ajoute **automatiquement** les événements : jets importants, créatures vaincues, handouts envoyés, butin, arcs avancés.
- Les joueurs voient un résumé de séance composé uniquement des notes « connues des joueurs ».
- Panneau **Générer** (IA) : voir 6.17.

### 6.12 Dés, initiative et états
- **Dés 3D** animés pour tous les participants, avec un son. Formules libres (`2d6+3`, `1d20` avec avantage ou désavantage, `4d6kh3`).
- Jets **publics**, **cachés** (MJ seul : « Dernier jet, visible par toi seul ») ou **privés** (joueur et MJ).
- Jets lancés depuis les fiches (attaque, dégâts, sauvegarde, compétence) avec le bon bonus. Critiques signalés.
- **Initiative** : « Lancer l'initiative » pour tous les jetons de la scène (bonus de chacun, groupes de monstres sur un seul jet si on veut), ordre dans le bandeau du bas, tour en surbrillance, **Tour suivant**, numéro de round. Ajouter ou retirer un combattant en cours de combat. Jetons cachés présents dans l'ordre pour le MJ seulement.
- **États** 5e (empoisonné, à terre, agrippé, effrayé, aveuglé, etc.) et effets libres, avec **durée** en rounds (« Empoisonnée · 2 tours ») ou concentration. La durée se décompte automatiquement à chaque tour ; un message prévient à la fin. Les états s'affichent en pastilles sur le jeton.

### 6.13 Handouts et chat
- **Handout** : image ou texte (lettre, plan, portrait). Le MJ choisit à qui le **montrer** (un ou plusieurs joueurs, ou tous), et l'**envoie en privé**. Le joueur le reçoit avec une animation et le retrouve ensuite dans ses documents.
- **Chat** de la table, avec messages privés (joueur ↔ MJ). Le MJ peut écrire « en narrateur » (texte mis en forme).

### 6.14 Bibliothèque — maquette `D-mj-outils`
- Onglets **Créatures · Objets · Sorts · Mes ajouts**, recherche et filtres (FP, type, niveau).
- **Glisser une créature sur la carte** crée le jeton, la fiche et les PV.
- Contenu SRD 5.2.1 (règles 2024), plus le contenu maison d'Adam, dans le même format.
- Éditeur simple pour créer ou dupliquer une créature, un objet, un sort.
- Import et export du contenu maison en JSON.

### 6.15 Sons et musique — maquette `D-sons`
- **Volume général** (MJ) et volume personnel (chaque participant).
- **Ambiances par scène** : chaque scène a une ambiance composée de plusieurs pistes (musique, ambiance, ponctuel). Changer de scène lance son ambiance **en fondu**.
- Pour chaque piste : boucle, fondu (en secondes), volume, et pour les sons ponctuels un intervalle aléatoire (« toutes les 40 à 90 s »). Une piste peut **suivre une source** (le feu suit la lanterne de Brann).
- **Zones sonores** dessinées sur la carte : son déclenché quand un jeton entre (une fois ou à chaque fois), ou volume selon la distance au jeton du joueur (chaque joueur entend selon la position de son personnage).
- **Bruitages** : boutons et touches 1 à 9 (« Hurlement », « Tonnerre »…), entendus par tous, même pendant le combat.
- **Import** de sons (MP3, OGG, WAV, 20 Mo max par fichier), stockés sur R2. Une petite bibliothèque de départ sous licence CC0, listée dans `CREDITS.md`.
- Le navigateur exige un clic avant de jouer du son : le premier clic sur « Entrer » débloque l'audio.

### 6.16 Déroulé de campagne — maquette `D-deroule`
- Onglets de la campagne : **Déroulé · Atelier · Journal**.
- **Carte de l'acte** : les lieux sous forme de cartes reliées, avec leur état (**joué**, **en cours**, **à venir**), leur type (ville, voyage, quartier, ruine), le nombre de scènes et de PNJ. Les **branches** montrent les chemins possibles selon les choix (« si Corvin est livré » / « si Corvin est protégé ») ; le chemin déjà pris est mis en valeur.
- **Lieu sélectionné** : liste de ses **scènes** numérotées, avec leur état, et pour chaque scène : carte, brouillard (dynamique, pourcentage déjà vu), opacité, musique, PNJ et jetons prévus, notes du souffleur.
- Bouton **« Passer à la scène suivante »** (ou à une branche choisie) : **carte, brouillard, lumières, musique et jetons changent ensemble, en fondu**, pour tout le monde.
- Glisser-déposer pour réordonner les scènes et relier les lieux.
- Indication de la durée de la séance en cours.

### 6.17 Atelier de campagne avec l'IA — maquettes `D-atelier`, `D-campagne`
Trois modes, au choix du MJ :
1. **Génère tout** : l'IA écrit l'acte ou la campagne entière à partir de quelques réponses (niveau et nombre de personnages, ton, durée, univers, idée de départ) : accroche, enjeu, antagoniste, lieux, scènes reliées avec branches, rencontres équilibrées, PNJ avec motivations et secrets, récompenses, fin d'acte. Le MJ relit et modifie.
2. **Écris avec moi** : le MJ écrit, et le **mentor** affiche ce qui manque.
3. **Coup de pouce** : l'IA n'intervient que quand le MJ clique sur « coup de pouce » à côté d'un élément.

**Le mentor** (pensé pour un débutant complet) :
- une liste de contrôle à 8 éléments : **Accroche, Enjeu, Antagoniste, Lieux, Scènes, Rencontres, Récompenses, Fin**, avec une jauge (« 5 sur 8 prêts ») ;
- des conseils concrets et expliqués (« Pourquoi Ossian agit-il ? Un méchant sans motivation devient un simple obstacle… ») avec des boutons d'action : « Propose-moi 3 idées », « Je l'écris » ;
- une **vérification de difficulté** des rencontres selon les règles 5e (« 4 personnages de niveau 5 : danger mortel ») avec « Équilibrer » ou « C'est voulu » ;
- un champ « Poser une question au mentor… » pour toute question sur le rôle de MJ.

**Génération ciblée** (panneau Générer de la campagne) : Campagne, Arc, PNJ, Lieu, Rencontre, à partir d'une idée du MJ. L'IA tient compte de l'univers, des factions et des arcs en cours.

**Règles communes à toute l'IA :**
- Le résultat est **toujours un brouillon** (étiquette BROUILLON) avec « Ajouter à la campagne » et « Refaire ». Rien n'est visible des joueurs.
- Les éléments générés deviennent de vrais objets de l'appli (lieux, scènes, PNJ avec fiche et jeton, rencontres avec créatures de la bibliothèque), pas du texte libre.
- Les réponses arrivent en continu (le texte s'affiche au fil de l'eau).
- Ce que l'IA crée respecte le contenu disponible (SRD et contenu maison), sans contenu protégé hors SRD.

### 6.18 Souffleur pendant la partie — maquette `D-souffleur`
- Panneau **MJ seul**, repliable, ouvert ou fermé avec la **touche S**.
- Bandeau de scène : « Scène 2 sur 4 · Embuscade de Vesna · Suivante : le marché ».
- Onglets : **À lire** (texte à lire à voix haute, préparé ou proposé par l'IA selon la situation), **« Vesna sait »** (ce que sait le PNJ ciblé), **« Si les joueurs… »** (réactions prévues aux choix probables).
- Boutons : **Montrer aux joueurs** (le texte devient un message narrateur ou un handout), **Autre idée** (l'IA propose une variante). Navigation entre plusieurs notes (1 / 3).
- Pastille sur les jetons qui ont une note de souffleur.
- Le souffleur tient compte de la scène, des fiches, des arcs et des derniers événements du journal.

### 6.19 Options payantes ou secondaires (incluses mais désactivables)
- **Génération d'images par IA** (cartes, portraits, jetons) avec une seconde clé d'API. Secondaire : Adam utilise surtout des bibliothèques graphiques existantes. Désactivée par défaut ; l'appli doit fonctionner entièrement sans.
- **Détection automatique des murs** sur une carte importée, proposée comme brouillon que le MJ corrige. Bonus : le MJ peut toujours tracer ses murs.
- **Import Universal VTT** (`.dd2vtt`, `.uvtt`) : carte + murs + portes + lumières en un fichier.

### 6.20 Système de plugins (modules) — bouton « Modules » de `D-mj-outils`
- Un module est un dossier (manifeste JSON + script) chargé par l'appli, activable par le MJ.
- Il accède à une **API documentée** : lire et modifier les jetons et les fiches, ajouter un bouton ou un panneau, réagir aux événements (jet de dés, tour suivant, déplacement), ajouter du contenu à la bibliothèque.
- Les modules tournent isolés (iframe ou worker) et n'accèdent ni aux clés, ni aux données `mj` sans permission affichée au MJ.
- Livrer deux modules d'exemple dans `/plugins` (par exemple : un compteur de rations, une météo aléatoire).
- Documentation de l'API dans `docs/modules.md`.

### 6.21 Options
- Échelle de l'interface (5.3), volume, raccourcis clavier.
- Pour le MJ : clé d'IA configurée (oui ou non, sans jamais afficher la clé), consommation (6.22), export et import de campagne, instantanés, langue des règles.
- Page **À propos** : crédits, licences, attribution SRD.

### 6.22 Suivi de la consommation de l'IA
- Chaque appel à l'IA est compté côté serveur : nombre d'appels, tokens consommés, **coût estimé** en dollars et en euros, par jour et par mois.
- Le MJ voit ce suivi dans les options, et peut fixer un **plafond mensuel**. Au-delà, l'IA se met en pause avec un message clair.
- Avant une génération lourde (« Génère tout »), afficher une estimation du coût.

---

## 7. Exigences transverses

### 7.1 Performance
- 60 images par seconde sur le plateau avec une carte de 4096 × 4096 px, 50 jetons, 200 segments de murs et 10 lumières, sur un ordinateur portable récent.
- Déplacement visible chez les autres en moins de 200 ms (hors mauvaise connexion).
- Chargement initial de l'appli en moins de 3 s sur une connexion correcte ; les cartes et sons se chargent ensuite.
- Jusqu'à 8 participants par table.

### 7.2 Réseau et reprise
- En cas de coupure, l'appli continue de fonctionner localement et se resynchronise au retour, sans perte. Un indicateur discret montre l'état de la connexion.
- Si le serveur Cloudflare atteint la limite gratuite du jour, message clair au MJ.

### 7.3 Offres gratuites Cloudflare
Les limites (requêtes par jour, stockage des Durable Objects, stockage et opérations R2) sont **à vérifier sur la documentation officielle au début de l'étape 1** et à noter dans `CLAUDE.md`. Le code limite les écritures : regrouper les mises à jour Yjs, ne pas envoyer chaque pixel d'un déplacement (seulement le trajet et les positions clés).

### 7.4 Sécurité
- Clés d'IA uniquement dans les secrets du Worker. Le navigateur appelle le Worker, jamais l'API d'IA directement.
- Le Worker vérifie la clé MJ ou joueur de chaque requête, et refuse l'IA aux joueurs.
- Limite de débit sur l'IA et sur l'envoi de fichiers.
- Fichiers envoyés : vérification du type et de la taille.
- Le texte venant des utilisateurs, de l'IA et des modules est toujours affiché comme texte, jamais injecté comme HTML.

### 7.5 IA
- Fournisseur appelé depuis le Worker. Par défaut l'API Claude d'Anthropic ; le modèle exact est choisi à l'étape 7 selon la documentation du moment, avec un réglage pour changer de modèle (plus rapide et moins cher pour le souffleur, plus puissant pour « Génère tout »).
- Les instructions données à l'IA (prompts) vivent dans des fichiers séparés, faciles à modifier.
- Le contexte envoyé (univers, fiches, journal) est résumé pour limiter le coût.

### 7.6 Accessibilité et confort
- Contrastes suffisants (5.1), tout est utilisable au clavier côté MJ, zones tactiles d'au moins 44 px sur tablette, réduction des animations respectée.

### 7.7 Langue
- Toute l'interface en français, textes regroupés dans un fichier de traduction (pour pouvoir ajouter l'anglais plus tard).

### 7.8 Légal
- Mention d'attribution du SRD dans la page À propos et dans `CREDITS.md`, texte exact repris du préambule du SRD utilisé.
- Aucun nom, logo ou contenu hors SRD (pas « D&D », pas d'univers officiel, pas de monstres réservés).
- Licences de toutes les bibliothèques et ressources listées dans `CREDITS.md`.

---

## 8. Ordre de construction et critères d'acceptation

Chaque étape se termine par une démonstration dans le navigateur, une entrée dans `CLAUDE.md`, et le site déployé sur GitHub Pages pour qu'Adam puisse tester. Les critères ci-dessous sont des tests à faire avec **deux navigateurs** (MJ et joueur) sauf mention contraire.

### Étape 0 — Mise en place (préalable)
- Monorepo créé, `CLAUDE.md`, `CREDITS.md`, `docs/installation.md`.
- Déploiement automatique du site (GitHub Pages) et du Worker (Cloudflare) depuis GitHub Actions.
- Thème Dark fantasy de base (couleurs, polices, cadres, boutons, échelle d'interface) visible sur une page de démonstration des composants.

**Critères :**
- [ ] Un push sur la branche principale met à jour le site en ligne et le Worker sans intervention.
- [ ] La page des composants reprend les couleurs, polices et cadres de `D-plateau`.
- [ ] Le réglage d'échelle de l'interface passe de 85 % à 100 % sans changer le zoom d'une image de test.

### Étape 1 — Fondations : plateau, cartes, jetons, multijoueur
Écran d'entrée simple, accueil, création de table, invitation, pseudos, rôles et verrou de séance (section 3). Plateau : carte, grille, zoom, jetons avec formes et images importées, déplacement animé (sans murs pour l'instant), ping, mesure. Synchro Yjs par Durable Object, documents `public` / `mj` / `joueur`, fichiers sur R2. Plusieurs scènes. Export et import de campagne.

**Critères :**
- [ ] Le MJ crée une table, envoie le lien ; un joueur entre avec un pseudo seul, sans mot de passe.
- [ ] Le MJ importe une carte de 4096 px : elle apparaît chez le joueur en moins de 5 s.
- [ ] Le MJ ajoute un jeton avec une image importée ; le joueur le voit. Le MJ donne le contrôle au joueur, qui le déplace : le MJ voit le jeton glisser le long du trajet.
- [ ] Clic droit → Changer de forme : l'image change chez les deux, avec l'effet choisi.
- [ ] Un jeton caché par le MJ n'apparaît pas chez le joueur, et n'est pas présent dans les données reçues par son navigateur (vérifié dans un test automatique).
- [ ] Le joueur ferme et rouvre son navigateur : il retrouve son pseudo et ses jetons.
- [ ] Le lien MJ ouvert sur un autre navigateur donne les droits de MJ.
- [ ] Le MJ vide le cache de son navigateur, rouvre son lien MJ : la campagne est intacte.
- [ ] À la création d'une table, le MJ ne peut pas continuer sans avoir confirmé la sauvegarde de son lien MJ.
- [ ] « Finir la séance » propose l'export de la campagne.
- [ ] Le MJ passe un joueur en MJ hors séance ; pendant une séance, le changement est refusé.
- [ ] Coupure réseau de 30 s côté joueur : il continue, puis tout se resynchronise.
- [ ] Export d'une campagne puis import dans une nouvelle table : tout est identique.
- [ ] Moins de 900 px de large : message « ordinateur ou tablette ». Sur tablette, zoom au pincement et déplacement au doigt fonctionnent.

### Étape 2 — Brouillard, murs et vision
Murs (3 types), portes, vision par jeton, brouillard dynamique et exploré, opacité, brouillard manuel, collision avec les murs, « Vue joueurs » du MJ.

**Critères :**
- [ ] Le MJ trace une pièce fermée avec une porte. Le jeton du joueur à l'extérieur ne voit pas l'intérieur.
- [ ] Le MJ ouvre la porte : la vue du joueur s'étend instantanément, avec ombres portées.
- [ ] Le joueur ne peut pas traverser un mur plein ; il voit à travers un mur transparent sans le traverser.
- [ ] Les zones quittées restent en gris, sans les jetons ennemis qui s'y trouvent.
- [ ] Deux joueurs avec deux jetons ont chacun leur propre brouillard.
- [ ] L'opacité réglée par le MJ change l'aspect du brouillard chez le joueur.
- [ ] Le bouton « Vue joueurs » montre au MJ exactement l'écran du joueur choisi.
- [ ] Les performances de 7.1 sont tenues avec 200 segments et 50 jetons.

### Étape 3 — Fiches et création de personnage
Données SRD en JSON, fiches complètes (Combat, Histoire, Arcs, Notes MJ), révélation partielle, assistant de création en 7 étapes, montée de niveau, contenu maison, liens vers l'univers.

**Critères :**
- [ ] Un joueur crée un personnage de niveau 1 en 7 étapes ; PV, CA, DD des sorts, compétences et modificateurs sont justes (tests unitaires sur au moins une combinaison par classe).
- [ ] Les trois méthodes de caractéristiques fonctionnent, et les jets 4d6 utilisent les dés 3D.
- [ ] Le brouillon est conservé si on ferme la page à l'étape 4.
- [ ] Un arc à 4 étapes s'affiche avec l'étape en cours ; le MJ l'avance, le joueur le voit.
- [ ] Un secret MJ n'est jamais visible du joueur ; « Révéler aux joueurs » sur l'histoire le rend visible.
- [ ] Une forme avec « Changer aussi la fiche » remplace PV, CA et attaques ; revenir à la forme normale rétablit la fiche.
- [ ] La montée au niveau 2 propose les bons choix.
- [ ] Une espèce maison ajoutée en JSON apparaît dans l'assistant.

### Étape 4 — La partie : dés, initiative, états, handouts, vue joueur
Dés 3D publics, cachés, privés ; jets depuis les fiches ; initiative et tours ; états avec durée ; Dégâts / Soin ; handouts privés ; chat ; vue joueur complète avec « À toi de jouer » et mouvement restant ; bibliothèque SRD avec glisser-déposer.

**Critères :**
- [ ] Le joueur clique « Tirer » sur son arc : le jet d'attaque puis les dégâts s'affichent chez tous avec les bons bonus.
- [ ] Un jet caché du MJ n'apparaît ni à l'écran ni dans les données du joueur.
- [ ] « Lancer l'initiative » trie tous les combattants ; « Tour suivant » passe au suivant et le bandeau « À toi de jouer » apparaît chez le bon joueur.
- [ ] Le mouvement restant diminue pendant le déplacement et bloque au-delà de la vitesse (sauf pour le MJ).
- [ ] « Empoisonnée · 2 tours » disparaît d'elle-même au bout de deux tours, avec un message.
- [ ] Le joueur voit « semble blessée » et jamais les PV exacts d'un ennemi.
- [ ] Un handout envoyé à Isaure seule n'est reçu que par elle.
- [ ] Glisser « Loup » depuis la bibliothèque crée un jeton avec fiche et PV corrects.

### Étape 5 — Ambiance : sons, musique, lumières, jour et nuit
Ambiances par scène, pistes et fondus, sons ponctuels aléatoires, zones sonores, sons selon la distance, bruitages clavier, import de sons ; lumières, vision dans le noir, cycle jour-nuit, effets de météo.

**Critères :**
- [ ] Le MJ lance l'ambiance « La tour de guet » : le joueur entend musique et pluie, avec un fondu.
- [ ] La touche 1 joue « Hurlement » chez tous en moins d'une demi-seconde.
- [ ] Un jeton qui entre dans une zone « porte qui grince » déclenche le son une seule fois.
- [ ] Le son d'une zone « selon la distance » monte quand le jeton du joueur s'approche.
- [ ] Chaque participant règle son volume sans changer celui des autres.
- [ ] Une lanterne attachée à un jeton se déplace avec lui et éclaire avec ombres portées ; un jeton sans vision dans le noir ne voit que les zones éclairées la nuit.
- [ ] Le curseur jour ↔ nuit assombrit la carte progressivement chez tous.

### Étape 6 — Déroulé de campagne et univers
Univers (lieux, factions, PNJ, objets, handouts, arcs), campagne, actes, séances, chronologie, journal automatique, carte de l'acte avec branches, scènes, bouton « scène suivante », souffleur sans IA (notes préparées par le MJ), modules (plugins).

**Critères :**
- [ ] Le MJ crée un acte de 4 lieux avec une branche ; l'état joué / en cours / à venir s'affiche.
- [ ] « Passer à la scène suivante » change chez tous, en fondu : carte, brouillard, lumières, musique et jetons.
- [ ] Le journal ajoute seul un jet critique, une créature vaincue et un handout envoyé.
- [ ] Le joueur voit le résumé de séance sans aucune note secrète.
- [ ] La touche S ouvre et ferme le souffleur ; le joueur ne le voit jamais.
- [ ] « Montrer aux joueurs » sur une note du souffleur l'affiche chez eux en texte de narrateur.
- [ ] Les deux modules d'exemple s'installent, fonctionnent et se désactivent.

### Étape 7 — L'IA : atelier à trois modes, mentor, génération, souffleur
Appels d'IA depuis le Worker, suivi de consommation et plafond, Génère tout, Écris avec moi, Coup de pouce, mentor et vérification de difficulté, génération ciblée, souffleur assisté par l'IA. Options : génération d'images, détection automatique des murs, import Universal VTT.

**Critères :**
- [ ] « Génère tout » pour 4 personnages de niveau 5 produit un acte complet (8 éléments du mentor remplis) dont les lieux, scènes, PNJ et rencontres sont de vrais objets de l'appli, en brouillon.
- [ ] Rien de généré n'est visible des joueurs avant « Ajouter à la campagne » et une révélation.
- [ ] En mode « Écris avec moi », la jauge passe de 5 à 6 sur 8 quand le MJ écrit la motivation de l'antagoniste.
- [ ] Une rencontre trop dure est signalée avec le bon niveau de danger, et « Équilibrer » propose une version plus juste.
- [ ] « Autre idée » dans le souffleur renvoie une variante adaptée à la scène en cours.
- [ ] Un joueur qui tente d'appeler l'IA directement est refusé par le serveur.
- [ ] Le suivi affiche le nombre d'appels et le coût estimé ; avec un plafond atteint, l'IA se met en pause avec un message clair.
- [ ] Aucune clé n'apparaît dans le code du site, le dépôt ou les échanges réseau du navigateur.
- [ ] Sans clé d'IA configurée, toute l'appli (étapes 1 à 6) fonctionne et les boutons d'IA expliquent comment l'activer.

---

## 9. Hors V1 et « à définir plus tard »

- **Écran d'entrée animé** avec le nom de l'appli : à concevoir avec Adam plus tard.
- **Nom définitif** de l'appli (« Squelette » est un nom de travail).
- **Appli de bureau** (Tauri) : possible plus tard à partir du même code ; la V1 est un site.
- Version téléphone : exclue.
- Vidéo ou voix intégrée : exclue (les joueurs utilisent Discord ou équivalent).
- Interface en anglais : préparée (fichier de traduction) mais pas traduite.

---

## 10. Questions encore ouvertes

À trancher avec Adam avant ou pendant l'étape concernée :

1. ~~Règles 2014 ou 2024 ?~~ **Réglé (21/12) : règles 2024, SRD 5.2.1.**
2. **Traduction française du SRD.** Une traduction française existe pour le 5.1 ; pour le 5.2.1, à vérifier. Sinon, traduction par nos soins (la licence l'autorise), éventuellement assistée par l'IA puis relue. _À décider avant l'étape 3._
3. **Contenu maison.** Adam veut-il créer ses propres espèces, classes, sorts et monstres pour son univers ? L'appli le permet ; reste à savoir s'il faut préparer du contenu dès le départ (par exemple pour les Marches de Velmire).
4. **Écran d'entrée animé** : style et durée de l'animation du nom.
5. **Nom définitif** de l'appli et du dépôt GitHub.
6. **Bibliothèque de sons de départ** : quels types de sons et de musiques Adam veut trouver dès le premier lancement.
7. **Modèle d'IA et budget mensuel** : plafond de dépense souhaité par mois (fixé à l'étape 7).
