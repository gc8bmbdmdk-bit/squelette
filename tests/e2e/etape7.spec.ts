import { test, expect, type Page } from '@playwright/test';
import { createTable, joinTable, newPage } from './helpers';

/*
 * Étape 7 : l'IA du MJ (cahier, section 8). Le serveur de test tourne avec AI_MOCK=1 :
 * l'IA est simulée (réponses fixes, envoyées au fil de l'eau, consommation fictive).
 */

type D = { toJSON: () => unknown };
type W = { __squelette: { docs: Map<string, D>; tableId: string; keyValue: string } };

const everything = (page: Page) =>
  page.evaluate(() => {
    const out: Record<string, unknown> = {};
    for (const [n, d] of (window as unknown as W).__squelette.docs) out[n] = d.toJSON();
    return JSON.stringify(out);
  });

const jauge = (m: Page) => m.getByTestId('jauge-mentor').locator('span');

async function addPlace(mj: Page, name: string, scenes: number) {
  await mj.getByTestId('ajouter-lieu').click();
  await mj.getByLabel('Nom du lieu').fill(name);
  for (let i = 0; i < scenes; i++) await mj.getByTestId('nouvelle-scene-lieu').click();
}

test('Génère tout : 4 personnages de niveau 5, acte complet en brouillon, puis vrais objets, rien chez les joueurs', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const joueur = await newPage(browser);
  await joinTable(joueur.page, invite, 'Bran');
  const m = mj.page;
  const anthropicCalls: string[] = [];
  m.on('request', (r) => {
    if (/anthropic|claude\.com|vercel/.test(r.url()) || r.headers()['x-api-key']) anthropicCalls.push(r.url());
  });

  await m.getByTestId('ouvrir-campagne').click();
  await m.getByTestId('campagne-atelier').click();
  await expect(m.getByTestId('genere-tout')).toBeVisible();
  await m.getByLabel('Nombre de personnages').fill('4');
  await m.getByLabel('Niveau des personnages').fill('5');
  await m.getByLabel('Idée de départ').fill('Une cloche qui sonne seule la nuit.');
  await expect(m.getByTestId('estimation')).toContainText('$');
  await m.getByTestId('generer-acte').click();
  // Le texte arrive au fil de l'eau : le brouillon se remplit pendant que l'IA écrit.
  await expect(m.getByTestId('ia-en-cours')).toBeVisible();
  await expect(m.getByTestId('brouillon')).toContainText('Les cendres de Corne-Noire');
  await expect(m.getByTestId('ia-en-cours')).toBeHidden({ timeout: 15_000 });
  const draft = m.getByTestId('brouillon');
  await expect(draft).toContainText('Brouillon');
  await expect(draft).toContainText('Ossian le Cendreux');
  await expect(draft).toContainText('Mortel'); // le combat final est signalé dès le brouillon

  // Avant « Ajouter à la campagne » : rien chez le joueur (on lit aussi l'univers et le journal publics).
  await joueur.page.evaluate(() => { const d = (window as unknown as { __squelette: { docs: Map<string, { getMap: (n: string) => unknown; getArray: (n: string) => unknown }> } }).__squelette.docs.get('public')!; d.getMap('universPub'); d.getArray('journalPub'); });
  await joueur.page.waitForTimeout(800);
  let seen = await everything(joueur.page);
  expect(seen).not.toContain('Ossian');
  expect(seen).not.toContain('Corne-Noire');

  await draft.getByRole('button', { name: 'Ajouter à la campagne' }).click();
  // Les 8 éléments du mentor sont remplis.
  await expect(jauge(m)).toHaveText('8 sur 8 prêts');
  await expect(m.getByLabel('Accroche', { exact: true })).toHaveValue(/cloche sonne seule/);
  await expect(m.getByLabel('Nom de l’antagoniste')).toHaveValue('Ossian le Cendreux');

  // De vrais objets : lieux et branches dans le déroulé, rencontres avec créatures de la bibliothèque.
  await m.getByTestId('campagne-deroule').click();
  for (const n of ['Corne-Noire', 'La route des Saules', 'Le marché aux cendres', 'La crypte du brasier']) await expect(m.getByTestId(`lieu-${n}`)).toBeVisible();
  await expect(m.locator('.lien-texte', { hasText: 'si les joueurs suivent la marchande' })).toHaveCount(1);
  await m.getByTestId('lieu-La crypte du brasier').click();
  await expect(m.getByTestId('lieu-choisi').locator('.scene-lieu')).toHaveCount(2);

  // Rencontre trop dure : danger mortel, « Équilibrer » propose plus juste.
  await m.getByTestId('campagne-atelier').click();
  const giants = m.getByTestId('rencontre-Les géants du brasier');
  await expect(giants.getByTestId('danger-Les géants du brasier')).toHaveText('Mortel');
  await expect(giants).toContainText('Danger mortel pour 4 personnages de niveau 5');
  await giants.getByRole('button', { name: 'Équilibrer' }).click();
  await expect(m.getByTestId('proposition-equilibre')).toContainText('2 × Géant des collines');
  await m.getByTestId('proposition-equilibre').getByRole('button', { name: 'Appliquer' }).click();
  await expect(giants.getByTestId('danger-Les géants du brasier')).toHaveText('Élevé');
  await expect(m.getByTestId('rencontre-Loups affamés').getByTestId('danger-Loups affamés')).toHaveText('Faible');

  // Les PNJ sont des fiches d'univers secrètes, avec un jeton caché et « ce qu'il sait » pour le souffleur.
  const mjDocs = await everything(m);
  expect(mjDocs).toContain('Vesna');
  expect(mjDocs).toContain("L'entrée de la crypte est sous le puits du marché.");
  await joueur.page.waitForTimeout(800);
  seen = await everything(joueur.page);
  expect(seen).not.toContain('Ossian');
  expect(seen).not.toContain('Vesna');
  expect(seen).not.toContain('Danger');

  // Révélation : le MJ rend Vesna connue ; le joueur la voit, sans son secret.
  await m.getByTestId('campagne-univers').click();
  await m.getByRole('button', { name: 'PNJ' }).click();
  await m.locator('.dalle', { hasText: 'Vesna' }).click();
  await m.getByTestId('connu-joueurs').check();
  // Le joueur ouvre l'univers de la campagne.
  const p = joueur.page;
  await p.getByTestId('ouvrir-campagne').click();
  await p.getByTestId('campagne-univers').click();
  await expect(p.getByTestId('campagne')).toContainText('Vesna');
  await expect.poll(() => everything(joueur.page)).toContain('Vesna');
  seen = await everything(joueur.page);
  expect(seen).not.toContain('Elle renseigne le culte');

  // Aucun appel direct au fournisseur d'IA ni clé dans les échanges du navigateur.
  expect(anthropicCalls).toEqual([]);
});

