# Squelette : journal de travail (pour Claude Code)

À lire avant toute reprise. Règles : voir `docs/cahier-des-charges.md`, section 0. Après **chaque petite tâche**, ajouter une ligne datée en bas de ce fichier (ce qui a été fait, ce qui reste, les décisions). Échanger avec Adam en français ; il n'est pas développeur.

## Architecture en bref
- Monorepo npm (workspaces) : `shared/` (types, protocole, règles de droits, grille), `server/` (Worker Cloudflare + Durable Object `TableRoom`), `app/` (Vite + React 19 + PixiJS 8 + pixi-viewport).
- Une table = un Durable Object (stockage SQLite, offre gratuite). Il garde : participants (empreinte SHA-256 des clés), documents Yjs (`ysnap` + `yupd`, compactés), fichiers (découpés en blocs de 1 Mo dans SQLite).
- Synchro : un WebSocket par navigateur (hibernation). Trames binaires `[0][nomDuDoc][message y-protocols/sync]`, trames texte JSON pour le contrôle (`hello`, `participants`, `ephemeral`). Voir `shared/src/protocol.ts`.
- Confidentialité : documents `public`, `mj`, `joueur:<id>`. `shared/src/permissions.ts` décide qui reçoit quoi. **Un jeton caché vit uniquement dans `mj`** (cacher = déplacer la Y.Map de `public` vers `mj`).
- Côté navigateur : `app/src/net/sync.ts` (connexion, cache IndexedDB, reprise après coupure), `app/src/state/model.ts` (scènes, jetons), `app/src/board/Board.ts` (rendu Pixi, glisser, animations, mesure, ping), écrans dans `app/src/screens/`.
- Identité : aucune connexion. MJ = clé secrète dans `localStorage` + « lien MJ » `#/t/<table>?k=<clé>`. Joueur = pseudo + clé locale. « Lien de siège » = nouvelle clé pour un joueur (nouvel appareil).
- Thème : `app/src/theme/theme.css` (palette Sang et argent, cadres, boutons) et `app.css` (mises en page). Échelle d'interface = variable CSS `--ui` appliquée par `zoom` sur les éléments `.ui` uniquement (jamais le canvas).
- Textes : `app/src/i18n/fr.ts` (à compléter au fil des étapes).

