import type { CabinetPreparation, PatientPreparation, PreparationSubmission } from '../src/api/generated/types.gen';
import { expect, test } from './support/browser-coverage';
import { accessible, base, claire, ids, noOverflow, problem, snapshot, stubApi, tilleuls, usesBackground, when } from './support/patients';

const grantId = ids(61);
const patientTag = (version: number) => `"${grantId}:${version}"`;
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

const portalPage = `/compte/patient/${grantId}/preparation/${visit.appointmentId}`;
const staffPage = `${base}/preparation/${visit.appointmentId}`;

async function portalFixture(page: import('@playwright/test').Page, active = () => true) {
  const signedIn = snapshot([patient]);
  const session = { ...signedIn, account: { ...signedIn.account, displayName: 'Claire Martin' },
    membershipIds: [], portalLinkIds: [grantId] };
  await stubApi(page, { session: () => session });
  await page.route('**/api/v1/account/portal-links', (route) => route.fulfill({ json: {
    items: active() ? [{ id: grantId, practiceId: visit.practiceId, recordId: visit.recordId, state: 'ACTIVE', verifiedAt: when }] : [], nextCursor: null,
  } }));
}

test('an unconfirmed send keeps the text in the current account and reads the server before another write', async ({ page }) => {
  await portalFixture(page);
  let value: PatientPreparation = { visit, version: 0, submissions: [] };
  let sends = 0;
  await page.route(`**${ownPath}`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: value, headers: { ETag: patientTag(value.version) } });
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['if-match']).toBe(patientTag(0));
    expect(route.request().postDataJSON()).toEqual({ answers: submitted.answers, sharingConfirmed: true });
    value = { visit, version: 1, submissions: [submitted] };
    sends += 1;
    return route.abort('failed');
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(portalPage);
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
  await expect(page.getByRole('heading', { name: 'Préparer ma visite' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Envoyer au cabinet' })).toHaveCount(0);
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
  await page.goto(staffPage);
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

test('private save, stale comparison and explicit empty sharing each use the current quoted version', async ({ page }) => {
  await portalFixture(page);
  let value: PatientPreparation = { visit, version: 0, submissions: [] };
  let saves = 0;
  await page.route(`**${ownPath}`, (route) => {
    const request = route.request();
    const etag = () => ({ ETag: patientTag(value.version) });
    if (request.method() === 'GET') return route.fulfill({ json: value, headers: etag() });
    expect(request.headers()['if-match']).toBe(patientTag(value.version));
    if (request.method() === 'PATCH') {
      saves += 1;
      if (saves === 1) {
        expect(request.postDataJSON()).toEqual({ concerns: 'Brouillon fictif', questions: 'Question fictive',
          reportedTreatments: 'Traitement fictif', allergyDetails: 'Détail fictif', treatmentChange: 'NO' });
        value = { ...value, version: 1, draft: { originalStartAt: when, savedAt: when, answers: request.postDataJSON() } };
        return route.fulfill({ json: value, headers: etag() });
      }
      value = { ...value, version: 2, draft: { originalStartAt: when, savedAt: when, answers: {} } };
      return route.fulfill({ status: 412, json: problem(412, 'STALE_VERSION') });
    }
    expect(request.method()).toBe('POST');
    expect(request.postDataJSON()).toEqual({ answers: {}, sharingConfirmed: true });
    const submission = { ...submitted, hasInformation: false, answers: {} };
    value = { visit, version: 3, submissions: [submission] };
    return route.fulfill({ status: 201, json: { version: 3, submission }, headers: etag() });
  });
  await page.goto(portalPage);
  const concerns = page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
  const save = page.getByRole('button', { name: 'Enregistrer le brouillon' });
  const send = page.getByRole('button', { name: 'Envoyer au cabinet' });
  const consent = page.getByRole('checkbox', { name: /J’accepte de partager/ });
  await concerns.fill('Brouillon fictif');
  await page.getByLabel('Vos questions (facultatif)').fill('Question fictive');
  await page.getByLabel('Détails des traitements (facultatif)').fill('Traitement fictif');
  await page.getByLabel('Décrivez ce dont vous vous souvenez (facultatif)').fill('Détail fictif');
  const allergy = page.getByRole('group', { name: /allergie ou une réaction/ });
  await allergy.getByRole('radio', { name: 'Oui', exact: true }).check();
  await allergy.getByRole('button', { name: 'Effacer la réponse' }).click();
  await page.getByRole('group', { name: /traitements ont-ils changé/ }).getByRole('radio', { name: 'Non', exact: true }).check();
  await save.click();
  await expect(page.getByText('Brouillon enregistré. Il reste dans votre espace patient.')).toBeVisible();
  await expect(page.getByText(/Brouillon enregistré le/)).toBeVisible();
  await concerns.fill('Modification fictive');
  await save.click();
  await expect(page.getByText(/La préparation a changé/)).toBeVisible();
  await page.getByRole('button', { name: 'Vérifier la version enregistrée' }).click();
  await page.getByRole('button', { name: 'Poursuivre avec ma saisie' }).click();
  await expect(concerns).toHaveValue('Modification fictive');
  await expect(concerns).toBeFocused();
  await page.reload();
  await expect(concerns).toHaveValue('');
  await send.click();
  await expect(page.getByRole('alert')).toContainText('Confirmez le partage');
  await expect(page.getByRole('alert')).toBeFocused();
  await consent.check();
  await send.click();
  await expect(page.getByText('Envoyée sans information renseignée.')).toBeVisible();
  await page.getByRole('button', { name: 'Modifier ma préparation' }).click();
  await expect(consent).not.toBeChecked();
});

test('a withdrawn patient link and failed read preserve the page without rendering cached private answers', async ({ page }) => {
  let active = true;
  await portalFixture(page, () => active);
  let attempts = 0;
  await page.route(`**${ownPath}`, (route) => {
    attempts += 1;
    if (attempts === 1) return route.fulfill({ status: 429, json: problem(429, 'TOO_MANY_REQUESTS') });
    if (attempts === 2) return route.fulfill({ status: 503, json: problem(503, 'SERVICE_UNAVAILABLE') });
    const moved = { ...visit, startAt: '2026-11-23T10:00:00Z', window: 'CANCELLED' } as const;
    return route.fulfill({ json: { visit: moved, version: 1, submissions: [submitted] }, headers: { ETag: patientTag(1) } });
  });
  await page.goto(portalPage);
  await expect(page.getByText(/Trop de demandes/)).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText('La préparation n’a pas pu être chargée.')).toBeVisible();
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText(/Ancien horaire/)).toBeVisible();
  await expect(page.getByText(/Ce rendez-vous a été annulé/)).toBeVisible();
  await expect(page.getByRole('form', { name: 'Préparation de visite' })).toHaveCount(0);
  await expect(page.getByText(submitted.answers.concerns!)).toBeVisible();
  active = false;
  await page.reload();
  await expect(page.getByText('Cette préparation est inaccessible.')).toBeVisible();
  await expect(page.getByText(submitted.answers.concerns!)).toHaveCount(0);
  expect(attempts).toBe(3);
});

test('a confirmed acknowledgement reads back the cabinet view and leaves an individually dated acknowledgement', async ({ page }) => {
  await stubApi(page);
  const acknowledged = { submissionId: submitted.id, submissionVersion: 1, actorId: ids(100),
    actorDisplayName: 'Nora Lefebvre', acknowledgedAt: when };
  let current: CabinetPreparation = { visit, canAcknowledge: false, submissions: [] };
  let calls = 0;
  await page.route(`**${staffPath}`, (route) => route.fulfill({ json: current,
    headers: { ETag: `"${current.version ?? 0}"` } }));
  await page.route(`**${staffPath}/acknowledge`, (route) => {
    calls += 1;
    expect(route.request().headers()['if-match']).toBe('"1"');
    expect(route.request().postData()).toBeNull();
    current = { ...current, canAcknowledge: false, version: 2, submissions: [{ ...submitted, acknowledgement: acknowledged }] };
    return route.fulfill({ json: acknowledged });
  });
  await page.goto(staffPage);
  await expect(page.getByText('Aucune préparation reçue pour ce rendez-vous.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marquer comme lue' })).toHaveCount(0);
  current = { visit, version: 1, canAcknowledge: true, submissions: [submitted] };
  await page.reload();
  await page.getByRole('button', { name: 'Marquer comme lue' }).click();
  await expect(page.getByText('Accusé de lecture enregistré.')).toBeVisible();
  await expect(page.getByText(/Version 1 lue par Nora Lefebvre/)).toContainText('sans portée de validation clinique');
  expect(calls).toBe(1);
});

