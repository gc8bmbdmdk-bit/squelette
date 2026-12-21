# Analyse des VTT et des briques techniques — base du cahier des charges

_Projet JDR Squelette · 21 décembre 2026 · document de recherche, pas encore de code_

**Ce que veut Adam, en une phrase :** une appli tout-en-un de JDR, simple et agréable. Elle réunit un plateau virtuel (jetons, fiches riches avec histoire et arcs, brouillard avec murs, sons d'ambiance, déplacements animés) et la création de personnages selon D&D 5e, rattachés à un univers. Elle sera publiée comme site web via GitHub, ou comme application.

**Règle de base :** on s'inspire des *fonctionnalités* des outils existants. On ne copie ni leur code, ni leur interface, ni leurs visuels.

---

## En bref

1. **Personne ne fait ce qu'Adam veut.** Les VTT sont forts sur le plateau, mais faibles sur le récit (histoire, arcs, évolutions) et sur l'univers. Les outils d'univers (World Anvil, Kanka) n'ont pas de plateau. C'est le créneau du projet.
2. **Tout se construit avec des briques libres sous licence MIT** : PixiJS pour le plateau, Yjs pour la synchro, Howler.js pour le son, Tauri pour une appli de bureau. Aucun frais de licence.
3. **Les règles de D&D 5e sont réutilisables légalement** via le SRD 5.2.1, sous licence CC-BY-4.0 : 12 classes, 9 espèces, plus de 300 sorts, plus de 300 monstres. Il faut une mention d'attribution, et on ne peut pas utiliser la marque « D&D » ni le contenu hors SRD.
4. **Adam joue uniquement en ligne, chaque joueur chez soi** (précisé le 21/12). Le multijoueur en temps réel fait donc partie de la V1. Le site (les fichiers de l'appli) est hébergé gratuitement sur GitHub Pages, et un petit serveur de synchro (gratuit ou à quelques euros par mois) relaie les actions entre les navigateurs.

---

## 1. Ce que font les VTT existants

### Owlbear Rodeo (2.x)
- **Ce qui marche bien :** prise en main immédiate dans le navigateur, sans installation ni compte pour les joueurs. Interface épurée. Ajout de cartes et de jetons par glisser-déposer. Brouillard « statique » dessiné par le MJ (formes à découper). Depuis la version 2.3, un moteur GPU calcule un **brouillard dynamique** : le MJ pose des murs, des portes et des lumières, et la carte se révèle quand les jetons bougent, avec ombres douces et collision des jetons contre les murs ([blog, 2.3](https://blog.owlbear.rodeo/owlbear-rodeo-2-3-release-week-day-3/)). La version 2.4 ajoute la détection automatique du brouillard sur une carte, en bêta payante ([blog, 2.4](https://blog.owlbear.rodeo/owlbear-rodeo-2-4-release-notes/)). Les fonctions avancées passent par un système d'extensions ([catalogue](https://extensions.owlbear.rodeo)).
- **Ce qui manque pour Adam :** pas de fiches de personnage riches en natif (tout passe par des extensions). Rien sur le récit, les arcs ou l'univers. Pas de création de personnage D&D. Dépend de leur serveur.
- **À noter :** l'ancienne version (« Legacy ») a été publiée en code source, mais **pour un usage personnel et non commercial seulement** ([blog](https://blog.owlbear.rodeo/owlbear-rodeo-legacy-edition/)). On ne s'en sert donc pas comme base.

### Foundry VTT
- **Ce qui marche bien :** le plus complet. Murs, portes, éclairage dynamique, vision par jeton, régions interactives, playlists et sons d'ambiance localisés sur la carte, fiches intégrées, dés, vidéo. Un « système » D&D 5e officiel. Énorme écosystème de modules. Licence unique de 50 $, auto-hébergé par le MJ ([FAQ](https://foundryvtt.com/article/faq/)).
- **Ce qui manque pour Adam :** lourd à installer et à apprendre, surtout pour un usage occasionnel. L'interface est dense. Le récit et l'univers passent par des « journaux » génériques. Logiciel propriétaire : on ne peut pas reprendre son code.
- **Idée à retenir :** les sons d'ambiance *placés sur la carte*, dont le volume dépend de la distance au jeton. C'est très immersif.

### Roll20
- **Ce qui marche bien :** en ligne, gratuit pour la base. Constructeur de personnages D&D guidé. Bibliothèque de contenu officiel (payant). Jukebox pour la musique.
- **Ce qui manque pour Adam :** l'éclairage dynamique et la vision sont réservés aux abonnés ([blog Roll20](https://blog.roll20.net/posts/top-10-subscriber-features/)). L'interface est vieillissante. Tout est hébergé chez eux.
- **Idée à retenir :** la création de personnage **pas à pas**, avec des choix guidés plutôt qu'une fiche vide.

### PlanarAlly (open source, MIT)
- **Ce qui marche bien :** auto-hébergeable, utilisable totalement hors ligne. Calques, canevas infini, éclairage dynamique, vision par jeton, initiative, **étages** (voir l'étage inférieur depuis un balcon) ([dépôt](https://github.com/Kruptein/PlanarAlly)).
- **Ce qui manque pour Adam :** peu de place pour les fiches riches et le récit. L'interface est moins soignée.
- **Intérêt :** code sous licence MIT, donc on peut l'étudier, et même en reprendre des morceaux en gardant la mention de licence. C'est une bonne référence pour le calcul de vision.

### Autres sources d'inspiration
- **Fantasy Grounds** : très orienté automatisation des règles, mais complexe et vieillissant.
- **MapTool** (open source) : ancien et puissant, mais en Java avec une interface datée. À citer seulement pour mémoire.
- **Alchemy RPG** : met l'accent sur l'ambiance (musique, fonds animés, mise en scène). C'est une bonne référence pour le côté « kiffer ».
- **World Anvil / Kanka** : gestion d'univers (lieux, factions, chronologie, PNJ), mais sans plateau. C'est la référence pour la partie « univers ».

### Ce que ça donne pour le projet
| Besoin d'Adam | Déjà bien fait ailleurs | Manque partout → différenciation |
|---|---|---|
| Jetons alliés / ennemis / PNJ | Tous | Couleur ou aura selon le camp, filtres « voir que les ennemis » |
| Fiche avec PV, compétences | Foundry, Roll20 | — |
| Histoire, évolutions, grands arcs | Personne en natif | **Onglet « Récit »** : arcs avec étapes, évolution prévue ou atteinte, liens vers d'autres persos et lieux |
| Brouillard + murs + distance de vue | Foundry, Owlbear 2.3+, PlanarAlly | Version **simple** : tracer les murs en quelques clics, une portée de vue par jeton |
| Sons d'ambiance | Foundry (sons localisés), Alchemy | Ambiance par scène, activée en un clic |
| Déplacement animé | Owlbear (glissement) | Trajet animé avec traînée et son de pas |
| Création de perso D&D 5e | Roll20, D&D Beyond | Création guidée **reliée à un univers** (origine, faction, lieu) |
| Tout-en-un, local ou web | Aucun | Appli unique, données chez Adam, export/import |

---

## 2. Briques open source à licence compatible

Toutes ces licences (MIT, Apache-2.0, BSD) permettent l'usage, la modification et la publication, y compris sur le site d'Adam. Il suffit de garder la mention de licence. Versions relevées sur npm le 21/12/2026.

### Rendu du plateau
| Brique | Licence | Rôle | Avis |
|---|---|---|---|
| **PixiJS 8** | MIT | Rendu 2D WebGL/WebGPU très rapide, filtres, masques | **Recommandé** : performances, effets (brouillard, lumières, animations) |
| pixi-viewport | MIT | Zoom et défilement du plateau | Va avec PixiJS |
| Konva (+ react-konva) | MIT | Canvas 2D plus simple, avec glisser-déposer intégré | Plus facile au départ, mais moins adapté aux effets de lumière |

### Ligne de vue et brouillard
| Brique | Licence | Rôle |
|---|---|---|
| visibility-polygon | MIT | Calcule la zone visible depuis un point, à partir de segments (les murs) |
| Code de PlanarAlly | MIT | Exemple complet de vision par jeton à étudier |

Le principe est simple : les murs sont des segments. Pour chaque jeton, on calcule le polygone visible, qu'on coupe à la distance de vue. On l'utilise ensuite comme masque sur un calque noir. On garde en mémoire les zones déjà vues pour le brouillard « exploré ». Les cartes exportées par certains logiciels de dessin de cartes (format « Universal VTT », `.dd2vtt`) contiennent déjà les murs, et un import de ce format éviterait de les retracer. C'est à vérifier en V2.

### Synchronisation temps réel et sauvegarde
| Brique | Licence | Rôle |
|---|---|---|
| **Yjs** | MIT | État partagé (jetons, brouillard, fiches) qui se fusionne sans conflit |
| y-indexeddb | MIT | Sauvegarde locale dans le navigateur, sans serveur |
| y-websocket | MIT | Synchro via un petit serveur |
| y-webrtc / Trystero | MIT | Synchro pair à pair, avec un serveur minimal pour la mise en relation |
| PartyKit | MIT | Hébergement simple d'un serveur temps réel |
| Dexie | Apache-2.0 | Stockage local des images et des sons (IndexedDB) |

L'intérêt de Yjs : le même modèle de données sert en local (V1) puis en multijoueur (V2). On branche juste un « fournisseur » réseau en plus, sans réécrire l'appli.

### Audio
| Brique | Licence | Rôle |
|---|---|---|
| **Howler.js** | MIT | Lecture, boucles, fondus, son spatialisé simple |
| @pixi/sound | MIT | Alternative intégrée à PixiJS |
| Tone.js | MIT | Synthèse audio : inutile ici sauf effets avancés |

Pour les sons eux-mêmes, il faut des fichiers sous licence libre (CC0 ou CC-BY), par exemple de Freesound. C'est à préciser dans le cahier des charges.

### Animations, dés, interface
| Brique | Licence | Rôle |
|---|---|---|
| Motion | MIT | Animations de l'interface (panneaux, fiches) |
| @3d-dice/dice-box | MIT | Dés 3D animés |
| @dice-roller/rpg-dice-roller | MIT | Lecture de formules comme « 2d6+3 » |
| React 19 / Svelte 5 | MIT | Cadre de l'interface |
| Zustand | MIT | État local de l'interface |

GSAP est gratuit mais n'est **pas** sous licence libre classique (licence propre à l'éditeur). Mieux vaut Motion.

### Création de personnages et données D&D
| Brique | Licence | Contenu |
|---|---|---|
| 5e-bits / 5e-srd-api | Code MIT, données SRD | API et JSON des règles. Le SRD 5.1 (règles 2014) est couvert, la couverture du 5.2 est à vérifier |
| SRD 5.2.1 officiel | CC-BY-4.0 | Texte source des règles 2024 ([dndbeyond.com/srd](https://dndbeyond.com/srd)) |

### Application de bureau
| Brique | Licence | Rôle |
|---|---|---|
| **Tauri 2** | MIT / Apache-2.0 | Transforme le site en appli Windows, Mac ou Linux légère |
| Electron | MIT | Même rôle, plus lourd |

---

## 3. D&D 5e : ce qui est réutilisable légalement

### Autorisé : le SRD sous licence CC-BY-4.0
Wizards of the Coast a publié le **SRD 5.2** (règles 2024) sous Creative Commons, et annonce que les futures versions le seront exclusivement sous CC-BY-4.0 ([annonce](https://www.dndbeyond.com/posts/1949-you-can-now-publish-your-own-creations-using-the)). La version actuelle est la 5.2.1 ([dndbeyond.com/srd](https://dndbeyond.com/srd)). Elle contient notamment ([Wargamer](https://www.wargamer.com/dnd/srd-5-2-changes)) :
- **12 classes**, avec **une sous-classe chacune** ;
- les espèces Drakéide, Nain, Elfe, Gnome, Halfelin, Humain, Tieffelin, Orc et Goliath ;
- quelques historiques (dont Criminel, Sage, Soldat) et une sélection de dons ;
- environ **336 sorts**, plus de **300 monstres** et **243 objets magiques** ;
- les règles de base : caractéristiques, compétences, combat, états, repos, maîtrise d'armes, glossaire.

Le SRD 5.1 (règles 2014) reste lui aussi sous CC-BY-4.0. Il faudra **choisir entre les règles 2014 et 2024** (voir les questions ouvertes).

**Obligation :** afficher une mention d'attribution, par exemple dans une page « À propos » : « Ce travail inclut du contenu du System Reference Document 5.2.1 de Wizards of the Coast LLC, sous licence CC-BY-4.0. » Le texte exact est à reprendre dans le préambule du SRD.

### Interdit, ou à éviter
- **La marque** : « Dungeons & Dragons », « D&D », les logos. On peut écrire « compatible avec la 5e édition », mais pas présenter l'appli comme un produit D&D.
- **Tout ce qui n'est pas dans le SRD** : les autres sous-classes, espèces et historiques du *Player's Handbook*, et les monstres emblématiques réservés (par exemple le Tyrannœil ou le Flagelleur mental).
- **Les univers et personnages officiels** : Royaumes Oubliés, Strahd, Tiamat, etc. Le SRD retire ou renomme lui-même certains noms protégés.
- **Les illustrations officielles**, le contenu de D&D Beyond et les « Basic Rules », qui ne sont pas sous licence CC ([annonce](https://www.dndbeyond.com/posts/1949-you-can-now-publish-your-own-creations-using-the)).

### Bonne pratique
Les données de règles vivent dans des fichiers JSON séparés (classes, espèces, sorts). Adam peut ainsi **ajouter son propre contenu** (espèces et classes de son univers), et le code ne dépend pas d'un texte protégé. Pour un usage strictement privé entre amis, Adam peut saisir lui-même du contenu de ses livres, mais ce contenu ne doit pas être publié sur le site.

**Langue :** le SRD 5.2.1 officiel est en anglais. Une traduction française officielle existe pour le SRD 5.1, mais pour le 5.2 c'est à vérifier. Sinon il faudra traduire nous-mêmes, ce que la licence autorise.

---

## 4. Recommandation de stack

| Couche | Choix | Pourquoi |
|---|---|---|
| Langage | **TypeScript** | Erreurs détectées tôt, bon support par Claude Code |
| Outil de build | **Vite** | Rapide, produit un site statique |
| Interface | **React 19** | Écosystème le plus large, compatible avec toutes les briques ci-dessus |
| Plateau | **PixiJS 8** + pixi-viewport | Performances et effets (brouillard, lumières, animations) |
| Vision | Algorithme de polygone de visibilité (visibility-polygon, ou code maison inspiré de PlanarAlly) | Murs et distance de vue |
| Données partagées | **Yjs** + y-indexeddb | Sauvegarde locale en V1, multijoueur en V2 sans réécriture |
| Fichiers (images, sons) | Dexie (IndexedDB) | Tout reste dans le navigateur d'Adam |
| Audio | **Howler.js** | Boucles, fondus, volume selon la distance |
| Dés | dice-box + rpg-dice-roller | Dés 3D animés |
| Règles 5e | JSON issus du SRD 5.2.1 | Légal, et extensible avec du contenu maison |
| Hébergement du site | **GitHub Pages** | Gratuit, se met à jour à chaque push |
| Serveur de synchro (V1) | **Cloudflare Workers + Durable Objects + y-partyserver** (ISC) | Offre gratuite : 100 000 requêtes/jour, 5 Go de stockage, toujours allumé, connexions WebSocket en veille sans frais. Alternative : Render (gratuit mais s'endort après 15 min, réveil d'environ 1 min, disque effacé) |
| Images et sons partagés | Cloudflare R2 (offre gratuite) | Yjs n'est pas fait pour les gros fichiers : on les stocke à part et on synchronise seulement leurs liens |
| Appli de bureau | **Tauri 2** (V2) | Appli légère à partir du même code |

**Sauvegarde et partage :** export/import d'une campagne complète en un fichier (carte, jetons, fiches, sons). Ça évite de perdre des données stockées dans le navigateur.

---

## 5. Découpage V1 / V2

### V1 : « La table en ligne » (site sur GitHub Pages + serveur de synchro)
0. **Multijoueur en temps réel** : le MJ crée une partie, les joueurs rejoignent par un lien depuis chez eux, et les déplacements, le brouillard et les sons sont synchronisés. Rôles MJ / joueurs : chaque joueur ne bouge que ses jetons et ne voit que ce que ses jetons voient.
1. **Campagnes et univers** : créer un univers (nom, description, lieux, factions), et des campagnes rattachées.
2. **Création de personnage 5e guidée** : espèce, classe, historique, caractéristiques (tableau standard, achat de points ou dés), compétences, PV calculés, équipement de départ, sorts de niveau 1. Le personnage est rattaché à l'univers (origine, faction).
3. **Fiches riches** pour PJ, alliés, ennemis et PNJ : PV, CA, caractéristiques, compétences, histoire, et **onglet « Récit »** (grands arcs avec étapes, évolution prévue ou atteinte, notes du MJ).
4. **Plateau** : importer une carte, grille réglable, zoom et défilement, jetons par glisser-déposer, camp indiqué par une couleur, barre de PV sur le jeton.
5. **Déplacement animé** : le jeton glisse le long du trajet, avec une traînée et un son de pas optionnel.
6. **Brouillard avec murs** : tracer les murs, distance de vue par jeton, zones explorées en gris, outil manuel pour révéler ou cacher.
7. **Ambiance sonore** : bibliothèque de sons, ambiance par scène, boucles et fondus, volume général.
8. **Dés** 3D et initiative simple.
9. **Sauvegarde locale automatique** + export/import d'un fichier de campagne.

### V2 : « Plus loin »
1. **Permissions fines** (qui voit quelle fiche, partage de notes privées).
2. **Comptes et parties sauvegardées sur le serveur**, et pas seulement chez le MJ.
3. **Portes** à ouvrir ou fermer, sources de lumière (torches), vision dans le noir.
4. **Sons localisés sur la carte** (cascade, taverne), dont le volume dépend de la distance au jeton.
5. **Montée de niveau guidée** et suivi des évolutions dans le temps.
6. **Wiki d'univers** plus riche : chronologie, liens entre personnages, lieux et factions.
7. **Import de cartes avec murs** (format Universal VTT).
8. **Appli de bureau** avec Tauri.
9. Effets visuels : météo, sorts animés, éclairage d'ambiance.

---

## Questions ouvertes pour Adam (pour le cahier des charges)
1. **Règles 2014 ou 2024 ?** Le SRD 5.2 (2024) est le plus récent et le plus fourni, mais une partie de vos joueurs connaît peut-être les règles 2014.
2. ~~Table ou distance ?~~ Réponse d'Adam : **toujours en ligne, chacun chez soi**. Le multijoueur est donc en V1.
3. **Faut-il une interface en français** pour les règles ? Si oui, il faut prévoir la traduction du SRD.
4. **Le site d'Adam** : est-ce déjà un site existant (quelle techno ?) ou un nouveau site sur GitHub Pages ?
5. **Contenu maison** : Adam veut-il créer ses propres espèces et classes pour son univers ?

---

## Sources
- Owlbear Rodeo : [brouillard dynamique 2.3](https://blog.owlbear.rodeo/owlbear-rodeo-2-3-release-week-day-3/), [notes 2.4](https://blog.owlbear.rodeo/owlbear-rodeo-2-4-release-notes/), [édition Legacy](https://blog.owlbear.rodeo/owlbear-rodeo-legacy-edition/), [extensions](https://extensions.owlbear.rodeo)
- Foundry VTT : [FAQ](https://foundryvtt.com/article/faq/)
- Roll20 : [fonctions abonnés](https://blog.roll20.net/posts/top-10-subscriber-features/)
- PlanarAlly : [dépôt GitHub](https://github.com/Kruptein/PlanarAlly)
- SRD : [D&D Beyond SRD 5.2.1](https://dndbeyond.com/srd), [annonce CC-BY](https://www.dndbeyond.com/posts/1949-you-can-now-publish-your-own-creations-using-the), [Wargamer, contenu du 5.2](https://www.wargamer.com/dnd/srd-5-2-changes), [5e-srd-api](https://github.com/5e-bits/5e-srd-api)
- Licences des bibliothèques : registre npm, consulté le 21/12/2026