## Commandes
- `npm install` puis `npm run dev` : Worker local (8787) + site (5173).
- `npm run typecheck`, `npm test` (Vitest), `npm run test:e2e` (Playwright ; en local sans navigateurs Playwright : `PW_CHROME=/usr/bin/google-chrome npm run test:e2e`).
- Déploiement : automatique par `.github/workflows/deploy.yml` (secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`). Le site est construit avec `VITE_SERVER_URL` = URL du Worker (sortie de `wrangler deploy`, ou variable de dépôt `SERVER_URL`).

## Limites Cloudflare gratuites (vérifiées le 21/12/2026, docs Durable Objects / pricing)
100 000 requêtes/jour, 13 000 Go-s/jour, 5 Go de stockage SQLite au total, 5 M lignes lues et 100 000 lignes écrites par jour ; messages WebSocket entrants comptés 20 pour 1. Remise à zéro à 0 h UTC.
Conséquences dans le code : écritures Yjs regroupées (une ligne par document toutes les 800 ms au plus, compaction après 80 lignes), déplacements envoyés en fin de geste (trajet simplifié), hibernation des WebSockets.

## Journal
- 2026-12-21 17:05 — Dépôt `gc8bmbdmdk-bit/squelette` créé par Adam (public, nécessaire pour Pages gratuit). Monorepo initialisé.
- 2026-12-21 17:10 — `shared/` : types, protocole, droits par document, grille carrée/hex (diagonale = 1 case, règles 2024), simplification de trajets.
- 2026-12-21 17:12 — Décision : **pas de R2** pour l'instant. Les fichiers sont stockés dans le SQLite du Durable Object de chaque table (blocs de 1 Mo, 800 Mo max par table). Raison : R2 demande une activation séparée (moyen de paiement) ; le cahier dit « option la plus simple qui respecte l'esprit ». Lien de fichier = `…/files/<id>?t=<jeton de lecture de la table>`.
- 2026-12-21 17:14 — Serveur `TableRoom` : création, import, rejoindre (pseudo, siège libre après import, 8 max), rôles (verrou de séance, transfert MJ), exclusion, lien de siège, envoi de fichiers (type vérifié aux octets, 25 Mo, limite de débit), WebSocket avec synchro multi-documents. Testé avec `wrangler dev`.
- 2026-12-21 17:16 — Choix : changer le rôle de MJ « transfère la clé » au sens où le serveur change les droits attachés aux clés : la clé du nouveau MJ donne les droits MJ, celle de l'ancien ne donne plus que les droits joueur. Ses sockets sont fermées (code 4001), il se reconnecte sans le document `mj`, et son cache IndexedDB de `mj` est effacé.
- 2026-12-21 17:20 — Site : thème, accueil, rejoindre, plateau (Pixi), jetons en médaillons, formes avec effets (fumée, éclat), menu clic droit / appui long, panneau de scène et de grille, options (échelle, liens, participants, sauvegarde), export/import `.squelette`, salle d'attente, séance, rappel bloquant du lien MJ, message sous 900 px.
- 2026-12-21 17:24 — Tests Playwright à deux navigateurs : 7 scénarios couvrant les critères des étapes 0 et 1 ; tests unitaires Vitest (droits, rôles, grille, trajets, type des fichiers). Corrigé : menu contextuel refermé par un écouteur fantôme, fenêtres qui volaient le focus.
- 2026-12-21 17:28 — Déploiement : workflows `deploy.yml` (tests → Worker → Pages) et `e2e.yml`. Guide pas à pas pour Adam : `docs/installation.md`.
- Écarts connus de l'étape 1 : les scènes en préparation sont dans le document `public` (seule la scène active est affichée aux joueurs ; les rendre vraiment secrètes relève de l'étape 6, déroulé). Motion n'est pas encore utilisé (transitions CSS suffisent pour l'instant). Le pincement sur tablette est géré par pixi-viewport mais vérifié seulement au doigt (glisser), pas en test automatique.
- 2026-12-21 19:50 — Premier déploiement : le jeton Cloudflare collé par Adam contenait un caractère invisible (U+2028). Le workflow nettoie désormais les secrets avant `wrangler deploy` et échoue si l'adresse du Worker est introuvable.
- 2026-12-21 19:58 — En ligne : site https://gc8bmbdmdk-bit.github.io/squelette/ , serveur https://squelette.gc8bmbdmdk.workers.dev . Vérifié en vrai à deux navigateurs : carte 4096 px (7 Mo) chez le joueur en 3,2 s envoi compris, jeton reçu. Étape 1 terminée ; étape 2 en attente de l'accord d'Adam.
- 2026-12-21 20:40 — Étape 2 (brouillard, murs, vision) : `shared/src/vision.ts` (types de murs, ombres par lancer de rayons, collisions), `app/src/board/Fog.ts` (brouillard dans un canvas 2D de 512 px max étiré sur la carte ; fond mis en cache, seule la vision est redessinée), outils Murs (W) et Brouillard (B), portes cliquables (lues dans le document pour éviter les doubles clics perdus), zones explorées par joueur dans `public` (clé `scène|joueur`, envoi regroupé toutes les 1,5 s), « Vue joueurs » du MJ (sélecteur en haut). Brouillard « Aucun » par défaut ; le premier mur tracé l'active.
- Décisions étape 2 : murs, portes et zones explorées sont dans le document `public` (le joueur les reçoit mais ne voit pas les murs dessinés). Les rendre secrets demanderait de calculer la vision côté serveur : hors du cahier. Le joueur peut écrire dans `public` (comme pour ses jetons) ; ouverture des portes vérifiée côté navigateur (porte non verrouillée, jeton à 2 cases au plus).
- Performances (navigateur de test sans carte graphique) : 200 murs + 50 jetons, calcul du brouillard ≈ 6 ms pendant un glisser (cache des polygones par jeton, zones explorées 5 fois/s pendant un mouvement). À vérifier à 60 i/s sur une vraie machine.