test('expiry separates saved, unsaved and unconfirmed work before a same-account return', async ({ page }) => {
  await portalFixture(page);
  const saved = 'Brouillon fictif confirmé avant l’expiration';
  const unsaved = 'Modification fictive à ressaisir';
  const value: PatientPreparation = { visit, submissions: [], version: 1,
    draft: { originalStartAt: when, savedAt: when, answers: { concerns: saved } } };
  let writes = 0;
  await page.route(`**${ownPath}`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: value, headers: { ETag: patientTag(1) } });
    writes += 1;
    return route.fulfill({ status: 401, json: problem(401, 'SESSION_EXPIRED') });
  });
  await page.goto(portalPage);
  const concerns = page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
  await expect(concerns).toHaveValue(saved);
  await concerns.fill(unsaved);
  await expect(page.getByText('Enregistrez votre brouillon pour retrouver ces modifications si votre session expire.')).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(page.getByRole('heading', { name: 'Votre session a expiré' })).toBeVisible();
  await expect(page.getByText(/dernier brouillon dont l’enregistrement a été confirmé/)).toBeVisible();
  await expect(page.getByText(/Les modifications non enregistrées/)).toBeVisible();
  await expect(concerns).toHaveCount(0);
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await page.getByLabel('Adresse e-mail').fill('claire.martin@example.test');
  await page.locator('input[name="password"]').fill('Demonstration-fictive');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(portalPage);
  await expect(concerns).toHaveValue(saved);
  await expect(page.getByText(/Dernier brouillon enregistré retrouvé/)).toBeVisible();
  expect(writes).toBe(1);
});

