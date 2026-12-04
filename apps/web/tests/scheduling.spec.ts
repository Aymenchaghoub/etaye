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

async function scheduleFixture(page: Page, canRegister = true, expiresAt = '2026-11-30T10:00:00Z') {
  await page.clock.setFixedTime(new Date('2026-11-30T07:00:00Z'));
  const session = { ...snapshot([{ ...staff, scheduling: { canRegisterPatient: canRegister } }]),
    expiresAt };
  await stubApi(page, { session: () => session });
  await page.route(`**${path}/slots?*`, (route) => route.fulfill({ json: { items: [offer], nextCursor: null, timezone: offer.timezone } }));
  await page.route(`**${path}/practitioners`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**${path}/appointments?*`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
}

async function agenda(page: Page, canRegister = true, useHistory = false, expiresAt?: string) {
  await scheduleFixture(page, canRegister, expiresAt);
  await page.goto(useHistory ? base : `${base}/agenda`);
  if (useHistory) await page.getByRole('link', { name: 'Agenda', exact: true }).click();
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

test('the directory keeps the first page and retained slot when the next page fails', async ({ page }) => {
  const dialog = await agenda(page);
  const nextPatient = { ...claire, firstName: 'Camille', recordId: ids(702) };
  const cursors: (string | null)[] = [];
  await page.route(`**${path}/scheduling/patients?*`, (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('q')).toBe('Martin');
    cursors.push(params.get('cursor'));
    if (cursors.length === 2) return route.fulfill({ status: 503, json: problem(503, 'UNAVAILABLE') });
    return route.fulfill({ json: cursors.length === 1
      ? { items: [claire], nextCursor: 'next-page' }
      : { items: [claire, nextPatient], nextCursor: null } });
  });
  await dialog.getByRole('button', { name: 'Ouvrir le répertoire' }).click();
  await page.getByRole('searchbox').fill('Martin');
  await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
  await page.getByRole('button', { name: 'Afficher plus' }).click();
  await expect(page.getByRole('status')).toHaveText(/La page suivante est indisponible/);
  const firstPatient = page.getByRole('button', { name: 'Sélectionner MARTIN Claire' });
  await expect(firstPatient).toBeVisible();
  await expect(page.getByText(/Créneau conservé.*Europe\/Paris/)).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Afficher plus' }).click();
  await expect(firstPatient).toHaveCount(1);
  await page.getByRole('button', { name: 'Sélectionner MARTIN Camille' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Patient' })).toHaveValue('MARTIN Camille');
  await expect(dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ })).toHaveAttribute('aria-pressed', 'true');
  expect(cursors).toEqual([null, 'next-page', 'next-page']);
});

test('the agenda keeps its visits when offers fail and the calendar restores keyboard focus', async ({ page }) => {
  await scheduleFixture(page);
  const row = appointment({ ...offer, recordId: claire.recordId });
  await page.route(`**${path}/appointments?*`, (route) => route.fulfill({ json: { items: [row], nextCursor: null } }));
  let failOffers = true;
  await page.route(`**${path}/slots?*`, (route) => failOffers
    ? route.fulfill({ status: 503, json: problem(503, 'UNAVAILABLE') })
    : route.fulfill({ json: { items: [offer], nextCursor: null, timezone: offer.timezone } }));
  await page.goto(`${base}/agenda`);
  await expect(page.getByText('Impossible de charger les créneaux')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Voir le rendez-vous' })).toBeVisible();
  await accessible(page);
  failOffers = false;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  const trigger = page.getByRole('button', { name: 'Calendrier' });
  await trigger.press('Enter');
  const grid = page.getByRole('grid');
  await expect(grid).toBeVisible();
  const selectedDay = grid.getByRole('gridcell', { selected: true }).getByRole('button');
  await expect(selectedDay).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(grid.getByRole('button', { name: 'mardi 1 décembre 2026', exact: true })).toBeFocused();
  await accessible(page);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(grid).toHaveCount(0);
});

test('the narrow agenda shows later offers this week and opens dates with only confirmed appointments', async ({ page }) => {
  await scheduleFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const tuesday = { ...offer, startAt: '2026-12-01T08:30:00Z', endAt: '2026-12-01T09:00:00Z' };
  const wednesday = { ...appointment({ ...offer, recordId: claire.recordId }),
    startAt: '2026-12-02T08:30:00Z', endAt: '2026-12-02T09:00:00Z', patientDisplayName: 'Claire Fictive' };
  await page.route(`**${path}/slots?*`, (route) => route.fulfill({
    json: { items: [tuesday], nextCursor: null, timezone: offer.timezone },
  }));
  let release = () => {};
  const nextDayGate = new Promise<void>((resolve) => { release = resolve; });
  const monday = { ...appointment({ ...offer, recordId: claire.recordId }), patientDisplayName: 'Nora Fictive' };
  await page.route(`**${path}/appointments?*`, async (route) => {
    const from = new URL(route.request().url()).searchParams.get('from');
    const afterMonday = from?.startsWith('2026-12-01');
    if (afterMonday) await nextDayGate;
    return route.fulfill({ json: { items: afterMonday ? [wednesday] : [monday], nextCursor: null } });
  });
  await page.goto(`${base}/agenda`);
  await expect(page.getByText(/Aucun créneau proposé ce jour/)).toBeVisible();
  const view = page.getByRole('combobox', { name: /^Vue/ });
  await view.selectOption('week');
  await expect(page.getByRole('heading', { name: /1 décembre 2026/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /09 h 30.*Dr Nora/ })).toBeVisible();
  await accessible(page);
  await view.selectOption('day');
  const calendar = page.getByRole('button', { name: 'Calendrier' });
  await calendar.click();
  await page.getByRole('button', { name: 'Mois suivant' }).click();
  await page.getByRole('grid').getByRole('button', { name: /mercredi 2 décembre 2026/ }).click();
  await expect(calendar).toBeFocused();
  const appointments = page.getByRole('region', { name: 'Rendez-vous confirmés' });
  await expect(appointments.getByText('Chargement des rendez-vous…')).toBeVisible();
  await expect(appointments.getByText('Nora Fictive')).toHaveCount(0);
  release();
  await expect(appointments.getByText('Claire Fictive')).toBeVisible();
  await expect(page.getByText(/Aucun créneau proposé ce jour/)).toBeVisible();
  await accessible(page);
});

async function portalFixture(page: Page, hasLink = () => true) {
  await page.clock.setFixedTime(new Date('2026-11-30T07:00:00Z'));
  const grantId = ids(61);
  const portal = { kind: 'PORTAL', grantId, practiceId: tilleuls.practiceId,
    practiceName: tilleuls.practiceName, displayRole: 'PATIENT' } as const;
  const session = { ...snapshot([portal]), membershipIds: [], portalLinkIds: [grantId], expiresAt: '2026-11-30T10:00:00Z' };
  await stubApi(page, { session: () => session });
  await page.route('**/api/v1/account/portal-links', (route) => route.fulfill({ json: {
    items: hasLink() ? [{ id: grantId, practiceId: tilleuls.practiceId, recordId: claire.recordId, state: 'ACTIVE', verifiedAt: offer.startAt }] : [],
    nextCursor: null,
  } }));
  return `/compte/patient/${grantId}/rendez-vous`;
}

test('the linked portal shows neutral access loss and keeps its appointment list when offers fail', async ({ page }) => {
  let linked = true;
  const target = await portalFixture(page, () => linked);
  await page.route(`**${path}/slots?*`, (route) => route.fulfill({ status: 503, json: problem(503, 'UNAVAILABLE') }));
  const own = appointment({ ...offer, recordId: claire.recordId, schedulingReason: 'Motif personnel fictif' });
  const reads: string[] = [];
  await page.route('**/api/v1/portal/practices/**/appointments', (route) => {
    reads.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { items: [own], nextCursor: null } });
  });
  await page.goto(target);
  await expect(page.getByRole('heading', { name: 'Mes rendez-vous' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Voir le rendez-vous' })).toBeVisible();
  await expect(page.getByText('Motif personnel fictif')).toHaveCount(0);
  await accessible(page);
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  await expect(page.getByText('Impossible de charger les créneaux')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Retour à mes rendez-vous' }).click();
  await page.getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(page.getByText('Motif personnel fictif')).toBeVisible();
  await accessible(page);
  expect(reads).toContain(`/api/v1/portal/practices/${tilleuls.practiceId}/records/${claire.recordId}/appointments`);
  linked = false;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Accès à l’espace patient indisponible' })).toBeFocused();
  await expect(page.getByText('Motif personnel fictif')).toHaveCount(0);
  await accessible(page);
});

test('reconnecting does not restore an erased reason without a selected slot', async ({ page }) => {
  await page.clock.install();
  const target = await portalFixture(page);
  let expired = false;
  await page.route('**/api/v1/session', (route) => expired && route.request().method() === 'GET'
    ? route.fulfill({ status: 401, json: problem(401, 'UNAUTHENTICATED') })
    : route.fallback());
  await page.route(`**${path}/slots?*`, (route) => route.fulfill({
    json: { items: [offer], nextCursor: null, timezone: offer.timezone },
  }));
  await page.route('**/api/v1/portal/practices/**/appointments', (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto(target);
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  const reason = page.getByLabel(/Motif du rendez-vous/);
  await reason.fill('Saisie fictive à retirer');
  await reason.clear();
  expired = true;
  await page.clock.fastForward(21_000);
  await expect(page.getByRole('heading', { name: 'Votre session a expiré' })).toBeVisible();
  expired = false;
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await page.getByLabel('Adresse e-mail').fill('nora.lefebvre@example.test');
  await page.locator('input[name="password"]').fill('Etaye-Jeu-Fictif-91!');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: 'Mes rendez-vous' })).toBeVisible();
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  await expect(reason).toBeEmpty();
});

test('pending portal booking explains the wait and access loss announces the draft removal', async ({ page }) => {
  const target = await portalFixture(page);
  await page.route(`**${path}/slots?*`, (route) => route.fulfill({ json: { items: [offer], nextCursor: null, timezone: offer.timezone } }));
  let release = () => {};
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let attempts = 0;
  await page.route('**/api/v1/portal/practices/**/appointments', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [], nextCursor: null } });
    if (++attempts > 1) return route.fulfill({ status: 403, json: problem(403, 'FORBIDDEN') });
    await pending;
    return route.abort('failed');
  });
  await page.goto(target.replace(/\/rendez-vous$/, ''));
  await page.getByRole('link', { name: 'Mes rendez-vous' }).click();
  const signOut = page.getByRole('button', { name: 'Se déconnecter' });
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  await page.getByRole('button', { name: /09 h 30.*Dr Nora/ }).click();
  await page.getByLabel(/Motif du rendez-vous/).fill('Motif à effacer');
  await page.getByRole('button', { name: 'Vérifier le rendez-vous' }).click();
  await page.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(page.getByRole('button', { name: 'Confirmation en cours…' })).toBeDisabled();
  await expect(signOut).toBeDisabled();
  release();
  await expect(signOut).toBeEnabled();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Quitter la réservation ?' })).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`${target}$`));
  await expect(page.getByText(/Le rendez-vous peut avoir été enregistré/)).toBeVisible();
  await page.getByRole('button', { name: 'Rester sur la réservation' }).click();
  await signOut.click();
  await expect(page.getByText(/Le rendez-vous peut avoir été enregistré/)).toBeVisible();
  await page.getByRole('button', { name: 'Rester sur la réservation' }).click();
  await page.getByRole('button', { name: 'Vérifier la réservation' }).click();
  await expect(page.getByText('La saisie de la réservation a été effacée.')).toBeVisible();
  await expect(page.getByText('Motif à effacer')).toHaveCount(0);
  await accessible(page);
});

test('a linked patient can choose another offer after an overlap without retyping the reason', async ({ page }) => {
  const target = await portalFixture(page);
  const replacement = { ...offer, startAt: '2026-11-30T09:30:00Z', endAt: '2026-11-30T10:00:00Z' };
  const requests: { body: AppointmentCreate; key: string | undefined }[] = [];
  await page.route(`**${path}/slots?*`, (route) => route.fulfill({
    json: { items: requests.length ? [replacement] : [offer], nextCursor: null, timezone: offer.timezone },
  }));
  await page.route('**/api/v1/portal/practices/**/appointments', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: { items: [], nextCursor: null } });
    const body = request.postDataJSON() as AppointmentCreate;
    requests.push({ body, key: request.headers()['idempotency-key'] });
    return requests.length === 1
      ? route.fulfill({ status: 409, json: problem(409, 'PATIENT_OVERLAP') })
      : route.fulfill({ status: 201, json: appointment(body) });
  });
  await page.goto(target);
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  await page.getByRole('button', { name: /09 h 30.*Dr Nora/ }).click();
  const reason = 'Demande fictive conservée';
  await page.getByLabel(/Motif du rendez-vous/).fill(reason);
  await page.getByRole('button', { name: 'Vérifier le rendez-vous' }).click();
  await page.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(page.getByText('Cet horaire chevauche l’un de vos rendez-vous.')).toBeVisible();
  await expect(page.getByLabel(/Motif du rendez-vous/)).toHaveValue(reason);
  await expect(page.getByRole('button', { name: 'Vérifier le rendez-vous' })).toBeDisabled();
  await accessible(page);
  await page.getByRole('button', { name: /10 h 30.*Dr Nora/ }).click();
  await page.getByRole('button', { name: 'Vérifier le rendez-vous' }).click();
  await page.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enregistrer l’arrivée' })).toHaveCount(0);
  expect(requests.map(({ body }) => [body.recordId, body.startAt, body.schedulingReason])).toEqual([
    [claire.recordId, offer.startAt, reason], [claire.recordId, replacement.startAt, reason],
  ]);
  expect(requests[1].key).not.toBe(requests[0].key);
});

test('staff detail distinguishes loading, failure, hidden data and each read-only status', async ({ page }) => {
  await scheduleFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const person = 'Apolline-Marie Dupré de La Roche Saint-André';
  const row = { ...appointment({ ...offer, recordId: claire.recordId, schedulingReason: 'Suivi fictif' }), patientDisplayName: person };
  const second = { ...row, id: ids(103), patientDisplayName: 'Camille Fictive', schedulingReason: 'Second motif fictif' };
  await page.route(`**${path}/appointments?*`, (route) => route.fulfill({ json: { items: [row, second], nextCursor: null } }));
  let detailStatus = 503;
  let state: Appointment['state'] = 'BOOKED';
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**${path}/appointments/${row.id}`, async (route) => {
    await gate;
    return route.fulfill({ status: detailStatus, json: detailStatus === 200 ? { ...row, state } : problem(detailStatus, 'NOT_FOUND'),
      headers: detailStatus === 200 ? { ETag: '"0"' } : undefined });
  });
  await page.goto(`${base}/agenda`);
  const open = page.getByRole('listitem').filter({ hasText: person }).getByRole('button', { name: 'Voir le rendez-vous' });
  await open.click();
  await expect(page.getByText('Chargement du rendez-vous…')).toBeVisible();
  await accessible(page);
  release();
  await expect(page.getByText('Le détail est indisponible')).toBeVisible();
  await accessible(page);
  detailStatus = 404;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText('Rendez-vous introuvable')).toBeVisible();
  await expect(page.getByText(person)).toHaveCount(0);
  await accessible(page);
  await page.getByRole('button', { name: 'Retour à l’agenda' }).click();
  detailStatus = 200;
  const states: [Appointment['state'], string][] = [
    ['BOOKED', 'Réservé'], ['CHECKED_IN', 'Arrivée enregistrée'], ['COMPLETED', 'Terminé'],
    ['CANCELLED', 'Annulé'], ['NO_SHOW', 'Non honoré'],
  ];
  for (const [code, label] of states) {
    state = code;
    await open.click();
    await expect(page.getByRole('heading', { name: 'Rendez-vous', exact: true })).toBeFocused();
    await expect(page.getByText(person, { exact: true })).toBeVisible();
    await expect(page.getByRole('definition').getByText(label, { exact: true })).toBeVisible();
    await expect(page.getByText(/30 novembre 2026.*09 h 30.*Europe\/Paris/)).toBeVisible();
    await noOverflow(page);
    await accessible(page);
    await page.getByRole('button', { name: 'Retour à l’agenda' }).click();
  }
  let releaseSecond = () => {};
  const secondGate = new Promise<void>((resolve) => { releaseSecond = resolve; });
  await page.route(`**${path}/appointments/${second.id}`, async (route) => {
    await secondGate;
    return route.fulfill({ json: second, headers: { ETag: '"0"' } });
  });
  await page.getByRole('listitem').filter({ hasText: second.patientDisplayName })
    .getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(page.getByText('Chargement du rendez-vous…')).toBeVisible();
  await expect(page.getByText('Suivi fictif')).toHaveCount(0);
  releaseSecond();
  await expect(page.getByText('Second motif fictif')).toBeVisible();
});

