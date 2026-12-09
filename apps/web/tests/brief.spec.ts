import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { BriefStatement, Citation, DocumentVersion, Task } from '../src/api/generated/types.gen';
import { expect, test, type Page } from './support/browser-coverage';
import { accessible, base, canal, claire, ids, louis, noOverflow, problem, reply, type Reply, tilleuls, usesBackground, when } from './support/patients';
import { claireRows, sourceBody, stubRecord } from './support/record';

const api = `/api/v1/practices/${tilleuls.practiceId}`;
const recordPage = `${base}/patients/${claire.recordId}`;
const briefPage = `${recordPage}/brief`;
const taskPage = `${base}/taches`;
const taskId = ids(7200);
const cancelledId = ids(7201);
const resultId = ids(7301);
const otherVersionId = ids(7302);
const source = sourceBody(claireRows[4], claireRows, claire.recordId);
const firstCitation: Citation = {
  sourceRevisionId: source.id, locator: source.locator ?? 'allergies', excerpt: source.excerpt ?? '', statementId: ids(7501),
  supportReview: 'TO_REVIEW', sourceReference: source.reference, sourceLabel: 'Préparation de visite',
  sourceEventDate: source.eventDate, sourceRecordedAt: source.recordedAt,
};
const note = sourceBody(claireRows[0], claireRows, claire.recordId);
const earlierCitation: Citation = { ...firstCitation, sourceRevisionId: note.id, sourceReference: note.reference,
  sourceLabel: 'Note de consultation', sourceEventDate: note.eventDate, sourceRecordedAt: note.recordedAt };
const statement: BriefStatement = {
  id: firstCitation.statementId, section: 'OBSERVATIONS', kind: 'SOURCE_FACT',
  text: 'Déclaration de réaction à la pénicilline dans la jeunesse, recueillie le 02/11/2026.',
  citations: [firstCitation],
};
const example: DocumentVersion = {
  id: resultId, documentId: ids(7310), practiceId: tilleuls.practiceId, recordId: claire.recordId,
  version: 1, versionNumber: 1, createdAt: when, updatedAt: when, purpose: 'CLINICIAN_BRIEF', businessStatus: 'DRAFT',
  freshness: 'STALE', previousVisitAt: '2026-10-20T08:30:00Z', recordRevision: 1, canAcknowledge: true,
  humanContent: statement.text, sourceSnapshotHash: 'synthetic', citations: [firstCitation, earlierCitation],
  statements: [statement, { ...statement, id: ids(7502), section: 'GAPS', kind: 'MISSING_INFORMATION',
    text: 'Traitements actuels déclarés · Non renseigné.', basis: 'REPORTED_TREATMENT:NOT_RECORDED', citations: [] },
  { ...statement, id: ids(7503), section: 'CONTRADICTIONS', kind: 'CONTRADICTION',
    text: 'Déclarations d’allergie discordantes entre le 14/09/2026 et le 02/11/2026.', citations: [earlierCitation, firstCitation] }],
  acknowledgements: [],
};

const queued: Task = {
  id: taskId, practiceId: tilleuls.practiceId, recordId: claire.recordId, purpose: 'CLINICIAN_BRIEF',
  version: 1, createdAt: when, updatedAt: when, queuedAt: when, status: 'QUEUED', attempt: 0, canCancel: true,
};
const completed: Task = { ...queued, status: 'SUCCEEDED', resultId, finishedAt: when, version: 3, attempt: 1, canCancel: false };
const cancelled: Task = { ...queued, id: cancelledId, status: 'CANCELLED', finishedAt: when, version: 2, canCancel: false };

