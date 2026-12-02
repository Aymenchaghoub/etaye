import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fixtureId, heading, practicePath, signIn } from '../demo-e2e/support';
import { expect, test, type Page } from '../tests/support/browser-coverage';
import { accessible, noOverflow } from '../tests/support/patients';

const practice = fixtureId('PRA-A');
const agenda = `${practicePath('MEM-MILA-A')}/agenda`;
const parisDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
});

const seededAppointments: string[] = [];

function runDemoSql(input: string) {
  const container = process.env.ETAYE_E2E_DB_CONTAINER;
  if (!container || !/^[A-Za-z0-9_.-]+$/.test(container) || process.env.ETAYE_E2E_DB_NAME !== 'etaye_demo') {
    throw new Error('Use the named disposable etaye_demo PostgreSQL container for attendance evidence.');
  }
  return execFileSync('docker', [
    'exec', '-i', '--user', 'postgres', container, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'etaye_owner', '-d', 'etaye_demo',
  ], {
    encoding: 'utf8',
    timeout: 10_000,
    input: `
BEGIN;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_namespace
        WHERE nspname = 'etaye_demo_bootstrap' AND nspowner = 'postgres'::regrole)
    THEN
        RAISE EXCEPTION 'A marked local synthetic database is required';
    END IF;
    PERFORM set_config('etaye.practice_id', '${practice}', true);
END $$;
${input}
COMMIT;
`,
  }).trim();
}

function removeSeededAppointment(id: string) {
  // Remove only the test-owned appointment and its FK-bound receipts; preserve audit_event and outbox_event rows.
  runDemoSql(`
DELETE FROM idempotency_receipt
WHERE practice_id = '${practice}' AND response_appointment = '${id}';
DELETE FROM appointment
WHERE practice_id = '${practice}' AND id = '${id}';
`);
}

test.afterEach(() => {
  for (const id of seededAppointments.splice(0)) {
    removeSeededAppointment(id);
  }
});

function seedPastAppointment(record: 'R-A-001' | 'R-A-003') {
  const id = randomUUID();
  const placement = runDemoSql(`
WITH available AS (
    SELECT p.id AS practitioner, t AS starts_at
    FROM practitioner p
    CROSS JOIN generate_series(date_trunc('minute', clock_timestamp()) - interval '3 hours',
        date_trunc('minute', clock_timestamp()) - interval '20 minutes', interval '5 minutes') t
    WHERE p.practice_id = '${practice}' AND p.membership_id = '${fixtureId('MEM-NORA-A')}'
      AND NOT EXISTS (
          SELECT FROM appointment a WHERE a.practice_id = p.practice_id
            AND (a.practitioner_id = p.id OR a.record_id = '${fixtureId(record)}')
            AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(t, t + interval '5 minutes', '[)')
      )
    ORDER BY t DESC LIMIT 1
)
INSERT INTO appointment (id, practice_id, record_id, practitioner_id, start_at, end_at, timezone)
SELECT '${id}', '${practice}', '${fixtureId(record)}', practitioner, starts_at, starts_at + interval '5 minutes', 'Europe/Paris'
FROM available
RETURNING to_char(start_at AT TIME ZONE timezone, 'YYYY-MM-DD')
    || '|' || to_char(start_at AT TIME ZONE timezone, 'HH24 "h" MI');
`);
  expect(placement).toMatch(/^\d{4}-\d{2}-\d{2}\|\d{2} h \d{2}$/);
  seededAppointments.push(id);
  const [day, localTime] = placement.split('|');
  return { id, day, localTime, path: `/api/v1/practices/${practice}/appointments/${id}` };
}

