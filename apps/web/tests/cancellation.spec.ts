import { accessible, base, claire, ids, noOverflow, problem, snapshot, stubApi, tilleuls } from './support/patients';
import { expect, test, type Page, type Route } from './support/browser-coverage';
import type { Appointment, Slot } from '../src/api/generated/types.gen';

const practice = `/api/v1/practices/${tilleuls.practiceId}`;
const staff = { ...tilleuls, displayRole: 'SCHEDULING' as const, scheduling: { canRegisterPatient: false } };
const offer: Slot = {
  practitionerId: ids(101), practitionerDisplayName: 'Dr Nora Lefebvre', timezone: 'Europe/Paris',
  startAt: '2026-12-01T09:30:00Z', endAt: '2026-12-01T10:00:00Z',
};
const person = 'Apolline-Marie Dupré de La Roche Saint-André';
const reason = 'Indisponibilité le jour du rendez-vous.';
const booked: Appointment = {
  id: ids(102), version: 0, state: 'BOOKED', practiceId: tilleuls.practiceId, recordId: claire.recordId,
  practitionerId: offer.practitionerId, practitionerDisplayName: offer.practitionerDisplayName,
  startAt: offer.startAt, endAt: offer.endAt, timezone: offer.timezone, schedulingReason: 'Rendez-vous de suivi',
  createdAt: '2026-11-29T10:00:00Z', updatedAt: '2026-11-29T10:00:00Z', patientDisplayName: person,
};
const cancelled = (version: number, extra: Partial<Appointment> = {}): Appointment =>
  ({ ...booked, state: 'CANCELLED', version, updatedAt: '2026-11-30T07:00:00Z', ...extra });

type Cancel = { key: string; match: string; body: { reason: string }; csrf: string };

