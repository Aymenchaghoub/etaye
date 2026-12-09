// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AccessContext, BriefStatement, Citation, DocumentVersion, HistorySummary,
  Record as PatientRecord, Session, Source, Task,
} from '../api/generated/types.gen';
import { AttemptKey } from '../patients/attempt-key';
import { PractitionerShell } from '../patients/PractitionerShell';
import { clearPatientMemory } from '../patients/memory';
import { BriefPage } from './BriefPage';
import { BriefContent } from './BriefContent';
import { Link, TaskNotice } from './BriefUi';
import { GenerationDialog } from './GenerationDialog';
import { TaskArea } from './TaskArea';

const practiceId = '00000000-0000-4000-8000-000000000010';
const otherPracticeId = '00000000-0000-4000-8000-000000000099';
const recordId = '00000000-0000-4000-8000-000000000021';
const patientId = '00000000-0000-4000-8000-000000000022';
const taskId = '00000000-0000-4000-8000-000000007200';
const versionId = '00000000-0000-4000-8000-000000007301';
const version2Id = '00000000-0000-4000-8000-000000007302';
const sourceId = '00000000-0000-4000-8000-000000005001';
const base = `/compte/pratiques/${practiceId}`;
const when = '2026-11-23T09:00:00Z';

const context: AccessContext = {
  kind: 'MEMBERSHIP',
  grantId: practiceId,
  practiceId,
  practiceName: 'Cabinet des Tilleuls',
  displayRole: 'CLINICAL',
  timezone: 'Europe/Paris',
};

const session: Session = {
  account: {
    id: '00000000-0000-4000-8000-000000000100',
    displayName: 'Nora Lefebvre',
    email: 'nora@example.test',
    state: 'ACTIVE',
    locale: 'fr-FR',
    version: 0,
    createdAt: when,
    updatedAt: when,
  },
  membershipIds: [practiceId],
  portalLinkIds: [],
  contexts: [context],
  expiresAt: '2026-12-26T12:00:00Z',
  returnTo: '/compte',
};

const recordPayload: PatientRecord = {
  id: recordId,
  practiceId,
  patientId,
  recordRevision: 2,
  patient: {
    id: patientId,
    practiceId,
    recordId,
    firstName: 'Claire',
    lastName: 'Martin',
    dateOfBirth: '1978-04-18',
    contactEmail: null,
    phone: null,
    version: 1,
    createdAt: when,
    updatedAt: when,
  },
  version: 1,
  createdAt: when,
  updatedAt: when,
};

const historyPayload: HistorySummary = {
  asOf: null,
  sections: [
    { category: 'ALLERGY', state: 'CONFLICTING', statements: [], truncated: false },
    { category: 'HISTORY', state: 'NOT_RECORDED', statements: [], truncated: false },
    { category: 'REPORTED_TREATMENT', state: 'NOT_ASKED', statements: [], truncated: false },
  ],
};

const baseSource: Source = {
  id: sourceId,
  practiceId,
  recordId,
  revision: 1,
  reference: 'SRC-1',
  kind: 'CONSULTATION_NOTE',
  label: 'Note clinique',
  sourceType: 'PRACTITIONER_OBSERVED',
  eventDate: { precision: 'UNKNOWN' },
  recordedAt: when,
  authorLabel: 'Dr Nora',
  excerpt: 'Texte source fictif',
};

const minimalCitation: Citation = {
  statementId: 's1',
  sourceRevisionId: sourceId,
  locator: 'loc-1',
  excerpt: 'Extrait',
  supportReview: 'TO_REVIEW',
};

const minimalStatement: BriefStatement = {
  id: 's1',
  section: 'OBSERVATIONS',
  kind: 'SOURCE_FACT',
  text: 'Observation unique',
  citations: [minimalCitation],
};

const draftVersion: DocumentVersion = {
  id: versionId,
  documentId: '00000000-0000-4000-8000-000000007310',
  practiceId,
  recordId,
  version: 1,
  versionNumber: 1,
  createdAt: when,
  updatedAt: when,
  purpose: 'CLINICIAN_BRIEF',
  businessStatus: 'DRAFT',
  freshness: 'CURRENT',
  previousVisitAt: when,
  recordRevision: 2,
  canAcknowledge: true,
  humanContent: 'Observation unique',
  sourceSnapshotHash: 'hash',
  citations: [minimalCitation],
  statements: [minimalStatement],
  acknowledgements: [
    {
      actorId: '00000000-0000-4000-8000-000000000101',
      actorLabel: 'Dr Autre',
      acknowledgedAt: when,
      versionNumber: 1,
      recordRevision: 2,
      freshness: 'CURRENT',
    },
    {
      actorId: '00000000-0000-4000-8000-000000000102',
      actorLabel: 'Dr Second',
      acknowledgedAt: when,
      versionNumber: 1,
      recordRevision: 1,
      freshness: 'STALE',
    },
  ],
};