async function openVisit(page: Page, visit: ReturnType<typeof seedPastAppointment>, patient: string, practitioner = false) {
  await page.goto('/connexion');
  await signIn(page, practitioner ? 'nora.lefebvre@example.test' : 'mila.dubois@example.test');
  await page.goto(practitioner ? `${practicePath('MEM-NORA-A')}/agenda` : agenda);
  await expect(heading(page, 'Agenda du cabinet')).toBeVisible();
  if (visit.day !== parisDate.format(new Date())) {
    await page.getByRole('button', { name: 'Jour précédent', exact: true }).click();
  }
  const desktop = page.getByRole('row').filter({ hasText: visit.localTime }).getByRole('button', { name: new RegExp(patient) });
  const narrow = page.getByRole('listitem').filter({ hasText: patient }).filter({ hasText: visit.localTime })
    .getByRole('button', { name: 'Voir le rendez-vous' });
  const appointment = desktop.or(narrow).filter({ visible: true });
  await expect(appointment).toBeVisible({ timeout: 15_000 });
  // A click has no timeout of its own, so a click that never settles used up the whole 240 s of the test without a word (seen on the
  // package runner, where the row was visible and the page answered). Each attempt is bounded and its error carries Playwright's call
  // log, which says what the click waited for; the details panel is the proof that the click took effect.
  await expect(async () => {
    await appointment.click({ timeout: 10_000 });
    await expect(page.getByText(patient, { exact: true })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000, intervals: [1_000, 2_000, 4_000] });
}

function completeButton(page: Page) {
  return page.getByRole('button', { name: 'Confirmer la fin du rendez-vous', exact: true });
}

async function completeVisit(page: Page, commandPath: string) {
  await completeButton(page).click();
  await page.getByRole('checkbox', { name: 'Je confirme que le rendez-vous a eu lieu.' }).check();
  const [response] = await Promise.all([
    page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith(commandPath)),
    completeButton(page).click(),
  ]);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ state: 'COMPLETED', recordedAt: expect.any(String) });
}

test('authorized recovery confirms the original arrival after another session completed the visit', async ({ browser, baseURL, page }) => {
  const visit = seedPastAppointment('R-A-001');
  const secondSession = await browser.newContext({ baseURL, colorScheme: 'dark', viewport: { width: 390, height: 844 } });
  try {
    await openVisit(page, visit, 'Claire Martin');
    const requests: { key?: string; version?: string; body: string | null }[] = [];
    let committed: unknown;
    await page.route(`**${visit.path}/check-in`, async (route) => {
      const request = route.request();
      requests.push({ key: request.headers()['idempotency-key'], version: request.headers()['if-match'], body: request.postData() });
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      const outcome: unknown = await response.json();
      if (requests.length === 1) {
        committed = outcome;
        expect(committed).toMatchObject({ appointmentId: visit.id, state: 'CHECKED_IN', version: 1 });
        return route.abort('failed');
      }
      expect(outcome).toEqual(committed);
      return route.fulfill({ response });
    });
    await page.getByRole('button', { name: 'Enregistrer l’arrivée' }).click();
    const verify = page.getByRole('button', { name: 'Vérifier l’enregistrement' });
    await expect(verify).toBeVisible();
    await expect(page.getByText('Réservé', { exact: true })).toBeVisible();
    await accessible(page);

    const other = await secondSession.newPage();
    await openVisit(other, visit, 'Claire Martin', true);
    await expect(other.getByText('Arrivée enregistrée', { exact: true })).toBeVisible();
    await completeVisit(other, visit.path + '/complete');
    await expect(other.getByText('Terminé', { exact: true })).toBeVisible();
    await noOverflow(other);
    await accessible(other);

    await verify.click();
    await expect(page.getByText('Terminé', { exact: true })).toBeVisible();
    expect(requests).toHaveLength(2);
    expect(requests[0].key).toBeTruthy();
    expect(requests[0]).toMatchObject({ version: '"0"', body: null });
    expect(requests[1]).toEqual(requests[0]);
    const current = await page.request.get(visit.path);
    expect(current.status()).toBe(200);
    expect(await current.json()).toMatchObject({
      id: visit.id, state: 'COMPLETED', version: 2, checkedInAt: expect.any(String), attendanceCompletedAt: expect.any(String),
    });
  } finally {
    await secondSession.close();
  }
});

test('direct staff completion records the server completion time without inventing arrival', async ({ page }) => {
  const visit = seedPastAppointment('R-A-003');
  await openVisit(page, visit, 'Marie Collet');
  await completeVisit(page, visit.path + '/complete');
  await expect(page.getByText('Terminé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enregistrer l’arrivée' })).toHaveCount(0);
  const current = await page.request.get(visit.path);
  expect(current.status()).toBe(200);
  const detail: unknown = await current.json();
  expect(detail).toMatchObject({ id: visit.id, state: 'COMPLETED', version: 1, attendanceCompletedAt: expect.any(String) });
  expect(detail).not.toHaveProperty('checkedInAt');
  await accessible(page);
});
