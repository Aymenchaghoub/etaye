import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import type { Appointment, SlotPage } from '../src/api/generated/types.gen';
import { fixtureId, heading, practicePath, signIn } from '../demo-e2e/support';
import { expect, test } from '../tests/support/browser-coverage';
import { accessible, noOverflow } from '../tests/support/patients';

const practice = fixtureId('PRA-A');
const record = fixtureId('R-A-001');
const portalBase = `/compte/patient/${fixtureId('PORTAL-CLAIRE')}`;
const staffBase = practicePath('MEM-NORA-A');
const concerns = (page: Page) => page.getByLabel('Ce que vous souhaitez aborder (facultatif)');
const save = (page: Page) => page.getByRole('button', { name: 'Enregistrer le brouillon' });

async function book(page: Page) {
  const root = `/api/v1/practices/${practice}`;
  const offered = await page.request.get(`${root}/slots?limit=20`);
  expect(offered.ok()).toBeTruthy();
  const { items, timezone } = await offered.json() as SlotPage;
  expect(items.length).toBeGreaterThan(0);
  const token = (await (await page.request.get('/api/v1/csrf')).json() as { token: string }).token;
  for (const { practitionerId, startAt, endAt } of items) {
    const result = await page.request.post(`/api/v1/portal/practices/${practice}/records/${record}/appointments`, {
      headers: { 'X-CSRF-TOKEN': token, 'Idempotency-Key': crypto.randomUUID() },
      data: { recordId: record, practitionerId, startAt, endAt, timezone },
    });
    if (result.status() === 409) continue;
    expect(result.status()).toBe(201);
    return (await result.json() as Appointment).id;
  }
  throw new Error('No synthetic visit could be booked for the preparation journey');
}

