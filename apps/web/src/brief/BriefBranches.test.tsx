// @vitest-environment jsdom
// Business branches of the clinician brief UI: practice/record scope checks, refusals (401/403/404), request expiry,
// quota and stale-watermark outcomes. Responses mimic the documented contract (409 STALE_RECORD_REVISION,
// 409 IDEMPOTENCY_CONFLICT, 429 quota, 503 outage). All people and data are synthetic.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AccessContext, BriefStatement, Citation, DocumentVersion, HistorySummary, Record as PatientRecord, SectionState, Session, Source, Task,
} from '../api/generated/types.gen';
import { AttemptKey } from '../patients/attempt-key';
import { clearPatientMemory } from '../patients/memory';
import { PractitionerShell } from '../patients/PractitionerShell';
import { BriefContent } from './BriefContent';
import { BriefPage } from './BriefPage';
import { Link } from './BriefUi';
import { GenerationDialog } from './GenerationDialog';
import { TaskArea } from './TaskArea';

const practiceId = '00000000-0000-4000-8000-000000000010';
const otherPracticeId = '00000000-0000-4000-8000-000000000099';
const recordId = '00000000-0000-4000-8000-000000000021';
const patientId = '00000000-0000-4000-8000-000000000022';
const taskId = '00000000-0000-4000-8000-000000007200';
const versionId = '00000000-0000-4000-8000-000000007301';
const sourceId = '00000000-0000-4000-8000-000000005001';
const base = `/compte/pratiques/${practiceId}`;
const when = '2026-11-23T09:00:00Z';

const context: AccessContext = {
  kind: 'MEMBERSHIP', grantId: practiceId, practiceId, practiceName: 'Cabinet des Tilleuls', displayRole: 'CLINICAL', timezone: 'Europe/Paris',
};
const session: Session = {
  account: {
    id: '00000000-0000-4000-8000-000000000100', displayName: 'Nora Lefebvre', email: 'nora@example.test', state: 'ACTIVE',
    locale: 'fr-FR', version: 0, createdAt: when, updatedAt: when,
  },
  membershipIds: [practiceId], portalLinkIds: [], contexts: [context], expiresAt: '2026-12-26T12:00:00Z', returnTo: '/compte',
};
const record: PatientRecord = {
  id: recordId, practiceId, patientId, recordRevision: 2,
  patient: {
    id: patientId, practiceId, recordId, firstName: 'Claire', lastName: 'Martin', dateOfBirth: '1978-04-18',
    contactEmail: null, phone: null, version: 1, createdAt: when, updatedAt: when,
  },
  version: 1, createdAt: when, updatedAt: when,
};
// The server always returns the three categories, in this order.
function summary(allergy: SectionState, others: SectionState = 'PRESENT'): HistorySummary {
  return {
    asOf: null,
    sections: [
      { category: 'ALLERGY', state: allergy, statements: [], truncated: false },
      { category: 'HISTORY', state: others, statements: [], truncated: false },
      { category: 'REPORTED_TREATMENT', state: others, statements: [], truncated: false },
    ],
  };
}
const history = summary('PRESENT');
const source: Source = {
  id: sourceId, practiceId, recordId, revision: 1, reference: 'SRC-1', kind: 'CONSULTATION_NOTE', label: 'Note clinique',
  sourceType: 'PRACTITIONER_OBSERVED', eventDate: { precision: 'UNKNOWN' }, recordedAt: when, authorLabel: 'Dr Nora', excerpt: 'Texte fictif',
};
const citation: Citation = { statementId: 's1', sourceRevisionId: sourceId, locator: 'loc-1', excerpt: 'Extrait', supportReview: 'TO_REVIEW' };
const statement: BriefStatement = { id: 's1', section: 'OBSERVATIONS', kind: 'SOURCE_FACT', text: 'Observation unique', citations: [citation] };
const draft: DocumentVersion = {
  id: versionId, documentId: '00000000-0000-4000-8000-000000007310', practiceId, recordId, version: 1, versionNumber: 1,
  createdAt: when, updatedAt: when, purpose: 'CLINICIAN_BRIEF', businessStatus: 'DRAFT', freshness: 'CURRENT', previousVisitAt: when,
  recordRevision: 2, canAcknowledge: true, humanContent: 'Observation unique', sourceSnapshotHash: 'hash',
  citations: [citation], statements: [statement], acknowledgements: [],
};
const task: Task = {
  id: taskId, practiceId, recordId, purpose: 'CLINICIAN_BRIEF', version: 1, createdAt: when, updatedAt: when, queuedAt: when,
  status: 'RUNNING', attempt: 0, canCancel: false,
};

