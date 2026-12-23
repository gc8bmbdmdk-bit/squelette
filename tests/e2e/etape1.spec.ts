import { test, expect } from '@playwright/test';
import {
  FIX,
  addTokenWithImage,
  createTable,
  displayed,
  docJson,
  joinTable,
  me,
  newPage,
  shownForm,
  tokenIdByName,
  tokenScreen,
  waitSynced,
} from './helpers';

test('Étape 0 : l’échelle de l’interface change sans toucher à l’image de test', async ({ browser }) => {
  const { page, ctx } = await newPage(browser);
  await page.goto('/#/composants');
  const img0 = await page.getByTestId('image-test').boundingBox();
  await page.getByTestId('compact').click();
  const btn85 = await page.getByTestId('confort').boundingBox();
  await page.getByTestId('confort').click();
  const btn100 = await page.getByTestId('confort').boundingBox();
  const img1 = await page.getByTestId('image-test').boundingBox();
  expect(btn100!.width / btn85!.width).toBeCloseTo(1 / 0.85, 1);
  expect(img1!.width).toBe(img0!.width);
  expect(img1!.height).toBe(img0!.height);
  // Couleurs et polices de D-plateau
  const font = await page.locator('.bloc h2').first().evaluate((el) => getComputedStyle(el).fontFamily);
  expect(font).toContain('Cinzel');
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe('rgb(9, 9, 11)');
  await ctx.close();
});

