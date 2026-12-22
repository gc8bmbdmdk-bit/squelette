# Mettre Squelette en ligne

Le site est publié sur **GitHub Pages** et le serveur de jeu (synchro en temps réel, fichiers) sur **Cloudflare Workers**, en offre gratuite. Après la mise en place ci-dessous, chaque modification poussée sur la branche `main` met tout à jour automatiquement.

## 1. Le site (GitHub Pages)

Une seule fois : dans le dépôt, onglet **Settings** → menu de gauche **Pages** → rubrique *Build and deployment*, champ **Source** : choisir **« GitHub Actions »**. C'est tout, rien à enregistrer.

Adresse du site : `https://<ton-compte>.github.io/squelette/`.

## 2. Le serveur (Cloudflare), environ 10 minutes, une seule fois

1. **Créer un compte gratuit** sur <https://dash.cloudflare.com/sign-up> (adresse e-mail et mot de passe, puis valider l'e-mail). Aucune carte bancaire n'est demandée pour les Workers gratuits.
2. **Choisir ton sous-domaine** : dans le menu de gauche, *Compute (Workers) → Workers & Pages*. À la première visite, Cloudflare te demande un sous-domaine `xxx.workers.dev` : choisis ce que tu veux (par exemple ton pseudo).
3. **Copier ton identifiant de compte** (*Account ID*) : sur la page *Workers & Pages*, colonne de droite, bouton copier à côté de « Account ID ». Garde-le de côté.
4. **Créer un jeton d'accès** pour GitHub :
   - en haut à droite, ton profil → *My Profile* → *API Tokens* → **Create Token** ;
   - choisis le modèle **« Edit Cloudflare Workers »** → *Use template* ;
   - *Account Resources* : « Include » + ton compte ; *Zone Resources* : « All zones » ;
   - *Continue to summary* → **Create Token**, puis copie le jeton (il ne sera plus affiché ensuite).
5. **Donner ces deux valeurs à GitHub** : dans le dépôt `squelette`, *Settings → Secrets and variables → Actions* → **New repository secret**, deux fois :
   - Nom `CLOUDFLARE_API_TOKEN`, valeur : le jeton de l'étape 4 ;
   - Nom `CLOUDFLARE_ACCOUNT_ID`, valeur : l'identifiant de l'étape 3.
6. **Lancer la mise en ligne** : onglet *Actions* du dépôt → « Tests et mise en ligne » → **Run workflow** → *Run workflow*. Au bout de 2 à 3 minutes, les trois étapes sont vertes et le site parle au serveur.

Ne colle jamais ce jeton dans une conversation ou un fichier du dépôt : il reste dans les secrets GitHub.

## Plus tard

- **Clé d'IA** (étape 7) : voir [docs/ia.md](ia.md). Elle est donnée au serveur par un secret GitHub, jamais dans le code.
- **Stockage R2** : pas nécessaire. Les fichiers (cartes, images, sons) sont gardés dans le stockage de chaque table (Durable Object), ce qui évite d'activer R2. Voir la note du 21/12 dans `CLAUDE.md`.

## Développement local

```bash
npm install
npm run dev        # serveur local (port 8787) + site (http://localhost:5173)
npm test           # tests unitaires
npm run test:e2e   # tests à deux navigateurs (Playwright)
```
