import type { CabinetPreparation, PatientPreparation, PreparationSubmission } from '../src/api/generated/types.gen';
import { expect, test } from './support/browser-coverage';
import { accessible, base, claire, ids, noOverflow, problem, snapshot, stubApi, tilleuls, usesBackground, when } from './support/patients';

const grantId = ids(61);
const visit = {
  practiceId: tilleuls.practiceId, recordId: claire.recordId, appointmentId: ids(402), startAt: when,
  timezone: 'Europe/Paris', practitionerDisplayName: 'Dr Nora Lefebvre', window: 'OPEN',
} as const;
const ownPath = `/api/v1/portal/practices/${visit.practiceId}/records/${visit.recordId}/appointments/${visit.appointmentId}/preparation`;
const staffPath = `/api/v1/practices/${visit.practiceId}/appointments/${visit.appointmentId}/preparation`;
const patient = { ...tilleuls, kind: 'PORTAL', grantId, displayRole: 'PATIENT' } as const;
const submitted: PreparationSubmission = {
  id: ids(501), version: 1, authorId: ids(601), authorDisplayName: 'Claire Martin', submittedAt: when, originalStartAt: when,
  hasInformation: true, sourceType: 'PATIENT_REPORTED', answers: { concerns: 'Déclaration fictive avant la visite', allergy: 'DECLINED' },
};

test('an unconfirmed send keeps the text in the current account and reads the server before another write', async ({ page }) => {
  const session = { ...snapshot([patient]), membershipIds: [], portalLinkIds: [grantId] };
  await stubApi(page, { session: () => session });
  await page.route('**/api/v1/account/portal-links', (route) => route.fulfill({ json: {
    items: [{ id: grantId, practiceId: visit.practiceId, recordId: visit.recordId, state: 'ACTIVE', verifiedAt: when }], nextCursor: null,
  } }));
  let value: PatientPreparation = { visit, version: 0, submissions: [] };
  let sends = 0;
  await page.route(`**${ownPath}`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: value, headers: { ETag: `"${value.version}"` } });
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['if-match']).toBe('"0"');
    expect(route.request().postDataJSON()).toEqual({ answers: submitted.answers, sharingConfirmed: true });
    value = { visit, version: 1, submissions: [submitted] };
    sends += 1;
    return route.abort('failed');
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/compte/patient/${grantId}/preparation/${visit.appointmentId}`);
  await page.getByLabel('Ce que vous souhaitez aborder (facultatif)').fill(submitted.answers.concerns!);
  expect(await usesBackground(page, '.etaye-papp', '--papier')).toBe(true);
  await page.getByRole('radio', { name: 'Je préfère ne pas répondre' }).first().check();
  await page.getByRole('checkbox', { name: /J’accepte de partager/ }).check();
  await page.getByRole('button', { name: 'Envoyer au cabinet' }).click();
  await expect(page.getByText(/Le résultat de l’opération n’est pas confirmé/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Envoyer au cabinet' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Vérifier la version enregistrée' }).click();
  await expect(page.getByRole('heading', { name: 'Comparer les réponses' })).toBeFocused();
  await page.getByRole('button', { name: 'Reprendre la version enregistrée' }).click();
  await expect(page.getByRole('heading', { name: 'Déclarations envoyées' })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /J’accepte de partager/ })).not.toBeChecked();
  expect(sends).toBe(1);
  await accessible(page);
  await noOverflow(page);
});

test('a stale acknowledgement reconciles the exact version and hides content when the record read is refused', async ({ page }) => {
  let denied = false;
  await stubApi(page, { record: () => denied ? { status: 404, json: problem(404, 'NOT_FOUND') } : undefined });
  let current: CabinetPreparation = { visit, version: 1, canAcknowledge: true, submissions: [submitted] };
  let writes = 0;
  await page.route(`**${staffPath}`, (route) => route.fulfill({ json: current, headers: { ETag: `"${current.version}"` } }));
  await page.route(`**${staffPath}/acknowledge`, (route) => {
    writes += 1;
    expect(route.request().headers()['if-match']).toBe('"1"');
    current = { ...current, canAcknowledge: false, version: 2, submissions: [{ ...submitted, acknowledgement: {
      submissionId: submitted.id, submissionVersion: 1, actorId: ids(100), actorDisplayName: 'Nora Lefebvre', acknowledgedAt: when,
    } }] };
    return route.fulfill({ status: 412, json: problem(412, 'STALE_VERSION') });
  });
  const path = `${base}/preparation/${visit.appointmentId}`;
  await page.goto(path);
  await expect(page.getByLabel('Patient affiché')).toContainText('MARTIN Claire');
  await page.getByRole('button', { name: 'Marquer comme lue' }).click();
  await expect(page.getByRole('button', { name: 'Marquer comme lue' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Vérifier la déclaration' }).click();
  await expect(page.getByText(/Version 1 lue par Nora Lefebvre/)).toBeVisible();
  expect(writes).toBe(1);
  denied = true;
  await page.reload();
  await expect(page.getByText('Cette préparation est inaccessible.')).toBeVisible();
  await expect(page.getByText(submitted.answers.concerns!)).toHaveCount(0);
  await expect(page.getByLabel('Patient affiché')).toHaveCount(0);
});