test('Table complète : invitation, carte, jetons, contrôle, formes, jeton caché', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite, mjLink } = await createTable(mj.page);
  expect(mjLink).toContain('?k=');

  // Un joueur entre avec un pseudo seul
  const pl = await newPage(browser);
  // On enregistre tout ce que le navigateur du joueur reçoit du serveur.
  const received: string[] = [];
  pl.page.on('websocket', (ws) =>
    ws.on('framereceived', (f) => received.push(typeof f.payload === 'string' ? f.payload : Buffer.from(f.payload).toString('latin1'))),
  );
  await joinTable(pl.page, invite, 'Isaure');
  await expect(mj.page.locator('.participant', { hasText: 'Isaure' })).toBeVisible();
  expect((await me(pl.page))?.role).toBe('joueur');

  // Carte de 4096 px : visible chez le joueur en moins de 5 s
  const t0 = Date.now();
  await mj.page.getByTestId('import-carte').setInputFiles(`${FIX}/carte-4096.jpg`);
  await expect(pl.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee', { timeout: 5000 });
  console.log(`Carte 4096 px visible chez le joueur en ${Date.now() - t0} ms`);

  // Jeton avec image importée
  await addTokenWithImage(mj.page, 'Brann', `${FIX}/brann.png`);
  const id = await tokenIdByName(pl.page, 'Brann');
  await expect.poll(() => shownForm(pl.page, id)).toContain('|');

  // Le MJ donne le contrôle au joueur (clic droit → Donner le contrôle)
  const p = await tokenScreen(mj.page, id);
  await mj.page.mouse.click(p.x, p.y, { button: 'right' });
  await mj.page.getByRole('menuitem', { name: 'Donner le contrôle…' }).click();
  await mj.page.getByRole('menu').getByText('Isaure').click();
  await mj.page.keyboard.press('Escape');
  await expect.poll(async () => ((await docJson(pl.page, 'public', 'tokens')) as Record<string, { owners: string[] }>)[id].owners.length).toBe(1);

  // Le joueur le déplace : le MJ voit le jeton glisser le long du trajet
  const start = await displayed(mj.page, id);
  const sp = await tokenScreen(pl.page, id);
  await pl.page.mouse.move(sp.x, sp.y);
  await pl.page.mouse.down();
  for (let i = 1; i <= 20; i++) await pl.page.mouse.move(sp.x + i * 8, sp.y + (i <= 10 ? 0 : (i - 10) * 8));
  const samples: { x: number; y: number }[] = [];
  const watch = (async () => {
    for (let i = 0; i < 60; i++) {
      const d = await displayed(mj.page, id);
      if (d) samples.push(d);
      await mj.page.waitForTimeout(25);
    }
  })();
  await pl.page.mouse.up();
  await watch;
  const end = samples[samples.length - 1];
  expect(end.x).not.toBe(start!.x);
  const intermediate = samples.filter((s) => (s.x !== start!.x || s.y !== start!.y) && (s.x !== end.x || s.y !== end.y));
  expect(intermediate.length).toBeGreaterThan(2); // il a glissé, il ne s'est pas téléporté

  // Clic droit → Changer de forme : l'image change chez les deux, avec l'effet choisi
  const before = await shownForm(pl.page, id);
  // On attend que le jeton ait fini de glisser chez le MJ avant de cliquer dessus.
  let prev = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await displayed(mj.page, id));
    const still = now === prev;
    prev = now;
    return still;
  }, { intervals: [250] }).toBe(true);
  const p2 = await tokenScreen(mj.page, id);
  await mj.page.mouse.click(p2.x, p2.y, { button: 'right' });
  await mj.page.getByLabel('Effet de transformation').selectOption('eclat');
  await mj.page.getByTestId('forme-image').setInputFiles(`${FIX}/ours.png`);
  await expect.poll(() => shownForm(pl.page, id)).not.toBe(before);
  await expect.poll(() => shownForm(mj.page, id)).not.toBe(before);
  const tok = ((await docJson(pl.page, 'public', 'tokens')) as Record<string, { formFx: string; forms: unknown[] }>)[id];
  expect(tok.formFx).toBe('eclat');
  expect(tok.forms.length).toBe(2);
  await mj.page.keyboard.press('Escape');

  // Jeton caché : absent de l'écran ET des données reçues par le joueur
  await addTokenWithImage(mj.page, 'LoupSecretQ7', `${FIX}/ours.png`, true);
  await tokenIdByName(mj.page, 'LoupSecretQ7', 'mj');
  await pl.page.waitForTimeout(1500);
  expect(received.join('\n')).not.toContain('LoupSecretQ7');
  expect(JSON.stringify(await docJson(pl.page, 'public', 'tokens'))).not.toContain('LoupSecretQ7');
  expect(await pl.page.evaluate(() => [...(window as never as { __squelette: { docs: Map<string, unknown> } }).__squelette.docs.keys()])).not.toContain('mj');

  // Le joueur ferme et rouvre son navigateur : il retrouve son pseudo et ses jetons
  const myId = (await me(pl.page))!.id;
  await pl.page.close();
  const again = await pl.ctx.newPage();
  await again.goto(invite);
  await again.getByRole('button', { name: 'Voir le plateau' }).click();
  await waitSynced(again);
  expect((await me(again))!.pseudo).toBe('Isaure');
  expect((await me(again))!.id).toBe(myId);
  await expect(again.locator('.panneau-contenu')).toContainText('Brann');

  // Le lien MJ ouvert dans un autre navigateur (cache vide) donne les droits de MJ, campagne intacte
  const other = await newPage(browser);
  await other.page.goto(mjLink);
  await other.page.getByRole('button', { name: 'Préparer le plateau' }).click();
  await waitSynced(other.page);
  expect((await me(other.page))!.role).toBe('mj');
  await expect(other.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee');
  await tokenIdByName(other.page, 'LoupSecretQ7', 'mj');
  await tokenIdByName(other.page, 'Brann');
  expect(other.page.url()).not.toContain('k='); // la clé ne reste pas dans la barre d'adresse

  await Promise.all([mj.ctx.close(), pl.ctx.close(), other.ctx.close()]);
});

