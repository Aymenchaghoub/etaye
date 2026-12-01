import { expect, test } from '../tests/support/browser-coverage';
import { accessible, noOverflow } from '../tests/support/patients';
import { fixtureId, heading, practicePath, signIn } from '../demo-e2e/support';
import type { Browser, BrowserContext, Page, Response } from '@playwright/test';
import { timeRange } from '../src/scheduling/scheduling';

const patientPath = `/compte/patient/${fixtureId('PORTAL-CLAIRE')}/rendez-vous`;
const staffPath = `${practicePath('MEM-MILA-A')}/agenda`;
const patientName = 'Claire Martin';
const reason = 'Indisponibilité fictive ce jour-là.';

const isPost = (suffix: string) => (response: Response) =>
  response.request().method() === 'POST' && response.url().endsWith(suffix);

async function signedIn(browser: Browser, baseURL: string | undefined, entry: string, email: string, path: string,
  title: string, width = 1280) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 900 } });
  const page = await context.newPage();
  await page.goto(entry);
  await signIn(page, email);
  await page.goto(path);
  await expect(heading(page, title)).toBeVisible();
  return { context, page };
}

/** The linked patient books the first offered slot and returns the committed appointment. */
async function bookAsPatient(page: Page) {
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  const slots = page.getByRole('group', { name: 'Horaires proposés' }).getByRole('button');
  const empty = page.getByText('Aucun créneau proposé ce jour. Choisissez un autre jour.');
  for (let offset = 0; offset < 8; offset++) {
    await expect(slots.first().or(empty)).toBeVisible();
    if (await slots.count() > 0) break;
    await page.getByRole('button', { name: 'Jour suivant' }).click();
  }
  // Other journeys can leave the patient booked at some offers: the next offer is tried after a refused overlap.
  for (let index = 0; index < await slots.count(); index++) {
    await slots.nth(index).click();
    await page.getByRole('button', { name: 'Vérifier le rendez-vous' }).click();
    const [response] = await Promise.all([
      page.waitForResponse(isPost('/appointments')),
      page.getByRole('button', { name: 'Confirmer le rendez-vous' }).click(),
    ]);
    if (response.status() === 409) continue;
    expect(response.status()).toBe(201);
    await expect(heading(page, 'Rendez-vous confirmé')).toBeVisible();
    return await response.json() as { id: string; startAt: string; version: number };
  }
  throw new Error('No offer could be booked for the synthetic patient');
}

/** The offered grid uses 30-minute intervals in the practice zone. */
function intervalOf(appointment: { startAt: string }) {
  return timeRange({ ...appointment, endAt: new Date(Date.parse(appointment.startAt) + 30 * 60_000).toISOString(), timezone: 'Europe/Paris' });
}

async function openOnAgenda(page: Page, appointment: { startAt: string }, name: string, status: 'Réservé' | 'Annulé') {
  // Another session committed since this page loaded: read the agenda again.
  await page.reload();
  await expect(heading(page, 'Agenda du cabinet')).toBeVisible();
  // The row of the booked interval keeps another Claire Martin appointment from being opened by mistake.
  const interval = intervalOf(appointment);
  const booked = page.locator('tbody tr', { has: page.locator('th', { hasText: interval }) })
    .locator('.schedule-grid-booked', { hasText: name }).filter({ hasText: status });
  for (let day = 0; day < 12; day++) {
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(/^Chargement des (rendez-vous|créneaux)/)).toHaveCount(0);
    if (await booked.count() > 0) break;
    await page.getByRole('button', { name: 'Jour suivant' }).click();
  }
  await expect(booked.first()).toBeVisible();
  await booked.first().click();
  await expect(heading(page, 'Détail du rendez-vous')).toBeFocused();
}

// One sign-in per actor for the whole file keeps the journeys under the sign-in rate limit.
type Actor = { context: BrowserContext; page: Page };
let patient: Actor;
let staff: Actor;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL;
  patient = await signedIn(browser, baseURL, '/connexion/patient', 'claire.martin@example.test', patientPath, 'Mes rendez-vous', 390);
  staff = await signedIn(browser, baseURL, '/connexion', 'mila.dubois@example.test', staffPath, 'Agenda du cabinet');
});
test.afterAll(async () => {
  await Promise.all([patient?.context.close(), staff?.context.close()]);
});
test.beforeEach(async () => {
  await Promise.all([patient.page.goto(patientPath), staff.page.goto(staffPath)]);
  await expect(heading(patient.page, 'Mes rendez-vous')).toBeVisible();
  await expect(heading(staff.page, 'Agenda du cabinet')).toBeVisible();
});

