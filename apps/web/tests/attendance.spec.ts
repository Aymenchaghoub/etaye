import type { Appointment, AppointmentAttendanceOutcome } from '../src/api/generated/types.gen';
import { expect, test, type Page } from './support/browser-coverage';
import { accessible, base, claire, ids, noOverflow, problem, snapshot, stubApi, tilleuls, usesBackground } from './support/patients';

const staff = { ...tilleuls, displayRole: 'SCHEDULING' as const, scheduling: { canRegisterPatient: false } };
const start = '2026-11-30T08:30:00Z';
const earlyArrival = '2026-11-30T08:27:00Z';
const completion = '2026-11-30T09:00:00Z';
const visit: Appointment = {
  id: ids(102), version: 0, practiceId: staff.practiceId, recordId: claire.recordId, practitionerId: ids(101),
  state: 'BOOKED', startAt: start, endAt: completion, createdAt: start, updatedAt: start, timezone: 'Europe/Paris',
  patientDisplayName: 'Apolline-Marie Dupré de La Roche Saint-André', practitionerDisplayName: 'Dr Nora Lefebvre',
  schedulingReason: 'Rendez-vous de suivi fictif avec un motif assez long pour vérifier le retour à la ligne sur mobile.',
};
const appointmentsPath = `/api/v1/practices/${staff.practiceId}/appointments`;
const visitPath = `${appointmentsPath}/${visit.id}`;
const completeLabel = 'Confirmer la fin du rendez-vous';
const confirmLabel = 'Je confirme que le rendez-vous a eu lieu.';

