import { expect, test } from '@playwright/test';
import { allData, createRanger, createTable, docJson, joinTable, newPage, tokenIdByName, tokenScreen } from './helpers';
const shot = async (pg: import('@playwright/test').Page, n: string) => { if (process.env.SHOTS) await pg.screenshot({ path: `/tmp/shots/${n}.png` }); };

/** Étape 3 : création de personnage, fiches, arcs, secrets, formes, montée de niveau, contenu maison. */

test('création en 7 étapes, brouillon gardé, fiche juste, arc suivi par le MJ, secret jamais envoyé', async ({ browser }) => {
  const mjP = await newPage(browser);
  const mj = mjP.page;
  const { invite } = await createTable(mj);
  const plP = await newPage(browser);
  const pl = plP.page;
  await joinTable(pl, invite, 'Isaure');

  // Le joueur ouvre l'assistant
  await pl.getByTestId('onglet-perso').click();
  await pl.getByTestId('creer-personnage').click();
  await expect(pl.getByTestId('creation')).toBeVisible();
  // 1. Univers
  await pl.getByLabel('Nom du personnage').fill('Isaure');
  await pl.getByText('Accorder au féminin').click();
  await pl.getByRole('button', { name: 'Espèce →' }).click();
  // 2. Espèce
  await pl.getByTestId('espece-elf').click();
  await pl.getByLabel('Lignée').selectOption({ label: 'Lignée elfique : elfe sylvestre' });
  await shot(pl, 'c2');
  await pl.getByRole('button', { name: 'Classe →' }).click();
  // 3. Classe
  await pl.getByTestId('classe-ranger').click();
  for (const s of ['perception', 'stealth', 'survival']) await pl.getByTestId(`competence-${s}`).click();
  await pl.getByRole('button', { name: 'Historique →' }).click();
  // 4. Historique, puis on ferme la page : le brouillon doit rester
  await pl.getByTestId('historique-soldier').click();
  await pl.reload();
  await pl.getByRole('button', { name: 'Voir le plateau' }).click();
  await pl.getByTestId('onglet-perso').click();
  await pl.getByTestId('creer-personnage').click();
  await expect(pl.getByTestId('numero-etape')).toHaveText('Étape 4 / 7');
  await expect(pl.getByTestId('historique-soldier')).toHaveAttribute('aria-pressed', 'true');
  await pl.getByLabel('Caractéristique à +2').selectOption({ label: 'Dextérité' });
  await pl.getByLabel('Caractéristique à +1').selectOption({ label: 'Constitution' });
  await pl.getByRole('button', { name: 'Caractéristiques →' }).click();
  // 5. Caractéristiques : on essaie les jets 4d6 (dés 3D), puis le tableau standard
  await pl.getByTestId('methode-des').click();
  for (let i = 0; i < 6; i++) await pl.getByTestId('lancer-4d6').click();
  await expect(pl.getByTestId('lancer-4d6')).toBeDisabled();
  await pl.getByTestId('methode-points').click();
  await expect(pl.getByTestId('points-restants')).toHaveText('Points restants : 27');
  await pl.getByTestId('methode-standard').click();
  const place: [string, string][] = [['Dextérité', '15'], ['Constitution', '14'], ['Sagesse', '13'], ['Force', '12'], ['Intelligence', '10'], ['Charisme', '8']];
  for (const [a, v] of place) await pl.getByLabel(`Valeur de ${a}`).selectOption(v);
  await expect(pl.getByTestId('apercu-dex')).toHaveText('17');
  await shot(pl, 'c5');
  await pl.getByRole('button', { name: 'Équipement →' }).click();
  await pl.getByRole('button', { name: 'Histoire et arcs →' }).click();
  // 7. Histoire et arc en 4 étapes
  await pl.getByLabel('Nom de l’arc').fill('La meute perdue');
  for (const [i, s] of ['Le départ', 'La piste', 'Le choix', 'Le retour'].entries()) await pl.getByLabel(`Étape ${i + 1} de l’arc`).fill(s);
  // Rôdeur niveau 1 : d10 + CON (+2) = 12 PV ; armure de cuir clouté 12 + DEX (+3) = 15 ; DD des sorts 8 + 2 + SAG (+1) = 11
  await shot(pl, 'c7');
  await expect(pl.getByTestId('apercu-pv')).toHaveText('12');
  await expect(pl.getByTestId('apercu-ca')).toHaveText('15');
  await expect(pl.getByTestId('apercu-dd')).toHaveText('11');
  await pl.getByRole('button', { name: 'Créer le personnage' }).click();
  await expect(pl.getByTestId('creation')).toHaveCount(0);
  await expect(pl.getByTestId('fiche-perso')).toBeVisible();
  await expect(pl.getByTestId('pv')).toContainText('12');
  await expect(pl.getByTestId('ca')).toHaveText('15');
  await shot(pl, 'fiche');

  // Le jeton du joueur est posé et relié à sa fiche ; le MJ le voit
  const tid = await tokenIdByName(mj, 'Isaure');
  const p = await tokenScreen(mj, tid);
  await mj.mouse.click(p.x, p.y);
  await expect(mj.getByTestId('fiche-perso')).toBeVisible();
  // Arc : le MJ avance, le joueur voit l'étape en cours
  await mj.getByRole('tab', { name: 'Arcs' }).click();
  await mj.getByRole('button', { name: 'Avancer l’arc' }).click();
  await pl.getByRole('tab', { name: 'Arcs' }).click();
  await expect(pl.getByTestId('arc-etape')).toHaveText('Étape 2 sur 4');
  await expect(pl.locator('.arc-etapes li.en-cours')).toHaveText('La piste');
  await shot(pl, 'arc');
  await shot(mj, 'mj-fiche');

  // Secret du MJ : jamais dans les données du joueur
  await mj.getByRole('tab', { name: 'Histoire' }).click();
  await mj.getByLabel('Secret').fill('Sa meute a été vendue par son frère.');
  await mj.waitForTimeout(1200);
  const plData = await pl.evaluate(() => {
    const w = window as unknown as { __squelette: { docs: Map<string, { toJSON?: () => unknown; getMap: (n: string) => { toJSON: () => unknown } }> } };
    return JSON.stringify([...w.__squelette.docs.entries()].map(([n, d]) => [n, ['sheets', 'secrets', 'sheetsPub', 'revealed'].map((m) => d.getMap(m).toJSON())]));
  });
  expect(plData).not.toContain('vendue par son frère');
  expect((await docJson(mj, 'mj', 'secrets')) ?? {}).toBeTruthy();

  await mjP.ctx.close();
  await plP.ctx.close();
});

