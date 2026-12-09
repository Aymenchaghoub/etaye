import { version } from '../../package.json';
import { createClient } from './generated/client';
import { acceptInvitation, completeRecovery, createPatient, editPatient, getApiMeta, getCsrfToken, getHistorySummary, getPatientRecord, getReadiness, getSession, getSourceRevision, getTimeline, inspectInvitation, listDemoScenarios, listLabAnalytes, listLabResultRevisions, listLabResults, listMeasurementRevisions, listMeasurements, requestRecovery, resetSyntheticDemo, searchPatients, signIn, signOut } from './generated/sdk.gen';
import { appointmentCheckIn, appointmentComplete, bookAppointment, bookOwnAppointment, cancelAppointment, cancelOwnAppointment, getAppointment, listAppointments, listOfferedSlots, listOwnAppointments,
  listOwnPortalLinks, listPractitioners, registerSchedulingPatient, searchSchedulingPatients } from './generated/sdk.gen';
import { acknowledgePreparation, editOwnPreparation, getVisitPreparation, readOwnPreparation, submitOwnPreparation } from './generated/sdk.gen';
import { acknowledgeBrief, cancelProcessingTask, getDocumentVersion, getProcessingTask, listDocumentVersions,
  listProcessingTasks, listRecordSources, requestGeneration } from './generated/sdk.gen';
import type { Generation } from './generated/types.gen';
import type { PreparationInput, PreparationSubmitInput } from './generated/types.gen';
import type { AppointmentAttendanceOutcome, AppointmentCreate, ListAppointmentsData, ListOfferedSlotsData, ListOwnAppointmentsData } from './generated/types.gen';
import type { ActivationWritable, CredentialsWritable, PatientEdit, PatientRegistration, Problem, SourceKind, ListLabResultsData, ListLabAnalytesData } from './generated/types.gen';

export type AccountResult<T> =
  | { ok: true; data: T; etag?: string }
  | { ok: false; status: number; code?: string; retryAfter: number; problem?: Problem };

type AccountResponse<T> = { data?: T; error?: unknown; response?: Response };

export type AttendanceAttempt = {
  appointmentId: string;
  action: 'check-in' | 'complete';
  version: number;
  key: string;
};

function accountResult<T>(result: AccountResponse<T>): AccountResult<T> {
  if (result.response?.ok) {
    // The SDK can retain the successful HTTP status after reading or decoding the body fails.
    if (result.error !== undefined) return { ok: false, status: 0, retryAfter: 0 };
    return { ok: true, data: result.data as T, etag: result.response.headers.get('ETag') ?? undefined };
  }
  const header = Number(result.response?.headers.get('Retry-After'));
  const retryAfter = Number.isFinite(header) && header > 0 ? Math.ceil(header) : 0;
  const problem = result.error && typeof result.error === 'object' ? result.error as Problem : undefined;
  return { ok: false, status: result.response?.status ?? 0, code: problem?.code, retryAfter, problem };
}

type BrowserTransport = { fetch: typeof fetch };
const browserTransport: BrowserTransport = {
  fetch: (input, init) => globalThis.fetch(input, init),
};