test('a failed search recovers and a lost confirmation retries the identical request', async ({ page }) => {
  const dialog = await agenda(page, true, true);
  let searches = 0;
  await page.route(`**${path}/scheduling/patients?*`, (route) => {
    if (++searches === 1) return route.fulfill({ status: 503, json: problem(503, 'UNAVAILABLE') });
    return route.fulfill({ json: { items: [claire], nextCursor: null } });
  });
  const requests: { key: string | undefined; body: AppointmentCreate }[] = [];
  let booked: Appointment | undefined;
  await page.route(`**${path}/appointments`, (route) => {
    const request = route.request();
    const body = request.postDataJSON() as AppointmentCreate;
    requests.push({ key: request.headers()['idempotency-key'], body });
    if (requests.length === 1) return route.abort('failed');
    booked = appointment(body);
    return route.fulfill({ status: 201, json: booked, headers: { ETag: '"0"' } });
  });
  await page.route(`**${path}/appointments/${ids(102)}`, (route) => route.fulfill({
    json: booked, headers: { ETag: '"0"' },
  }));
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
  await page.goBack();
  await expect(page.getByText(/Le rendez-vous peut avoir été enregistré/)).toBeVisible();
  const stay = page.getByRole('button', { name: 'Rester sur le formulaire' });
  await expect(stay).toBeFocused();
  await expect(dialog).toHaveCount(0);
  await stay.click();
  await dialog.getByRole('button', { name: 'Vérifier la réservation' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toMatch(/^[a-f0-9-]{36}$/);
  expect(requests[0].body).toMatchObject({ recordId: claire.recordId, schedulingReason: 'Demande fictive' });
  expect(requests[1]).toEqual(requests[0]);
  await accessible(page);
});

test('checking a lost booking at 24 hours reads the agenda without sending a second write', async ({ page }) => {
  const dialog = await agenda(page);
  await page.route(`**${path}/scheduling/patients?*`, (route) => route.fulfill({ json: { items: [claire], nextCursor: null } }));
  let writes = 0;
  await page.route(`**${path}/appointments`, (route) => {
    writes += 1;
    return route.abort('failed');
  });
  const lookup = dialog.getByRole('combobox', { name: 'Patient' });
  await lookup.fill('Martin');
  await expect(dialog.getByText('1 résultat affiché.')).toBeVisible();
  await lookup.press('ArrowDown');
  await lookup.press('Enter');
  await dialog.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(dialog.getByText(/La confirmation n’a pas été reçue/)).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-01T07:00:00Z'));
  const agendaRead = page.waitForRequest((request) => request.method() === 'GET' && request.url().includes(`${path}/appointments?`));
  await dialog.getByRole('button', { name: 'Vérifier la réservation' }).click();
  await agendaRead;
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Consultez les rendez-vous actualisés avant de confirmer une nouvelle réservation.')).toBeVisible();
  expect(writes).toBe(1);
});

test('booking controls stay reachable in a short viewport', async ({ page }) => {
  await page.setViewportSize({ width: 840, height: 220 });
  const dialog = await agenda(page);
  const reason = dialog.getByLabel(/Motif du rendez-vous/);
  await reason.fill('Demande fictive');
  const confirm = dialog.getByRole('button', { name: 'Confirmer le rendez-vous' });
  await page.mouse.move(0, 0);
  await reason.press('Tab');
  await expect(confirm).toBeFocused();
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await expect.poll(() => confirm.evaluate((button) => window.innerHeight - button.getBoundingClientRect().bottom))
    .toBeGreaterThanOrEqual(4);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const token of ['--encre', '--accent'] as const) {
      if (token === '--accent') await confirm.hover();
      await expect.poll(() => confirm.evaluate((button, colorToken) => {
        const probe = document.createElement('span');
        probe.style.color = `var(${colorToken})`;
        button.parentElement?.append(probe);
        const expected = getComputedStyle(probe).color;
        probe.remove();
        const { outlineColor, outlineStyle, outlineWidth } = getComputedStyle(button);
        return outlineColor === expected && outlineStyle === 'solid' && outlineWidth === '2px';
      }, token)).toBe(true);
    }
    await page.mouse.move(0, 0);
  }
  await expect(dialog.getByRole('button', { name: 'Fermer' })).toBeEnabled();
  await noOverflow(page);
  await accessible(page);
});

