import { accessible, base, claire, ids, noOverflow, problem, snapshot, stubApi, tilleuls } from './support/patients';
import { expect, test, type Page } from './support/browser-coverage';
import type { Appointment, AppointmentCreate, Slot } from '../src/api/generated/types.gen';

const path = `/api/v1/practices/${tilleuls.practiceId}`;
const staff = { ...tilleuls, displayRole: 'SCHEDULING' as const, scheduling: { canRegisterPatient: true } };
const offer: Slot = {
  practitionerId: ids(101), practitionerDisplayName: 'Dr Nora Lefebvre', timezone: 'Europe/Paris',
  startAt: '2026-11-30T08:30:00Z', endAt: '2026-11-30T09:00:00Z',
};
const appointment = (input: AppointmentCreate): Appointment => ({
  ...input, id: ids(102), version: 0, state: 'BOOKED', practiceId: tilleuls.practiceId,
  createdAt: offer.startAt, updatedAt: offer.startAt, practitionerDisplayName: offer.practitionerDisplayName,
});

async function agenda(page: Page, canRegister = true) {
  await page.clock.setFixedTime(new Date('2026-11-30T07:00:00Z'));
  const session = { ...snapshot([{ ...staff, scheduling: { canRegisterPatient: canRegister } }]),
    expiresAt: '2026-11-30T10:00:00Z' };
  await stubApi(page, { session: () => session });
  await page.route(`**${path}/slots?*`, (route) => route.fulfill({ json: { items: [offer], nextCursor: null, timezone: offer.timezone } }));
  await page.route(`**${path}/practitioners`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**${path}/appointments?*`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto(`${base}/agenda`);
  await expect(page.getByRole('heading', { name: 'Agenda du cabinet' })).toBeVisible();
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  const dialog = page.getByRole('dialog', { name: 'Prendre rendez-vous' });
  await dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ }).click();
  return dialog;
}

test('the restricted directory returns the selected identity and date to the booking dialog', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const dialog = await agenda(page, false);
  await page.route(`**${path}/scheduling/patients?*`, (route) => {
    expect(new URL(route.request().url()).searchParams.get('q')).toBe('1978-04-18');
    return route.fulfill({ json: { items: [claire], nextCursor: null } });
  });
  const reason = 'Motif fictif avec un contenu suffisamment long pour éprouver les contrôles à 320 pixels.';
  await dialog.getByLabel(/Motif du rendez-vous/).fill(reason);
  await dialog.getByRole('button', { name: 'Inscrire un patient' }).click();
  await expect(page.getByText('Inscription indisponible avec votre accès')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Retour au créneau' }).click();
  await dialog.getByRole('button', { name: 'Ouvrir le répertoire' }).click();
  await expect(page.getByText(/Créneau conservé.*Europe\/Paris/)).toBeVisible();
  await page.getByRole('searchbox').fill('1978-04-18');
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await expect(page.getByText('Né(e) le 18/04/1978')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Sélectionner MARTIN Claire' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Patient' })).toHaveValue('MARTIN Claire');
  await expect(dialog.getByLabel(/Motif du rendez-vous/)).toHaveValue(reason);
  await expect(dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ })).toHaveAttribute('aria-pressed', 'true');
  await noOverflow(page);
  await accessible(page);
});

test('a failed search recovers and a lost confirmation retries the identical request', async ({ page }) => {
  const dialog = await agenda(page);
  let searches = 0;
  await page.route(`**${path}/scheduling/patients?*`, (route) => {
    if (++searches === 1) return route.fulfill({ status: 503, json: problem(503, 'UNAVAILABLE') });
    return route.fulfill({ json: { items: [claire], nextCursor: null } });
  });
  const requests: { key: string | undefined; body: AppointmentCreate }[] = [];
  await page.route(`**${path}/appointments`, (route) => {
    const request = route.request();
    const body = request.postDataJSON() as AppointmentCreate;
    requests.push({ key: request.headers()['idempotency-key'], body });
    if (requests.length === 1) return route.abort('failed');
    return route.fulfill({ status: 201, json: appointment(body) });
  });
  const lookup = dialog.getByRole('combobox', { name: 'Patient' });
  await lookup.fill('Martin');
  await expect(dialog.getByText('Impossible de charger les résultats.')).toBeVisible();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Actualiser la recherche' }).click();
  await expect(dialog.getByText('1 résultat affiché.')).toBeVisible();
  await lookup.press('ArrowDown');
  await expect(page.getByRole('option', { name: 'MARTIN Claire Né(e) le 18/04/1978' })).toBeVisible();
  await lookup.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await lookup.press('ArrowDown');
  await lookup.press('Enter');
  await expect(lookup).toHaveValue('MARTIN Claire');
  await dialog.getByLabel(/Motif du rendez-vous/).fill('Demande fictive');
  await dialog.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(dialog.getByText(/La confirmation n’a pas été reçue/)).toBeVisible();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Vérifier la réservation' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toMatch(/^[a-f0-9-]{36}$/);
  expect(requests[0].body).toMatchObject({ recordId: claire.recordId, schedulingReason: 'Demande fictive' });
  expect(requests[1]).toEqual(requests[0]);
  await accessible(page);
});