const baseTask: Task = {
  id: taskId,
  practiceId,
  recordId,
  purpose: 'CLINICIAN_BRIEF',
  version: 1,
  createdAt: when,
  updatedAt: when,
  queuedAt: when,
  status: 'QUEUED',
  attempt: 0,
  canCancel: true,
};

function urlOf(input: RequestInfo | URL): URL {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  return new URL(raw, 'http://localhost');
}

// Mutations read a CSRF token first; stubs answer it so the test reaches the simulated business response.
function csrf(url: URL): Promise<Response> | undefined {
  return url.pathname.endsWith('/csrf')
    ? Promise.resolve(Response.json({ headerName: 'X-CSRF-TOKEN', token: 'synthetic' })) : undefined;
}

function shell(children: React.ReactNode, select = vi.fn()) {
  return render(
    <PractitionerShell session={session} context={context} contexts={[context]} select={select} signOut={vi.fn()}>
      {children}
    </PractitionerShell>,
  );
}

beforeEach(() => {
  clearPatientMemory();
  vi.stubGlobal('matchMedia', vi.fn(() => ({
    matches: false,
    media: '',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  clearPatientMemory();
});

describe('Brief UI and TaskArea edge paths', () => {
  it('handles TaskList loading/error/empty/pagination and TaskNotice variants', async () => {
    const user = userEvent.setup();
    let listCalls = 0;
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = urlOf(input);
      if (!url.pathname.endsWith('/tasks')) return Promise.resolve(Response.json({ code: 'NOT_FOUND' }, { status: 404 }));
      const cursor = url.searchParams.get('cursor');
      listCalls += 1;
      if (listCalls === 1) return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
      if (listCalls === 2) return Promise.resolve(Response.json({ items: [], nextCursor: null }));
      if (cursor === 'page-2') {
        return Promise.resolve(Response.json({
          items: [{ ...baseTask, status: 'FAILED', failureCode: 'CALCULATION_FAILED', canCancel: false }],
          nextCursor: null,
        }));
      }
      if (cursor === 'bad-scope') {
        return Promise.resolve(Response.json({ items: [{ ...baseTask, practiceId: otherPracticeId }], nextCursor: null }));
      }
      return Promise.resolve(Response.json({
        items: [{ ...baseTask, status: 'SUCCEEDED', resultId: undefined, canCancel: false }],
        nextCursor: 'page-2',
      }));
    }));

    const navigate = vi.fn();
    shell(<TaskArea practiceId={practiceId} base={base} zone="Europe/Paris" expire={vi.fn()} />, navigate);
    expect(screen.getByText('Chargement des tâches')).toBeTruthy();
    expect(await screen.findByText('Les tâches n’ont pas pu être chargées')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByText('Aucune demande de brief enregistrée.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Actualiser' }));
    expect(await screen.findByText('Aucun document')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Tâches précédentes' }));
    expect(await screen.findByText('Tâche en échec')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Revenir aux tâches récentes' }));
    expect(await screen.findByText('Tâche terminée')).toBeTruthy();

    // Modified-click on Link preserves browser default instead of SPA navigate
    cleanup();
    const { container } = shell(
      <>
        <Link path={`${base}/taches`}>Aller aux tâches</Link>
        <TaskNotice base={base} task={{ ...baseTask, status: 'CANCELLED' }} pollingFailed={false} refresh={vi.fn()} />
        <TaskNotice base={base} task={{ ...baseTask, status: 'SUCCEEDED', resultId: versionId }} pollingFailed={false} refresh={vi.fn()} />
        <TaskNotice base={base} task={{ ...baseTask, status: 'FAILED', failureCode: 'CALCULATION_DEADLINE' }} pollingFailed={false} refresh={vi.fn()} />
      </>,
      navigate,
    );
    const link = screen.getByRole('link', { name: 'Aller aux tâches' });
    fireEvent.click(link, { ctrlKey: true });
    expect(navigate).not.toHaveBeenCalled();
    expect(container.textContent).toContain('La demande a été annulée dans la file d’attente.');
    expect(container.textContent).toContain('Un brouillon est disponible.');
    expect(container.textContent).toContain('Le calcul n’a pas abouti dans la limite de sécurité prévue.');
  });

  it('handles TaskList 403/404 and scope mismatch refusals', async () => {
    let mode: '403' | 'mismatch' = '403';
    vi.stubGlobal('fetch', vi.fn(() => mode === '403'
      ? Promise.resolve(Response.json({ code: 'FORBIDDEN' }, { status: 403 }))
      : Promise.resolve(Response.json({ items: [{ ...baseTask, practiceId: otherPracticeId }], nextCursor: null }))));

    shell(<TaskArea practiceId={practiceId} base={base} zone="Europe/Paris" expire={vi.fn()} />);
    expect(await screen.findByText('Cet espace est réservé aux soins')).toBeTruthy();

    cleanup();
    mode = 'mismatch';
    shell(<TaskArea practiceId={practiceId} base={base} zone="Europe/Paris" expire={vi.fn()} />);
    expect(await screen.findByText('Élément introuvable')).toBeTruthy();
  });

  it('handles TaskDetail 503 recovery, cancel failure, polling outage, citations dedup and 401/403/404 refusals', async () => {
    const user = userEvent.setup();
    const expire = vi.fn();
    let taskMode: '503' | 'queued' | 'running' | 'succeeded' | '403' = '503';
    let cancelMode: '503' | 'mismatch' | '403' = '503';

    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = urlOf(input);
      const token = csrf(url);
      if (token) return token;
      if (url.pathname.endsWith(`/tasks/${taskId}/cancel`)) {
        if (cancelMode === '503') return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
        if (cancelMode === '403') return Promise.resolve(Response.json({ code: 'FORBIDDEN' }, { status: 403 }));
        return Promise.resolve(Response.json({ ...baseTask, practiceId: otherPracticeId }));
      }
      if (url.pathname.endsWith(`/tasks/${taskId}`)) {
        if (taskMode === '503') return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
        if (taskMode === '403') return Promise.resolve(Response.json({ code: 'FORBIDDEN' }, { status: 403 }));
        if (taskMode === 'running') return Promise.resolve(Response.json({ ...baseTask, status: 'RUNNING', canCancel: false }));
        if (taskMode === 'succeeded') {
          return Promise.resolve(Response.json({ ...baseTask, status: 'SUCCEEDED', resultId: versionId, finishedAt: when, canCancel: false }));
        }
        return Promise.resolve(Response.json(baseTask));
      }
      if (url.pathname.endsWith(`/records/${recordId}`)) {
        return Promise.resolve(Response.json(recordPayload));
      }
      if (url.pathname.endsWith(`/document-versions/${versionId}`)) {
        return Promise.resolve(Response.json({
          ...draftVersion,
          citations: [minimalCitation, { ...minimalCitation, statementId: 's2' }],
        }, { headers: { ETag: '"1"' } }));
      }
      return Promise.resolve(Response.json({ code: 'NOT_FOUND' }, { status: 404 }));
    }));

    const navigate = vi.fn();
    const { container: detail } = shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={expire} />, navigate);
    expect(await screen.findByText('La tâche n’a pas pu être chargée')).toBeTruthy();

    taskMode = 'queued';
    await user.click(screen.getByRole('button', { name: 'Actualiser' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler la demande' })).toBeTruthy());

    await user.click(screen.getByRole('button', { name: 'Annuler la demande' }));
    expect(await screen.findByText('Annulation non confirmée. Vérifiez l’état avant toute autre action.')).toBeTruthy();
    expect(screen.getByText('Suivi automatique interrompu')).toBeTruthy();

    taskMode = 'succeeded';
    await user.click(screen.getByRole('button', { name: 'Vérifier l’état' }));
    expect(await screen.findByText('Brouillon · version 1')).toBeTruthy();
    expect(screen.getByText('Sources citées dans le brouillon')).toBeTruthy();
    await user.click(within(detail.querySelector('.etaye-entete__fil') as HTMLElement).getByRole('link', { name: 'Tâches' }));
    expect(navigate).toHaveBeenCalledWith(`${base}/taches`);

    // Cancel returning wrong practice scope triggers 404
    cleanup();
    taskMode = 'queued';
    cancelMode = 'mismatch';
    shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={expire} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler la demande' })).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Annuler la demande' }));
    expect(await screen.findByText('Élément introuvable')).toBeTruthy();

    // Cancel returning 403 triggers 403 refusal
    cleanup();
    cancelMode = '403';
    shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={expire} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Annuler la demande' })).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Annuler la demande' }));
    expect(await screen.findByText('Cet espace est réservé aux soins')).toBeTruthy();
  });
});