test('staff can use an offer refused for an overlapping patient with another patient', async ({ page }) => {
  const dialog = await agenda(page);
  const nextPatient = { ...claire, firstName: 'Camille', recordId: ids(702) };
  await page.route(`**${path}/scheduling/patients?*`, (route) => route.fulfill({
    json: { items: [claire, nextPatient], nextCursor: null },
  }));
  const records: string[] = [];
  let booked: Appointment | undefined;
  await page.route(`**${path}/appointments`, (route) => {
    const body = route.request().postDataJSON() as AppointmentCreate;
    records.push(body.recordId);
    if (records.length === 1) return route.fulfill({ status: 409, json: problem(409, 'PATIENT_OVERLAP') });
    booked = appointment(body);
    return route.fulfill({ status: 201, json: booked, headers: { ETag: '"0"' } });
  });
  await page.route(`**${path}/appointments/${ids(102)}`, (route) => route.fulfill({
    json: booked, headers: { ETag: '"0"' },
  }));
  async function choose(name: string) {
    await dialog.getByRole('button', { name: 'Ouvrir le répertoire' }).click();
    await page.getByRole('searchbox').fill('Martin');
    await page.getByRole('button', { name: 'Rechercher', exact: true }).click();
    await page.getByRole('button', { name: `Sélectionner MARTIN ${name}` }).click();
  }
  await choose('Claire');
  const confirm = dialog.getByRole('button', { name: 'Confirmer le rendez-vous' });
  await confirm.click();
  await expect(dialog.getByText(/Ce patient a déjà un rendez-vous/)).toBeVisible();
  const slot = dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ });
  await expect(slot).toHaveCount(0);
  await choose('Camille');
  await expect(dialog.getByText(/Ce patient a déjà un rendez-vous/)).toHaveCount(0);
  await slot.click();
  await confirm.click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toBeVisible();
  expect(records).toEqual([claire.recordId, nextPatient.recordId]);
});