test('Écris avec moi, coup de pouce, mentor, génération ciblée, souffleur, suivi et plafond, joueur refusé', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page);
  const joueur = await newPage(browser);
  await joinTable(joueur.page, invite, 'Bran');
  const m = mj.page;

  await m.getByTestId('ouvrir-campagne').click();
  await m.getByRole('button', { name: 'Créer le premier acte' }).click();
  await addPlace(m, 'Corne-Noire', 2);
  await addPlace(m, 'La crypte', 1);

  // « Écris avec moi » : la jauge passe de 5 à 6 sur 8 avec la motivation de l'antagoniste.
  await m.getByTestId('campagne-atelier').click();
  await m.getByTestId('mode-ecris').click();
  await m.getByLabel('Accroche', { exact: true }).fill('Une cloche sonne seule la nuit.');
  await m.getByLabel('Enjeu', { exact: true }).fill('La ville brûlera à la nouvelle lune.');
  await m.getByLabel('Nom de l’antagoniste').fill('Ossian');
  await m.getByLabel('Récompenses', { exact: true }).fill('300 pièces d’or');
  await expect(jauge(m)).toHaveText('5 sur 8 prêts');
  await expect(m.getByTestId('mentor')).toContainText('Il manque : Antagoniste');
  await expect(m.getByTestId('mentor')).toContainText('Un méchant sans motivation devient un simple obstacle');
  await m.getByLabel('Motivation de l’antagoniste').fill('Venger sa sœur.');
  await expect(jauge(m)).toHaveText('6 sur 8 prêts');
  await expect(m.getByTestId('mentor')).toContainText('Il manque : Rencontres');

  // Question au mentor.
  await m.getByLabel('Poser une question au mentor').fill('Comment rendre mon méchant crédible ?');
  await m.getByRole('button', { name: 'Demander' }).click();
  await expect(m.getByTestId('mentor-reponse')).toContainText('Un bon méchant agit pour une raison');

  // Coup de pouce sur la fin : 3 idées, on en garde une.
  await m.getByTestId('mode-pouce').click();
  await m.getByRole('button', { name: 'Coup de pouce : Fin' }).click();
  const ideas = m.getByTestId('idees');
  await expect(ideas.locator('.idee')).toHaveCount(3);
  await ideas.locator('.idee').first().getByRole('button', { name: 'Utiliser' }).click();
  await expect(m.getByLabel('Fin', { exact: true })).toHaveValue(/sœur/);
  await expect(jauge(m)).toHaveText('7 sur 8 prêts');

  // Rencontre faite à la main : 4 géants pour 4 personnages de niveau 5, c'est mortel.
  await m.getByTestId('nouvelle-rencontre').click();
  await m.getByLabel('Chercher une créature').fill('géant des collines');
  await m.getByLabel('Créature à ajouter').selectOption({ index: 1 });
  await m.getByLabel('Nombre de créatures').fill('4');
  await m.getByRole('button', { name: 'Ajouter la créature' }).click();
  const r = m.getByTestId('rencontre-Rencontre 1');
  await expect(r.getByTestId('danger-Rencontre 1')).toHaveText('Mortel');
  await r.getByRole('button', { name: 'Équilibrer' }).click();
  await m.getByTestId('proposition-equilibre').getByRole('button', { name: 'Appliquer' }).click();
  await expect(r.getByTestId('danger-Rencontre 1')).not.toHaveText('Mortel');
  await expect(jauge(m)).toHaveText('8 sur 8 prêts');

  // Génération ciblée : un PNJ, en brouillon, puis ajouté à l'univers.
  await m.getByTestId('campagne-generer').click();
  await m.getByLabel('Type d’élément').selectOption('pnj');
  await m.getByLabel('Ton idée').fill('Un aubergiste qui cache un fugitif');
  await m.getByTestId('generer-cible').click();
  await expect(m.getByTestId('brouillon')).toContainText('Maître Aldric');
  await m.getByTestId('brouillon').getByRole('button', { name: 'Ajouter à la campagne' }).click();
  await expect.poll(() => everything(m)).toContain('Maître Aldric');
  await m.getByRole('button', { name: 'Fermer la campagne' }).click();

  // Souffleur : « Autre idée » propose une variante adaptée, qu'on peut garder.
  await m.keyboard.press('s');
  await expect(m.getByTestId('souffleur')).toBeVisible();
  await m.getByTestId('autre-idee').click();
  await expect(m.getByTestId('variante')).toContainText('Variante (« À lire »)');
  await m.getByRole('button', { name: 'Garder cette note' }).click();
  await expect(m.getByTestId('souffleur-texte')).toContainText('la pluie redouble');

  // Suivi : nombre d'appels et coût estimé.
  await m.getByRole('button', { name: 'Options' }).click();
  await m.getByRole('tab', { name: 'IA' }).click();
  await expect(m.getByTestId('ia-cle')).toHaveText('IA simulée (tests)');
  const conso = m.getByTestId('conso-ia');
  await expect(conso.locator('tbody tr').first().locator('td').nth(1)).toHaveText('4'); // mentor, idées, PNJ, souffleur
  await expect(conso).toContainText('€');
  // Plafond atteint : l'IA se met en pause avec un message clair.
  await m.getByLabel('Plafond mensuel en euros').fill('0');
  await m.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(m.getByTestId('options-ia')).toContainText('L’IA est en pause');
  await m.keyboard.press('Escape');
  await m.getByTestId('autre-idee').click();
  await expect(m.getByTestId('souffleur-ia')).toContainText('L’IA est en pause');

  // Un joueur qui appelle l'IA directement est refusé par le serveur.
  const status = await joueur.page.evaluate(async () => {
    const s = (window as unknown as W).__squelette;
    const res = await fetch(`http://localhost:8787/api/tables/${s.tableId}/ai`, { method: 'POST', headers: { 'X-Squelette-Key': s.keyValue, 'Content-Type': 'application/json' }, body: JSON.stringify({ task: 'mentor', text: 'bonjour' }) });
    return res.status;
  });
  expect(status).toBe(403);
});

