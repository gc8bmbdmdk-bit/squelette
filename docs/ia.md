# Activer l'IA du MJ

L'IA (atelier de campagne, mentor, génération, souffleur) appelle l'API Claude depuis le **serveur** de Squelette. La clé reste un secret du serveur : elle n'est jamais dans le site, ni dans le dépôt, ni envoyée aux navigateurs. Sans clé, toute l'appli fonctionne ; seuls les boutons d'IA expliquent comment l'activer.

L'abonnement Claude Pro ne donne pas de clé d'API : l'API se paie à part, à l'usage, avec des crédits achetés d'avance.

## 1. Créer la clé (environ 5 minutes)

1. Va sur <https://platform.claude.com> et connecte-toi (tu peux utiliser la même adresse e-mail que pour Claude).
2. **Crédits** : menu *Billing* (Facturation) → achète un petit montant (par exemple 5 $). Tu peux aussi y fixer une limite de dépense mensuelle : c'est une sécurité en plus du plafond réglé dans Squelette.
3. **Clé** : menu *API Keys* → **Create Key** → donne-lui un nom (« Squelette ») → copie la clé (elle commence par `sk-ant-`). Elle ne sera plus affichée ensuite.

## 2. La donner au serveur, par GitHub

1. Dans le dépôt `squelette` : *Settings → Secrets and variables → Actions* → **New repository secret**.
2. Nom : `ANTHROPIC_API_KEY`. Valeur : la clé copiée. **Add secret**.
3. Onglet *Actions* → « Tests et mise en ligne » → **Run workflow**. Au bout de 2 à 3 minutes, la clé est enregistrée comme secret du serveur Cloudflare.

Ne colle jamais la clé dans une conversation, un message ou un fichier.

## 3. Régler les dépenses dans Squelette

Dans la table, **Options → IA** (MJ seulement) :

- **Consommation** : nombre d'appels, jetons et coût estimé, aujourd'hui et ce mois-ci.
- **Plafond mensuel** (5 € par défaut) : une fois atteint, l'IA se met en pause avec un message clair, jusqu'au mois suivant ou jusqu'à ce que tu le relèves.
- **Modèles** : Claude Opus 5.6 pour les grandes générations (« Génère tout », « Générer ») ; Claude Sonnet 5.6, plus rapide et moins cher, pour le souffleur, le mentor et les coups de pouce. Claude Haiku 5.5 est encore bien moins cher, mais plus simple.

Ordre de grandeur (prix publics de décembre 2026) : un acte complet avec Opus coûte en général entre 0,15 € et 0,50 € ; une idée du souffleur ou une réponse du mentor avec Sonnet, moins d'un centime. Avant « Génère tout », l'atelier affiche une estimation.

Le coût affiché est une estimation calculée par Squelette ; la facture réelle est sur la plateforme Claude.

## Pour les curieux

- Appels : `server/src/ai.ts` (Worker), route `/api/tables/<table>/ai`, réservée au MJ (un joueur reçoit un refus 403).
- Instructions données à l'IA : fichiers texte de `server/prompts/`, faciles à modifier.
- Tests et développement : `npm run dev` lance le serveur avec une IA **simulée** (`AI_MOCK=1`), qui renvoie des réponses fixes et ne coûte rien.
