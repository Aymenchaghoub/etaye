import { expect, test } from '../tests/support/browser-coverage';
import { accessible, noOverflow } from '../tests/support/patients';
import { fixtureId, heading, practicePath, signIn } from '../demo-e2e/support';

test('a scheduler and linked patient race the same real offer and the losing draft survives', async ({ baseURL, browser, page }) => {
  const patientContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
  try {
    const staffPath = `${practicePath('MEM-MILA-A')}/agenda`;
    const patientPath = `/compte/patient/${fixtureId('PORTAL-CLAIRE')}/rendez-vous`;
    const patient = await patientContext.newPage();
    await Promise.all([
      (async () => {
        await page.goto('/connexion');
        await signIn(page, 'mila.dubois@example.test');
        await page.goto(staffPath);
        await expect(heading(page, 'Agenda du cabinet')).toBeVisible();
      })(),
      (async () => {
        await patient.goto('/connexion/patient');
        await signIn(patient, 'claire.martin@example.test');
        await patient.goto(patientPath);
        await expect(heading(patient, 'Mes rendez-vous')).toBeVisible();
        await patient.getByRole('button', { name: 'Prendre rendez-vous' }).click();
      })(),
    ]);

    const slots = patient.getByRole('group', { name: 'Horaires proposés' }).getByRole('button');
    const ready = slots.first().or(patient.getByText('Aucun créneau proposé ce jour. Choisissez un autre jour.'));
    for (let offset = 0; offset < 6; offset++) {
      await expect(ready).toBeVisible();
      if (await slots.count() >= 2) break;
      await patient.getByRole('button', { name: 'Jour suivant' }).click();
      await page.getByRole('button', { name: 'Jour suivant' }).click();
    }
    expect(await slots.count()).toBeGreaterThanOrEqual(2);
    const chosen = (await slots.first().innerText()).replace(/\s+/g, ' ');
    await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
    const dialog = page.getByRole('dialog', { name: 'Prendre rendez-vous' });
    const lookup = dialog.getByRole('combobox', { name: 'Patient' });
    await lookup.fill('Collet');
    await expect(dialog.getByRole('status').filter({ hasText: '1 résultat affiché.' })).toBeVisible();
    await lookup.press('ArrowDown');
    await expect(page.getByRole('option', { name: 'COLLET Marie Né(e) le 12/03/1990' })).toBeVisible();
    await accessible(page);
    await lookup.press('Enter');
    await expect(lookup).toHaveValue('COLLET Marie');
    await dialog.getByRole('group', { name: 'Horaires proposés' }).getByRole('button', { name: chosen, exact: true }).click();
    await slots.first().click();
    const staffReason = 'Motif fictif du secrétariat';
    const patientReason = 'Motif fictif du portail';
    await dialog.getByLabel(/Motif du rendez-vous/).fill(staffReason);
    await patient.getByLabel(/Motif du rendez-vous/).fill(patientReason);
    await expect(patient.getByRole('button', { name: 'Confirmer le rendez-vous' })).toHaveCount(0);
    await patient.getByRole('button', { name: 'Vérifier le rendez-vous' }).click();
    await expect(heading(patient, 'Vérifier votre rendez-vous')).toBeVisible();
    await expect(patient.getByText(patientReason, { exact: true })).toBeVisible();
    await expect(patient.getByRole('group', { name: 'Horaires proposés' })).toHaveCount(0);
    await noOverflow(patient);
    await accessible(patient);
    const isBooking = (response: import('@playwright/test').Response) => response.request().method() === 'POST'
      && response.url().endsWith('/appointments');
    const [staffResponse, patientResponse] = await Promise.all([
      page.waitForResponse(isBooking), patient.waitForResponse(isBooking),
      dialog.getByRole('button', { name: 'Confirmer le rendez-vous' }).click(),
      patient.getByRole('button', { name: 'Confirmer le rendez-vous' }).click(),
    ]);
    expect([staffResponse.status(), patientResponse.status()].sort()).toEqual([201, 409]);
    const staffWon = staffResponse.status() === 201;
    const winner = staffWon ? page : patient;
    const loser = staffWon ? patient : page;
    await expect(heading(winner, 'Rendez-vous confirmé')).toBeVisible();
    await expect(winner.getByText(staffWon ? staffReason : patientReason, { exact: true })).toBeVisible();
    await expect(loser.getByText('Ce créneau vient d’être réservé.')).toBeVisible();
    await expect(loser.getByLabel(/Motif du rendez-vous/)).toHaveValue(staffWon ? patientReason : staffReason);
    const next = staffWon ? 'Vérifier le rendez-vous' : 'Confirmer le rendez-vous';
    await expect(loser.getByRole('button', { name: next })).toBeDisabled();
    if (!staffWon) await expect(lookup).toHaveValue('COLLET Marie');
    await accessible(loser);

    await loser.getByRole('group', { name: 'Horaires proposés' }).getByRole('button').first().click();
    if (staffWon) await loser.getByRole('button', { name: next }).click();
    await loser.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
    await expect(heading(loser, 'Rendez-vous confirmé')).toBeVisible();
    await expect(loser.getByText(staffWon ? patientReason : staffReason, { exact: true })).toBeVisible();
    await patient.getByRole('button', { name: 'Retour à mes rendez-vous' }).click();
    await expect(heading(patient, 'Mes rendez-vous')).toBeVisible();
    await expect(patient.getByText('COLLET Marie', { exact: true })).toHaveCount(0);
    await accessible(patient);
  } finally {
    await patientContext.close();
  }
});