type Handler = (url: URL, method: string) => Response | undefined;

function stub(handler: Handler = () => undefined) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, 'http://localhost');
    const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
    calls.push(`${method} ${url.pathname}`);
    const response = handler(url, method) ?? defaults(url, method);
    return Promise.resolve(response);
  }));
  return calls;
}

function defaults(url: URL, method: string): Response {
  const path = url.pathname;
  if (path.endsWith('/csrf')) return Response.json({ headerName: 'X-CSRF-TOKEN', token: 'synthetic' });
  if (path.endsWith(`/records/${recordId}/sources`)) return Response.json({ items: [source], nextCursor: null });
  if (path.endsWith(`/records/${recordId}`)) return Response.json(record);
  if (path.endsWith('/history')) return Response.json(history);
  if (path.endsWith(`/document-versions/${versionId}`)) return Response.json(draft, { headers: { ETag: '"1"' } });
  if (path.endsWith('/document-versions')) return Response.json({ items: [draft], nextCursor: null, canGenerate: true });
  if (path.endsWith('/tasks') && method === 'POST') return Response.json({ ...task, status: 'QUEUED' }, { status: 202 });
  if (path.endsWith(`/tasks/${taskId}`)) return Response.json(task);
  if (path.endsWith('/tasks')) return Response.json({ items: [], nextCursor: null });
  return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
}

function shell(children: React.ReactNode, select = vi.fn()) {
  return render(
    <PractitionerShell session={session} context={context} contexts={[context]} select={select} signOut={vi.fn()}>
      {children}
    </PractitionerShell>,
  );
}

const page = (versionId?: string) =>
  <BriefPage practiceId={practiceId} base={base} recordId={recordId} versionId={versionId} zone="Europe/Paris" expire={vi.fn()} />;

beforeEach(() => {
  clearPatientMemory();
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, media: '', addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  clearPatientMemory();
});

