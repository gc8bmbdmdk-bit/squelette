# Écrire un module pour Squelette

Un module ajoute une petite fonction à la table : un compteur, un tirage, un outil. Le MJ l’installe depuis le bouton **Modules** (barre d’outils de gauche), voit ce qu’il pourra faire, puis l’active ou le désactive quand il veut.

Deux exemples sont livrés dans `/plugins` : `rations` (compteur de rations) et `meteo` (météo aléatoire).

## Ce qu’est un module

Un dossier avec deux fichiers :

```
mon-module/
  manifest.json
  main.js
```

### manifest.json

```json
{
  "id": "rations",
  "nom": "Compteur de rations",
  "version": "1.0.0",
  "description": "Ce que fait le module, en une ou deux phrases.",
  "auteur": "Toi",
  "permissions": ["fiches", "chat"],
  "script": "main.js",
  "hauteur": 250
}
```

- `id` : lettres minuscules, chiffres et tirets.
- `permissions` : ce que le module a le droit de faire (liste plus bas). Le MJ les voit avant d’installer.
- `hauteur` : hauteur de son cadre en pixels (80 à 600).

### main.js

Le script tourne dans un **cadre isolé** (`iframe` « sandbox ») : il n’a accès ni au site, ni aux clés, ni au réseau, ni aux données de la table. Il ne parle à l’appli que par l’objet `squelette` :

```js
const reponse = await squelette.appeler('nom.methode', arg1, arg2);
squelette.sur('evenement', (donnees) => { … });
```

Le script dessine son interface dans `<div id="app">`. Des styles simples sont fournis (boutons, classe `principal` pour le bouton rouge, classe `doux`, listes `ul.liste`).

Écris toujours du texte avec `textContent`, jamais avec `innerHTML` : un nom de personnage peut contenir n’importe quoi.

## Méthodes

| Méthode | Permission | Rôle |
|---|---|---|
| `scene.lire()` | aucune | `{ id, nom, lieu, nuit, meteo }` de la scène montrée aux joueurs |
| `scene.modifier({ nuit, meteo })` | `scene` | `nuit` de 0 (jour) à 1 ; `meteo` : `aucune`, `pluie`, `brume`, `braises`, `neige` |
| `jetons.lister()` | `jetons` | jetons de la scène : `{ id, nom, camp, x, y, cache, joueurs }` (les cachés seulement avec `mj`) |
| `jetons.modifier(id, { nom, x, y })` | `jetons` | renomme ou déplace un jeton |
| `fiches.lister()` | `fiches` | personnages : `{ id, nom, pv, pvMax, niveau }` |
| `chat.envoyer(texte, { narrateur })` | `chat` | écrit dans le fil (message de la table, ou texte de narrateur) |
| `des.lancer(formule, libelle)` | `des` | lance des dés pour toute la table (`"2d6+3"`), renvoie les totaux |
| `donnees.lire()` | aucune | données propres au module (gardées avec la campagne) |
| `donnees.ecrire(valeur)` | aucune | les remplace (50 Ko au plus, JSON) |
| `bibliotheque.ajouter(genre, valeur)` | `bibliotheque` | ajoute du contenu maison (`monsters`, `spells`, `items`…), au même format que « Mes ajouts » |

La permission `mj` donne en plus accès aux jetons cachés.

## Événements

| Événement | Données |
|---|---|
| `jet` | `{ libelle, par, totaux }` : un jet public vient d’être fait |
| `tour` | `{ jeton, round }` : le tour passe à un autre combattant |
| `deplacement` | `{ jeton, x, y }` : un jeton vient de bouger |
| `scene` | `{ id, nom }` : le MJ a changé de scène |

## Installer son module

Dans **Modules**, bouton **Installer depuis des fichiers…** : choisir ensemble `manifest.json` et le script. Le module est rangé avec la campagne (il suit l’export `.squelette`). Il tourne dans le navigateur du MJ ; ce qu’il écrit (fil, météo…) est vu par tous.