type Options = {
  versions?: () => DocumentVersion[];
  list?: () => Reply | undefined;
  tasks?: () => Reply;
  detail?: (id: string, count: number) => Reply;
  sources?: () => Reply;
  canGenerate?: boolean;
  generate?: (count: number) => Reply;
  acknowledge?: (id: string) => Reply;
  cancel?: () => Reply;
};
async function stubBrief(page: Page, options: Options = {}) {
  await stubRecord(page, {}, { contexts: [tilleuls, canal] });
  const generation: { key: string; body: unknown }[] = [];
  const reads: string[] = [];
  const acknowledgements: { id: string; etag?: string }[] = [];
  const cancellations: (string | undefined)[] = [];
  let versionsRead = 0;
  await page.route((url) => url.pathname === `${api}/records/${claire.recordId}/sources`, (route) =>
    reply(route, options.sources?.() ?? { json: {
      items: claireRows.slice(0, 6).map((row) => sourceBody(row, claireRows, claire.recordId)), nextCursor: null,
    } }));
  await page.route((url) => url.pathname.startsWith(api) && /\/(?:document-versions|tasks)(?:\/|$)/.test(url.pathname), (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const endpoint = url.pathname.slice(api.length);
    if (endpoint.startsWith('/records/')) {
      versionsRead += 1;
      expect(url.searchParams.get('purpose')).toBe('CLINICIAN_BRIEF');
      return reply(route, options.list?.() ?? { json: {
        items: options.versions?.() ?? [], nextCursor: null, canGenerate: options.canGenerate ?? true,
      } });
    }
    const [, resource, id, action] = endpoint.split('/');
    if (resource === 'document-versions') {
      if (action === 'acknowledge') {
        acknowledgements.push({ id, etag: request.headers()['if-match'] });
        return reply(route, options.acknowledge?.(id) ?? { status: 412, json: problem(412, 'STALE_VERSION') });
      }
      const version = options.versions?.().find((item) => item.id === id);
      return reply(route, version ? { json: version, headers: { ETag: `"${version.version}"` } } : { status: 404, json: problem(404, 'NOT_FOUND') });
    }
    if (action === 'cancel') {
      cancellations.push(request.headers()['if-match']);
      return reply(route, options.cancel?.() ?? { json: cancelled });
    }
    if (id) {
      reads.push(id);
      return reply(route, options.detail?.(id, reads.length) ?? { json: completed });
    }
    if (method === 'POST') {
      generation.push({ body: request.postDataJSON(), key: request.headers()['idempotency-key'] ?? '' });
      return reply(route, options.generate?.(generation.length) ?? { status: 202, json: queued });
    }
    return reply(route, options.tasks?.() ?? { json: { items: [], nextCursor: null } });
  });
  return { generation, reads, acknowledgements, cancellations, versionsRead: () => versionsRead };
}

const generate = (page: Page) => page.getByRole('button', { name: 'Générer un brouillon sourcé', exact: true });
const send = (page: Page) => page.getByRole('button', { name: 'Générer un nouveau brouillon', exact: true });
const exact = (id = resultId) => `${briefPage}/${id}`;

async function capture(page: Page, name: string) {
  const directory = process.env.ETAYE_BRIEF_EVIDENCE;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  const width = page.viewportSize()?.width ?? 1280;
  const theme = await page.locator('html').getAttribute('data-theme') ?? 'clair';
  await page.screenshot({ path: join(directory, `${name}-${width}-${theme}.png`), fullPage: true, animations: 'disabled' });
}

test('I-14 previews sources read-only, preserves the existing version, and reuses the same key on uncertain send', async ({ page }) => {
  const calls = await stubBrief(page, {
    versions: () => [example], generate: (count) => count === 1 ? { fail: true } : { status: 202, json: { ...queued, reused: true } },
    detail: () => ({ json: { ...queued, status: 'RUNNING', canCancel: false } }),
  });
  await page.goto(briefPage);
  await generate(page).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Générer un brouillon sourcé' });
  await expect(dialog).toContainText('Brief v1 déjà disponible');
  await expect(dialog).toContainText('Sources datées retenues par le serveur · lecture seule');
  await expect(dialog).toContainText('SRC-A-005');
  await expect(dialog.getByRole('checkbox')).toHaveCount(0);
  await expect(dialog.getByRole('heading', { name: 'Générer un brouillon sourcé' })).toBeFocused();
  await accessible(page);
  await capture(page, 'i-14-existant');
  await page.keyboard.press('Escape');
  await expect(generate(page)).toBeFocused();
  await generate(page).click();
  await send(page).click();
  await expect(dialog.getByText('Envoi non confirmé')).toBeVisible();
  await accessible(page);
  await capture(page, 'i-14-erreur');
  await dialog.getByRole('button', { name: 'Renvoyer la même demande' }).click();
  await expect(page.getByText('Demande déjà enregistrée')).toBeVisible();
  await expect(page.getByText('En file d’attente')).toBeVisible();
  expect(calls.generation).toHaveLength(2);
  expect(calls.generation[0]).toEqual(calls.generation[1]);
  expect(calls.generation[0].key).toBeTruthy();
  expect(calls.generation[0].body).toEqual({ recordId: claire.recordId, purpose: 'CLINICIAN_BRIEF', recordRevision: 1 });
  await expect(page.getByText('Calcul en cours', { exact: true })).toBeVisible();
  await expect(page.getByText(statement.text)).toBeVisible();
  await accessible(page);
});