describe('BriefPage scope and refusals', () => {
  const foreign: Array<[string, Handler, string]> = [
    ['a record of another id', (url) => url.pathname.endsWith(`/records/${recordId}`)
      ? Response.json({ ...record, id: '00000000-0000-4000-8000-000000000098' }) : undefined, 'Élément introuvable'],
    ['a record of another practice', (url) => url.pathname.endsWith(`/records/${recordId}`)
      ? Response.json({ ...record, practiceId: otherPracticeId }) : undefined, 'Élément introuvable'],
    ['a version list holding another record', (url) => url.pathname.endsWith('/document-versions')
      ? Response.json({ items: [{ ...draft, recordId: '00000000-0000-4000-8000-000000000098' }], nextCursor: null, canGenerate: true })
      : undefined, 'Élément introuvable'],
    ['a task list holding another record', (url) => url.pathname.endsWith('/tasks')
      ? Response.json({ items: [{ ...task, recordId: '00000000-0000-4000-8000-000000000098' }], nextCursor: null }) : undefined,
    'Élément introuvable'],
    ['a version that is no longer a draft', (url) => url.pathname.endsWith(`/document-versions/${versionId}`)
      ? Response.json({ ...draft, businessStatus: 'PUBLISHED' }, { headers: { ETag: '"1"' } }) : undefined, 'Élément introuvable'],
    ['a forbidden history read', (url) => url.pathname.endsWith('/history')
      ? Response.json({ code: 'FORBIDDEN' }, { status: 403 }) : undefined, 'Cet espace est réservé aux soins'],
  ];

  it.each(foreign)('shows the refusal page for %s', async (_name, handler, heading) => {
    stub(handler);
    shell(page());
    expect(await screen.findByText(heading)).toBeTruthy();
    expect(screen.queryByText('Brouillon calculé · version 1')).toBeNull();
  });

  it('recovers from a version outage through the retry action', async () => {
    const user = userEvent.setup();
    let outage = true;
    stub((url) => outage && url.pathname.endsWith('/document-versions')
      ? Response.json({ code: 'DOWN' }, { status: 503 }) : undefined);
    shell(page());
    expect(await screen.findByText('Le brief n’a pas pu être chargé')).toBeTruthy();
    outage = false;
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Brouillon calculé · version 1')).toBeTruthy();
  });

  it('reports a reused request instead of a second task, and warns about an existing version', async () => {
    const user = userEvent.setup();
    const calls = stub((url, method) => url.pathname.endsWith('/tasks') && method === 'POST'
      ? Response.json({ ...task, reused: true }, { status: 202 }) : undefined);
    shell(page());
    await user.click(await screen.findByRole('button', { name: 'Générer un brouillon sourcé' }));
    expect(await screen.findByText('Brief v1 déjà disponible')).toBeTruthy();
    await user.click(await screen.findByRole('button', { name: 'Générer un nouveau brouillon' }));
    expect(await screen.findByText('Demande déjà enregistrée')).toBeTruthy();
    expect(calls.filter((call) => call.startsWith('POST') && call.endsWith('/tasks'))).toHaveLength(1);
  });

  it('does not offer a new request while the task list cannot be read, and recovers on verification', async () => {
    const user = userEvent.setup();
    let outage = true;
    stub((url) => {
      if (url.pathname.endsWith('/tasks')) return outage ? Response.json({ code: 'DOWN' }, { status: 503 }) : Response.json({ items: [], nextCursor: null });
      if (url.pathname.endsWith('/document-versions') && !url.pathname.includes(versionId)) {
        return Response.json({ items: [], nextCursor: null, canGenerate: true });
      }
      return undefined;
    });
    shell(page());
    expect(await screen.findByText('Le suivi des demandes n’a pas pu être chargé')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Générer un brouillon sourcé' })).toBeNull();
    outage = false;
    await user.click(screen.getByRole('button', { name: 'Vérifier l’état' }));
    expect(await screen.findByRole('button', { name: 'Générer un brouillon sourcé' })).toBeTruthy();
    expect(screen.queryByText('Le suivi des demandes n’a pas pu être chargé')).toBeNull();
  });

  it('shows the produced draft instead of "no brief yet" once the polled task succeeds', async () => {
    let finished = false;
    stub((url) => {
      if (url.pathname.endsWith(`/tasks/${taskId}`)) {
        finished = true;
        return Response.json({ ...task, status: 'SUCCEEDED', resultId: versionId, finishedAt: when });
      }
      if (url.pathname.endsWith('/tasks')) return Response.json({ items: [task], nextCursor: null });
      if (url.pathname.endsWith('/document-versions') && !url.pathname.includes(versionId)) {
        return Response.json({ items: finished ? [draft] : [], nextCursor: null, canGenerate: true });
      }
      return undefined;
    });
    shell(page());
    expect(await screen.findByText('Aucun brouillon pour l’instant')).toBeTruthy();
    expect(await screen.findByText('Brouillon calculé · version 1', undefined, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText('Pas encore de brief')).toBeNull();
    expect(screen.queryByText('Aucun brouillon pour l’instant')).toBeNull();
  }, 10000);

  it('offers generation when no brief exists yet and no task is active', async () => {
    stub((url) => url.pathname.endsWith('/document-versions') && !url.pathname.includes(versionId)
      ? Response.json({ items: [], nextCursor: null, canGenerate: true }) : undefined);
    shell(page());
    expect(await screen.findByText('Pas encore de brief')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Générer un brouillon sourcé' })).toBeTruthy();
  });
});

describe('GenerationDialog refusals, quota and expiry', () => {
  function open(extra: Partial<Parameters<typeof GenerationDialog>[0]> = {}) {
    const props = { expire: vi.fn(), refuse: vi.fn(), received: vi.fn(), close: vi.fn() };
    render(<GenerationDialog practiceId={practiceId} recordId={recordId} zone="Europe/Paris" attempt={new AttemptKey()}
      {...props} {...extra} />);
    return props;
  }

  const preview: Array<[string, (url: URL, count: number) => Response | undefined, 'expire' | 403 | 404 | 'preview']> = [
    ['an expired session on the first record read', (url) => url.pathname.endsWith(`/records/${recordId}`)
      ? Response.json({ code: 'UNAUTH' }, { status: 401 }) : undefined, 'expire'],
    ['a forbidden first record read', (url) => url.pathname.endsWith(`/records/${recordId}`)
      ? Response.json({ code: 'FORBIDDEN' }, { status: 403 }) : undefined, 403],
    ['a first record of another practice', (url) => url.pathname.endsWith(`/records/${recordId}`)
      ? Response.json({ ...record, practiceId: otherPracticeId }) : undefined, 404],
    ['forbidden sources', (url) => url.pathname.endsWith('/sources')
      ? Response.json({ code: 'FORBIDDEN' }, { status: 403 }) : undefined, 403],
    ['sources of another record', (url) => url.pathname.endsWith('/sources')
      ? Response.json({ items: [{ ...source, recordId: '00000000-0000-4000-8000-000000000098' }], nextCursor: null }) : undefined, 404],
    ['an outage on the closing record read', (url, count) => url.pathname.endsWith(`/records/${recordId}`) && count === 2
      ? Response.json({ code: 'DOWN' }, { status: 503 }) : undefined, 'preview'],
    ['a forbidden closing record read', (url, count) => url.pathname.endsWith(`/records/${recordId}`) && count === 2
      ? Response.json({ code: 'FORBIDDEN' }, { status: 403 }) : undefined, 403],
    ['a closing record of another practice', (url, count) => url.pathname.endsWith(`/records/${recordId}`) && count === 2
      ? Response.json({ ...record, practiceId: otherPracticeId }) : undefined, 404],
  ];

  it.each(preview)('handles %s while previewing the sources', async (_name, handler, expected) => {
    let reads = 0;
    stub((url) => {
      if (url.pathname.endsWith(`/records/${recordId}`)) reads += 1;
      return handler(url, reads);
    });
    const props = open();
    if (expected === 'preview') expect(await screen.findByText('Les sources n’ont pas pu être chargées')).toBeTruthy();
    else if (expected === 'expire') await waitFor(() => expect(props.expire).toHaveBeenCalled());
    else await waitFor(() => expect(props.refuse).toHaveBeenCalledWith(expected));
    expect(screen.queryByRole('button', { name: 'Générer un nouveau brouillon' })).toBeNull();
  });

  const submit: Array<[string, Response, string, string?]> = [
    ['the cabinet quota', Response.json({ code: 'RATE_LIMITED' }, { status: 429 }), 'Limite de calcul atteinte'],
    ['an outage', Response.json({ code: 'DOWN' }, { status: 503 }), 'Envoi non confirmé', 'Renvoyer la même demande'],
    ['a stale watermark', Response.json({ code: 'STALE_RECORD_REVISION' }, { status: 409 }), 'Dossier modifié', 'Actualiser les sources'],
  ];

  it.each(submit)('reports %s without publishing anything', async (_name, response, title, action) => {
    const user = userEvent.setup();
    stub((url, method) => url.pathname.endsWith('/tasks') && method === 'POST' ? response.clone() : undefined);
    const props = open();
    await user.click(await screen.findByRole('button', { name: 'Générer un nouveau brouillon' }));
    expect(await screen.findByText(title)).toBeTruthy();
    expect(props.received).not.toHaveBeenCalled();
    if (action) expect(screen.getByRole('button', { name: action })).toBeTruthy();
  });

  it('refuses to replay a request older than the 24 hour receipt window', async () => {
    const user = userEvent.setup();
    const calls = stub();
    const old = { body: '{}', key: 'synthetic-key', sentAt: Date.now() - 25 * 60 * 60 * 1000 };
    open({ attempt: new AttemptKey(undefined, old) });
    await user.click(await screen.findByRole('button', { name: 'Générer un nouveau brouillon' }));
    // An unchanged record must not be reported as modified: the receipt window is what ended.
    expect(await screen.findByText('Délai de reprise dépassé')).toBeTruthy();
    expect(screen.queryByText('Dossier modifié')).toBeNull();
    expect(screen.getByRole('button', { name: 'Actualiser les sources' })).toBeTruthy();
    expect(calls.some((call) => call.startsWith('POST') && call.endsWith('/tasks'))).toBe(false);
  });

  it.each<[string, HistorySummary, string[], string[]]>([
    ['missing data', summary('NOT_RECORDED'), ['Certaines informations sont manquantes.'], ['discordantes']],
    ['conflicting statements', summary('CONFLICTING'), ['déclarations discordantes'], ['manquantes']],
  ])('lists only the points to clarify for %s', async (_name, value, present, absent) => {
    stub();
    open({ history: value });
    expect(await screen.findByText('Points à préciser')).toBeTruthy();
    const text = document.body.textContent ?? '';
    present.forEach((value) => expect(text).toContain(value));
    absent.forEach((value) => expect(text).not.toContain(value));
  });

  it('shows no clarification notice when the history is complete', async () => {
    stub();
    open({ history });
    await screen.findByRole('button', { name: 'Générer un nouveau brouillon' });
    expect(screen.queryByText('Points à préciser')).toBeNull();
  });
});

describe('TaskArea detail scope, polling refusals and citations', () => {
  it('shows a failed task with its safety-deadline explanation and no cancel action', async () => {
    stub((url) => url.pathname.endsWith(`/tasks/${taskId}`)
      ? Response.json({ ...task, status: 'FAILED', failureCode: 'CALCULATION_DEADLINE', canCancel: false }) : undefined);
    shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={vi.fn()} />);
    expect(await screen.findByText('Le calcul a échoué')).toBeTruthy();
    expect(screen.getByText('Le calcul n’a pas abouti dans la limite de sécurité prévue.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Annuler la demande' })).toBeNull();
    expect(screen.getByText('Aucun document')).toBeTruthy();
  });

  it.each<[string, (url: URL) => Response | undefined, string]>([
    ['the record', (url) => url.pathname.endsWith(`/records/${recordId}`) ? Response.json({ code: 'DOWN' }, { status: 503 }) : undefined,
      'Le dossier n’a pas pu être chargé'],
    ['the produced draft', (url) => url.pathname.endsWith(`/document-versions/${versionId}`)
      ? Response.json({ code: 'DOWN' }, { status: 503 }) : undefined, 'Le brouillon n’a pas pu être chargé'],
  ])('keeps the task visible and offers a retry when %s cannot be read', async (_name, failing, title) => {
    const user = userEvent.setup();
    let outage = true;
    stub((url) => {
      if (url.pathname.endsWith(`/tasks/${taskId}`)) return Response.json({ ...task, status: 'SUCCEEDED', resultId: versionId, finishedAt: when });
      return outage ? failing(url) : undefined;
    });
    shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={vi.fn()} />);
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.getByText('Tâche terminée')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Ouvrir le résultat' }).length).toBeGreaterThan(0);
    outage = false;
    await user.click(screen.getByRole('button', { name: 'Actualiser' }));
    await waitFor(() => expect(screen.queryByText(title)).toBeNull());
  });

  it('refuses a task whose record belongs to another practice', async () => {
    stub((url) => url.pathname.endsWith(`/records/${recordId}`) ? Response.json({ ...record, practiceId: otherPracticeId }) : undefined);
    shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={vi.fn()} />);
    expect(await screen.findByText('Élément introuvable')).toBeTruthy();
  });

  it('refuses a produced draft that belongs to another practice', async () => {
    stub((url) => {
      if (url.pathname.endsWith(`/tasks/${taskId}`)) return Response.json({ ...task, status: 'SUCCEEDED', resultId: versionId });
      if (url.pathname.endsWith(`/document-versions/${versionId}`)) return Response.json({ ...draft, practiceId: otherPracticeId });
      return undefined;
    });
    shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={vi.fn()} />);
    expect(await screen.findByText('Élément introuvable')).toBeTruthy();
  });

  it.each<[number, string]>([[401, 'expire'], [403, 'Cet espace est réservé aux soins'], [404, 'Élément introuvable']])(
    'ends polling on a %s answer',
    async (status, expected) => {
      let reads = 0;
      stub((url) => {
        if (!url.pathname.endsWith(`/tasks/${taskId}`)) return undefined;
        reads += 1;
        return reads === 1 ? Response.json(task) : Response.json({ code: 'X' }, { status });
      });
      const expire = vi.fn();
      shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={expire} />);
      expect(await screen.findByText('Calcul en cours')).toBeTruthy();
      if (expected === 'expire') await waitFor(() => expect(expire).toHaveBeenCalled(), { timeout: 4000 });
      else expect(await screen.findByText(expected, undefined, { timeout: 4000 })).toBeTruthy();
    },
    10000,
  );

  it('labels cited sources by label, reference or locator, with the recording date when known', async () => {
    const second = '00000000-0000-4000-8000-000000005002';
    const third = '00000000-0000-4000-8000-000000005003';
    stub((url) => {
      if (url.pathname.endsWith(`/tasks/${taskId}`)) return Response.json({ ...task, status: 'SUCCEEDED', resultId: versionId, finishedAt: when });
      if (url.pathname.endsWith(`/document-versions/${versionId}`)) {
        return Response.json({
          ...draft,
          citations: [
            { ...citation, sourceLabel: 'Note clinique', sourceRecordedAt: when },
            { ...citation, sourceRevisionId: second, sourceReference: 'SRC-2' },
            { ...citation, sourceRevisionId: third, locator: 'loc-3' },
          ],
        }, { headers: { ETag: '"1"' } });
      }
      return undefined;
    });
    shell(<TaskArea practiceId={practiceId} base={base} taskId={taskId} zone="Europe/Paris" expire={vi.fn()} />);
    expect(await screen.findByText('Sources citées dans le brouillon')).toBeTruthy();
    const list = (await screen.findByText(/Note clinique/)).closest('ul') as HTMLElement;
    expect(list.querySelectorAll('li')).toHaveLength(3);
    expect(list.textContent).toContain('enregistré le');
    expect(list.textContent).toContain('SRC-2');
    expect(list.textContent).toContain('loc-3');
  });
});