export function createBrowserApi(origin: string, transportEnabled: boolean, transport = browserTransport) {
  const send = transportEnabled ? transport.fetch : browserTransport.fetch;
  const client = createClient({
    baseUrl: `${origin}/api/v1`,
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'X-Client-Version': `web/${version}` },
    fetch: send,
  });

  function readSession(signal?: AbortSignal) {
    return accountRequest((deadline) => getSession({ client, signal: deadline, cache: 'no-store' }), signal);
  }

  async function accountRequest<T>(
    call: (signal: AbortSignal) => Promise<AccountResponse<T>>, signal?: AbortSignal,
  ): Promise<AccountResult<T>> {
    const timeout = AbortSignal.timeout(6_000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      return accountResult(await call(deadline));
    } catch {
      return { ok: false, status: 0, retryAfter: 0 };
    }
  }

  async function withCsrf<T>(
    write: (headers: { 'X-CSRF-TOKEN': string }, signal: AbortSignal) => Promise<AccountResponse<T>>,
    signal?: AbortSignal,
  ): Promise<AccountResult<T>> {
    const token = await accountRequest((deadline) => getCsrfToken({ client, signal: deadline, cache: 'no-store' }), signal);
    if (!token.ok) return token;
    return accountRequest((deadline) => write({ 'X-CSRF-TOKEN': token.data.token }, deadline), signal);
  }

  return {
    readSession,
    readMeta(signal?: AbortSignal) {
      return accountRequest((deadline) => getApiMeta({ client, signal: deadline, cache: 'no-store' }), signal);
    },
    readRecord(practiceId: string, recordId: string, signal?: AbortSignal) {
      return accountRequest((deadline) => getPatientRecord({
        client, path: { practiceId, recordId }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    // Record evidence (story 3.2). Every read is no-store and carries the optional past instant of the view (UD-32).
    readTimeline(practiceId: string, recordId: string,
      query: { cursor?: string; limit?: number; from?: string; to?: string; kind?: SourceKind[]; asOf?: string },
      signal?: AbortSignal) {
      return accountRequest((deadline) => getTimeline({
        client, path: { practiceId, recordId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readHistory(practiceId: string, recordId: string, asOf?: string, signal?: AbortSignal) {
      return accountRequest((deadline) => getHistorySummary({
        client, path: { practiceId, recordId }, query: { asOf }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readSource(practiceId: string, sourceId: string, asOf?: string, signal?: AbortSignal) {
      return accountRequest((deadline) => getSourceRevision({
        client, path: { practiceId, sourceId }, query: { asOf }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readRecordSources(practiceId: string, recordId: string, cursor: string | undefined, signal: AbortSignal) {
      return accountRequest((deadline) => listRecordSources({
        client, path: { practiceId, recordId }, query: { cursor, limit: 25 }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readBriefs(practiceId: string, recordId: string, cursor: string | undefined, signal: AbortSignal) {
      return accountRequest((deadline) => listDocumentVersions({
        client, path: { practiceId, recordId }, query: { cursor, purpose: 'CLINICIAN_BRIEF' }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readBrief(practiceId: string, documentVersionId: string, signal: AbortSignal) {
      return accountRequest((deadline) => getDocumentVersion({
        client, path: { practiceId, documentVersionId }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readBriefTasks(practiceId: string, query: { recordId?: string; cursor?: string }, signal: AbortSignal) {
      return accountRequest((deadline) => listProcessingTasks({
        client, path: { practiceId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readBriefTask(practiceId: string, taskId: string, signal: AbortSignal) {
      return accountRequest((deadline) => getProcessingTask({
        client, path: { practiceId, taskId }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    generateBrief(practiceId: string, body: Generation, key: string, signal: AbortSignal) {
      return withCsrf((headers, deadline) => requestGeneration({
        client, path: { practiceId }, body, headers: { ...headers, 'Idempotency-Key': key },
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    acknowledgeBrief(practiceId: string, documentVersionId: string, etag: string, key: string, signal: AbortSignal) {
      return withCsrf((headers, deadline) => acknowledgeBrief({
        client, path: { practiceId, documentVersionId }, headers: { ...headers, 'If-Match': etag, 'Idempotency-Key': key },
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    cancelBriefTask(practiceId: string, taskId: string, version: number, key: string, signal: AbortSignal) {
      return withCsrf((headers, deadline) => cancelProcessingTask({
        client, path: { practiceId, taskId }, body: { reason: 'Annulation demandée' },
        headers: { ...headers, 'If-Match': `"${version}"`, 'Idempotency-Key': key },
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    // Measurements (story 3.3). Both reads are no-store and carry the optional past instant of the view (UD-32).
    readMeasurements(practiceId: string, recordId: string,
      query: { cursor?: string; limit?: number; from?: string; to?: string; concept?: string[]; asOf?: string },
      signal?: AbortSignal) {
      return accountRequest((deadline) => listMeasurements({
        client, path: { practiceId, recordId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readMeasurementRevisions(practiceId: string, measurementId: string, asOf?: string, signal?: AbortSignal) {
      return accountRequest((deadline) => listMeasurementRevisions({
        client, path: { practiceId, measurementId }, query: { asOf }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readLabResults(practiceId: string, recordId: string, query: ListLabResultsData['query'], signal?: AbortSignal) {
      return accountRequest((deadline) => listLabResults({
        client, path: { practiceId, recordId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readLabAnalytes(practiceId: string, recordId: string, query: ListLabAnalytesData['query'], signal?: AbortSignal) {
      return accountRequest((deadline) => listLabAnalytes({
        client, path: { practiceId, recordId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    readLabRevisions(practiceId: string, recordId: string, labResultId: string, asOf?: string, signal?: AbortSignal) {
      return accountRequest((deadline) => listLabResultRevisions({
        client, path: { practiceId, recordId, labResultId }, query: { asOf }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    // Patient directory (story 3.1). The query text travels only in the request: it is never logged or stored here.
    searchPatients(practiceId: string, query: { q?: string; cursor?: string; limit?: number }, signal?: AbortSignal) {
      return accountRequest((deadline) => searchPatients({
        client, path: { practiceId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    createPatient(practiceId: string, body: PatientRegistration, key: string, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => createPatient({
        client, path: { practiceId }, headers: { ...headers, 'Idempotency-Key': key }, body,
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    editPatient(practiceId: string, patientId: string, version: number, body: PatientEdit, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => editPatient({
        client, path: { practiceId, patientId }, headers: { ...headers, 'If-Match': `"${version}"` }, body,
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    offeredSlots(practiceId: string, query: ListOfferedSlotsData['query'], signal?: AbortSignal) {
      return accountRequest((deadline) => listOfferedSlots({
        client, path: { practiceId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    practitioners(practiceId: string, cursor?: string, signal?: AbortSignal) {
      return accountRequest((deadline) => listPractitioners({
        client, path: { practiceId }, query: { cursor }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    appointments(practiceId: string, query: ListAppointmentsData['query'], signal?: AbortSignal) {
      return accountRequest((deadline) => listAppointments({
        client, path: { practiceId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    async appointment(practiceId: string, appointmentId: string, signal?: AbortSignal) {
      let serverTime: number | undefined;
      const result = await accountRequest(async (deadline) => {
        const detail = await getAppointment({
          client, path: { practiceId, appointmentId }, signal: deadline, cache: 'no-store',
        });
        const date = Date.parse(detail.response?.headers.get('Date') ?? '');
        if (Number.isFinite(date)) serverTime = date;
        return detail;
      }, signal);
      return { ...result, serverTime };
    },
    async recordAttendance(practiceId: string, attempt: AttendanceAttempt, signal?: AbortSignal): Promise<AccountResult<AppointmentAttendanceOutcome>> {
      const { action, appointmentId, key, version } = attempt;
      const result = await withCsrf<AppointmentAttendanceOutcome>((csrf, deadline) => {
        const options = { client, path: { practiceId, appointmentId },
          headers: { ...csrf, 'Idempotency-Key': key, 'If-Match': `"${version}"` }, signal: deadline, cache: 'no-store' as const };
        return action === 'check-in' ? appointmentCheckIn(options)
          : appointmentComplete({ ...options, body: { attendanceConfirmed: true } });
      }, signal);
      if (!result.ok) return result;
      const outcome = result.data;
      if (outcome?.appointmentId !== appointmentId || outcome.version !== version + 1
        || result.etag !== `"${outcome.version}"` || outcome.state !== (action === 'check-in' ? 'CHECKED_IN' : 'COMPLETED')
        || typeof outcome.recordedAt !== 'string' || !Number.isFinite(Date.parse(outcome.recordedAt))) {
        return { ok: false, status: 0, retryAfter: 0 };
      }
      return result;
    },
    ownPortalLinks(cursor?: string, signal?: AbortSignal) {
      return accountRequest((deadline) => listOwnPortalLinks({
        client, query: { cursor }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    cabinetPreparation(practiceId: string, appointmentId: string, signal?: AbortSignal) {
      return accountRequest((deadline) => getVisitPreparation({
        client, path: { practiceId, appointmentId }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    ownPreparation(path: { practiceId: string; recordId: string; appointmentId: string }, signal?: AbortSignal) {
      return accountRequest((deadline) => readOwnPreparation({ client, path, signal: deadline, cache: 'no-store' }), signal);
    },
    savePreparation(path: { practiceId: string; recordId: string; appointmentId: string }, etag: string,
      body: PreparationInput, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => editOwnPreparation({ client, path, body,
        headers: { ...headers, 'If-Match': etag }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    sendPreparation(path: { practiceId: string; recordId: string; appointmentId: string }, etag: string, key: string,
      body: PreparationSubmitInput, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => submitOwnPreparation({ client, path, body,
        headers: { ...headers, 'If-Match': etag, 'Idempotency-Key': key }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    acknowledgePreparation(practiceId: string, appointmentId: string, etag: string, key: string, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => acknowledgePreparation({ client, path: { practiceId, appointmentId },
        headers: { ...headers, 'If-Match': etag, 'Idempotency-Key': key }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    ownAppointments(practiceId: string, recordId: string, query: ListOwnAppointmentsData['query'], signal?: AbortSignal) {
      return accountRequest((deadline) => listOwnAppointments({
        client, path: { practiceId, recordId }, query, signal: deadline, cache: 'no-store',
      }), signal);
    },
    book(practiceId: string, ownRecord: string | undefined, body: AppointmentCreate, key: string, signal?: AbortSignal) {
      return withCsrf((csrf, deadline) => {
        const options = { client, body, headers: { ...csrf, 'Idempotency-Key': key }, signal: deadline, cache: 'no-store' as const };
        return ownRecord
          ? bookOwnAppointment({ ...options, path: { practiceId, recordId: ownRecord } })
          : bookAppointment({ ...options, path: { practiceId } });
      }, signal);
    },
    cancelAppointment(practiceId: string, ownRecord: string | undefined, appointmentId: string, version: number,
      reason: string, key: string, signal?: AbortSignal) {
      return withCsrf((csrf, deadline) => {
        const options = { client, body: { reason }, headers: { ...csrf, 'Idempotency-Key': key, 'If-Match': `"${version}"` },
          signal: deadline, cache: 'no-store' as const };
        return ownRecord
          ? cancelOwnAppointment({ ...options, path: { practiceId, recordId: ownRecord, appointmentId } })
          : cancelAppointment({ ...options, path: { practiceId, appointmentId } });
      }, signal);
    },
    lookupSchedulingPatient(practiceId: string, q: string, cursor?: string, signal?: AbortSignal) {
      return accountRequest((deadline) => searchSchedulingPatients({
        client, path: { practiceId }, query: { q, cursor }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    registerSchedulingPatient(practiceId: string, body: PatientRegistration, key: string, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => registerSchedulingPatient({
        client, path: { practiceId }, headers: { ...headers, 'Idempotency-Key': key }, body,
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    listDemoScenarios(signal?: AbortSignal) {
      return accountRequest((deadline) => listDemoScenarios({ client, signal: deadline, cache: 'no-store' }), signal);
    },
    resetDemo(key: string, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => resetSyntheticDemo({
        client, headers: { ...headers, 'Idempotency-Key': key }, body: { reason: 'Restaurer le jeu fictif' },
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    signIn(body: CredentialsWritable, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => signIn({ client, headers, body, signal: deadline, cache: 'no-store' }), signal);
    },
    signOut(signal?: AbortSignal) {
      return withCsrf((headers, deadline) => signOut({ client, headers, signal: deadline, cache: 'no-store' }), signal);
    },
    requestRecovery(email: string, key: string, signal?: AbortSignal) {
      return withCsrf((csrf, deadline) => requestRecovery({
        client, headers: { ...csrf, 'Idempotency-Key': key }, body: { email }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    resetPassword(token: string, newPassword: string, key: string, signal?: AbortSignal) {
      return withCsrf((csrf, deadline) => completeRecovery({
        client, headers: { ...csrf, 'Idempotency-Key': key }, body: { token, newPassword },
        signal: deadline, cache: 'no-store',
      }), signal);
    },
    inspectInvitation(token: string, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => inspectInvitation({
        client, headers, body: { token }, signal: deadline, cache: 'no-store',
      }), signal);
    },
    acceptInvitation(body: ActivationWritable, key: string, signal?: AbortSignal) {
      return withCsrf((headers, deadline) => acceptInvitation({
        client, headers: { ...headers, 'Idempotency-Key': key }, body, signal: deadline, cache: 'no-store',
      }), signal);
    },
    async isReady(signal: AbortSignal, onHttpFailure: () => void): Promise<boolean> {
      const { data, response } = await getReadiness({
        client,
        signal,
        cache: 'no-store',
        fetch: async (input, init) => {
          const received = await send(input, init);
          // The SDK resolves after reading the body, which can stall even after an HTTP error.
          if (!received.ok) onHttpFailure();
          return received;
        },
      });
      return response?.ok === true && data?.status === 'UP';
    },
  };
}

export function isApiReady(signal: AbortSignal, onHttpFailure: () => void): Promise<boolean> {
  const transportEnabled = import.meta.env.VITE_ETAYE_MULTI_CLIENT_TRANSPORT === 'true';
  return createBrowserApi(window.location.origin, transportEnabled).isReady(signal, onHttpFailure);
}

export const accountApi = createBrowserApi(window.location.origin, false);