test('same-account reconnection restores the registration and its original request', async ({ page }) => {
  const dialog = await agenda(page);
  const requests: { key: string | undefined; body: unknown }[] = [];
  const newPerson = { ...claire, firstName: 'Camille', lastName: 'Exemple' };
  await page.route(`**${path}/scheduling/patients`, (route) => {
    const request = route.request();
    requests.push({ key: request.headers()['idempotency-key'], body: request.postDataJSON() });
    if (requests.length === 1) return route.fulfill({ status: 401, json: problem(401, 'UNAUTHENTICATED') });
    if (requests.length === 2) return route.fulfill({ status: 429, json: problem(429, 'RATE_LIMITED') });
    return route.fulfill({ status: 201, json: newPerson });
  });
  await dialog.getByRole('button', { name: 'Inscrire un patient' }).click();
  const form = page.getByRole('form', { name: 'Identité du patient' });
  for (const [label, value] of [['Prénom', 'Camille'], ['Nom', 'Exemple'], ['Jour', '03'], ['Mois', '04'], ['Année', '1981']]) {
    await form.getByLabel(label, { exact: true }).fill(value);
  }
  await form.getByRole('button', { name: 'Inscrire le patient' }).click();
  await expect(page.getByRole('heading', { name: 'Votre session a expiré' })).toBeFocused();
  await expect(form).toHaveCount(0);
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await page.getByLabel('Adresse e-mail').fill('nora.lefebvre@example.test');
  await page.locator('input[name="password"]').fill('Etaye-Jeu-Fictif-91!');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(form.getByLabel('Nom', { exact: true })).toHaveValue('Exemple');
  await expect(page.getByText(/Créneau conservé.*Europe\/Paris/)).toBeVisible();
  await form.getByRole('button', { name: 'Vérifier l’inscription' }).click();
  await expect(form.getByRole('alert')).toHaveText(/L’inscription a peut-être abouti/);
  await expect(form.getByLabel('Nom', { exact: true })).toBeDisabled();
  await form.getByRole('button', { name: 'Vérifier l’inscription' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Patient' })).toHaveValue('EXEMPLE Camille');
  await expect(dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ })).toHaveAttribute('aria-pressed', 'true');
  expect(requests).toHaveLength(3);
  expect(requests[0].key).toMatch(/^[a-f0-9-]{36}$/);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[2]).toEqual(requests[0]);
});

