// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { accountApi } from '../api/browser';
import type { AccessContext, PatientPreparation, PreparationSubmission, Record as PatientRecord, Session } from '../api/generated/types.gen';
import { interceptLeave } from '../patients/leave-guard';
import PreparationArea from './PreparationArea';
import type { PreparationWork } from './routes';

const when = '2026-12-05T09:00:00Z';
const grantId = '00000000-0000-4000-8000-000000000061';
const visit = {
  practiceId: '00000000-0000-4000-8000-000000000010', recordId: '00000000-0000-4000-8000-000000000011',
  appointmentId: '00000000-0000-4000-8000-000000000012', startAt: when,
  timezone: 'Europe/Paris', practitionerDisplayName: 'Dr Fictive', window: 'OPEN',
} as const;
const portal: AccessContext = {
  kind: 'PORTAL', grantId, practiceId: visit.practiceId, practiceName: 'Cabinet fictif', displayRole: 'PATIENT',
};
const cabinet: AccessContext = {
  ...portal, kind: 'MEMBERSHIP', grantId: '00000000-0000-4000-8000-000000000062', displayRole: 'CLINICAL',
};
const statement: PreparationSubmission = {
  id: 'submission', version: 1, authorId: 'account', authorDisplayName: 'Claire Fictive', sourceType: 'PATIENT_REPORTED',
  submittedAt: when, originalStartAt: '2026-12-05T08:30:00Z', hasInformation: true, answers: { treatmentChange: 'YES' },
};
const identity: PatientRecord = {
  id: visit.recordId, patientId: 'identity', practiceId: visit.practiceId, recordRevision: 1, version: 0,
  createdAt: when, updatedAt: when,
  patient: {
    id: 'identity', recordId: visit.recordId, practiceId: visit.practiceId, firstName: 'Claire', lastName: 'Fictive',
    dateOfBirth: '1980-01-01', contactEmail: null, phone: null, version: 0, createdAt: when, updatedAt: when,
  },
};
const portalRevision = (number: number) => `"${grantId}:${number}"`;
const preparation: PatientPreparation = { visit, version: 0, submissions: [] };
const refusal = (status: number) => ({ ok: false as const, status, retryAfter: 0 });