test('a closing appointment preserves local work for read-only comparison after an access recheck', async ({ page }) => {
  await portalFixture(page);
  let value: PatientPreparation = { visit, version: 0, submissions: [] };
  await page.route(`**${ownPath}`, (route) => route.fulfill({ json: value, headers: { ETag: patientTag(value.version) } }));
  await page.goto(portalPage);
  const concerns = page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
  const unloadAllowed = () => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  await expect(concerns).toBeVisible();
  expect(await unloadAllowed()).toBe(true);
  await concerns.fill('Réponses fictives non enregistrées');
  await expect.poll(unloadAllowed).toBe(false);
  value = { ...value, visit: { ...visit, window: 'CANCELLED' } };
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(concerns).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('heading', { name: 'Comparer les réponses' })).toBeFocused();
  await expect(page.getByText('Réponses fictives non enregistrées')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Poursuivre avec ma saisie' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reprendre la version enregistrée' }).click();
  await expect(page.getByText('Réponses fictives non enregistrées')).toHaveCount(0);
  await expect.poll(unloadAllowed).toBe(true);
});

test('visibility recheck compares retained edits with the new server version and discard preserves the server draft', async ({ page }) => {
  await portalFixture(page);
  let value: PatientPreparation = { visit, version: 0, submissions: [] };
  await page.route(`**${ownPath}`, (route) => {
    expect(route.request().method()).toBe('GET');
    return route.fulfill({ json: value, headers: { ETag: patientTag(value.version) } });
  });
  await page.goto(portalPage);
  const concerns = page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
  await concerns.fill('Ma saisie fictive dans cet onglet');
  value = { ...value, version: 1, draft: { originalStartAt: when, savedAt: when,
    answers: { concerns: 'Brouillon fictif dans un autre onglet' } } };
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(concerns).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('heading', { name: 'Comparer les réponses' })).toBeFocused();
  await expect(page.getByText('Ma saisie fictive dans cet onglet')).toBeVisible();
  await expect(page.getByText('Brouillon fictif dans un autre onglet')).toBeVisible();
  await expect(page.getByText(/Révision 1, brouillon de Claire Martin enregistré le/).locator('time')).toHaveAttribute('datetime', when);
  await page.getByRole('button', { name: 'Retour à mes rendez-vous' }).click();
  await expect(page.getByRole('button', { name: 'Continuer la saisie' })).toBeFocused();
  await page.getByRole('button', { name: 'Abandonner les modifications' }).click();
  await expect(page).toHaveURL(`/compte/patient/${grantId}/rendez-vous`);
  await page.goto(portalPage);
  await expect(concerns).toHaveValue('Brouillon fictif dans un autre onglet');
});

