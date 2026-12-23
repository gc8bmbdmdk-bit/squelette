# Activer l'IA du MJ

L'IA (atelier de campagne, mentor, génération, souffleur) est appelée depuis le **serveur** de Squelette. La clé reste un secret du serveur : elle n'est jamais dans le site, ni dans le dépôt, ni envoyée aux navigateurs. Sans clé, toute l'appli fonctionne ; seuls les boutons d'IA expliquent comment l'activer.

Deux clés sont possibles. **Une seule suffit.**

| | Vercel (conseillé pour commencer) | Claude |
| --- | --- | --- |
| Prix | 5 $ de crédit offert par mois | À l'usage, crédits achetés d'avance |
| Modèles | Modèles gratuits d'autres marques (DeepSeek, Mistral…) | Claude Opus, Sonnet, Haiku |
| Carte bancaire | Demandée par Vercel pour débloquer le crédit | Oui, pour acheter les crédits |
| Nom du secret | `AI_GATEWAY_API_KEY` | `ANTHROPIC_API_KEY` |

## Avec Vercel, étape par étape (environ 10 minutes)

### 1. Créer la clé

1. Va sur <https://vercel.com/signup> et crée un compte **Hobby** (gratuit). Tu peux te connecter avec GitHub.
2. Dans le menu de gauche du tableau de bord, ouvre **AI Gateway**, puis **API Keys**.
3. Clique sur **Create key**, donne-lui le nom « Squelette » et valide.
4. Copie la clé tout de suite : elle ne sera plus affichée ensuite.

### 2. Débloquer le crédit gratuit

Vercel demande un **moyen de paiement valide** avant de laisser utiliser le crédit gratuit. Ajoute ta carte dans les réglages de ton compte (*Settings → Billing*).

**N'achète pas de crédits AI Gateway** (Vercel le propose quand on clique sur le solde, en haut à droite) : dès le premier achat, ton compte passe en formule payante et les 5 $ offerts chaque mois disparaissent. Laisse aussi la recharge automatique (*Auto-reload*) désactivée, comme elle l'est au départ.

### 3. Donner la clé à Squelette, par GitHub

1. Ouvre <https://github.com/gc8bmbdmdk-bit/squelette/settings/secrets/actions> et clique sur **New repository secret**.
2. Nom : `AI_GATEWAY_API_KEY`. Valeur : la clé copiée. Clique sur **Add secret**.
3. Ouvre <https://github.com/gc8bmbdmdk-bit/squelette/actions/workflows/deploy.yml>, clique sur **Run workflow**, puis encore sur **Run workflow**. Attends 2 à 3 minutes que la ligne devienne verte.
4. Dans Squelette, ouvre ta table puis **Options → IA** : tu dois lire « Clé d'IA : configurée (Vercel) ».

Ne colle jamais la clé dans une conversation, un message ou un fichier.

### Si un message d'erreur s'affiche

- **« Vercel demande d'ajouter une carte bancaire »** : reprends l'étape 2.
- **« La clé Vercel du serveur est refusée »** : la clé est mal copiée ou supprimée. Crée-en une autre, remplace la valeur du secret, relance le workflow.
- **« Le crédit Vercel du mois est épuisé »** : il faut attendre le renouvellement. Le reste de l'appli fonctionne.
- **« Aucun modèle gratuit de Vercel n'a pu répondre »** : l'offre gratuite limite le nombre de demandes rapprochées. Réessaie un peu plus tard.

## Avec Claude

L'abonnement Claude Pro ne donne pas de clé d'API : l'API se paie à part.

1. Va sur <https://platform.claude.com>, achète un petit montant de crédits (menu *Billing*, par exemple 5 $), puis crée une clé (menu *API Keys*). Elle commence par `sk-ant-`.
2. Suis l'étape 3 ci-dessus, avec le nom `ANTHROPIC_API_KEY`.

Si les deux clés sont posées, Vercel est utilisé par défaut et tu peux choisir un modèle Claude dans Options → IA. Pour ne plus utiliser une clé, il faut la supprimer chez son fournisseur : retirer le secret GitHub ne l'efface pas du serveur.

## Régler les dépenses dans Squelette

Dans la table, **Options → IA** (MJ seulement) :

- **Consommation** : nombre d'appels, jetons et coût estimé, aujourd'hui et ce mois-ci.
- **Plafond mensuel** (5 € par défaut, par table) : une fois atteint, l'IA se met en pause jusqu'au mois suivant ou jusqu'à ce que tu le relèves.
- **Modèles** : un pour les grandes générations, un pour le souffleur, le mentor et les coups de pouce.

Ordre de grandeur (prix de décembre 2026) : un acte complet coûte 1 à 3 centimes avec DeepSeek V4.1 Flash, et entre 0,15 € et 0,50 € avec Claude Opus. Le coût affiché est une estimation ; le montant réel est sur le site du fournisseur.

## Créer la carte d'une scène

Dans une scène, clique sur **Créer la carte** et décris le lieu en une phrase. L'IA écrit seulement le plan (salles, passages, objets), puis Squelette dessine l'image lui-même dans ton navigateur, en quelques secondes. Aucune IA d'images n'est utilisée.

- L'aperçu montre la carte avec ses cases. **Refaire** en propose une autre, **Utiliser cette carte** la pose avec sa grille, ses murs, ses portes et ses lumières.
- Poser une carte remplace la carte et tous les murs de la scène.
- Un passage secret ressemble à un mur pour tout le monde. Il est noté pour toi dans le Souffleur.
- Coût calculé : environ un demi-centime par carte avec DeepSeek V4.1 Flash.

## Pour les curieux

- Appels : `server/src/ai.ts` (Claude) et `server/src/ai-gateway.ts` (Vercel), route `/api/tables/<table>/ai`, réservée au MJ (un joueur reçoit un refus 403).
- Modèles gratuits proposés : `AI_MODELS` dans `shared/src/ai.ts`. Vercel change parfois la liste ([modèles de l'offre gratuite](https://vercel.com/ai-gateway/models?freeTier=true)) : si un modèle est refusé ou saturé, le serveur essaie le suivant.
- Confidentialité : chaque demande à Vercel interdit l'usage de tes textes pour entraîner des modèles.
- Instructions données à l'IA : fichiers texte de `server/prompts/`, faciles à modifier.
- Tests et développement : `npm run dev` lance le serveur avec une IA **simulée** (`AI_MOCK=1`), qui renvoie des réponses fixes et ne coûte rien.