test('formes avec fiche, montée de niveau, contenu maison, histoire révélée', async ({ browser }) => {
  test.setTimeout(150_000);
  const mjP = await newPage(browser);
  const mj = mjP.page;
  const { invite } = await createTable(mj);

  // Contenu maison : une espèce ajoutée en JSON par le MJ apparaît dans l'assistant du joueur
  await mj.getByTestId('onglet-biblio').click();
  await mj.getByRole('tab', { name: 'Mes ajouts' }).click();
  await mj.getByLabel('JSON du contenu maison').fill('{ "name": "Sylphe", "speed": 10.5, "darkvision": 18, "traits": [{ "name": "Pas du vent", "desc": "Aucune trace." }] }');
  await mj.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(mj.locator('.biblio-ligne', { hasText: 'Sylphe' })).toHaveCount(1);

  const plP = await newPage(browser);
  const pl = plP.page;
  await joinTable(pl, invite, 'Isaure');
  await pl.getByTestId('onglet-perso').click();
  await pl.getByTestId('creer-personnage').click();
  await pl.getByRole('button', { name: 'Espèce →' }).click();
  await expect(pl.getByTestId('espece-maison-sylphe')).toContainText('Sylphe · maison');
  await pl.getByRole('button', { name: 'Fermer (le brouillon reste)' }).click();
  await createRanger(pl);

  // Montée au niveau 2 : les bons choix (rôdeur : expertise, nouvelles aptitudes, emplacements)
  await pl.getByRole('button', { name: 'Monter au niveau 2' }).click();
  const modal = pl.getByTestId('montee-niveau');
  await expect(modal).toContainText('Expertise (0/1)');
  await expect(modal).toContainText('Moyenne : 6 + 2');
  await modal.getByRole('button', { name: 'Perception' }).click();
  await expect(modal).toContainText('Nouveaux sorts (0/1)');
  await modal.getByRole('button', { name: /Hunter’s Mark|Hunter's Mark/ }).click();
  await pl.getByRole('button', { name: 'Passer au niveau 2' }).click();
  await expect(pl.getByTestId('fiche-perso')).toContainText('Rôdeur niv. 2');
  await expect(pl.getByTestId('pv')).toContainText('20');

  // Le MJ pose un loup ; formes : « changer aussi la fiche » remplace PV, CA et attaques, et revenir restaure
  await mj.getByRole('tab', { name: 'Créatures' }).click();
  await mj.getByLabel('Chercher une créature').fill('loup');
  await mj.getByTestId('creature-wolf').click();
  await mj.getByRole('button', { name: 'Poser sur la carte' }).click();
  const loup = await tokenIdByName(mj, 'Loup');
  await expect(mj.getByTestId('ca')).toHaveText('12');
  await mj.getByRole('button', { name: 'Réglages du jeton' }).click();
  await mj.getByRole('button', { name: 'Ajouter une forme' }).click();
  await mj.getByRole('button', { name: 'Masquer les réglages du jeton' }).click();
  await mj.getByLabel('Changer aussi la fiche pour la forme Forme 2').check();
  await mj.getByLabel('Attaques de la forme Forme 2').fill('Ours brun'); // reprend attaques, CA et PV de l'ours
  await expect(mj.locator('.forme-fiche')).toContainText('Attaques : Bite, Claw');
  await mj.getByLabel('CA de la forme Forme 2').fill('16');
  await mj.getByLabel('PV max de la forme Forme 2').fill('30');
  // On prend la forme (menu clic droit du jeton)
  const lp = await tokenScreen(mj, loup);
  await mj.mouse.click(lp.x, lp.y, { button: 'right' });
  await mj.getByRole('menuitemradio', { name: /Forme 2/ }).click();
  await expect(mj.getByTestId('ca')).toHaveText('16');
  await expect(mj.getByTestId('pv')).toContainText('30');
  await expect(mj.locator('.actions-liste')).toContainText('Claw');
  await mj.mouse.click(lp.x, lp.y, { button: 'right' });
  await mj.getByRole('menuitemradio', { name: /Normale/ }).click();
  await expect(mj.getByTestId('ca')).toHaveText('12');
  await expect(mj.getByTestId('pv')).toContainText('11');
  await expect(mj.locator('.actions-liste')).not.toContainText('Claw');

  // Histoire d'une créature : cachée, puis « Révéler aux joueurs »
  await mj.getByRole('tab', { name: 'Histoire' }).click();
  await mj.getByLabel('Histoire', { exact: true }).fill('Le loup qui a suivi Isaure depuis Corne-Noire.');
  await mj.waitForTimeout(600);
  expect(await allData(pl)).not.toContain('Corne-Noire');
  await selectToken(pl, loup);
  await expect(pl.getByTestId('histoire-revelee')).toHaveCount(0);
  await mj.getByTestId('reveler').getByText('L’histoire').click();
  await expect(pl.getByTestId('histoire-revelee')).toHaveText('Le loup qui a suivi Isaure depuis Corne-Noire.');

  await mjP.ctx.close();
  await plP.ctx.close();
});

async function selectToken(page: import('@playwright/test').Page, id: string) {
  const p = await tokenScreen(page, id);
  await page.mouse.click(p.x, p.y);
}