function workspace(context = portal) {
  const base = `/compte/${context.kind === 'PORTAL' ? 'patient' : 'pratiques'}/${context.grantId}`;
  const session: Session = {
    account: { id: 'account', displayName: 'Claire Fictive', email: 'claire@example.test',
      state: 'ACTIVE', version: 0, locale: 'fr-FR', createdAt: when, updatedAt: when },
    contexts: [context], portalLinkIds: [grantId], membershipIds: [cabinet.grantId], expiresAt: when, returnTo: '/compte',
  };
  return {
    base, context, session, contexts: [context], appointmentId: visit.appointmentId,
    work: { current: undefined as PreparationWork | undefined }, recovered: false,
    select: vi.fn(), signOut: vi.fn(), expire: vi.fn(), accessChanged: vi.fn(), onRecovery: vi.fn(),
  };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })));
  vi.spyOn(accountApi, 'ownPortalLinks').mockResolvedValue({
    ok: true, data: { items: [{ id: grantId, practiceId: visit.practiceId, recordId: visit.recordId,
      verifiedAt: when, state: 'ACTIVE' }], nextCursor: null },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('fails closed until the read names the current portal grant, record and appointment', async () => {
  const user = userEvent.setup();
  vi.spyOn(accountApi, 'ownPreparation')
    .mockResolvedValueOnce({ ok: true, data: preparation, etag: '"previous-portal-grant:0"' })
    .mockResolvedValueOnce({ ok: true, data: { ...preparation, visit: { ...visit, recordId: 'other-record' } },
      etag: portalRevision(0) })
    .mockResolvedValueOnce({ ok: true, data: { ...preparation, visit: { ...visit, appointmentId: 'other-appointment' } },
      etag: portalRevision(0) })
    .mockResolvedValue({ ok: true, data: preparation, etag: portalRevision(0) });
  const props = workspace();
  render(<PreparationArea {...props} recovered />);
  for (let refusalCount = 0; refusalCount < 3; refusalCount++) {
    await screen.findByText('La préparation n’a pas pu être chargée.');
    expect(screen.queryByRole('textbox', { name: /Ce que vous souhaitez aborder/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
  }
  await screen.findByText(/Aucun brouillon enregistré pour ce rendez-vous/);
  expect(interceptLeave('/compte')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Retour à mes rendez-vous' }));
  expect(props.select).toHaveBeenCalledWith(`${props.base}/rendez-vous`);
});

it('preserves the original request when browser history tries to leave during a draft save', async () => {
  const user = userEvent.setup();
  const props = workspace();
  vi.spyOn(accountApi, 'ownPreparation').mockResolvedValue({ ok: true, data: preparation, etag: portalRevision(0) });
  let release = () => {};
  const result = new Promise<Awaited<ReturnType<typeof accountApi.savePreparation>>>((resolve) => {
    release = () => resolve(refusal(403));
  });
  const save = vi.spyOn(accountApi, 'savePreparation').mockReturnValue(result);
  render(<PreparationArea {...props} />);
  const text = await screen.findByRole('textbox', { name: /Ce que vous souhaitez aborder/ });
  await user.type(text, 'Saisie fictive');
  await user.click(screen.getByRole('button', { name: 'Enregistrer le brouillon' }));
  expect(interceptLeave('/compte')).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ grantId }), portalRevision(0),
    { concerns: 'Saisie fictive' }, expect.any(AbortSignal));
  expect(props.onRecovery).toHaveBeenLastCalledWith({ saved: false, unsaved: true, unconfirmed: true });

  await act(async () => release());
  expect(props.accessChanged).toHaveBeenCalledOnce();
  expect(props.select).not.toHaveBeenCalled();
});

it('guards retained input while the preparation reloads and after a read failure', async () => {
  const user = userEvent.setup();
  const props = workspace();
  props.work.current = {
    scope: `account/${grantId}/${visit.practiceId}/${visit.recordId}/${visit.appointmentId}`,
    version: portalRevision(0), answers: { concerns: 'Saisie privée fictive' },
    confirm: false, blocked: false, unconfirmed: false,
  };
  let release = () => {};
  const result = new Promise<Awaited<ReturnType<typeof accountApi.ownPreparation>>>((resolve) => {
    release = () => resolve(refusal(503));
  });
  vi.spyOn(accountApi, 'ownPreparation').mockReturnValue(result);
  render(<PreparationArea {...props} />);
  await user.click(screen.getByRole('button', { name: 'Rendez-vous' }));
  await screen.findByRole('dialog', { name: 'Abandonner la saisie ?' });
  expect(props.select).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Continuer la saisie' }));
  await act(async () => release());
  await screen.findByText('La préparation n’a pas pu être chargée.');
  expect(props.work.current?.answers.concerns).toBe('Saisie privée fictive');
  await user.click(screen.getByRole('button', { name: 'Rendez-vous' }));
  await user.click(screen.getByRole('button', { name: 'Abandonner les modifications' }));
  expect(props.work.current).toBeUndefined();
  expect(props.select).toHaveBeenCalledWith(`${props.base}/rendez-vous`);
});

it('focuses the sharing error once and lets the patient correct other answers', async () => {
  const user = userEvent.setup();
  vi.spyOn(accountApi, 'ownPreparation').mockResolvedValue({ ok: true, data: preparation, etag: portalRevision(0) });
  render(<PreparationArea {...workspace()} />);
  await user.click(await screen.findByRole('button', { name: 'Envoyer au cabinet' }));
  expect(document.activeElement).toBe(screen.getByRole('alert'));
  const text = screen.getByRole<HTMLInputElement>('textbox', { name: /Ce que vous souhaitez aborder/ });
  await user.type(text, 'Question fictive');
  expect(text.value).toBe('Question fictive');
  expect(document.activeElement).toBe(text);
});

it('continues a same-grant edit with retained consent and preserves conflicts until explicit comparison', async () => {
  const user = userEvent.setup();
  const props = workspace();
  props.work.current = {
    scope: `account/${grantId}/${visit.practiceId}/${visit.recordId}/${visit.appointmentId}`,
    version: portalRevision(0), answers: { questions: 'Question fictive retenue' },
    confirm: true, blocked: false, unconfirmed: false,
  };
  vi.spyOn(accountApi, 'ownPreparation')
    .mockResolvedValueOnce({ ok: true, data: preparation, etag: portalRevision(0) })
    .mockResolvedValue({ ok: true, data: { ...preparation, version: 1, submissions: [statement] }, etag: portalRevision(1) });
  const send = vi.spyOn(accountApi, 'sendPreparation').mockResolvedValue(refusal(409));
  render(<PreparationArea {...props} />);
  const consent = await screen.findByRole<HTMLInputElement>('checkbox', { name: /J’accepte de partager/ });
  expect(consent.checked).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Envoyer au cabinet' }));
  await user.click(await screen.findByRole('button', { name: 'Vérifier la version enregistrée' }));
  await screen.findByText('Question fictive retenue');
  expect(screen.getByText(/Version 1, déclaration de Claire Fictive envoyée le/).querySelector('time')?.dateTime).toBe(when);
  await user.click(screen.getByRole('button', { name: 'Poursuivre avec ma saisie' }));
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /J’accepte de partager/ }).checked).toBe(false);
  expect(send).toHaveBeenCalledOnce();
});

it.each([401, 403, 404])('stops a clinician acknowledgement after a %s refusal', async (status) => {
  const user = userEvent.setup();
  const props = workspace(cabinet);
  vi.spyOn(accountApi, 'cabinetPreparation').mockResolvedValue({
    ok: true, data: { visit, version: 1, canAcknowledge: true, submissions: [statement] }, etag: '"1"',
  });
  vi.spyOn(accountApi, 'readRecord')
    .mockResolvedValueOnce({ ok: true, data: { ...identity, patient: { ...identity.patient, practiceId: 'other-practice' } } })
    .mockResolvedValue({ ok: true, data: identity });
  const acknowledge = vi.spyOn(accountApi, 'acknowledgePreparation').mockResolvedValue(refusal(status));
  render(<PreparationArea {...props} />);
  await screen.findByText('La préparation n’a pas pu être chargée.');
  expect(screen.queryByRole('button', { name: 'Marquer comme lue' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Réessayer' }));
  await screen.findByText(/Ancien horaire/);
  await user.click(screen.getByRole('link', { name: 'Ouvrir le dossier patient' }));
  expect(props.select).toHaveBeenCalledWith(`${props.base}/patients/${visit.recordId}`);
  await user.click(screen.getByRole('button', { name: 'Marquer comme lue' }));
  await waitFor(() => expect(status === 401 ? props.expire : props.accessChanged).toHaveBeenCalledOnce());
  expect(acknowledge).toHaveBeenCalledExactlyOnceWith(visit.practiceId, visit.appointmentId, '"1"',
    expect.any(String), expect.any(AbortSignal));
});