test('a rejected answer is explained without dropping the entered text', async ({ page }) => {
  await portalFixture(page);
  await page.route(`**${ownPath}`, (route) => route.request().method() === 'GET'
    ? route.fulfill({ json: { visit, version: 0, submissions: [] }, headers: { ETag: patientTag(0) } })
    : route.fulfill({ status: 400, json: problem(400, 'INVALID_PARAMETER') }));
  await page.goto(portalPage);
  const concerns = page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
  await concerns.fill('Contenu fictif à vérifier');
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Vérifiez les réponses' })).toBeVisible();
  await expect(concerns).toHaveValue('Contenu fictif à vérifier');
});

test('closed and ambiguous server replies keep the local input until the appointment is checked again', async ({ page }) => {
  await portalFixture(page);
  let value: PatientPreparation = { visit, version: 0, submissions: [] };
  let writes = 0;
  let refreshFailures = 0;
  await page.route(`**${ownPath}`, (route) => {
    if (route.request().method() === 'GET') {
      if (writes && refreshFailures++ === 0) return route.fulfill({ status: 503, json: problem(503, 'SERVICE_UNAVAILABLE') });
      return route.fulfill({ json: value, headers: { ETag: patientTag(0) } });
    }
    writes += 1;
    if (writes === 1) return route.fulfill({ status: 429, json: problem(429, 'TOO_MANY_REQUESTS') });
    value = { ...value, visit: { ...visit, window: 'ENCOUNTER_LOCKED' } };
    return route.fulfill({ status: 422, json: problem(422, 'PREPARATION_CLOSED') });
  });
  await page.goto(portalPage);
  const concerns = page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
  await concerns.fill('Réponses fictives à conserver');
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(page.getByText('L’opération a échoué. Votre saisie reste affichée.')).toBeVisible();
  await expect(concerns).toHaveValue('Réponses fictives à conserver');
  await page.getByRole('button', { name: 'Enregistrer le brouillon' }).click();
  await expect(page.getByText(/Cette opération a été refusée/)).toBeVisible();
  const verify = page.getByRole('button', { name: 'Vérifier la version enregistrée' });
  await verify.click();
  await expect(page.getByText('La version enregistrée n’a pas pu être vérifiée.')).toBeVisible();
  await verify.click();
  await expect(page.getByText('Réponses fictives à conserver')).toBeVisible();
  await expect(page.getByText(/La consultation a commencé/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Poursuivre avec ma saisie' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Reprendre la version enregistrée' }).click();
  await expect(page.getByRole('heading', { name: 'Préparer ma visite' })).toBeFocused();
  await expect(concerns).toHaveCount(0);
  expect(writes).toBe(2);
});

test('malformed versions never become the next editable or acknowledgeable state', async ({ page }) => {
  await portalFixture(page);
  let patientReply: unknown = { visit, version: 0, submissions: [] };
  let version = patientTag(3);
  await page.route(`**${ownPath}`, (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: patientReply, headers: { ETag: version } });
    return route.fulfill({ status: 201, json: { version: 5, submission: submitted }, headers: { ETag: patientTag(5) } });
  });
  await page.goto(portalPage);
  await expect(page.getByText('La préparation n’a pas pu être chargée.')).toBeVisible();
  version = patientTag(0);
  patientReply = { visit, version: 0, submissions: [] };
  await page.getByRole('button', { name: 'Réessayer' }).click();
  const concerns = page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
  await concerns.fill('Déclaration fictive');
  await page.getByRole('checkbox', { name: /J’accepte de partager/ }).check();
  await page.getByRole('button', { name: 'Envoyer au cabinet' }).click();
  await expect(page.getByText('L’envoi reste à vérifier.')).toBeVisible();
  await expect(page.getByText('Préparation envoyée au cabinet.')).toHaveCount(0);
});

test('the clinician rejects a response that names another exact visit and can retry a current scoped read', async ({ page }) => {
  await stubApi(page);
  let current: CabinetPreparation = { visit: { ...visit, appointmentId: ids(999) }, version: 1,
    canAcknowledge: true, submissions: [submitted] };
  await page.route(`**${staffPath}`, (route) => route.fulfill({ json: current, headers: { ETag: '"1"' } }));
  await page.goto(staffPage);
  await expect(page.getByText('La préparation n’a pas pu être chargée.')).toBeVisible();
  await expect(page.getByText(submitted.answers.concerns!)).toHaveCount(0);
  current = { ...current, visit };
  await page.getByRole('button', { name: 'Réessayer' }).click();
  await expect(page.getByText(submitted.answers.concerns!)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Marquer comme lue' })).toBeVisible();
});