async function patientSignIn(page: Page) {
  await page.goto('/connexion/patient');
  await signIn(page, 'claire.martin@example.test');
  await expect(page.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
}

function expireSessions() {
  const container = process.env.ETAYE_E2E_DB_CONTAINER;
  const database = process.env.ETAYE_E2E_DB_NAME;
  if (!container || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*-postgres-1$/.test(container) || database !== 'etaye_demo') {
    throw new Error('The preparation recovery test needs an isolated synthetic demonstration package');
  }
  execFileSync('docker', ['exec', '-i', container, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database], {
    input: `DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='etaye_demo_bootstrap' AND nspowner='postgres'::regrole) THEN
          RAISE EXCEPTION 'Expected an isolated synthetic database';
        END IF;
        UPDATE public.spring_session SET last_access_time=0, expiry_time=0
          WHERE principal_name=etaye_demo.fixture_id('ACC-CLAIRE')::text;
        IF NOT FOUND THEN RAISE EXCEPTION 'Expected the synthetic patient session'; END IF;
      END $$;`, encoding: 'utf8', timeout: 10_000,
  });
}

// The React app, login, CSRF, writes and cabinet projection run against the package. The secondary context represents a second patient tab.
test('private saves do not change the cabinet view and a stale save must be compared before exact sharing', async ({ context, browser, page, baseURL }) => {
  const practitioner = await browser.newContext({ baseURL });
  const other = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
  try {
    await patientSignIn(page);
    const id = await book(page);
    const staff = await practitioner.newPage();
    await staff.goto('/connexion');
    await signIn(staff, 'nora.lefebvre@example.test');
    const portalPath = `${portalBase}/preparation/${id}`;
    const cabinetPath = `${staffBase}/preparation/${id}`;
    const cabinetApi = `/api/v1/practices/${practice}/appointments/${id}/preparation`;
    await staff.goto(cabinetPath);
    await expect(staff.getByText('Aucune préparation reçue pour ce rendez-vous.')).toBeVisible();
    await expect(staff.getByLabel('Patient affiché')).toContainText('MARTIN Claire');
    const before = await staff.request.get(cabinetApi);
    const tab = await other.newPage();
    await other.addCookies(await context.cookies());
    await Promise.all([page.goto(portalPath), tab.goto(portalPath)]);
    await expect(heading(page, 'Préparer ma visite')).toBeVisible();
    await expect(concerns(page)).toBeVisible();
    await expect(concerns(tab)).toBeVisible();
    await accessible(tab);
    await noOverflow(tab);
    await concerns(tab).fill('Saisie fictive à reprendre');
    await tab.getByRole('button', { name: 'Retour à mes rendez-vous' }).click();
    await expect(tab.getByRole('button', { name: 'Continuer la saisie' })).toBeFocused();
    expect((await tab.getByRole('button', { name: 'Continuer la saisie' }).boundingBox())?.height).toBeGreaterThanOrEqual(48);
    await tab.keyboard.press('Escape');
    await expect(concerns(tab)).toHaveValue('Saisie fictive à reprendre');
    await expect(tab.getByRole('button', { name: 'Retour à mes rendez-vous' })).toBeFocused();
    await concerns(page).fill('Premier brouillon fictif');
    await save(page).click();
    await expect(page.getByText('Brouillon enregistré. Il reste dans votre espace patient.')).toBeVisible();
    const after = await staff.request.get(cabinetApi);
    expect(await after.json()).toEqual(await before.json());
    expect(after.headers().etag).toEqual(before.headers().etag);

    await concerns(tab).fill('Deuxième saisie fictive');
    await save(tab).click();
    await expect(tab.getByText('La préparation a changé. Votre saisie est conservée pour la comparaison.')).toBeVisible();
    await tab.getByRole('button', { name: 'Vérifier la version enregistrée' }).click();
    await expect(tab.getByRole('heading', { name: 'Comparer les réponses' })).toBeFocused();
    await expect(tab.getByText('Premier brouillon fictif')).toBeVisible();
    await expect(tab.getByText('Deuxième saisie fictive')).toBeVisible();
    await tab.getByRole('button', { name: 'Poursuivre avec ma saisie' }).click();
    await expect(concerns(tab)).toHaveValue('Deuxième saisie fictive');
    await expect(concerns(tab)).toBeFocused();
    await tab.getByRole('button', { name: 'Envoyer au cabinet' }).click();
    await expect(tab.getByRole('alert')).toContainText('Confirmez le partage');
    await tab.getByRole('checkbox', { name: /J’accepte de partager/ }).check();
    await tab.getByRole('button', { name: 'Envoyer au cabinet' }).click();
    await expect(tab.getByText('Préparation envoyée au cabinet.')).toBeVisible();
    await staff.reload();
    await expect(staff.getByText('Deuxième saisie fictive')).toBeVisible();
    await expect(staff.getByText('Premier brouillon fictif')).toHaveCount(0);
    await staff.getByRole('button', { name: 'Marquer comme lue' }).click();
    await expect(staff.getByText(/Version 1 lue par Nora Lefebvre/)).toBeVisible();
    await expect(staff.getByText(/sans portée de validation clinique/)).toBeVisible();
    await accessible(staff);
  } finally {
    await practitioner.close();
    await other.close();
  }
});

test('real session expiry hides private text and restores only the saved draft after sign-in', async ({ page }) => {
  await patientSignIn(page);
  const id = await book(page);
  const path = `${portalBase}/preparation/${id}`;
  await page.goto(path);
  await concerns(page).fill('Brouillon fictif confirmé');
  await save(page).click();
  await expect(page.getByText('Brouillon enregistré. Il reste dans votre espace patient.')).toBeVisible();
  await concerns(page).fill('Saisie fictive non enregistrée');
  expireSessions();
  await save(page).click();
  await expect(heading(page, 'Votre session a expiré')).toBeVisible();
  await expect(page.getByText(/dernier brouillon dont l’enregistrement a été confirmé/)).toBeVisible();
  await expect(page.getByText('Les modifications non enregistrées devront être ressaisies.')).toBeVisible();
  await expect(concerns(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Se reconnecter' }).click();
  await signIn(page, 'claire.martin@example.test');
  await expect(page).toHaveURL(path);
  await expect(concerns(page)).toHaveValue('Brouillon fictif confirmé');
  await expect(page.getByText(/Dernier brouillon enregistré retrouvé/)).toBeVisible();
});