test('I-14 first request, current source gaps and quota are distinct from an empty or failed brief', async ({ page }) => {
  await stubBrief(page, { sources: () => ({ json: { items: [], nextCursor: null } }),
    generate: () => ({ status: 429, json: problem(429, 'TASK_QUOTA_EXCEEDED') }) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(briefPage);
  await expect(page.getByText('Pas encore de brief')).toBeVisible();
  await generate(page).click();
  await expect(page.getByText('Aucune source datée disponible. Le brief rendra ce manque visible.')).toBeVisible();
  await accessible(page);
  await capture(page, 'i-14-louis');
  await send(page).click();
  await expect(page.getByText('Limite de calcul atteinte')).toBeVisible();
  await expect(send(page)).toHaveCount(0);
  await accessible(page);
  await noOverflow(page);
  await capture(page, 'i-14-quota');
});

test('I-14 keeps the footer visible, scrolls the source list inside the modal and traps the keyboard', async ({ page }) => {
  const items = Array.from({ length: 16 }, (_, index) => ({ ...source, id: ids(9000 + index), reference: `SRC-LONG-${index}` }));
  await stubBrief(page, { sources: () => ({ json: { items, nextCursor: null } }) });
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto(briefPage);
  await generate(page).click();
  const dialog = page.getByRole('dialog', { name: 'Générer un brouillon sourcé' });
  await expect(dialog).toContainText('SRC-LONG-15');
  const footer = dialog.getByRole('button', { name: 'Fermer' });
  await expect(footer).toBeInViewport({ ratio: 1 });
  const layout = await page.evaluate(() => {
    const body = document.querySelector('.brief-dialog .schedule-dialog-body') as HTMLElement;
    const overlay = document.querySelector('.brief-overlay') as HTMLElement;
    return { bodyScrolls: body.scrollHeight > body.clientHeight, overlayScrolls: overlay.scrollHeight > overlay.clientHeight };
  });
  expect(layout).toEqual({ bodyScrolls: true, overlayScrolls: false });
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }
  await accessible(page);
  await capture(page, 'i-14-defilement');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('I-14 recovers an invalid record watermark after explicitly refreshing the preview', async ({ page }) => {
  const calls = await stubBrief(page, {
    generate: (count) => count === 1 ? { status: 409, json: problem(409, 'STALE_RECORD_REVISION') } : { status: 202, json: queued },
  });
  await page.goto(briefPage);
  await generate(page).click();
  await send(page).click();
  await expect(page.getByText('Dossier modifié', { exact: true })).toBeVisible();
  await expect(send(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Actualiser les sources' }).click();
  await send(page).click();
  await expect(page.getByText('En file d’attente')).toBeVisible();
  expect(calls.generation.map((item) => item.key)).toHaveLength(2);
  expect(calls.generation[0].key).not.toBe(calls.generation[1].key);
});

test('S-18 and S-40 link a successful task to the exact draft; stale reading leaves the original version available', async ({ page }) => {
  let versions: DocumentVersion[] = [];
  const calls = await stubBrief(page, {
    versions: () => versions,
    tasks: () => ({ json: { items: [completed], nextCursor: null } }),
    detail: (_id, count) => {
      if (count === 1) return { json: { ...queued, status: 'RUNNING', version: 2, canCancel: false } };
      versions = [example];
      return { json: completed };
    },
    acknowledge: (id) => {
      expect(id).toBe(resultId);
      const marked: DocumentVersion = { ...example, version: 2, canAcknowledge: false, acknowledgements: [{
        actorId: ids(100), actorLabel: 'Nora Lefebvre', acknowledgedAt: when, versionNumber: 1, recordRevision: 1, freshness: 'STALE',
      }] };
      versions = [{ ...example, id: otherVersionId, versionNumber: 2 }, marked];
      return { json: marked };
    },
  });
  await page.goto(recordPage);
  await page.getByRole('link', { name: 'Brief de préparation', exact: true }).click();
  await generate(page).click();
  await send(page).click();
  await expect(page.getByText('Calcul en cours', { exact: true })).toBeVisible();
  // The finished task reloads the versions: the draft replaces the empty state instead of contradicting its own notice.
  await expect(page.getByText('Brouillon calculé · version 1')).toBeVisible();
  await expect(page.getByText('Pas encore de brief')).toHaveCount(0);
  await page.goto(taskPage);
  await page.getByRole('link', { name: 'Ouvrir le résultat' }).click();
  await expect(page).toHaveURL(exact());
  await expect(page.getByText('Dossier modifié depuis le calcul', { exact: true }).first()).toBeVisible();
  const marker = page.getByRole('link', { name: 'Source 1 : SRC-A-005' }).first();
  await marker.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Masquer la source SRC-A-005' })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Source SRC-A-005' })).toContainText('Enregistré le', { ignoreCase: true });
  await page.getByRole('link', { name: 'Revenir à l’élément' }).click();
  await expect(marker).toBeFocused();
  await page.getByRole('button', { name: 'Marquer comme lu' }).click();
  await expect(page.getByText(/Lu par Nora Lefebvre/)).toContainText('déjà modifié');
  await expect(page.getByText(/ni une validation clinique ni une publication/)).toBeVisible();
  expect(calls.acknowledgements).toEqual([{ id: resultId, etag: '"1"' }]);
  await page.goto(exact());
  await expect(page.getByText('Lecture enregistrée', { exact: false }).last()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Version 2', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marquer comme lu' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Version 2', exact: true }).click();
  await expect(page.getByText('Brouillon calculé · version 2')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marquer comme lu' })).toBeVisible();
  await accessible(page);
  await page.getByRole('link', { name: 'Tâches', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tâches', exact: true })).toBeVisible();
  await expect(page.getByText(/jamais une validation ni une publication/)).toBeVisible();
  await page.getByRole('link', { name: 'Voir le détail' }).click();
  await expect(page.getByRole('heading', { name: 'Détail de la tâche' })).toBeVisible();
  await expect(page.getByText('Composeur déterministe · sans fournisseur de modèle')).toBeVisible();
  await expect(page.getByText('Sources citées dans le brouillon')).toBeVisible();
  await accessible(page);
});

test('S-40 shows queued, failed, cancelled and quota states without an in-flight cancel or retry', async ({ page }) => {
  let current = { ...queued, id: cancelledId };
  let limit = false;
  await stubBrief(page, {
    tasks: () => limit ? { status: 429, json: problem(429, 'RATE_LIMITED') } : { json: { items: [current], nextCursor: null } },
    detail: () => ({ json: current }),
    cancel: () => { current = cancelled; return { json: current }; },
  });
  await page.goto(`${taskPage}/${cancelledId}`);
  await expect(page.getByText('En file d’attente')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Annuler la demande' }).click();
  await expect(page.getByText('Tâche annulée')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Annuler la demande' })).toHaveCount(0);
  await accessible(page);
  current = { ...current, status: 'FAILED', failureCode: 'CALCULATION_DEADLINE' };
  await page.reload();
  await expect(page.getByText('Le calcul n’a pas abouti dans la limite de sécurité prévue.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Réessayer|Annuler/ })).toHaveCount(0);
  await accessible(page);
  current = { ...current, status: 'FAILED', failureCode: 'CALCULATION_LEASE_EXPIRED' };
  await page.reload();
  await expect(page.getByText('Le calcul n’a pas produit de brouillon.')).toBeVisible();
  limit = true;
  await page.goto(taskPage);
  await expect(page.getByText('Limite de consultation atteinte')).toBeVisible();
  await accessible(page);
});

test('polling discloses nothing after a grant loss or a record mismatch', async ({ page }) => {
  const calls = await stubBrief(page, {
    versions: () => [example], tasks: () => ({ json: { items: [queued], nextCursor: null } }),
    detail: () => ({ json: { ...queued, recordId: louis.recordId } }),
  });
  await page.goto(briefPage);
  await expect(page.getByText(statement.text)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Élément introuvable' })).toBeVisible();
  await expect(page.getByText(statement.text)).toHaveCount(0);
  await expect(page.getByLabel('Patient affiché')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(calls.reads).toEqual([taskId]);
  await accessible(page);
});

test('a session expiry while a calculation is running replaces the clinical shell', async ({ page }) => {
  await stubBrief(page, { versions: () => [example], tasks: () => ({ json: { items: [queued], nextCursor: null } }),
    detail: () => ({ status: 401, json: problem(401, 'UNAUTHENTICATED') }) });
  await page.goto(briefPage);
  await expect(page.getByText(statement.text)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Votre session a expiré' })).toBeVisible();
  await expect(page.getByText(statement.text)).toHaveCount(0);
  await expect(page.getByTestId('practitioner-shell')).toHaveCount(0);
  await accessible(page);
});

for (const width of [1440, 1024, 390, 320]) {
  for (const theme of ['clair', 'sombre']) {
    test(`S-18 long content, keyboard and shell at ${width} px (${theme})`, async ({ page }) => {
      const reading = { ...statement, text: `${statement.text} ${'Information déclarée, sans confirmation ou conclusion clinique. '.repeat(12)} 96 µmol/L et 1,2 mg/dL : non comparables.` };
      await stubBrief(page, { versions: () => [{ ...example, statements: [reading, ...(example.statements ?? []).slice(1)] }] });
      await page.setViewportSize({ width, height: width === 1440 ? 1024 : width === 1024 ? 768 : 844 });
      await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
      await page.addInitScript((value) => { document.documentElement.dataset.theme = value; }, theme);
      await page.goto(briefPage);
      await expect(page.getByText(/µmol\/L et 1,2 mg\/dL : non comparables/)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Marquer comme lu' })).toBeVisible();
      if (width > 760) expect(await usesBackground(page, '.etaye-nav', '--fond')).toBe(true);
      expect(await usesBackground(page, '.etaye-main', '--surface')).toBe(true);
      await page.keyboard.press('Tab');
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-18-long');
    });
  }
}

test('S-18 loading, failure, restricted 403 and no-prior-visit states preserve shell, accessibility and recovery', async ({ page }) => {
  let failList = true;
  let releaseLoading: (() => void) | undefined;
  const noPrior: DocumentVersion = { ...example, freshness: 'CURRENT', previousVisitAt: undefined };
  await stubBrief(page, {
    versions: () => [noPrior],
    tasks: () => ({ json: { items: [{ ...queued, status: 'FAILED', failureCode: 'CALCULATION_DEADLINE', canCancel: false }], nextCursor: null } }),
  });
  await page.route(`${api}/records/${claire.recordId}/document-versions?purpose=CLINICIAN_BRIEF`, async (route) => {
    if (failList) {
      await new Promise<void>((resolve) => { releaseLoading = resolve; });
      return reply(route, { status: 503, json: problem(503, 'SERVICE_UNAVAILABLE') });
    }
    return reply(route, { json: { items: [noPrior], nextCursor: null, canGenerate: true } });
  });

  await page.setViewportSize({ width: 1440, height: 1024 });
  const nav = page.goto(briefPage);
  await expect(page.getByRole('heading', { name: 'Chargement du brief' })).toBeVisible();
  await accessible(page);
  await capture(page, 's-18-chargement');
  releaseLoading?.();
  await nav;

  await expect(page.getByText('Le brief n’a pas pu être chargé')).toBeVisible();
  await accessible(page);
  await capture(page, 's-18-echec');
  failList = false;
  await page.getByRole('button', { name: 'Réessayer', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Aucun rendez-vous terminé précédent')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Changements depuis le rendez-vous terminé' })).toHaveCount(0);
  await accessible(page);
  await capture(page, 's-18-louis');
});

for (const width of [1440, 1024, 390, 320]) {
  for (const theme of ['clair', 'sombre']) {
    test(`S-18 restricted 403 preserves shell at ${width} px (${theme})`, async ({ page }) => {
      await stubBrief(page);
      await page.route(`${api}/records/${claire.recordId}/document-versions?purpose=CLINICIAN_BRIEF`, (route) =>
        reply(route, { status: 403, json: problem(403, 'FORBIDDEN') }));
      await page.setViewportSize({ width, height: width === 1440 ? 1024 : width === 1024 ? 768 : 844 });
      await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
      await page.addInitScript((value) => { document.documentElement.dataset.theme = value; }, theme);
      await page.goto(briefPage);
      await expect(page.getByRole('heading', { name: 'Cet espace est réservé aux soins' })).toBeVisible();
      await expect(page.getByTestId('practitioner-shell')).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-18-restreint');
    });
  }
}

for (const [width, height] of [[1440, 1024], [390, 844]] as const) {
  for (const theme of ['clair', 'sombre']) {
    test(`S-18 sampled brief states at ${width} px (${theme})`, async ({ page }) => {
      const currentDraft: DocumentVersion = { ...example, freshness: 'CURRENT', canAcknowledge: true, acknowledgements: [] };
      const readDraft: DocumentVersion = {
        ...currentDraft, version: 2, canAcknowledge: false,
        acknowledgements: [{ actorId: ids(100), actorLabel: 'Nora Lefebvre', acknowledgedAt: when, versionNumber: 1, recordRevision: 1, freshness: 'CURRENT' }],
      };
      const staleReadDraft: DocumentVersion = {
        ...readDraft, freshness: 'STALE',
        acknowledgements: [{ actorId: ids(100), actorLabel: 'Nora Lefebvre', acknowledgedAt: when, versionNumber: 1, recordRevision: 1, freshness: 'STALE' }],
      };
      let activeBrief = currentDraft;
      await stubBrief(page, { versions: () => [activeBrief] });
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
      await page.addInitScript((value) => { document.documentElement.dataset.theme = value; }, theme);

      activeBrief = currentDraft;
      await page.goto(briefPage);
      await expect(page.getByText('Dossier inchangé depuis le calcul')).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-18-brouillon');

      activeBrief = readDraft;
      await page.goto(briefPage);
      await expect(page.getByText(/Lu par Nora Lefebvre/)).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-18-lu');

      activeBrief = example;
      await page.goto(briefPage);
      await expect(page.getByText('Dossier modifié depuis le calcul').first()).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-18-perime');

      activeBrief = staleReadDraft;
      await page.goto(briefPage);
      await expect(page.getByText(/déjà modifié lors de la lecture/)).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-18-lu-perime');
    });

    test(`S-40 sampled task states at ${width} px (${theme})`, async ({ page }) => {
      let activeTask: Task = { ...queued, status: 'RUNNING', attempt: 1, canCancel: false };
      let taskListMode: 'items' | 'quota' = 'items';
      await stubBrief(page, {
        versions: () => [example],
        tasks: () => taskListMode === 'quota' ? { status: 429, json: problem(429, 'RATE_LIMITED') }
          : { json: { items: [activeTask, { ...queued, id: cancelledId, status: 'FAILED', failureCode: 'CALCULATION_DEADLINE', canCancel: false }], nextCursor: null } },
        detail: () => ({ json: activeTask }),
      });
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: theme === 'sombre' ? 'dark' : 'light' });
      await page.addInitScript((value) => { document.documentElement.dataset.theme = value; }, theme);

      taskListMode = 'items';
      await page.goto(taskPage);
      await expect(page.getByRole('heading', { name: 'Tâches', exact: true })).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-40-liste');

      activeTask = { ...queued, status: 'RUNNING', attempt: 1, canCancel: false };
      await page.goto(`${taskPage}/${taskId}`);
      await expect(page.getByText('Calcul en cours', { exact: true }).first()).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-40-detail');

      activeTask = { ...queued, status: 'FAILED', failureCode: 'CALCULATION_DEADLINE', canCancel: false };
      await page.goto(`${taskPage}/${taskId}`);
      await expect(page.getByText('Le calcul n’a pas abouti dans la limite de sécurité prévue.')).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-40-echec');

      taskListMode = 'quota';
      await page.goto(taskPage);
      await expect(page.getByText('Limite de consultation atteinte')).toBeVisible();
      await accessible(page);
      await noOverflow(page);
      await capture(page, 's-40-quota');
    });
  }
}