test('a linked patient cancels with a reason and the cabinet sees the protected reason and the released slot', async () => {
  const appointment = await bookAsPatient(patient.page);
  await patient.page.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  const dialog = patient.page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Annuler ce rendez-vous' })).toBeFocused();
  await noOverflow(patient.page);
  await accessible(patient.page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  const [response] = await Promise.all([
    patient.page.waitForResponse(isPost(`/appointments/${appointment.id}/cancel`)),
    dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click(),
  ]);
  expect(response.status()).toBe(200);
  expect(response.request().headers()['if-match']).toBe(`"${appointment.version}"`);
  expect(await response.json()).toMatchObject({ id: appointment.id, state: 'CANCELLED', version: 1, startAt: appointment.startAt });
  expect(await response.json()).not.toHaveProperty('cancellationReason');
  await expect(heading(patient.page, 'Rendez-vous annulé')).toBeFocused();
  await expect(patient.page.getByText('Votre annulation est confirmée.')).toBeVisible();
  await expect(patient.page.getByText(reason)).toHaveCount(0);
  await accessible(patient.page);
  await patient.page.getByRole('button', { name: 'Voir l’historique' }).click();
  await expect(patient.page.getByRole('heading', { name: 'Historique' })).toBeVisible();
  await expect(patient.page.getByText('Annulé', { exact: true }).first()).toBeVisible();
  await noOverflow(patient.page);
  await accessible(patient.page);

  // The scheduler reads the committed row with its protected reason, from an independent session.
  await openOnAgenda(staff.page, appointment, patientName, 'Annulé');
  await expect(staff.page.getByText('Annulé', { exact: true })).toBeVisible();
  await expect(staff.page.getByText('Motif d’annulation', { exact: true })).toBeVisible();
  await expect(staff.page.getByText(reason, { exact: true })).toBeVisible();
  await expect(staff.page.getByRole('button', { name: 'Annuler le rendez-vous' })).toHaveCount(0);
  await accessible(staff.page);
  await staff.page.getByRole('button', { name: 'Retour à l’agenda' }).click();
  // The cancelled booking no longer occupies its interval: the same offer is proposed again.
  const released = staff.page.getByRole('button', { name: new RegExp(`Choisir ce créneau · ${intervalOf(appointment).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
  await expect(released.first()).toBeVisible();
});

test('a stale staff cancellation is refused after the patient cancelled first and the original booking stays intact', async () => {
  const appointment = await bookAsPatient(patient.page);
  await openOnAgenda(staff.page, appointment, patientName, 'Réservé');
  const staffDialog = await (async () => {
    await staff.page.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
    return staff.page.getByRole('dialog');
  })();
  await staffDialog.getByLabel(/Motif d’annulation/).fill('Motif fictif du secrétariat');

  await patient.page.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  const own = patient.page.getByRole('dialog');
  await own.getByLabel(/Motif d’annulation/).fill(reason);
  const [won] = await Promise.all([
    patient.page.waitForResponse(isPost(`/appointments/${appointment.id}/cancel`)),
    own.getByRole('button', { name: 'Annuler le rendez-vous' }).click(),
  ]);
  expect(won.status()).toBe(200);

  const [lost] = await Promise.all([
    staff.page.waitForResponse(isPost(`/appointments/${appointment.id}/cancel`)),
    staffDialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click(),
  ]);
  expect(lost.status()).toBe(412);
  expect((await lost.json()).code).toBe('STALE_VERSION');
  await expect(staffDialog.getByText('Le rendez-vous a changé pendant votre saisie')).toBeVisible();
  await expect(staffDialog.getByLabel(/Motif d’annulation/)).toHaveValue('Motif fictif du secrétariat');
  await accessible(staff.page);
  await staffDialog.getByRole('button', { name: 'Actualiser le rendez-vous' }).click();
  await expect(staffDialog.getByText('Ce rendez-vous a déjà changé d’état')).toBeVisible();
  await staffDialog.getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(staff.page.getByText(reason, { exact: true })).toBeVisible();
  await expect(staff.page.getByText('Motif fictif du secrétariat')).toHaveCount(0);
});

test('a lost cancellation reply is verified with the original request and replays the committed outcome', async () => {
  const appointment = await bookAsPatient(patient.page);
  await openOnAgenda(staff.page, appointment, patientName, 'Réservé');
  const requests: { key: string | undefined; body: string | null; match: string | undefined }[] = [];
  staff.page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith(`/appointments/${appointment.id}/cancel`)) {
      requests.push({ key: request.headers()['idempotency-key'], body: request.postData(), match: request.headers()['if-match'] });
    }
  });
  let committed = false;
  await staff.page.route(`**/appointments/${appointment.id}/cancel`, async (route) => {
    const response = await route.fetch();
    if (committed) return route.fulfill({ response });
    expect(response.status()).toBe(200);
    committed = true;
    return route.abort('failed');
  });
  await staff.page.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  const dialog = staff.page.getByRole('dialog');
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Impossible de confirmer le résultat')).toBeVisible();
  expect(committed).toBe(true);
  await accessible(staff.page);
  const [replay] = await Promise.all([
    staff.page.waitForResponse(isPost(`/appointments/${appointment.id}/cancel`)),
    dialog.getByRole('button', { name: 'Vérifier l’annulation' }).click(),
  ]);
  expect(replay.status()).toBe(200);
  expect(await replay.json()).toMatchObject({ id: appointment.id, state: 'CANCELLED', version: 1, cancellationReason: reason });
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  await expect(heading(staff.page, 'Rendez-vous annulé')).toBeVisible();
  await expect(staff.page.getByText(reason, { exact: true })).toBeVisible();

  // The patient finds one cancelled appointment in the history and the old booking receipt changed nothing.
  await patient.page.reload();
  await expect(heading(patient.page, 'Mes rendez-vous')).toBeVisible();
  await expect(patient.page.getByText('Annulé', { exact: true }).first()).toBeVisible();
});