for (const result of ['found', 'one-letter name', 'empty', 'unavailable', 'expired session', 'removed access'] as const) {
  test(`expired scheduler verification uses the current directory (${result})`, async ({ page }) => {
    const dialog = await agenda(page, true, false, '2026-12-01T10:00:00Z');
    let writes = 0;
    let reads = 0;
    const oneLetter = result === 'one-letter name';
    await page.route(`**${path}/scheduling/patients`, (route) => {
      writes += 1;
      return route.abort('failed');
    });
    await page.route(`**${path}/scheduling/patients?*`, (route) => {
      reads += 1;
      const params = new URL(route.request().url()).searchParams;
      expect(params.get('q')).toBe(oneLetter ? '1978-04-18' : 'Martin');
      if (result === 'unavailable') return route.fulfill({ status: 503, json: problem(503, 'UNAVAILABLE') });
      if (result === 'expired session') return route.fulfill({ status: 401, json: problem(401, 'SESSION_EXPIRED') });
      if (result === 'removed access') return route.fulfill({ status: 403, json: problem(403, 'FORBIDDEN') });
      if (result === 'found' && !params.has('cursor')) {
        return route.fulfill({ json: { items: [{ ...claire, firstName: 'Camille', recordId: ids(702) }], nextCursor: 'synthetic-next-page' } });
      }
      return route.fulfill({ json: { items: result === 'found' ? [claire] : [], nextCursor: null } });
    });
    await dialog.getByRole('button', { name: 'Inscrire un patient' }).click();
    const form = page.getByRole('form', { name: 'Identité du patient' });
    for (const [label, value] of [['Prénom', 'Claire'], ['Nom', oneLetter ? 'O' : 'Martin'], ['Jour', '18'], ['Mois', '04'], ['Année', '1978']]) {
      await form.getByLabel(label, { exact: true }).fill(value);
    }
    await form.getByRole('button', { name: 'Inscrire le patient' }).click();
    await expect(form.getByRole('alert')).toHaveText(/peut-être abouti/);
    await page.clock.setFixedTime(new Date('2026-12-01T07:00:00Z'));
    await form.getByRole('button', { name: 'Vérifier l’inscription' }).click();
    if (result === 'expired session') {
      await expect(page.getByRole('heading', { name: 'Votre session a expiré' })).toBeVisible();
    } else if (result === 'removed access') {
      await expect(dialog.getByText('Votre accès actuel ne permet pas cette recherche.')).toBeVisible();
    } else if (result === 'unavailable') {
      await expect(dialog.getByText('Impossible de charger les résultats.')).toBeVisible();
    } else if (result === 'found') {
      await dialog.getByRole('button', { name: 'Afficher plus' }).click();
      await dialog.getByRole('button', { name: 'Sélectionner MARTIN Claire' }).click();
      await expect(dialog.getByRole('combobox', { name: 'Patient' })).toHaveValue('MARTIN Claire');
    } else {
      await expect(dialog.getByText('Aucun patient trouvé.')).toBeVisible();
    }
    expect(reads).toBe(result === 'found' ? 2 : 1);
    expect(writes).toBe(1);
  });
}

