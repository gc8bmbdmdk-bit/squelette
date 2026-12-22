# Crédits et licences

Toutes les bibliothèques utilisées sont sous licence libre (MIT, Apache-2.0, BSD ou ISC). Toute ressource ajoutée (son, image, police) doit être listée ici avec sa licence.

## Polices
| Police | Licence | Source |
|---|---|---|
| Cinzel (Natanael Gama) | SIL Open Font License 1.1 | paquet `@fontsource/cinzel` |
| Crimson Pro (Jacques Le Bailly) | SIL Open Font License 1.1 | paquet `@fontsource/crimson-pro` |

Les polices sont servies avec le site, sans appel à un service externe.

## Bibliothèques
| Bibliothèque | Licence | Rôle |
|---|---|---|
| React, React DOM | MIT | interface |
| Zustand | MIT | état d'interface (prévu) |
| PixiJS 8 | MIT | dessin du plateau |
| pixi-viewport | MIT | zoom, défilement, pincement |
| Yjs, y-protocols, y-indexeddb, lib0 | MIT | données partagées et synchro |
| fflate | MIT | export et import `.squelette` (ZIP) |
| Vite, @vitejs/plugin-react | MIT | construction du site |
| Wrangler, @cloudflare/workers-types | MIT OU Apache-2.0 | serveur Cloudflare |
| TypeScript | Apache-2.0 | langage |
| Vitest | MIT | tests unitaires |
| Playwright | Apache-2.0 | tests à deux navigateurs |
| @3d-dice/dice-box-threejs | MIT | dés en 3D (résultats imposés : tout le monde voit les mêmes faces) |
| three.js | MIT | rendu 3D des dés (inclus dans dice-box-threejs) |
| cannon-es | MIT | physique des dés (inclus dans dice-box-threejs) |
| @anthropic-ai/sdk | Apache-2.0 | appels à l'API Claude depuis le serveur (IA du MJ, étape 7) |

## Contenu de règles
Texte d'attribution (reproduit aussi dans Options → À propos) :

> This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

- Données structurées : projet [5e-database](https://github.com/5e-bits/5e-database) (code MIT, contenu SRD 5.2.1 CC-BY-4.0), fichiers `src/2024/en/*` copiés dans `data/srd/source/`, compactés par `scripts/build-srd.mjs`.
- Noms français (`data/srd/fr.json`, `data/srd/fr-monsters.json`) : traduction de travail faite pour le projet, à remplacer par la version française officielle du SRD 5.2.1 (publiée par Wizards of the Coast, même licence).
- Les textes détaillés (sorts, créatures, objets) sont pour l'instant en anglais. Pas de marque « Dungeons & Dragons » dans l'appli.

## Images et sons
Aucune image ni aucun son tiers pour l'instant. Les icônes de l'interface sont dessinées pour le projet (SVG).

Les sons de départ (pluie, vent, feu, tonnerre, hurlement, porte qui grince, cloche, choc d'épées, deux musiques) sont **fabriqués par le code** de Squelette dans le navigateur (synthèse Web Audio, `app/src/audio/builtin.ts`) : aucun fichier ni aucune licence tierce. Les sons importés par le MJ restent sous sa responsabilité.

Modules d'exemple (`/plugins/rations`, `/plugins/meteo`) : écrits pour le projet, même licence que Squelette.