test('scheduler registration returns a new record to the same offer and waits for confirmation', async ({ page }) => {
  await page.goto('/connexion');
  await signIn(page, 'mila.dubois@example.test');
  await page.goto(`${practicePath('MEM-MILA-A')}/agenda`);
  await expect(heading(page, 'Agenda du cabinet')).toBeVisible();
  // Only the grid button: the plain list shown while the appointments load stays in the page once hidden, and a click
  // that started on it would wait for it until the test times out.
  const offer = page.getByRole('button', { name: /^Choisir ce créneau/ }).first();
  const empty = page.getByText('Aucun créneau proposé ce jour. Choisissez un autre jour.');
  for (let offset = 0; offset < 6; offset++) {
    await expect(offer.or(empty)).toBeVisible();
    if (await offer.isVisible()) break;
    await page.getByRole('button', { name: 'Jour suivant' }).click();
  }
  await offer.click();
  const dialog = page.getByRole('dialog', { name: 'Prendre rendez-vous' });
  const retained = (await dialog.getByText(/Créneau choisi ·/).innerText()).split(' · ').slice(1, 4).join(' · ');
  await dialog.getByLabel(/Motif du rendez-vous/).fill('Visite fictive après inscription');
  const bookingRequests: { key: string | undefined; body: string | null }[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/appointments')) {
      bookingRequests.push({ key: request.headers()['idempotency-key'], body: request.postData() });
    }
  });
  await dialog.getByRole('button', { name: 'Inscrire un patient' }).click();
  const form = page.getByRole('form', { name: 'Identité du patient' });
  const lastName = `Fictif ${Date.now()}`;
  await form.getByLabel('Prénom', { exact: true }).fill('Camille');
  await form.getByLabel('Nom', { exact: true }).fill(lastName);
  await form.getByLabel('Jour', { exact: true }).fill('18');
  await form.getByLabel('Mois', { exact: true }).fill('02');
  await form.getByLabel('Année', { exact: true }).fill('1994');
  await accessible(page);
  const [created] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/scheduling/patients')),
    form.getByRole('button', { name: 'Inscrire le patient' }).click(),
  ]);
  expect(created.status()).toBe(201);
  const person = await created.json() as { recordId: string };
  await expect(dialog.getByRole('combobox', { name: 'Patient' })).toHaveValue(`${lastName.toUpperCase()} Camille`);
  await expect(dialog.getByText(`Créneau choisi · ${retained}`, { exact: false })).toBeVisible();
  await expect(dialog.getByLabel(/Motif du rendez-vous/)).toHaveValue('Visite fictive après inscription');
  expect(bookingRequests).toEqual([]);
  let committedId: string | undefined;
  await page.route('**/api/v1/practices/*/appointments', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    if (committedId) return route.fulfill({ response });
    expect(response.status()).toBe(201);
    const committed = await response.json() as { id: string; recordId: string };
    expect(committed.recordId).toBe(person.recordId);
    committedId = committed.id;
    return route.abort('failed');
  });
  await dialog.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(dialog.getByText(/La confirmation n’a pas été reçue/)).toBeVisible();
  expect(committedId).toBeTruthy();
  const [confirmed] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/appointments')),
    dialog.getByRole('button', { name: 'Vérifier la réservation' }).click(),
  ]);
  expect(confirmed.status()).toBe(201);
  expect(await confirmed.json()).toMatchObject({ id: committedId, recordId: person.recordId, state: 'BOOKED' });
  expect(bookingRequests).toHaveLength(2);
  expect(bookingRequests[0].key).toBeTruthy();
  expect(bookingRequests[1]).toEqual(bookingRequests[0]);
  await expect(heading(page, 'Rendez-vous confirmé')).toBeVisible();
  await accessible(page);
});