test('Sans clé d’IA : tout fonctionne, et les boutons d’IA expliquent comment l’activer', async ({ browser }) => {
  const mj = await newPage(browser);
  const m = mj.page;
  await m.route('**/ai/status', (route) =>
    route.fulfill({
      json: { configured: false, providers: [], mock: false, models: { big: 'deepseek/deepseek-v4.1-flash-1214', small: 'deepseek/deepseek-v4.1-flash-1214' }, capUsd: 5, today: { calls: 0, input: 0, output: 0, usd: 0 }, month: { calls: 0, input: 0, output: 0, usd: 0 }, paused: false },
    }),
  );
  await createTable(m);
  await m.getByTestId('ouvrir-campagne').click();
  await m.getByTestId('campagne-atelier').click();
  await expect(m.getByTestId('ia-off')).toContainText('L’IA n’est pas encore activée');
  await expect(m.getByTestId('ia-off')).toContainText('AI_GATEWAY_API_KEY');
  await expect(m.getByTestId('generer-acte')).toBeDisabled();
  // Le reste marche : on crée un acte et un lieu à la main.
  await m.getByTestId('campagne-deroule').click();
  await m.getByRole('button', { name: 'Créer le premier acte' }).click();
  await addPlace(m, 'Corne-Noire', 1);
  await m.getByRole('button', { name: 'Fermer la campagne' }).click();
  await m.keyboard.press('s');
  await m.getByTestId('autre-idee').click();
  await expect(m.getByTestId('souffleur-ia')).toContainText('docs/ia.md');
});