test('Séance : rôles verrouillés pendant la séance, export proposé à la fin', async ({ browser }) => {
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page, 'Séance test');
  const pl = await newPage(browser);
  await joinTable(pl.page, invite, 'Maëlle');

  // Pendant une séance, le changement de rôle est refusé
  await mj.page.getByRole('button', { name: 'Commencer la séance' }).click();
  await mj.page.getByRole('button', { name: 'Options' }).click();
  await mj.page.getByRole('tab', { name: 'Participants' }).click();
  await expect(mj.page.getByTestId('role-Maëlle')).toBeDisabled();
  const res = await mj.page.evaluate(async () => {
    const c = (window as never as { __squelette: { tableId: string; keyValue: string; snapshot: { participants: { id: string; pseudo: string }[] } } }).__squelette;
    const target = c.snapshot.participants.find((p) => p.pseudo === 'Maëlle')!;
    const r = await fetch(`http://localhost:8787/api/tables/${c.tableId}/admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Squelette-Key': c.keyValue },
      body: JSON.stringify({ action: 'role', participantId: target.id, role: 'mj' }),
    });
    return r.status;
  });
  expect(res).toBe(423);
  await mj.page.keyboard.press('Escape');

  // « Finir la séance » propose l'export
  await mj.page.getByRole('button', { name: 'Finir la séance' }).click();
  await expect(mj.page.getByRole('dialog', { name: 'Séance terminée' })).toBeVisible();
  const dl = mj.page.waitForEvent('download');
  await mj.page.getByRole('button', { name: 'Exporter la campagne' }).click();
  expect((await dl).suggestedFilename()).toMatch(/\.squelette$/);

  // Hors séance, le MJ passe le joueur en MJ (et devient joueur)
  await mj.page.getByRole('button', { name: 'Options' }).click();
  await mj.page.getByRole('tab', { name: 'Participants' }).click();
  await mj.page.getByTestId('role-Maëlle').selectOption('mj');
  await expect.poll(async () => (await me(pl.page))?.role).toBe('mj');
  await expect.poll(async () => (await me(mj.page))?.role).toBe('joueur');
  await Promise.all([mj.ctx.close(), pl.ctx.close()]);
});

test('Export puis import dans une nouvelle table : tout est identique', async ({ browser }) => {
  const mj = await newPage(browser);
  await createTable(mj.page, 'Export test');
  await mj.page.getByTestId('import-carte').setInputFiles(`${FIX}/carte-4096.jpg`);
  await expect(mj.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee');
  await addTokenWithImage(mj.page, 'Vesna', `${FIX}/brann.png`);
  await addTokenWithImage(mj.page, 'Loup caché', `${FIX}/ours.png`, true);
  await mj.page.getByRole('button', { name: 'Fermer' }).click();
  await mj.page.getByRole('button', { name: 'Nouvelle scène' }).click();
  await mj.page.waitForTimeout(1200);
  const pub0 = { scenes: await docJson(mj.page, 'public', 'scenes'), tokens: await docJson(mj.page, 'public', 'tokens'), table: await docJson(mj.page, 'public', 'table') };
  const mj0 = await docJson(mj.page, 'mj', 'tokens');

  await mj.page.getByRole('button', { name: 'Options' }).click();
  await mj.page.getByRole('tab', { name: 'Sauvegarde' }).click();
  const dl = mj.page.waitForEvent('download');
  await mj.page.getByRole('button', { name: 'Exporter la campagne' }).click();
  const path = await (await dl).path();

  const fresh = await newPage(browser);
  await fresh.page.goto('/');
  await fresh.page.mouse.click(10, 10);
  await fresh.page.getByTestId('import-campagne').setInputFiles(path);
  await fresh.page.getByTestId('confirme-lien').check();
  await fresh.page.getByRole('button', { name: 'Continuer' }).click();
  await fresh.page.getByRole('button', { name: 'Préparer le plateau' }).click();
  await waitSynced(fresh.page);
  await expect(fresh.page.getByTestId('carte')).toHaveAttribute('data-carte', 'chargee');
  await expect.poll(async () => docJson(fresh.page, 'mj', 'tokens')).toEqual(mj0);
  expect({ scenes: await docJson(fresh.page, 'public', 'scenes'), tokens: await docJson(fresh.page, 'public', 'tokens'), table: await docJson(fresh.page, 'public', 'table') }).toEqual(pub0);
  await Promise.all([mj.ctx.close(), fresh.ctx.close()]);
});

test('Coupure réseau de 30 s côté joueur : il continue, puis tout se resynchronise', async ({ browser }) => {
  test.setTimeout(120_000);
  const mj = await newPage(browser);
  const { invite } = await createTable(mj.page, 'Coupure');
  await addTokenWithImage(mj.page, 'Brann', `${FIX}/brann.png`);
  await addTokenWithImage(mj.page, 'Vesna', `${FIX}/ours.png`);
  const pl = await newPage(browser);
  await joinTable(pl.page, invite, 'Isaure');
  const brann = await tokenIdByName(mj.page, 'Brann');
  const vesna = await tokenIdByName(mj.page, 'Vesna');
  const pid = (await me(pl.page))!.id;
  // Le MJ confie Brann au joueur
  await mj.page.evaluate(
    ([id, owner]) => {
      const d = (window as never as { __squelette: { docs: Map<string, { getMap: (n: string) => { get: (k: string) => { set: (k: string, v: unknown) => void } } }> } }).__squelette.docs.get('public')!;
      d.getMap('tokens').get(id).set('owners', [owner]);
    },
    [brann, pid] as const,
  );
  await expect.poll(async () => ((await docJson(pl.page, 'public', 'tokens')) as Record<string, { owners: string[] }>)[brann].owners).toEqual([pid]);

  await pl.page.evaluate(() => (window as never as { __squelette: { simulateOffline: (n: number) => void } }).__squelette.simulateOffline(30_000));
  await expect(pl.page.getByTestId('connexion')).toHaveClass(/hors-ligne/);
  // Hors ligne, le joueur déplace son jeton ; pendant ce temps le MJ déplace Vesna
  const sp = await tokenScreen(pl.page, brann);
  await pl.page.mouse.move(sp.x, sp.y);
  await pl.page.mouse.down();
  for (let i = 1; i <= 10; i++) await pl.page.mouse.move(sp.x + i * 14, sp.y);
  await pl.page.mouse.up();
  const offlinePos = ((await docJson(pl.page, 'public', 'tokens')) as Record<string, { x: number }>)[brann].x;
  await mj.page.evaluate((id) => {
    const d = (window as never as { __squelette: { docs: Map<string, { getMap: (n: string) => { get: (k: string) => { set: (k: string, v: unknown) => void } } }> } }).__squelette.docs.get('public')!;
    d.getMap('tokens').get(id).set('x', 999);
  }, vesna);
  await pl.page.waitForTimeout(31_000);
  await expect(pl.page.getByTestId('connexion')).toHaveClass(/en-ligne/, { timeout: 15_000 });
  await expect.poll(async () => ((await docJson(mj.page, 'public', 'tokens')) as Record<string, { x: number }>)[brann].x).toBe(offlinePos);
  await expect.poll(async () => ((await docJson(pl.page, 'public', 'tokens')) as Record<string, { x: number }>)[vesna].x).toBe(999);
  await Promise.all([mj.ctx.close(), pl.ctx.close()]);
});

test('Sous 900 px de large : message « ordinateur ou tablette »', async ({ browser }) => {
  const { page, ctx } = await newPage(browser, { viewport: { width: 800, height: 1000 } });
  await page.goto('/');
  await expect(page.getByText('Squelette se joue sur ordinateur ou tablette.')).toBeVisible();
  await ctx.close();
});

test('Tablette : déplacement au doigt d’un jeton', async ({ browser }) => {
  const mj = await newPage(browser);
  await createTable(mj.page, 'Tablette');
  await addTokenWithImage(mj.page, 'Brann', `${FIX}/brann.png`);
  const id = await tokenIdByName(mj.page, 'Brann');
  const before = ((await docJson(mj.page, 'public', 'tokens')) as Record<string, { x: number }>)[id].x;
  const p = await tokenScreen(mj.page, id);
  const cdp = await mj.ctx.newCDPSession(mj.page);
  const touch = async (type: string, x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] } as never);
  await touch('touchStart', p.x, p.y);
  for (let i = 1; i <= 10; i++) await touch('touchMove', p.x + i * 15, p.y);
  await touch('touchEnd', 0, 0);
  await expect.poll(async () => ((await docJson(mj.page, 'public', 'tokens')) as Record<string, { x: number }>)[id].x).not.toBe(before);
  // Appareil lent : un seul mouvement reçu pendant l'appui. C'est un déplacement, pas un appui long.
  const x1 = ((await docJson(mj.page, 'public', 'tokens')) as Record<string, { x: number }>)[id].x;
  await mj.page.waitForTimeout(600); // fin de l'animation
  const q = await tokenScreen(mj.page, id);
  await touch('touchStart', q.x, q.y);
  await touch('touchMove', q.x - 150, q.y);
  await mj.page.waitForTimeout(900);
  await touch('touchEnd', 0, 0);
  await expect.poll(async () => ((await docJson(mj.page, 'public', 'tokens')) as Record<string, { x: number }>)[id].x).toBeLessThan(x1);
  // Doigt immobile : l'appui long ouvre bien le menu du jeton.
  await mj.page.waitForTimeout(600);
  const r = await tokenScreen(mj.page, id);
  await touch('touchStart', r.x, r.y);
  await expect(mj.page.getByRole('menu')).toBeVisible();
  await touch('touchEnd', 0, 0);
  await mj.ctx.close();
});