async function fixture(page: Page, at = '2026-11-30T09:01:00Z', initial = {
  status: 200, detail: visit, wait: Promise.resolve(),
}, serverDate?: string, fixedClock = true, context: typeof tilleuls = staff) {
  await page.setViewportSize({ width: 390, height: 844 });
  if (fixedClock) await page.clock.setFixedTime(new Date(at));
  else await page.clock.install({ time: new Date(at) });
  let contexts = [context];
  let detail = initial.detail;
  let status = initial.status;
  let detailReads = 0;
  await stubApi(page, { session: () => ({ ...snapshot(contexts), expiresAt: '2026-11-30T12:00:00Z' }) });
  await page.route(`**/api/v1/practices/${staff.practiceId}/slots?*`, (route) => route.fulfill({ json: {
    items: [], nextCursor: null, timezone: visit.timezone,
  } }));
  await page.route(`**/api/v1/practices/${staff.practiceId}/practitioners`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**${appointmentsPath}?*`, (route) => route.fulfill({ json: { items: [detail], nextCursor: null } }));
  await page.route(`**${visitPath}`, async (route) => {
    detailReads += 1;
    await initial.wait;
    return route.fulfill({ status, json: status === 200 ? detail : problem(status, 'DETAIL_UNAVAILABLE'),
      headers: { ETag: `"${detail.version}"`, ...(serverDate ? { Date: new Date(serverDate).toUTCString() } : {}) } });
  });
  await page.goto(`${base}/agenda`);
  await page.getByRole('button', { name: 'Voir le rendez-vous' }).click();
  if (initial.status !== 401) await expect(page.getByRole('heading', { name: 'Rendez-vous', exact: true })).toBeVisible();
  return {
    setDetail: (value: Appointment) => { detail = value; }, setStatus: (value: number) => { status = value; },
    reads: () => detailReads, revoke: () => { contexts = []; status = 404; },
  };
}

function outcome(state: AppointmentAttendanceOutcome['state'], recordedAt: string, version: number) {
  return { json: { appointmentId: visit.id, version, state, recordedAt }, headers: { ETag: `"${version}"` } };
}

test('an early arrival submits only once, preserves the detail and focuses the acknowledgement', async ({ page }) => {
  const data = await fixture(page, earlyArrival);
  let release = () => {};
  const response = new Promise<void>((resolve) => { release = resolve; });
  let requests = 0;
  await page.route(`**${visitPath}/check-in`, async (route) => {
    requests += 1;
    expect(route.request().headers()['if-match']).toBe('"0"');
    expect(route.request().postData()).toBeNull();
    await response;
    data.setDetail({ ...visit, version: 1, state: 'CHECKED_IN', checkedInAt: earlyArrival });
    return route.fulfill(outcome('CHECKED_IN', earlyArrival, 1));
  });
  const arrival = page.getByRole('button', { name: 'Enregistrer l’arrivée' });
  const presence = page.getByRole('heading', { name: 'Présence au rendez-vous' });
  await expect(page.getByText('La fin peut être enregistrée à partir de 09 h 30, l’heure prévue du rendez-vous.')).toBeVisible();
  await expect(page.getByRole('button', { name: completeLabel })).toHaveCount(0);
  await expect(page.getByText(visit.patientDisplayName!)).toBeVisible();
  await noOverflow(page);
  expect(await usesBackground(page, '.schedule-shell .etaye-main', '--fond')).toBe(true);
  await accessible(page);
  await arrival.press('Enter');
  await expect(arrival).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('link', { name: 'Étaye', exact: true })).toHaveAttribute('aria-disabled', 'true');
  await arrival.dispatchEvent('click');
  await page.getByRole('button', { name: 'Retour à l’agenda' }).dispatchEvent('click');
  await expect(page.getByText('Enregistrement de l’arrivée en cours…')).toBeVisible();
  await accessible(page);
  release();
  await expect(presence).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Heure enregistrée pour ce rendez-vous · 09 h 27' })).toBeVisible();
  await expect(page.getByText(visit.patientDisplayName!)).toBeVisible();
  await expect(arrival).toHaveCount(0);
  expect(requests).toBe(1);
  expect(data.reads()).toBe(2);
  await accessible(page);
});

test('completion requires positive confirmation, guards dirty exit, and preserves input on a definite refusal', async ({ page }) => {
  const data = await fixture(page);
  const complete = page.getByRole('button', { name: completeLabel });
  const confirmation = page.getByRole('checkbox', { name: confirmLabel });
  const presence = page.getByRole('heading', { name: 'Présence au rendez-vous' });
  let requests = 0;
  await page.route(`**${visitPath}/complete`, (route) => {
    requests += 1;
    expect(route.request().headers()['if-match']).toBe('"0"');
    expect(route.request().postDataJSON()).toEqual({ attendanceConfirmed: true });
    if (requests === 1) return route.fulfill({ status: 422, json: problem(422, 'ATTENDANCE_NOT_CONFIRMED') });
    data.setDetail({ ...visit, version: 1, state: 'COMPLETED', attendanceCompletedAt: completion });
    return route.fulfill(outcome('COMPLETED', completion, 1));
  });
  await complete.press('Enter');
  await expect(presence).toBeFocused();
  await accessible(page);
  await complete.press('Enter');
  await expect(confirmation).toBeFocused();
  await expect(confirmation).toHaveAttribute('aria-invalid', 'true');
  expect(requests).toBe(0);
  await accessible(page);
  await confirmation.check();
  await confirmation.press('Escape');
  const resume = page.getByRole('button', { name: 'Reprendre la confirmation' });
  await expect(resume).toBeFocused();
  await accessible(page);
  await resume.press('Enter');
  await expect(confirmation).toBeFocused();
  await expect(confirmation).toBeChecked();
  await complete.press('Enter');
  await expect(page.getByText('Votre confirmation a été conservée.', { exact: false })).toBeVisible();
  await expect(confirmation).toBeChecked();
  await accessible(page);
  await complete.press('Enter');
  await expect(presence).toBeFocused();
  await expect(page.getByText('Fin du rendez-vous enregistrée')).toBeVisible();
  await expect(page.getByText('Fin enregistrée', { exact: true })).toBeVisible();
  await expect(page.getByText('Arrivée', { exact: true })).toHaveCount(0);
  await expect(complete).toHaveCount(0);
  expect(requests).toBe(2);
  await accessible(page);
});

test('a stale version requires a fresh detail and a new confirmation', async ({ page }) => {
  const data = await fixture(page);
  const complete = page.getByRole('button', { name: completeLabel });
  const confirmation = page.getByRole('checkbox', { name: confirmLabel });
  const requests: string[] = [];
  await page.route(`**${visitPath}/complete`, (route) => {
    const request = route.request();
    const headers = request.headers();
    requests.push(`${headers['if-match']}/${headers['idempotency-key']}`);
    if (requests.length === 1) {
      data.setDetail({ ...visit, version: 1, state: 'CHECKED_IN', checkedInAt: earlyArrival });
      return route.fulfill({ status: 412, json: problem(412, 'STALE_VERSION') });
    }
    data.setDetail({ ...visit, version: 2, state: 'COMPLETED', checkedInAt: earlyArrival, attendanceCompletedAt: completion });
    return route.fulfill(outcome('COMPLETED', completion, 2));
  });
  await complete.click();
  await confirmation.check();
  await complete.click();
  await expect(page.getByText('Ce rendez-vous a été modifié')).toBeVisible();
  await expect(complete).toHaveCount(0);
  expect(data.reads()).toBe(1);
  await accessible(page);
  await page.getByRole('button', { name: 'Actualiser le rendez-vous' }).click();
  await expect(page.getByText('Arrivée enregistrée', { exact: true })).toBeVisible();
  await expect(page.getByText('Le détail est à jour.', { exact: false })).toBeVisible();
  await accessible(page);
  await complete.click();
  await expect(confirmation).not.toBeChecked();
  await confirmation.check();
  await complete.click();
  await expect(page.getByText('Fin du rendez-vous enregistrée')).toBeVisible();
  expect(requests[0]).toMatch(/^"0"\//);
  expect(requests[1]).toMatch(/^"1"\//);
  expect(requests[0].slice(4)).not.toBe(requests[1].slice(4));
});

test('verifying a lost reply preserves the original outcome through a partial refresh and a newer version', async ({ page }) => {
  const data = await fixture(page);
  const requests: Array<{ key?: string; version?: string; payload: string | null }> = [];
  await page.route(`**${visitPath}/check-in`, (route) => {
    const request = route.request();
    requests.push({ key: request.headers()['idempotency-key'], version: request.headers()['if-match'], payload: request.postData() });
    if (requests.length === 1) return route.abort('failed');
    data.setStatus(503);
    return route.fulfill(outcome('CHECKED_IN', earlyArrival, 1));
  });
  await page.getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
  const verify = page.getByRole('button', { name: 'Vérifier l’enregistrement' });
  await expect(verify).toBeFocused();
  await expect(page.getByText('Réservé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: completeLabel })).toHaveCount(0);
  await accessible(page);
  await page.getByRole('button', { name: 'Quitter la vérification' }).click();
  await expect(page.getByRole('button', { name: 'Reprendre la vérification' })).toBeFocused();
  await accessible(page);
  await page.getByRole('button', { name: 'Reprendre la vérification' }).click();
  await verify.click();
  await expect(page.getByText('Votre demande d’arrivée a été confirmée')).toBeVisible();
  await expect(page.getByText('Le détail n’a pas pu être actualisé')).toBeVisible();
  await expect(page.getByText('Réservé', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toBeTruthy();
  expect(requests[1]).toEqual(requests[0]);
  await accessible(page);
  data.setStatus(200);
  data.setDetail({ ...visit, version: 2, state: 'COMPLETED', checkedInAt: earlyArrival, attendanceCompletedAt: completion });
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText('Terminé', { exact: true })).toBeVisible();
  await expect(page.getByText('Le détail actualisé affiche maintenant « Terminé ».')).toBeVisible();
  await expect(page.getByRole('button', { name: completeLabel })).toHaveCount(0);
  await accessible(page);
});

test('expired attendance verification reads the appointment without another write', async ({ page }) => {
  const data = await fixture(page);
  let writes = 0;
  await page.route(`**${visitPath}/check-in`, (route) => {
    writes += 1;
    data.setDetail({ ...visit, version: 1, state: 'CHECKED_IN', checkedInAt: earlyArrival });
    return route.abort('failed');
  });
  await page.getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
  const verify = page.getByRole('button', { name: 'Vérifier l’enregistrement' });
  await expect(verify).toBeVisible();
  const before = data.reads();
  await page.clock.setFixedTime(new Date('2026-12-01T09:01:00Z'));
  await verify.click();
  await expect(page.getByText('Arrivée enregistrée', { exact: true })).toBeVisible();
  await expect(verify).toHaveCount(0);
  expect(data.reads()).toBeGreaterThan(before);
  expect(writes).toBe(1);
});

test('a withdrawn grant clears appointment facts and the unresolved attempt', async ({ page }) => {
  const data = await fixture(page);
  let requests = 0;
  await page.route(`**${visitPath}/check-in`, (route) => {
    if (++requests === 1) return route.abort('failed');
    data.revoke();
    return route.fulfill({ status: 404, json: problem(404, 'NOT_FOUND') });
  });
  await page.getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
  await page.getByRole('button', { name: 'Vérifier l’enregistrement' }).click();
  await expect(page.getByRole('heading', { name: 'Votre accès au cabinet a changé' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Revenir au choix d’accès' })).toBeVisible();
  await expect(page.getByText(visit.patientDisplayName!)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Vérifier l’enregistrement' })).toHaveCount(0);
  await accessible(page);
});

test('a visible cabinet with a refused detail keeps its shell and hides appointment facts', async ({ page }) => {
  await fixture(page, undefined, { status: 403, detail: visit, wait: Promise.resolve() });
  await expect(page.getByText('Le droit de gestion de l’agenda est requis.')).toBeVisible();
  await expect(page.getByText(staff.practiceName)).toBeVisible();
  await expect(page.getByText(visit.patientDisplayName!)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Enregistrer l’arrivée' })).toHaveCount(0);
  await accessible(page);
});

test('the completion form retains confirmation when a request is rate-limited', async ({ page }) => {
  const data = await fixture(page, undefined, undefined, undefined, false);
  const complete = page.getByRole('button', { name: completeLabel });
  const confirmation = page.getByRole('checkbox', { name: confirmLabel });
  let csrfRequests = 0;
  let requests = 0;
  await page.route('**/api/v1/csrf', (route) => {
    csrfRequests += 1;
    return route.fulfill({ json: { headerName: 'X-CSRF-TOKEN', token: 'test-csrf' } });
  });
  await page.route(`**${visitPath}/complete`, (route) => {
    requests += 1;
    if (requests === 1) {
      return route.fulfill({ status: 429, json: problem(429, 'RATE_LIMITED'), headers: { 'Retry-After': '60' } });
    }
    data.setDetail({ ...visit, version: 1, state: 'COMPLETED', attendanceCompletedAt: completion });
    return route.fulfill(outcome('COMPLETED', completion, 1));
  });
  await complete.click();
  await confirmation.check();
  await complete.click();
  await expect(page.getByText('Trop de demandes', { exact: true })).toBeVisible();
  await expect(confirmation).toBeChecked();
  await expect(complete).toHaveAttribute('aria-disabled', 'true');
  expect(csrfRequests).toBe(1);
  expect(requests).toBe(1);
  await complete.dispatchEvent('click');
  await page.clock.fastForward(59_000);
  await expect(complete).toHaveAttribute('aria-disabled', 'true');
  await complete.dispatchEvent('click');
  await page.clock.fastForward(500);
  await expect(page.getByText('Enregistrement de la fin en cours…')).toHaveCount(0);
  expect(csrfRequests).toBe(1);
  expect(requests).toBe(1);
  await accessible(page);
  await page.clock.fastForward(1_000);
  await expect(complete).not.toHaveAttribute('aria-disabled', 'true');
  await complete.click();
  await expect(page.getByText('Fin du rendez-vous enregistrée')).toBeVisible();
  expect(csrfRequests).toBe(2);
  expect(requests).toBe(2);
  await accessible(page);
});

test('a stale arrival can refresh to a cancelled appointment without exposing another write', async ({ page }) => {
  const data = await fixture(page);
  await page.route(`**${visitPath}/check-in`, (route) => {
    data.setDetail({ ...visit, version: 1, state: 'CANCELLED' });
    return route.fulfill({ status: 412, json: problem(412, 'STALE_VERSION') });
  });
  const arrival = page.getByRole('button', { name: 'Enregistrer l’arrivée' });
  await arrival.click();
  await page.getByRole('button', { name: 'Actualiser le rendez-vous' }).click();
  await expect(page.getByText('Ce rendez-vous a été annulé')).toBeVisible();
  await expect(page.getByText('Annulé', { exact: true })).toBeVisible();
  await expect(arrival).toHaveCount(0);
  await expect(page.getByRole('button', { name: completeLabel })).toHaveCount(0);
  await accessible(page);
});

test('loading and a recoverable detail failure keep the agenda shell at 320 pixels', async ({ page }) => {
  let release = () => {};
  const wait = new Promise<void>((resolve) => { release = resolve; });
  const data = await fixture(page, undefined, { status: 503, detail: visit, wait });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.getByText('Chargement du rendez-vous…')).toBeVisible();
  await expect(page.getByText(visit.patientDisplayName!)).toHaveCount(0);
  expect(await usesBackground(page, '.schedule-shell .etaye-main', '--fond')).toBe(true);
  await noOverflow(page);
  await accessible(page);
  release();
  await expect(page.getByText('Le détail est indisponible')).toBeVisible();
  await accessible(page);
  const retry = page.getByRole('button', { name: 'Réessayer' });
  await retry.press('Enter');
  await expect.poll(data.reads).toBe(2);
  await expect(retry).toBeFocused();
  data.setStatus(200);
  await retry.press('Enter');
  await expect(page.getByRole('heading', { name: 'Détail', exact: true })).toBeFocused();
  await expect(page.getByText(visit.schedulingReason!)).toBeVisible();
  await expect(page.getByText(/09 h 30.*Europe\/Paris/)).toBeVisible();
  await noOverflow(page);
  await accessible(page);
});

for (const [state, label] of [['CANCELLED', 'Annulé'], ['NO_SHOW', 'Non honoré'], ['COMPLETED', 'Terminé']] as const) {
  test(`historical attendance ${state} is read only`, async ({ page }) => {
    await fixture(page, undefined, { status: 200, detail: { ...visit, state }, wait: Promise.resolve() });
    await expect(page.getByText(label, { exact: true })).toBeVisible();
    await expect(page.getByText('Arrivée', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Fin enregistrée', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Enregistrer l’arrivée' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: completeLabel })).toHaveCount(0);
    await accessible(page);
  });
}

test('missing and expired details hide facts and show the applicable recovery', async ({ page }) => {
  await fixture(page, undefined, { status: 404, detail: visit, wait: Promise.resolve() });
  await expect(page.getByText('Rendez-vous introuvable')).toBeVisible();
  await expect(page.getByText(visit.patientDisplayName!)).toHaveCount(0);
  await accessible(page);
  await fixture(page, undefined, { status: 401, detail: visit, wait: Promise.resolve() });
  await expect(page.getByRole('heading', { name: /session a expiré|session expirée/i })).toBeVisible();
  await expect(page.getByText(visit.patientDisplayName!)).toHaveCount(0);
  await accessible(page);
});

test('the server rejects completion before the authoritative time', async ({ page }) => {
  await fixture(page);
  await page.route(`**${visitPath}/complete`, (route) => route.fulfill({ status: 422, json: problem(422, 'ATTENDANCE_TOO_EARLY') }));
  const complete = page.getByRole('button', { name: completeLabel });
  await complete.click();
  await page.getByRole('checkbox', { name: confirmLabel }).check();
  await complete.click();
  await expect(page.getByText('L’heure prévue du rendez-vous n’est pas encore atteinte.')).toBeVisible();
  await expect(page.getByText('Réservé', { exact: true })).toBeVisible();
  await expect(page.getByText('Terminé', { exact: true })).toHaveCount(0);
  await accessible(page);
});

test('completion verification keeps the original confirmation, version and key', async ({ page }) => {
  const data = await fixture(page, undefined, { status: 200, detail: { ...visit, state: 'CHECKED_IN', version: 1,
    checkedInAt: earlyArrival }, wait: Promise.resolve() }, undefined, true, { ...staff, displayRole: 'CLINICAL' });
  const requests: string[] = [];
  let releaseWrite = () => {};
  let releaseVerify = () => {};
  const writing = new Promise<void>((resolve) => { releaseWrite = resolve; });
  const verifying = new Promise<void>((resolve) => { releaseVerify = resolve; });
  await page.route(`**${visitPath}/complete`, async (route) => {
    const { 'if-match': version, 'idempotency-key': key } = route.request().headers();
    requests.push(`${version}/${key}/${route.request().postData()}`);
    if (requests.length === 1) {
      await writing;
      return route.abort('failed');
    }
    await verifying;
    data.setDetail({ ...visit, version: 2, state: 'COMPLETED', checkedInAt: earlyArrival, attendanceCompletedAt: completion });
    return route.fulfill(outcome('COMPLETED', completion, 2));
  });
  const complete = page.getByRole('button', { name: completeLabel });
  const preparation = page.getByRole('button', { name: 'Préparation de visite' });
  const assertPreparationBlocked = async () => {
    await expect(preparation).toHaveAttribute('aria-disabled', 'true');
    await preparation.dispatchEvent('click');
    await expect(page.getByRole('heading', { name: 'Rendez-vous', exact: true })).toBeVisible();
  };
  await expect(page.getByText('Arrivée enregistrée', { exact: true })).toBeVisible();
  await accessible(page);
  await complete.press('Enter');
  await assertPreparationBlocked();
  await page.getByRole('checkbox', { name: confirmLabel }).check();
  await complete.press('Enter');
  await expect(page.getByText('Enregistrement de la fin en cours…')).toBeVisible();
  await assertPreparationBlocked();
  await accessible(page);
  releaseWrite();
  await expect(page.getByText('La fin du rendez-vous a pu être enregistrée.', { exact: false })).toBeVisible();
  await assertPreparationBlocked();
  await accessible(page);
  const verify = page.getByRole('button', { name: 'Vérifier l’enregistrement' });
  await expect(verify).toBeFocused();
  await verify.press('Enter');
  await expect(page.getByText('Vérification de la demande d’origine en cours…')).toBeVisible();
  await expect(verify).toHaveAttribute('aria-disabled', 'true');
  await accessible(page);
  releaseVerify();
  await expect(page.getByText('Fin du rendez-vous confirmée')).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0]).toMatch(/^"1"\/[a-f0-9-]+\/\{"attendanceConfirmed":true\}$/);
  expect(requests[1]).toEqual(requests[0]);
  await expect(page.getByText('Terminé', { exact: true })).toBeVisible();
  await accessible(page);
});

test('keyboard focus stays ink on touch when controls match the browser hover selector', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await fixture(page);
    const complete = page.getByRole('button', { name: completeLabel });
    await complete.tap();
    await complete.tap();
    const checkbox = page.getByRole('checkbox', { name: confirmLabel });
    await expect(checkbox).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(complete).toBeFocused();
    const styles = await complete.evaluate((element) => {
      const color = (token: string) => {
        const sample = document.createElement('span');
        sample.style.color = `var(${token})`;
        element.append(sample);
        const value = getComputedStyle(sample).color;
        sample.remove();
        return value;
      };
      return { ink: color('--encre'), width: getComputedStyle(element).outlineWidth,
        actual: getComputedStyle(element).outlineColor, hoverCapable: matchMedia('(hover: hover)').matches };
    });
    expect(styles.hoverCapable).toBe(false);
    expect(styles.width).toBe('2px');
    expect(styles.actual).toBe(styles.ink);
    await accessible(page);
  } finally {
    await context.close();
  }
});


test('attendance availability follows the server when the device clock lags', async ({ page }) => {
  await fixture(page, earlyArrival, undefined, completion);
  await expect(page.getByRole('button', { name: completeLabel })).toBeVisible();
  await expect(page.getByText('La fin peut être enregistrée à partir de', { exact: false })).toHaveCount(0);
  await accessible(page);
});

test('staff booking opens the attendance detail so early arrival can be recorded immediately', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(earlyArrival));
  const offer = {
    practitionerId: visit.practitionerId, practitionerDisplayName: visit.practitionerDisplayName,
    timezone: visit.timezone, startAt: start, endAt: completion,
  };
  let detail = visit;
  let checkIns = 0;
  await stubApi(page, { session: () => ({ ...snapshot([staff]), expiresAt: '2026-11-30T12:00:00Z' }) });
  await page.route(`**/api/v1/practices/${staff.practiceId}/slots?*`, (route) => route.fulfill({
    json: { items: [offer], nextCursor: null, timezone: visit.timezone },
  }));
  await page.route(`**/api/v1/practices/${staff.practiceId}/practitioners`, (route) => route.fulfill({
    json: { items: [], nextCursor: null },
  }));
  await page.route(`**/api/v1/practices/${staff.practiceId}/scheduling/patients?*`, (route) => route.fulfill({
    json: { items: [claire], nextCursor: null },
  }));
  await page.route(`**${appointmentsPath}?*`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**${appointmentsPath}`, (route) => route.fulfill({ status: 201, json: detail, headers: { ETag: '"0"' } }));
  await page.route(`**${visitPath}`, (route) => route.fulfill({ json: detail, headers: { ETag: `"${detail.version}"` } }));
  await page.route(`**${visitPath}/check-in`, (route) => {
    checkIns += 1;
    detail = { ...visit, version: 1, state: 'CHECKED_IN', checkedInAt: earlyArrival };
    return route.fulfill(outcome('CHECKED_IN', earlyArrival, 1));
  });
  await page.goto(`${base}/agenda`);
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  const dialog = page.getByRole('dialog', { name: 'Prendre rendez-vous' });
  await dialog.getByRole('button', { name: /09 h 30.*Dr Nora/ }).click();
  const lookup = dialog.getByRole('combobox', { name: 'Patient' });
  await lookup.fill('Martin');
  await expect(dialog.getByText('1 résultat affiché.')).toBeVisible();
  await lookup.press('ArrowDown');
  await lookup.press('Enter');
  await dialog.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toBeVisible();
  const arrival = page.getByRole('button', { name: 'Enregistrer l’arrivée' });
  await expect(arrival).toBeVisible();
  await arrival.click();
  await expect(page.getByText('Arrivée enregistrée', { exact: true }).first()).toBeVisible();
  expect(checkIns).toBe(1);
  await accessible(page);
});