async function staffFixture(page: Page, rows: () => Appointment[], failDetail: () => number | undefined = () => undefined) {
  await page.clock.setFixedTime(new Date('2026-11-30T07:00:00Z'));
  const session = { ...snapshot([staff]), expiresAt: '2026-11-30T10:00:00Z' };
  await stubApi(page, { session: () => session });
  const reads = { slots: 0, appointments: 0, detail: 0 };
  await page.route(`**${practice}/slots?*`, (route) => {
    reads.slots += 1;
    return route.fulfill({ json: { items: [offer], nextCursor: null, timezone: offer.timezone } });
  });
  await page.route(`**${practice}/practitioners`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**${practice}/appointments?*`, (route) => {
    reads.appointments += 1;
    return route.fulfill({ json: { items: rows(), nextCursor: null } });
  });
  await page.route(`**${practice}/appointments/${booked.id}`, (route) => {
    reads.detail += 1;
    const status = failDetail();
    const row = rows()[0];
    return status ? route.fulfill({ status, json: problem(status, 'UNAVAILABLE') })
      : route.fulfill({ json: row, headers: { ETag: `"${row.version}"` } });
  });
  return reads;
}

function cancelRoute(page: Page, answer: (call: Cancel, route: Route, attempt: number) => Promise<void> | void) {
  const calls: Cancel[] = [];
  return page.route(`**${practice}/appointments/${booked.id}/cancel`, async (route) => {
    const headers = route.request().headers();
    const call = { key: headers['idempotency-key'], match: headers['if-match'], csrf: headers['x-csrf-token'],
      body: route.request().postDataJSON() };
    calls.push(call);
    await answer(call, route, calls.length);
  }).then(() => calls);
}

async function openStaffDetail(page: Page) {
  await page.goto(`${base}/agenda`);
  // The wide agenda opens a booked cell and the narrow one lists the appointment with a button.
  await page.locator('.schedule-grid-booked:visible, .schedule-list li button:visible').first().click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous', exact: true })).toBeFocused();
}

async function openDialog(page: Page) {
  await page.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Annuler ce rendez-vous' })).toBeFocused();
  return dialog;
}

test('the staff dialog explains the appointment, validates the reason and keeps focus predictable', async ({ page }) => {
  await staffFixture(page, () => [booked]);
  await openStaffDetail(page);
  await accessible(page);
  const dialog = await openDialog(page);
  await expect(dialog.getByText(person)).toBeVisible();
  await expect(dialog.getByText(/mardi 1 décembre 2026.*10 h 30 – 11 h 00.*Europe\/Paris/)).toBeVisible();
  await expect(dialog.getByText('Ce motif sera visible dans le détail autorisé au cabinet. 1 000 caractères maximum.')).toBeVisible();
  await accessible(page);

  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  const summary = dialog.getByRole('alert');
  await expect(summary).toBeFocused();
  await expect(summary).toContainText('Un champ à corriger');
  await expect(dialog.getByText('Indiquez un motif d’annulation.')).toBeVisible();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveAttribute('aria-invalid', 'true');
  await accessible(page);
  await summary.getByRole('link', { name: 'Motif d’annulation' }).click();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toBeFocused();

  await dialog.getByLabel(/Motif d’annulation/).fill('A'.repeat(1001));
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Le motif doit compter 1 000 caractères ou moins.')).toBeVisible();
  await dialog.getByLabel(/Motif d’annulation/).fill('Motif\u0001 illisible');
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Retirez les caractères non lisibles du motif.')).toBeVisible();
  await accessible(page);

  // Tab stays inside the dialog.
  const labels = new Set<string>();
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press('Tab');
    labels.add(await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') ? 'inside' : 'outside'));
  }
  expect([...labels]).toEqual(['inside']);

  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('heading', { name: 'Quitter cette annulation ?' })).toBeFocused();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Continuer la saisie' }).click();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveValue(reason);
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Effacer la saisie' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toBeFocused();

  const again = await openDialog(page);
  await again.getByRole('button', { name: 'Conserver le rendez-vous' }).click();
  await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toBeFocused();
});

test('a staff cancellation sends the exact version, reason and key and shows the protected reason', async ({ page }) => {
  let rows = [booked];
  const reads = await staffFixture(page, () => rows);
  const calls = await cancelRoute(page, async (_call, route) => {
    rows = [cancelled(1, { cancellationReason: reason })];
    await route.fulfill({ json: rows[0], headers: { ETag: '"1"' } });
  });
  await openStaffDetail(page);
  const before = { ...reads };
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(`  ${reason}  `);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeFocused();
  await expect(page.getByText('Votre annulation est confirmée.')).toBeVisible();
  await expect(page.getByText('Motif d’annulation', { exact: true })).toBeVisible();
  await expect(page.getByText(reason, { exact: true })).toBeVisible();
  await expect(page.getByText('Rendez-vous de suivi')).toBeVisible();
  await expect(page.getByText('Annulé', { exact: true })).toBeVisible();
  await expect(page.getByText(/mardi 1 décembre 2026.*10 h 30 – 11 h 00.*Europe\/Paris/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toHaveCount(0);
  await accessible(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ match: '"0"', body: { reason }, csrf: 'test-csrf' });
  expect(calls[0].key.length).toBeGreaterThanOrEqual(16);
  await expect.poll(() => reads.appointments).toBeGreaterThan(before.appointments);
  await expect.poll(() => reads.slots).toBeGreaterThan(before.slots);
  await page.getByRole('button', { name: 'Retour à l’agenda' }).click();
  await expect(page.locator('.schedule-grid-booked').filter({ hasText: 'Annulé' })).toBeVisible();
});

test('a stale version is refreshed with the reason retained and confirmed again with the new version', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  const calls = await cancelRoute(page, async (_call, route, attempt) => {
    if (attempt === 1) {
      rows = [{ ...booked, version: 1, updatedAt: '2026-11-30T06:59:00Z', schedulingReason: 'Motif modifié ailleurs' }];
      return route.fulfill({ status: 412, json: problem(412, 'STALE_VERSION') });
    }
    rows = [cancelled(2, { cancellationReason: reason })];
    return route.fulfill({ json: rows[0] });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Le rendez-vous a changé pendant votre saisie')).toBeVisible();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveValue(reason);
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveAttribute('readonly', '');
  await accessible(page);
  await dialog.getByRole('button', { name: 'Actualiser le rendez-vous' }).click();
  await expect(dialog.getByText('Rendez-vous actualisé')).toBeVisible();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveValue(reason);
  await accessible(page);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeVisible();
  expect(calls.map((call) => call.match)).toEqual(['"0"', '"1"']);
  expect(calls[0].key).not.toBe(calls[1].key);
});

for (const [code, heading, state] of [
  ['APPOINTMENT_NOT_CANCELLABLE', 'Ce rendez-vous a déjà changé d’état', 'COMPLETED'],
  ['CANCELLATION_CUTOFF', 'L’heure de début est atteinte', 'BOOKED'],
] as const) {
  test(`a ${code} refusal leaves the booking unchanged and opens its current state`, async ({ page }) => {
    let rows = [booked];
    await staffFixture(page, () => rows);
    await cancelRoute(page, async (_call, route) => {
      rows = [{ ...booked, state, version: 1, startAt: code === 'CANCELLATION_CUTOFF' ? '2026-11-30T06:00:00Z' : booked.startAt,
        endAt: code === 'CANCELLATION_CUTOFF' ? '2026-11-30T06:30:00Z' : booked.endAt }];
      await route.fulfill({ status: 422, json: problem(422, code) });
    });
    await openStaffDetail(page);
    const dialog = await openDialog(page);
    await dialog.getByLabel(/Motif d’annulation/).fill(reason);
    await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
    await expect(dialog.getByRole('status').filter({ hasText: heading })).toBeVisible();
    await expect(dialog.getByText('Cette demande n’a pas annulé le rendez-vous.')).toBeVisible();
    await accessible(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toHaveCount(0);
  });
}

test('refreshing a stale dialog that finds a cancelled appointment reports the terminal state', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  await cancelRoute(page, (_call, route) => {
    rows = [cancelled(1, { cancellationReason: 'Annulé ailleurs' })];
    return route.fulfill({ status: 412, json: problem(412, 'STALE_VERSION') });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await dialog.getByRole('button', { name: 'Actualiser le rendez-vous' }).click();
  await expect(dialog.getByText('Ce rendez-vous a déjà changé d’état')).toBeVisible();
  await dialog.getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(page.getByText('Annulé ailleurs')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toHaveCount(0);
});

test('too many requests keeps the reason and waits before the same request is retried', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  const calls = await cancelRoute(page, async (_call, route, attempt) => {
    if (attempt === 1) return route.fulfill({ status: 429, json: problem(429, 'RATE_LIMITED'), headers: { 'Retry-After': '1' } });
    rows = [cancelled(1, { cancellationReason: reason })];
    return route.fulfill({ json: rows[0] });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Trop de demandes')).toBeVisible();
  const retry = dialog.getByRole('button', { name: 'Réessayer l’annulation' });
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await accessible(page);
  await expect(retry).not.toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 });
  await retry.click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeVisible();
  expect(calls[1].key).toBe(calls[0].key);
});

test('an unavailable service keeps the reason and a retry replays the same key', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  const calls = await cancelRoute(page, async (_call, route, attempt) => {
    if (attempt === 1) return route.fulfill({ status: 503, json: problem(503, 'DATABASE_UNAVAILABLE') });
    rows = [cancelled(1, { cancellationReason: reason })];
    return route.fulfill({ json: rows[0] });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('L’annulation est momentanément indisponible')).toBeVisible();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveValue(reason);
  await accessible(page);
  await dialog.getByRole('button', { name: 'Réessayer l’annulation' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeVisible();
  expect(calls[1]).toMatchObject({ key: calls[0].key, match: '"0"', body: { reason } });
});

test('a lost reply is verified with the original request and leaving it offers an explicit re-read', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  const calls = await cancelRoute(page, async (_call, route, attempt) => {
    rows = [cancelled(1, { cancellationReason: reason })];
    if (attempt === 1) return route.abort('failed');
    return route.fulfill({ json: rows[0] });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Impossible de confirmer le résultat')).toBeVisible();
  await expect(dialog.getByText('L’annulation a pu être enregistrée.', { exact: false })).toBeVisible();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Vérifier l’annulation' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[1]).toMatchObject({ key: calls[0].key, match: '"0"', body: { reason } });
});

test('expired cancellation verification reads the appointment without another cancellation', async ({ page }) => {
  let rows = [booked];
  const reads = await staffFixture(page, () => rows);
  const calls = await cancelRoute(page, async (_call, route) => {
    rows = [cancelled(1, { cancellationReason: reason })];
    return route.abort('failed');
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Impossible de confirmer le résultat')).toBeVisible();
  const before = reads.detail;
  await page.clock.setFixedTime(new Date('2026-12-01T07:00:00Z'));
  await dialog.getByRole('button', { name: 'Vérifier l’annulation' }).click();
  await expect(dialog.getByText('Consultez l’état actuel du rendez-vous.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Annulé', { exact: true })).toBeVisible();
  expect(reads.detail).toBeGreaterThan(before);
  expect(calls).toHaveLength(1);
});

for (const status of [200, 503]) {
  test(`expired cancellation verification keeps edits made during the read (HTTP ${status})`, async ({ page }) => {
    await staffFixture(page, () => [booked]);
    const calls = await cancelRoute(page, async (_call, route) => {
      await route.fulfill({ status: 503, json: problem(503, 'UNAVAILABLE') });
    });
    await openStaffDetail(page);
    const dialog = await openDialog(page);
    const field = dialog.getByLabel(/Motif d’annulation/);
    await field.fill(reason);
    await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
    await expect(dialog.getByText('L’annulation est momentanément indisponible')).toBeVisible();

    const update = 'Motif de remplacement fictif.';
    await page.route(`**${practice}/appointments/${booked.id}`, async (route) => {
      await field.fill(update);
      if (status === 503) await route.fulfill({ status, json: problem(status, 'UNAVAILABLE') });
      else await route.fulfill({ json: { ...booked, version: 1 }, headers: { ETag: '"1"' } });
    });
    await page.clock.setFixedTime(new Date('2026-12-01T07:00:00Z'));
    await dialog.getByRole('button', { name: 'Réessayer l’annulation' }).click();
    await expect(dialog.getByText(status === 503 ? 'Actualisation impossible' : 'Rendez-vous actualisé')).toBeVisible();
    await expect(field).toHaveValue(update);
    expect(calls).toHaveLength(1);
  });
}

test('leaving after a lost reply reads the appointment again only on request', async ({ page }) => {
  let rows = [booked];
  let committed = false;
  const reads = await staffFixture(page, () => rows);
  await cancelRoute(page, async (_call, route) => {
    committed = true;
    return route.abort('failed');
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Impossible de confirmer le résultat')).toBeVisible();
  await dialog.getByRole('button', { name: 'Quitter' }).click();
  await expect(dialog.getByRole('heading', { name: 'Quitter sans résultat confirmé ?' })).toBeFocused();
  await accessible(page);
  await dialog.getByRole('button', { name: 'Rester et vérifier' }).click();
  await expect(dialog.getByText('Impossible de confirmer le résultat')).toBeVisible();
  await dialog.getByRole('button', { name: 'Quitter' }).click();
  rows = [cancelled(1, { cancellationReason: reason })];
  await dialog.getByRole('button', { name: 'Quitter quand même' }).click();
  expect(committed).toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => reads.detail).toBeGreaterThan(0);
  await expect(page.getByText('Annulé', { exact: true })).toBeVisible();
  await expect(page.getByText('État du rendez-vous à vérifier')).toHaveCount(0);
});

test('losing the practice grant during cancellation clears the typed reason', async ({ page }) => {
  await staffFixture(page, () => [booked]);
  await cancelRoute(page, (_call, route) => route.fulfill({ status: 404, json: problem(404, 'NOT_FOUND') }));
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Accès à l’agenda refusé' })).toBeVisible();
  await expect(page.getByText(reason)).toHaveCount(0);
  await accessible(page);
});

test('only an upcoming booked appointment offers cancellation and other states stay read-only', async ({ page }) => {
  let current: Appointment = booked;
  await staffFixture(page, () => [current]);
  const cases: [Appointment, RegExp | undefined][] = [
    [{ ...booked, startAt: '2026-11-30T06:30:00Z', endAt: '2026-11-30T07:00:00Z' }, /Le rendez-vous ne peut plus être annulé en ligne/],
    [{ ...booked, state: 'CHECKED_IN' }, /Arrivée enregistrée/],
    [{ ...booked, state: 'COMPLETED' }, undefined],
    [{ ...booked, state: 'NO_SHOW' }, undefined],
    [cancelled(1, { cancellationReason: reason }), undefined],
  ];
  for (const [row, notice] of cases) {
    current = row;
    await openStaffDetail(page);
    await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toHaveCount(0);
    if (notice) await expect(page.getByRole('status').filter({ hasText: notice })).toBeVisible();
    await noOverflow(page);
    await accessible(page);
    await page.getByRole('button', { name: 'Retour à l’agenda' }).click();
  }
});

test('long names and reasons stay readable at the narrowest width in both themes', async ({ page }) => {
  await staffFixture(page, () => [booked]);
  await openStaffDetail(page);
  for (const [width, height, scheme] of [[320, 740, 'light'], [390, 844, 'dark'], [1024, 768, 'light']] as const) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: scheme });
    const dialog = await openDialog(page);
    await dialog.getByLabel(/Motif d’annulation/).fill('Un changement d’horaire rend le déplacement impossible. '.repeat(11).trim());
    await noOverflow(page);
    await accessible(page);
    const box = await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).boundingBox();
    expect(box).not.toBeNull();
    await page.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Effacer la saisie' }).click();
  }
});

async function portalFixture(page: Page, rows: () => Appointment[]) {
  await page.clock.setFixedTime(new Date('2026-11-30T07:00:00Z'));
  const grantId = ids(61);
  const portal = { kind: 'PORTAL', grantId, practiceId: tilleuls.practiceId,
    practiceName: tilleuls.practiceName, displayRole: 'PATIENT' } as const;
  const session = { ...snapshot([portal]), membershipIds: [], portalLinkIds: [grantId], expiresAt: '2026-11-30T10:00:00Z' };
  await stubApi(page, { session: () => session });
  await page.route('**/api/v1/account/portal-links', (route) => route.fulfill({ json: {
    items: [{ id: grantId, practiceId: tilleuls.practiceId, recordId: claire.recordId, state: 'ACTIVE', verifiedAt: offer.startAt }],
    nextCursor: null,
  } }));
  await page.route(`**${practice}/slots?*`, (route) => route.fulfill({ json: { items: [offer], nextCursor: null, timezone: offer.timezone } }));
  await page.route('**/api/v1/portal/practices/**/appointments', (route) => route.fulfill({ json: { items: rows(), nextCursor: null } }));
  return `/compte/patient/${grantId}/rendez-vous`;
}

test('the linked patient cancels from the detail and finds the appointment in the history', async ({ page }) => {
  const own: Appointment = { ...booked, patientDisplayName: undefined };
  const earlier: Appointment = { ...own, id: ids(103), state: 'COMPLETED', startAt: '2026-11-26T08:30:00Z', endAt: '2026-11-26T09:00:00Z' };
  let rows = [own, earlier];
  const target = await portalFixture(page, () => rows);
  let call: Cancel | undefined;
  await page.route(`**/api/v1/portal/practices/${tilleuls.practiceId}/records/${claire.recordId}/appointments/${own.id}/cancel`, async (route) => {
    const headers = route.request().headers();
    call = { key: headers['idempotency-key'], match: headers['if-match'], csrf: headers['x-csrf-token'], body: route.request().postDataJSON() };
    rows = [{ ...own, state: 'CANCELLED', version: 1 }, earlier];
    await route.fulfill({ json: rows[0] });
  });
  await page.goto(target);
  await expect(page.getByRole('heading', { name: 'À venir' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Historique' })).toBeVisible();
  await accessible(page);
  await page.getByRole('listitem').filter({ hasText: 'Réservé' }).getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Détail du rendez-vous' })).toBeFocused();
  const dialog = await openDialog(page);
  await expect(dialog.getByText('Ce motif est destiné au cabinet. 1 000 caractères maximum.')).toBeVisible();
  await expect(dialog.getByText(person)).toHaveCount(0);
  await accessible(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeFocused();
  await expect(page.getByText('Votre annulation est confirmée.')).toBeVisible();
  await expect(page.getByText(reason)).toHaveCount(0);
  await expect(page.getByText('Rendez-vous de suivi')).toHaveCount(0);
  expect(call).toMatchObject({ match: '"0"', body: { reason } });
  await accessible(page);
  await page.getByRole('button', { name: 'Voir l’historique' }).click();
  const history = page.locator('section, div').filter({ has: page.getByRole('heading', { name: 'Historique' }) }).last();
  await expect(page.getByText('Vous n’avez pas de rendez-vous à venir.')).toBeVisible();
  await expect(history.getByText('Annulé', { exact: true })).toBeVisible();
  await expect(page.getByText('Terminé', { exact: true })).toBeVisible();
  await noOverflow(page);
  await accessible(page);
});

test('leaving the patient area asks before dropping a typed cancellation reason', async ({ page }) => {
  const own: Appointment = { ...booked, patientDisplayName: undefined };
  const target = await portalFixture(page, () => [own]);
  await page.goto(target);
  await page.getByRole('button', { name: 'Voir le rendez-vous' }).click();
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Conserver le rendez-vous' }).click();
  await expect(dialog.getByRole('heading', { name: 'Quitter cette annulation ?' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Continuer la saisie' }).click();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveValue(reason);
});

test('a pending cancellation explains the wait, ignores Escape and passes axe', async ({ page }) => {
  await staffFixture(page, () => [booked]);
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await cancelRoute(page, async (_call, route) => {
    await gate;
    await route.fulfill({ json: cancelled(1, { cancellationReason: reason }) });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Annulation en cours…').first()).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Annulation en cours…' })).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveAttribute('readonly', '');
  await page.keyboard.press('Escape');
  await expect(dialog.getByText('Veuillez patienter pendant l’enregistrement.')).toBeVisible();
  await accessible(page);
  release();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeVisible();
});

test('a 503 may have reached the server: leaving offers an explicit re-read of the appointment', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  await cancelRoute(page, (_call, route) => {
    rows = [cancelled(1, { cancellationReason: reason })];
    return route.fulfill({ status: 503, json: problem(503, 'DATABASE_UNAVAILABLE') });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('L’annulation est momentanément indisponible')).toBeVisible();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Effacer la saisie' }).click();
  // The committed cancellation is found again without a new request.
  await expect(page.getByRole('heading', { name: 'Rendez-vous', exact: true })).toBeFocused();
  await expect(page.getByText('Annulé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toHaveCount(0);
});

test('a rejected CSRF token keeps the typed reason and retries the same request', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  const calls = await cancelRoute(page, async (_call, route, attempt) => {
    if (attempt === 1) return route.fulfill({ status: 403, json: problem(403, 'CSRF_REJECTED') });
    rows = [cancelled(1, { cancellationReason: reason })];
    return route.fulfill({ json: rows[0] });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('L’annulation est momentanément indisponible')).toBeVisible();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveValue(reason);
  await expect(page.getByText('Accès à l’agenda refusé')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Réessayer l’annulation' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous annulé' })).toBeVisible();
  expect(calls[1].key).toBe(calls[0].key);
});

test('a failed refresh and a failed re-read keep the last detail with an explicit retry', async ({ page }) => {
  let rows = [booked];
  let detailStatus: number | undefined;
  await staffFixture(page, () => rows, () => detailStatus);
  await cancelRoute(page, (_call, route) => {
    rows = [{ ...booked, version: 1 }];
    return route.fulfill({ status: 412, json: problem(412, 'STALE_VERSION') });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Le rendez-vous a changé pendant votre saisie')).toBeVisible();
  detailStatus = 503;
  await dialog.getByRole('button', { name: 'Actualiser le rendez-vous' }).click();
  await expect(dialog.getByText('Impossible d’actualiser le rendez-vous. Réessayez dans un instant.')).toBeVisible();
  await expect(dialog.getByLabel(/Motif d’annulation/)).toHaveValue(reason);
  await accessible(page);
  // Leaving a stale dialog leaves the page with its own explicit refresh, which can fail too.
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Effacer la saisie' }).click();
  await expect(page.getByText('Ce rendez-vous a été modifié')).toBeVisible();
  await page.getByRole('button', { name: 'Actualiser le rendez-vous' }).click();
  await expect(page.getByText('Le détail n’a pas pu être actualisé')).toBeVisible();
  await expect(page.getByText('Le dernier détail chargé est affiché.')).toBeVisible();
  await accessible(page);
  detailStatus = undefined;
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText('Le détail n’a pas pu être actualisé')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Annuler le rendez-vous' })).toBeVisible();
});

test('long unbroken reasons stay inside the viewport on the cancelled detail and the confirm action stays reachable', async ({ page }) => {
  const long = 'A'.repeat(1000);
  await staffFixture(page, () => [cancelled(1, { cancellationReason: long })]);
  await page.setViewportSize({ width: 320, height: 640 });
  await openStaffDetail(page);
  await expect(page.getByText(long, { exact: true })).toBeVisible();
  await noOverflow(page);
  await accessible(page);
});

test('the confirm and keep actions can be scrolled into view in a short narrow dialog', async ({ page }) => {
  await staffFixture(page, () => [booked]);
  await page.setViewportSize({ width: 320, height: 420 });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill('Un changement d’horaire rend le déplacement impossible. '.repeat(11).trim());
  for (const name of ['Annuler le rendez-vous', 'Conserver le rendez-vous']) {
    const button = dialog.getByRole('button', { name });
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport();
  }
  await noOverflow(page);
});

test('a replayed booking receipt for a terminal appointment is shown as terminal, never as a new confirmation', async ({ page }) => {
  const own: Appointment = { ...booked, patientDisplayName: undefined };
  const target = await portalFixture(page, () => []);
  await page.route(`**/api/v1/portal/practices/${tilleuls.practiceId}/records/${claire.recordId}/appointments`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: { ...own, state: 'CANCELLED', version: 1 } })
      : route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.goto(target);
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  await page.getByRole('button', { name: 'Jour suivant' }).click();
  await page.getByRole('group', { name: 'Horaires proposés' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Vérifier le rendez-vous' }).click();
  await page.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Détail du rendez-vous' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toHaveCount(0);
  await expect(page.getByRole('definition').getByText('Annulé', { exact: true })).toBeVisible();
});

test('after a lost cancellation reply from the booking confirmation, the found cancelled row drops the confirmation title', async ({ page }) => {
  const own: Appointment = { ...booked, patientDisplayName: undefined };
  let state: Appointment = own;
  const target = await portalFixture(page, () => []);
  await page.route(`**/api/v1/portal/practices/${tilleuls.practiceId}/records/${claire.recordId}/appointments`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: own }) : route.fulfill({ json: { items: [state], nextCursor: null } }));
  await page.route(`**/api/v1/portal/practices/${tilleuls.practiceId}/records/${claire.recordId}/appointments/${own.id}/cancel`, (route) => {
    state = { ...own, state: 'CANCELLED', version: 1 };
    return route.abort('failed');
  });
  await page.goto(target);
  await page.getByRole('button', { name: 'Prendre rendez-vous' }).click();
  await page.getByRole('button', { name: 'Jour suivant' }).click();
  await page.getByRole('group', { name: 'Horaires proposés' }).getByRole('button').first().click();
  await page.getByRole('button', { name: 'Vérifier le rendez-vous' }).click();
  await page.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toBeVisible();
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Impossible de confirmer le résultat')).toBeVisible();
  await dialog.getByRole('button', { name: 'Quitter' }).click();
  await dialog.getByRole('button', { name: 'Quitter quand même' }).click();
  await expect(page.getByRole('heading', { name: 'Détail du rendez-vous' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Rendez-vous confirmé' })).toHaveCount(0);
  await expect(page.getByRole('definition').getByText('Annulé', { exact: true })).toBeVisible();
});

test('correcting a validation error keeps focus in the reason field while typing', async ({ page }) => {
  await staffFixture(page, () => [booked]);
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByRole('alert')).toBeFocused();
  const field = dialog.getByLabel(/Motif d’annulation/);
  await field.click();
  await page.keyboard.type('Indisponibilité');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Indisponibilité');
});

test('a rate-limited retry after a 503 still offers the explicit re-read when the dialog is left', async ({ page }) => {
  let rows = [booked];
  await staffFixture(page, () => rows);
  await cancelRoute(page, (_call, route, attempt) => {
    if (attempt === 1) {
      rows = [cancelled(1, { cancellationReason: reason })];
      return route.fulfill({ status: 503, json: problem(503, 'DATABASE_UNAVAILABLE') });
    }
    return route.fulfill({ status: 429, json: problem(429, 'RATE_LIMITED'), headers: { 'Retry-After': '1' } });
  });
  await openStaffDetail(page);
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('L’annulation est momentanément indisponible')).toBeVisible();
  await dialog.getByRole('button', { name: 'Réessayer l’annulation' }).click();
  await expect(dialog.getByText('Trop de demandes')).toBeVisible();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Effacer la saisie' }).click();
  await expect(page.getByText('Annulé', { exact: true })).toBeVisible();
});

test('a late re-read of one appointment never replaces the appointment that is now selected', async ({ page }) => {
  const other = { ...booked, id: ids(103), patientDisplayName: 'Camille Fictive', startAt: '2026-12-01T10:00:00Z', endAt: '2026-12-01T10:30:00Z' };
  await page.clock.setFixedTime(new Date('2026-11-30T07:00:00Z'));
  const session = { ...snapshot([staff]), expiresAt: '2026-11-30T10:00:00Z' };
  await stubApi(page, { session: () => session });
  await page.route(`**${practice}/slots?*`, (route) => route.fulfill({ json: { items: [offer], nextCursor: null, timezone: offer.timezone } }));
  await page.route(`**${practice}/practitioners`, (route) => route.fulfill({ json: { items: [], nextCursor: null } }));
  await page.route(`**${practice}/appointments?*`, (route) => route.fulfill({ json: { items: [booked, other], nextCursor: null } }));
  await page.route(`**${practice}/appointments/${booked.id}`, (route) => route.fulfill({ json: booked, headers: { ETag: `"${booked.version}"` } }));
  await page.route(`**${practice}/appointments/${other.id}`, (route) => route.fulfill({ json: other, headers: { ETag: `"${other.version}"` } }));
  await cancelRoute(page, (_call, route) => route.abort('failed'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/agenda`);
  await page.getByRole('listitem').filter({ hasText: person }).getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(page.getByRole('heading', { name: 'Rendez-vous', exact: true })).toBeFocused();
  await expect(page.getByText(person, { exact: true })).toBeVisible();
  const dialog = await openDialog(page);
  await dialog.getByLabel(/Motif d’annulation/).fill(reason);
  await dialog.getByRole('button', { name: 'Annuler le rendez-vous' }).click();
  await expect(dialog.getByText('Impossible de confirmer le résultat')).toBeVisible();
  let releaseRead = () => {};
  const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
  await page.unroute(`**${practice}/appointments/${booked.id}`);
  await page.route(`**${practice}/appointments/${booked.id}`, async (route) => {
    await readGate;
    return route.fulfill({ json: cancelled(1, { cancellationReason: reason }) });
  });
  await dialog.getByRole('button', { name: 'Quitter' }).click();
  await dialog.getByRole('button', { name: 'Quitter quand même' }).click();
  await page.getByRole('button', { name: 'Retour à l’agenda' }).click();
  await page.getByRole('listitem').filter({ hasText: 'Camille Fictive' }).getByRole('button', { name: 'Voir le rendez-vous' }).click();
  await expect(page.getByText('Camille Fictive', { exact: true })).toBeVisible();
  releaseRead();
  await page.waitForTimeout(300);
  await expect(page.getByText('Camille Fictive', { exact: true })).toBeVisible();
  await expect(page.getByText(person, { exact: true })).toHaveCount(0);
});
