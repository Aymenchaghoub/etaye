import { randomUUID } from 'node:crypto';
import type { APIRequestContext, APIResponse, Page } from '@playwright/test';
import type { DocumentVersion, Generation, Record as PatientRecord, Task } from '../src/api/generated/types.gen';
import { fixtureId, heading, practicePath, signIn } from '../demo-e2e/support';
import { expect, test } from '../tests/support/browser-coverage';

const practice = fixtureId('PRA-A');
const api = `/api/v1/practices/${practice}`;
const staffBase = practicePath('MEM-NORA-A');
const claire = fixtureId('R-A-001');
const louis = fixtureId('R-A-002');
const versionsPath = `${api}/document-versions`;

async function json<T>(response: Pick<APIResponse, 'json' | 'status' | 'url'>, status: number): Promise<T> {
  expect(response.status(), new URL(response.url()).pathname).toBe(status);
  return response.json() as Promise<T>;
}

async function clinicianSignIn(page: Page) {
  await page.goto('/connexion');
  await signIn(page, 'nora.lefebvre@example.test');
}

async function completedVersion(request: APIRequestContext, task: Task) {
  const taskUrl = `${api}/tasks/${task.id}`;
  let resultId: string | undefined;
  await expect.poll(async () => {
    const current = await json<Task>(await request.get(taskUrl), 200);
    expect(current.status, current.failureCode).not.toBe('FAILED');
    resultId = current.resultId;
    return current.status;
  }, { timeout: 20_000 }).toBe('SUCCEEDED');
  expect(resultId).toBeTruthy();
  return json<DocumentVersion>(await request.get(`${versionsPath}/${resultId}`), 200);
}

async function requestThroughDialog(page: Page) {
  await page.getByRole('button', { name: 'Générer un brouillon sourcé', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const requested = page.waitForResponse(response =>
    new URL(response.url()).pathname === `${api}/tasks` && response.request().method() === 'POST');
  await dialog.getByRole('button', { name: 'Générer un nouveau brouillon', exact: true }).click();
  const task = await json<Task>(await requested, 202);
  const version = await completedVersion(page.request, task);
  return { task, version };
}

test('the clinician follows a sourced calculation, reads it and acknowledges only that version (AT-020-A)', async ({ page }) => {
  await clinicianSignIn(page);
  await page.goto(`${staffBase}/patients/${claire}`);
  await page.getByRole('link', { name: 'Brief de préparation', exact: true }).click();
  await expect(heading(page, 'Brief de préparation')).toBeVisible();

  const first = await requestThroughDialog(page);
  expect(first.version).toMatchObject({ recordId: claire, purpose: 'CLINICIAN_BRIEF', businessStatus: 'DRAFT' });
  expect(first.version.statements?.some(statement => statement.citations.length > 0)).toBe(true);
  expect(first.version.citations.length).toBeGreaterThan(0);
  const citation = first.version.citations[0];
  expect((await page.request.get(`${api}/sources/${citation.sourceRevisionId}`)).status()).toBe(200);

  const briefUrl = `${staffBase}/patients/${claire}/brief`;
  await page.goto(`${briefUrl}/${first.version.id}`);
  const acknowledged = page.waitForResponse(response =>
    new URL(response.url()).pathname === `${versionsPath}/${first.version.id}/acknowledge`
      && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Marquer comme lu', exact: true }).click();
  const marked = await json<DocumentVersion>(await acknowledged, 200);
  expect(marked.acknowledgements).toHaveLength(1);
  expect(marked).toMatchObject({ id: first.version.id, businessStatus: 'DRAFT' });
  await expect(page.getByText(/Lu par Nora Lefebvre/)).toBeVisible();

  const second = await requestThroughDialog(page);
  expect(second.task.id).not.toBe(first.task.id);
  expect(second.version.id).not.toBe(first.version.id);
  expect(second.version.versionNumber).toBe(first.version.versionNumber + 1);
  expect(second.version.acknowledgements ?? []).toHaveLength(0);
  const original = await json<DocumentVersion>(await page.request.get(`${versionsPath}/${first.version.id}`), 200);
  expect(original.humanContent).toBe(first.version.humanContent);
  expect(original.generatedBaseline).toBe(first.version.generatedBaseline);
  expect(original.acknowledgements).toEqual(marked.acknowledgements);

  await page.goto(`${staffBase}/taches/${second.task.id}`);
  await expect(heading(page, 'Détail de la tâche')).toBeVisible();
  await page.getByRole('link', { name: 'Ouvrir le résultat', exact: true }).click();
  await expect(page).toHaveURL(`${briefUrl}/${second.version.id}`);
});

test('generation replay reuses one task and foreign tasks and versions are hidden (AT-020-B)', async ({ page }) => {
  await clinicianSignIn(page);
  const record = await json<PatientRecord>(await page.request.get(`${api}/records/${louis}`), 200);
  const { token } = await json<{ token: string }>(await page.request.get('/api/v1/csrf'), 200);
  const data = { recordId: louis, purpose: 'CLINICIAN_BRIEF', recordRevision: record.recordRevision } satisfies Generation;
  const headers = { 'X-CSRF-TOKEN': token, 'Idempotency-Key': randomUUID() };
  const first = await json<Task>(await page.request.post(`${api}/tasks`, { headers, data }), 202);
  const repeated = await json<Task>(await page.request.post(`${api}/tasks`, { headers, data }), 202);
  expect(repeated.id).toBe(first.id);
  const version = await completedVersion(page.request, first);
  expect(version.recordId).toBe(louis);
  expect(version.previousVisitAt).toBeUndefined();
  expect(version.statements?.some(statement => statement.kind === 'MISSING_INFORMATION')).toBe(true);

  const foreign = `/api/v1/practices/${fixtureId('PRA-B')}`;
  expect((await page.request.get(`${foreign}/tasks/${first.id}`)).status()).toBe(404);
  expect((await page.request.get(`${foreign}/document-versions/${version.id}`)).status()).toBe(404);
  const refused = await page.request.post(`${api}/tasks`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: { ...data, recordId: fixtureId('R-B-001') },
  });
  expect(refused.status()).toBe(404);

  const subset = await page.request.post(`${api}/tasks`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: { ...data, sourceRevisionIds: [] },
  });
  expect((await json<{ code: string }>(subset, 400)).code).toBe('BRIEF_SOURCE_SELECTION_FORBIDDEN');
  const staleWatermark = await page.request.post(`${api}/tasks`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID() }, data: { ...data, recordRevision: 0 },
  });
  expect((await json<{ code: string }>(staleWatermark, 409)).code).toBe('STALE_RECORD_REVISION');
  const reviewRefusal = await page.request.post(`${versionsPath}/${version.id}/submit-review`, {
    headers: { ...headers, 'Idempotency-Key': randomUUID(), 'If-Match': `"${version.version}"` },
  });
  expect((await json<{ code: string }>(reviewRefusal, 422)).code).toBe('BRIEF_NOT_REVIEWABLE');
});