test('CSRF rejection clears a first attempt but preserves a replayed verification', async ({ page }) => {
  const data = await fixture(page);
  const requests: Array<{ key?: string; version?: string }> = [];
  await page.route(`**${visitPath}/check-in`, (route) => {
    const headers = route.request().headers();
    requests.push({ key: headers['idempotency-key'], version: headers['if-match'] });
    if (requests.length === 1) return route.fulfill({ status: 403, json: problem(403, 'CSRF_REJECTED') });
    if (requests.length === 2) return route.abort('failed');
    if (requests.length === 3) return route.fulfill({ status: 403, json: problem(403, 'CSRF_REJECTED') });
    data.setDetail({ ...visit, version: 1, state: 'CHECKED_IN', checkedInAt: earlyArrival });
    return route.fulfill(outcome('CHECKED_IN', earlyArrival, 1));
  });
  const arrival = page.getByRole('button', { name: 'Enregistrer l’arrivée' });
  const verify = page.getByRole('button', { name: 'Vérifier l’enregistrement' });
  await arrival.click();
  await expect(page.getByText('L’arrivée n’a pas été enregistrée')).toBeVisible();
  await expect(verify).toHaveCount(0);
  await expect(page.getByText(visit.patientDisplayName!)).toBeVisible();
  await arrival.click();
  await expect(verify).toBeFocused();
  await verify.click();
  await expect.poll(() => requests.length).toBe(3);
  await expect(page.getByText('Résultat de la demande à vérifier')).toBeVisible();
  await expect(verify).not.toHaveAttribute('aria-disabled', 'true');
  await expect(verify).toBeFocused();
  await verify.click();
  await expect(page.getByText('Votre demande d’arrivée a été confirmée')).toBeVisible();
  expect(requests).toHaveLength(4);
  expect(requests[1].key).not.toBe(requests[0].key);
  expect(requests[2]).toEqual(requests[1]);
  expect(requests[3]).toEqual(requests[1]);
  await accessible(page);
});