describe('BriefContent states and Link modifiers', () => {
  const props = {
    zone: 'Europe/Paris', expire: vi.fn(), refuse: vi.fn(), canAcknowledge: true, ackBusy: false, ackMessage: '',
    acknowledge: vi.fn(), verifyVersion: vi.fn(),
  };

  it('keeps the original sources of a stale brief visible and flags reads made on a modified record', () => {
    stub();
    const changes: BriefStatement = { id: 's2', section: 'CHANGES', kind: 'SOURCE_FACT', text: 'Changement consigné', citations: [] };
    const missing: BriefStatement = { id: 's3', section: 'GAPS', kind: 'MISSING_INFORMATION', text: 'Allergies non renseignées', citations: [] };
    const cited: Citation = {
      ...citation, sourceReference: 'SRC-1', sourceLabel: 'Note clinique', sourceRecordedAt: when, sourceEventDate: { precision: 'DATE', date: '2026-11-01' },
    };
    shell(<BriefContent {...props} version={{
      ...draft, freshness: 'STALE', canAcknowledge: false, citations: [cited], statements: [{ ...statement, citations: [cited] }, changes, missing],
      acknowledgements: [{
        actorId: '00000000-0000-4000-8000-000000000101', actorLabel: 'Dr Autre', acknowledgedAt: when, versionNumber: 1, recordRevision: 1,
        freshness: 'STALE',
      }],
    }} />);
    expect(screen.getByText('Dossier modifié depuis le calcul')).toBeTruthy();
    expect(screen.getByText('Sources modifiées depuis le calcul')).toBeTruthy();
    expect(screen.getByText('Changement consigné')).toBeTruthy();
    expect(screen.getByText('Manquant')).toBeTruthy();
    expect(screen.getAllByLabelText('Source 1 : SRC-1').length).toBeGreaterThan(0);
    expect(screen.getByText(/dossier déjà modifié lors de la lecture/)).toBeTruthy();
    expect(screen.getByText(/Dossier modifié lors de la lecture/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Marquer comme lu' })).toBeNull();
  });

  it('does not claim that nothing changed when the brief was cut by its limits', () => {
    stub();
    const limit: BriefStatement = {
      id: 's9', section: 'GAPS', kind: 'MISSING_INFORMATION', text: '3 élément(s) écarté(s) par la limite du brief.',
      basis: 'BRIEF_LIMIT_REACHED', citations: [],
    };
    shell(<BriefContent {...props} version={{ ...draft, statements: [statement, limit] }} />);
    expect(screen.getByText(/la limite du brief a pu en écarter/)).toBeTruthy();
    expect(screen.queryByText('Aucun changement consigné après cette date dans les sources du brief.')).toBeNull();
  });

  it('keeps the default browser behaviour for modified clicks and navigates on a plain click', () => {
    const navigate = vi.fn();
    shell(<Link path={`${base}/taches`}>Aller aux tâches</Link>, navigate);
    const link = screen.getByRole('link', { name: 'Aller aux tâches' });
    for (const modifier of [{ metaKey: true }, { altKey: true }, { shiftKey: true }]) fireEvent.click(link, modifier);
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledWith(`${base}/taches`);
  });
});