test('explicit duplicate disambiguation returns the created identity to the retained slot', async ({ page }) => {
  const dialog = await agenda(page);
  const calls: { key: string | undefined; body: Record<string, unknown> }[] = [];
  await page.route(`**${path}/scheduling/patients`, (route) => {
    const request = route.request();
    calls.push({ key: request.headers()['idempotency-key'], body: request.postDataJSON() as Record<string, unknown> });
    return calls.length === 1
      ? route.fulfill({ status: 409, json: problem(409, 'DUPLICATE_PATIENT', { candidates: [claire] }) })
      : route.fulfill({ status: 201, json: { ...claire, id: ids(700), recordId: ids(701) } });
  });
  await dialog.getByRole('button', { name: 'Inscrire un patient' }).click();
  const form = page.getByRole('form', { name: 'Identité du patient' });
  for (const [label, value] of [['Prénom', 'Claire'], ['Nom', 'Martin'], ['Jour', '18'], ['Mois', '04'], ['Année', '1978']]) {
    await form.getByLabel(label, { exact: true }).fill(value);
  }
  await form.getByRole('button', { name: 'Inscrire le patient' }).click();
  await expect(form.getByRole('heading', { name: 'Doublon possible' })).toBeVisible();
  await expect(form.getByText('18/04/1978')).toBeVisible();
  await accessible(page);
  await form.getByRole('button', { name: 'Créer quand même' }).click();
  await expect(dialog.getByRole('combobox', { name: 'Patient' })).toHaveValue('MARTIN Claire');
  await expect(dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ })).toHaveAttribute('aria-pressed', 'true');
  expect(calls).toHaveLength(2);
  expect(calls[0].body.confirmedDistinctRecordIds).toBeUndefined();
  expect(calls[1].body.confirmedDistinctRecordIds).toEqual([claire.recordId]);
  expect(calls[1].key).not.toBe(calls[0].key);
  let booked: Appointment | undefined;
  await page.route(`**${path}/appointments`, (route) => {
    booked = appointment(route.request().postDataJSON() as AppointmentCreate);
    return route.fulfill({ status: 201, json: booked, headers: { ETag: '"0"' } });
  });
  await page.route(`**${path}/appointments/${ids(102)}`, (route) => route.fulfill({
    json: booked, headers: { ETag: '"0"' },
  }));
  const booking = page.waitForRequest((request) => request.method() === 'POST' && request.url().endsWith(`${path}/appointments`));
  await dialog.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  expect((await booking).postDataJSON()).toMatchObject({ recordId: ids(701), startAt: offer.startAt });
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toBeVisible();
});

test('choosing an existing duplicate candidate keeps the slot without announcing a registration', async ({ page }) => {
  const dialog = await agenda(page);
  let registrations = 0;
  await page.route(`**${path}/scheduling/patients`, (route) => {
    registrations += 1;
    return route.fulfill({ status: 409, json: problem(409, 'DUPLICATE_PATIENT', { candidates: [claire] }) });
  });
  await dialog.getByRole('button', { name: 'Inscrire un patient' }).click();
  const form = page.getByRole('form', { name: 'Identité du patient' });
  for (const [label, value] of [['Prénom', 'Claire'], ['Nom', 'Martin'], ['Jour', '18'], ['Mois', '04'], ['Année', '1978']]) {
    await form.getByLabel(label, { exact: true }).fill(value);
  }
  await form.getByRole('button', { name: 'Inscrire le patient' }).click();
  await form.getByRole('button', { name: 'Sélectionner', exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: 'Patient' })).toHaveValue('MARTIN Claire');
  await expect(dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText(/a été inscrit/)).toHaveCount(0);
  expect(registrations).toBe(1);
});