test('a restored uncertain attendance keeps the shell exit warning active on mount', async ({ page }) => {
  const data = await fixture(page);
  const keys: Array<string | undefined> = [];
  await page.route(`**${visitPath}/check-in`, (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    if (keys.length === 1) return route.abort('failed');
    if (keys.length === 2) return route.fulfill({ status: 401, json: problem(401, 'UNAUTHENTICATED') });
    data.setDetail({ ...visit, version: 1, state: 'CHECKED_IN', checkedInAt: earlyArrival });
    return route.fulfill(outcome('CHECKED_IN', earlyArrival, 1));
  });
  await page.getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
  const verify = page.getByRole('button', { name: 'Vérifier l’enregistrement' });
  await expect(verify).toBeVisible();
  await verify.click();
  await expect(page.getByRole('heading', { name: 'Votre session a expiré' })).toBeVisible();
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await page.getByLabel('Adresse e-mail').fill('nora.lefebvre@example.test');
  await page.locator('input[name="password"]').fill('Etaye-Jeu-Fictif-91!');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(verify).toBeVisible();
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByRole('heading', { name: 'Modifications non enregistrées' })).toBeVisible();
  await expect(page.getByText(/La demande d’origine a pu être enregistrée/)).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Rester sur le formulaire' }).click();
  await verify.click();
  await expect(page.getByText('Votre demande d’arrivée a été confirmée')).toBeVisible();
  expect(keys).toHaveLength(3);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).toBe(keys[0]);
  await accessible(page);
});