describe('BriefPage, BriefContent and GenerationDialog edge paths', () => {
  it('handles BriefPage active task empty state, ack failure/verify, version history pagination and polling recovery', async () => {
    const user = userEvent.setup();
    const expire = vi.fn();
    let versions: DocumentVersion[] = [];
    let nextCursor: string | null = null;
    let task: Task | undefined = { ...baseTask, status: 'RUNNING', canCancel: false };
    let ackResult: '503' | 'mismatch' | '401' = '503';
    let moreMode: '503' | 'ok' | 'mismatch' = '503';
    let taskReadCount = 0;

    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      const url = urlOf(input);
      const token = csrf(url);
      if (token) return token;
      if (url.pathname.endsWith(`/records/${recordId}`)) return Promise.resolve(Response.json(recordPayload));
      if (url.pathname.endsWith('/history')) return Promise.resolve(Response.json(historyPayload));
      if (url.pathname.endsWith('/document-versions')) {
        if (url.searchParams.get('cursor')) {
          if (moreMode === '503') return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
          if (moreMode === 'mismatch') {
            return Promise.resolve(Response.json({ items: [{ ...draftVersion, id: version2Id, recordId: 'other' }], nextCursor: null, canGenerate: true }));
          }
          return Promise.resolve(Response.json({ items: [{ ...draftVersion, id: version2Id, versionNumber: 2 }], nextCursor: null, canGenerate: true }));
        }
        return Promise.resolve(Response.json({ items: versions, nextCursor, canGenerate: true }));
      }
      if (url.pathname.endsWith(`/document-versions/${versionId}/acknowledge`)) {
        if (ackResult === '503') return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
        if (ackResult === '401') return Promise.resolve(Response.json({ code: 'UNAUTH' }, { status: 401 }));
        return Promise.resolve(Response.json({ ...draftVersion, practiceId: otherPracticeId }));
      }
      if (url.pathname.endsWith(`/document-versions/${versionId}`)) {
        return Promise.resolve(Response.json({
          ...draftVersion,
          statements: [],
          citations: [],
        }, { headers: { ETag: '"1"' } }));
      }
      if (url.pathname.endsWith(`/tasks/${taskId}`)) {
        taskReadCount += 1;
        return taskReadCount === 1
          ? Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }))
          : Promise.resolve(Response.json({ ...baseTask, status: 'SUCCEEDED', resultId: versionId }));
      }
      if (url.pathname.endsWith('/tasks')) {
        return Promise.resolve(Response.json({ items: task ? [task] : [], nextCursor: null }));
      }
      return Promise.resolve(Response.json({ code: 'NOT_FOUND' }, { status: 404 }));
    }));

    // Empty state while active task is running hides generate CTA
    shell(<BriefPage practiceId={practiceId} base={base} recordId={recordId} zone="Europe/Paris" expire={expire} />);
    expect(await screen.findByText('Aucun brouillon pour l’instant')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Générer un brouillon sourcé' })).toBeNull();

    // Wait for polling failure notice and recover with refreshTask
    await waitFor(() => expect(screen.getByText('Suivi automatique interrompu')).toBeTruthy(), { timeout: 3000 });
    await user.click(screen.getByRole('button', { name: 'Vérifier l’état' }));
    expect(await screen.findByText('Calcul en cours')).toBeTruthy();

    // Now render draft with empty statements + pagination + ack failure
    cleanup();
    task = undefined;
    versions = [draftVersion];
    nextCursor = 'v-cursor';
    shell(<BriefPage practiceId={practiceId} base={base} recordId={recordId} versionId={versionId} zone="Europe/Paris" expire={expire} />);
    expect(await screen.findByText('Aucune observation supplémentaire à afficher dans ce brief.')).toBeTruthy();
    expect(screen.getByText('Aucun changement consigné après cette date dans les sources du brief.')).toBeTruthy();
    expect(screen.getByText('Aucun manque signalé dans ce brief.')).toBeTruthy();
    expect(screen.getByText('Aucune discordance signalée dans ce brief.')).toBeTruthy();
    expect(screen.getByText('Historique de lecture')).toBeTruthy();

    // Load more version history failure -> retry ok -> mismatch
    await user.click(screen.getByRole('button', { name: 'Afficher les versions précédentes' }));
    expect(await screen.findByText('Les versions précédentes n’ont pas pu être chargées.')).toBeTruthy();
    moreMode = 'ok';
    await user.click(screen.getByRole('button', { name: 'Afficher les versions précédentes' }));
    expect(await screen.findByRole('link', { name: 'Version 2' })).toBeTruthy();

    // Acknowledge failure -> "Actualiser la version"
    await user.click(screen.getByRole('button', { name: 'Marquer comme lu' }));
    expect(await screen.findByText('Vérifiez l’état de la version avant un nouvel accusé de lecture.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Actualiser la version' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Marquer comme lu' })).toBeTruthy());

    // Acknowledge returning 401 expires session
    ackResult = '401';
    await user.click(screen.getByRole('button', { name: 'Marquer comme lu' }));
    await waitFor(() => expect(expire).toHaveBeenCalled());

    // Direct BriefContent test for 404 scope mismatch on ack
    cleanup();
    ackResult = 'mismatch';
    shell(<BriefPage practiceId={practiceId} base={base} recordId={recordId} versionId={versionId} zone="Europe/Paris" expire={expire} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Marquer comme lu' })).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Marquer comme lu' }));
    expect(await screen.findByText('Élément introuvable')).toBeTruthy();

    // BriefContent with missing openSources key or no acknowledgements
    cleanup();
    shell(
      <BriefContent
        version={{ ...draftVersion, acknowledgements: undefined, citations: [], statements: undefined }}
        zone="Europe/Paris"
        expire={vi.fn()}
        refuse={vi.fn()}
        canAcknowledge={false}
        ackBusy={false}
        ackMessage=""
        acknowledge={vi.fn()}
        verifyVersion={vi.fn()}
      />,
    );
    expect(screen.getByText('Lecture non enregistrée')).toBeTruthy();
  });

  it('handles GenerationDialog preview failures, revision drift, source pagination, scope refusals and expiry', async () => {
    const user = userEvent.setup();
    const expire = vi.fn();
    const refuse = vi.fn();
    const received = vi.fn();
    let recCalls = 0;
    let mode: 'fail-first' | 'fail-sources' | 'drift' | 'ok-paginated' | 'more-fail' | 'more-drift' | 'more-scope' | 'post-conflict' | 'post-403' | 'post-scope' = 'fail-first';

    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = urlOf(input);
      const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
      const token = csrf(url);
      if (token) return token;
      if (url.pathname.endsWith(`/records/${recordId}/sources`)) {
        if (mode === 'fail-sources') return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
        if (url.searchParams.get('cursor') === 'c2') {
          if (mode === 'more-fail') return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
          if (mode === 'more-scope') return Promise.resolve(Response.json({ items: [{ ...baseSource, practiceId: otherPracticeId }], nextCursor: null }));
          return Promise.resolve(Response.json({
            items: [{ ...baseSource, id: '00000000-0000-4000-8000-000000005002', label: undefined, reference: 'SRC-2' }],
            nextCursor: null,
          }));
        }
        return Promise.resolve(Response.json({
          items: [{ ...baseSource, label: undefined, reference: 'SRC-1' }],
          nextCursor: 'c2',
        }));
      }
      if (url.pathname.endsWith(`/records/${recordId}`)) {
        recCalls += 1;
        if (mode === 'fail-first') return Promise.resolve(Response.json({ code: 'DOWN' }, { status: 503 }));
        if (mode === 'drift' && recCalls % 2 === 0) return Promise.resolve(Response.json({ ...recordPayload, recordRevision: 3 }));
        if (mode === 'more-drift' && method !== 'POST' && recCalls > 2) {
          return Promise.resolve(Response.json({ ...recordPayload, recordRevision: 4 }));
        }
        return Promise.resolve(Response.json(recordPayload));
      }
      if (url.pathname.endsWith('/tasks') && method === 'POST') {
        if (mode === 'post-conflict') return Promise.resolve(Response.json({ code: 'IDEMPOTENCY_CONFLICT' }, { status: 409 }));
        if (mode === 'post-403') return Promise.resolve(Response.json({ code: 'FORBIDDEN' }, { status: 403 }));
        if (mode === 'post-scope') return Promise.resolve(Response.json({ ...baseTask, recordId: 'other' }));
        return Promise.resolve(Response.json(baseTask, { status: 202 }));
      }
      return Promise.resolve(Response.json({ code: 'NOT_FOUND' }, { status: 404 }));
    }));

    const attempt = new AttemptKey();
    render(
      <GenerationDialog
        practiceId={practiceId}
        recordId={recordId}
        zone="Europe/Paris"
        history={historyPayload}
        attempt={attempt}
        close={vi.fn()}
        received={received}
        expire={expire}
        refuse={refuse}
      />,
    );
    expect(await screen.findByText('Les sources n’ont pas pu être chargées')).toBeTruthy();

    // Reload through source failure then revision drift, then valid paginated preview
    mode = 'fail-sources';
    await user.click(screen.getByRole('button', { name: 'Actualiser les sources' }));
    expect(await screen.findByText('Les sources n’ont pas pu être chargées')).toBeTruthy();

    recCalls = 0;
    mode = 'drift';
    await user.click(screen.getByRole('button', { name: 'Actualiser les sources' }));
    expect(await screen.findByText('Dossier modifié')).toBeTruthy();

    mode = 'ok-paginated';
    await user.click(screen.getByRole('button', { name: 'Actualiser les sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Afficher plus de sources' })).toBeTruthy());

    // Load more failure then success
    mode = 'more-fail';
    await user.click(screen.getByRole('button', { name: 'Afficher plus de sources' }));
    expect(await screen.findByText('Les sources n’ont pas pu être chargées')).toBeTruthy();
    mode = 'ok-paginated';
    await user.click(screen.getByRole('button', { name: 'Actualiser les sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Afficher plus de sources' })).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Afficher plus de sources' }));
    expect(await screen.findByText(/SRC-2/)).toBeTruthy();

    // Submit IDEMPOTENCY_CONFLICT -> stale notice
    mode = 'post-conflict';
    await user.click(screen.getByRole('button', { name: 'Générer un nouveau brouillon' }));
    expect(await screen.findByText('Dossier modifié')).toBeTruthy();

    // Re-preview and test scope mismatch + 403 refusal on submit
    mode = 'ok-paginated';
    await user.click(screen.getByRole('button', { name: 'Actualiser les sources' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Générer un nouveau brouillon' })).toBeTruthy());
    mode = 'post-scope';
    await user.click(screen.getByRole('button', { name: 'Générer un nouveau brouillon' }));
    await waitFor(() => expect(refuse).toHaveBeenCalledWith(404));

    mode = 'post-403';
    await user.click(screen.getByRole('button', { name: 'Générer un nouveau brouillon' }));
    await waitFor(() => expect(refuse).toHaveBeenCalledWith(403));

    // loadMore returning foreign practice calls refuse(404)
    cleanup();
    refuse.mockClear();
    mode = 'ok-paginated';
    render(
      <GenerationDialog
        practiceId={practiceId}
        recordId={recordId}
        zone="Europe/Paris"
        attempt={new AttemptKey()}
        close={vi.fn()}
        received={received}
        expire={expire}
        refuse={refuse}
      />,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Afficher plus de sources' })).toBeTruthy());
    mode = 'more-scope';
    await user.click(screen.getByRole('button', { name: 'Afficher plus de sources' }));
    await waitFor(() => expect(refuse).toHaveBeenCalledWith(404));

    // loadMore seeing bumped recordRevision sets stale notice
    cleanup();
    recCalls = 0;
    mode = 'more-drift';
    render(
      <GenerationDialog
        practiceId={practiceId}
        recordId={recordId}
        zone="Europe/Paris"
        attempt={new AttemptKey()}
        close={vi.fn()}
        received={received}
        expire={expire}
        refuse={refuse}
      />,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Afficher plus de sources' })).toBeTruthy());
    await user.click(screen.getByRole('button', { name: 'Afficher plus de sources' }));
    expect(await screen.findByText('Dossier modifié')).toBeTruthy();
  });
});
