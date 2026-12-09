import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { accountApi, type AccountResult } from '../api/browser';
import type { DocumentVersion, Task } from '../api/generated/types.gen';
import { AttemptKey } from '../patients/attempt-key';
import { EntryHeader, Notice, patientName } from '../patients/patient-ui';
import { useShell } from '../patients/PractitionerShell';
import { patientsPath, recordPath } from '../patients/routes';
import { RecordIdentity } from '../record/RecordPage';
import { useRemote } from '../record/remote';
import { BriefContent } from './BriefContent';
import { AccessDenied, DateTime, Link, Loading, Panel, reportRefusal, TaskNotice } from './BriefUi';
import { briefBelongsTo, invalidScope, isActiveTask, taskBelongsTo } from './brief-model';
import { GenerationDialog } from './GenerationDialog';
import { briefPath, tasksPath } from './routes';
import { useTaskPolling } from './use-task-polling';

export function BriefPage({ practiceId, base, recordId, versionId, zone, expire }: {
  practiceId: string; base: string; recordId: string; versionId?: string; zone: string; expire: () => void;
}) {
  const { bannerSlot, navigate } = useShell();
  const [refusal, refuse] = useState<403 | 404>();
  const [dialog, openDialog] = useState(false);
  const [received, setReceived] = useState<DocumentVersion>();
  const [observed, setObserved] = useState<Task>();
  const [pollingFailed, setPollingFailed] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const generation = useRef(new AttemptKey());
  const recordKey = `${practiceId}/${recordId}`;
  const [record, retryRecord] = useRemote(async (signal) => {
    const result = await accountApi.readRecord(practiceId, recordId, signal);
    return result.ok && (result.data?.id !== recordId || result.data.practiceId !== practiceId) ? invalidScope() : result;
  }, recordKey, expire);
  const [history, retryHistory] = useRemote((signal) => accountApi.readHistory(practiceId, recordId, undefined, signal), recordKey, expire);
  const [versions, retryVersions] = useRemote(async (signal) => {
    const result = await accountApi.readBriefs(practiceId, recordId, undefined, signal);
    return result.ok && !result.data?.items?.every((brief) => briefBelongsTo(brief, practiceId, recordId)) ? invalidScope() : result;
  }, recordKey, expire);
  const [tasks, retryTasks] = useRemote(async (signal) => {
    const result = await accountApi.readBriefTasks(practiceId, { recordId }, signal);
    return result.ok && !result.data?.items?.every((task) => taskBelongsTo(task, practiceId, recordId)) ? invalidScope() : result;
  }, recordKey, expire);

  const firstVersion = versions.phase === 'ready' ? versions.data.items[0]?.id : undefined;
  const targetId = versionId ?? firstVersion;
  const [detail, retryDetail] = useRemote<{ version: DocumentVersion; etag?: string } | undefined>(async (signal) => {
    if (!targetId) return { ok: true as const, data: undefined };
    const result = await accountApi.readBrief(practiceId, targetId, signal);
    if (!result.ok) return result;
    if (!briefBelongsTo(result.data, practiceId, recordId, targetId)) return invalidScope();
    return { ok: true as const, data: { version: result.data, etag: result.etag } };
  }, `${recordKey}/${targetId ?? ''}`, expire);
  const [ackMessage, setAckMessage] = useState('');
  const [ackBusy, setAckBusy] = useState(false);
  const acknowledgement = useRef(new AttemptKey());
  const ackRequest = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    setReceived(undefined);
    setAckMessage('');
  }, [targetId]);
  useEffect(() => () => ackRequest.current?.abort(), []);

  const phases = [record.phase, history.phase, versions.phase, detail.phase, tasks.phase];
  const denied = refusal ?? (phases.includes('forbidden') ? 403 : phases.includes('hidden') ? 404 : undefined);
  const version = detail.phase === 'ready' ? (received?.id === targetId ? received : detail.data?.version) : undefined;
  const task = observed ?? (tasks.phase === 'ready' ? tasks.data.items[0] : undefined);
  const activeTask = Boolean(task && (task.status === 'QUEUED' || task.status === 'RUNNING'));

  function receiveTask(result: AccountResult<Task>) {
    if (reportRefusal(result, expire, refuse)) return;
    if (result.ok) {
      setObserved(result.data);
      // A finished task changes what the record holds: read the versions again so the page never contradicts its own notice.
      if (!isActiveTask(result.data)) retryVersions();
    } else setPollingFailed(true);
  }

  useTaskPolling(practiceId, task, receiveTask, pollingFailed || denied !== undefined);

  async function acknowledge(version: DocumentVersion, etag?: string) {
    if (!etag || ackRequest.current) return;
    const controller = new AbortController();
    ackRequest.current = controller;
    setAckBusy(true);
    setAckMessage('');
    // The optimistic version belongs to the exact detail. Acknowledgement receipts preserve the earlier click on uncertainty.
    const key = acknowledgement.current.keyFor({ id: version.id, etag });
    const result = await accountApi.acknowledgeBrief(practiceId, version.id, etag, key, controller.signal);
    if (controller.signal.aborted) return;
    ackRequest.current = undefined;
    setAckBusy(false);
    if (reportRefusal(result, expire, refuse)) return;
    if (result.ok) {
      if (!briefBelongsTo(result.data, practiceId, recordId, version.id)) { refuse(404); return; }
      acknowledgement.current.reset();
      setReceived(result.data);
      setAckMessage('Lecture enregistrée pour cette version.');
    } else {
      setAckMessage('Vérifiez l’état de la version avant un nouvel accusé de lecture.');
    }
  }

  function refreshTask() {
    setObserved(undefined);
    setPollingFailed(false);
    setDuplicate(false);
    retryTasks();
  }

  if (denied) return <AccessDenied status={denied} />;
  const recordReady = record.phase === 'ready' ? record.data : undefined;
  const patient = recordReady?.patient;
  const failed = [record.phase, versions.phase, detail.phase].some((phase) => phase === 'failed' || phase === 'limited');
  const loading = record.phase === 'loading' || versions.phase === 'loading' || detail.phase === 'loading';
  // While the task list is unknown a calculation may be running: no new request is offered until it is read again.
  const tasksFailed = tasks.phase === 'failed' || tasks.phase === 'limited';
  const canGenerate = versions.phase === 'ready' && versions.data.canGenerate && !loading && recordReady && !failed && !tasksFailed;
  const latest = versions.phase === 'ready' ? versions.data.items[0] : undefined;
  const verifyVersion = () => { setReceived(undefined); setAckMessage(''); retryDetail(); };
  const showTask = task && !(task.status === 'SUCCEEDED' && task.resultId === version?.id);
  const generate = <button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={() => openDialog(true)}>
    <span aria-hidden="true" className="etaye-icone etaye-icone--ia" />Générer un brouillon sourcé
  </button>;

  return <>
    {patient && bannerSlot && createPortal(<RecordIdentity patient={patient} history={history} past={false} zone={zone} />, bannerSlot)}
    <div className="brief-page" data-testid="clinician-brief">
      <EntryHeader title="Brief de préparation" crumb={patient && <Link path={recordPath(base, recordId)}>{patientName(patient)}</Link>}
        crumbHref={patientsPath(base)} onCrumb={() => navigate(patientsPath(base))}
        meta={version ? version.previousVisitAt
          ? <>Depuis le rendez-vous terminé du <DateTime value={version.previousVisitAt} zone={zone} /></>
          : 'Aucun rendez-vous terminé précédent' : undefined}
        actions={<>
          {version && canGenerate && generate}
          {recordReady && <Link path={tasksPath(base)} className="etaye-bouton etaye-bouton--discret">Activité des tâches</Link>}
        </>} />
      {loading && !failed && <Loading label="Chargement du brief" />}
      {failed && <Notice kind="attention" alert title="Le brief n’a pas pu être chargé"
        actions={<button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={() => {
          verifyVersion(); retryRecord(); retryVersions(); retryHistory();
        }}>Réessayer</button>}>Le contenu de la version reste indisponible.</Notice>}
      {duplicate && <Notice kind="info" title="Demande déjà enregistrée">La tâche existante est réutilisée.</Notice>}
      {recordReady && tasksFailed && <Notice kind="attention" alert title="Le suivi des demandes n’a pas pu être chargé"
        actions={<button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={refreshTask}>Vérifier l’état</button>}>
        Une demande de calcul peut être en cours. Vérifiez l’état avant d’en envoyer une autre.
      </Notice>}
      {recordReady && showTask && <TaskNotice base={base} task={task} pollingFailed={pollingFailed} refresh={refreshTask} />}
      {!loading && !failed && !version && <div className="etaye-vide">
        <strong>{activeTask ? 'Aucun brouillon pour l’instant' : 'Pas encore de brief'}</strong>
        <span>{activeTask ? 'La demande en cours prépare le premier brief de ce dossier.'
          : 'Aucun brief n’a été généré pour ce dossier.'}</span>
        {!activeTask && canGenerate && generate}
      </div>}
      {!loading && !failed && version && <BriefContent version={version} zone={zone} expire={expire} refuse={refuse}
        ackBusy={ackBusy} ackMessage={ackMessage} canAcknowledge={Boolean(detail.phase === 'ready' && detail.data?.etag)}
        acknowledge={() => void acknowledge(version, detail.phase === 'ready' ? detail.data?.etag : undefined)} verifyVersion={verifyVersion} />}
      {versions.phase === 'ready' && (versionId || versions.data.items.length > 1 || versions.data.nextCursor) &&
        <VersionHistory practiceId={practiceId} base={base} recordId={recordId} versionId={version?.id} zone={zone}
          initial={versions.data.items} initialCursor={versions.data.nextCursor} expire={expire} refuse={refuse} />}
      {dialog && recordReady && <GenerationDialog practiceId={practiceId} recordId={recordId} zone={zone}
        existing={latest} history={history.phase === 'ready' ? history.data : undefined}
        attempt={generation.current} close={() => openDialog(false)} expire={expire} refuse={refuse}
        received={(task) => {
          setObserved(task);
          setPollingFailed(false);
          setDuplicate(task.reused === true);
          openDialog(false);
        }} />}
    </div>
  </>;
}

function VersionHistory({ practiceId, base, recordId, versionId, zone, initial, initialCursor, expire, refuse }: {
  practiceId: string; base: string; recordId: string; versionId?: string; zone: string; initial: DocumentVersion[];
  initialCursor: string | null; expire: () => void; refuse: (status: 403 | 404) => void;
}) {
  const [more, setMore] = useState<DocumentVersion[]>([]);
  const [after, setAfter] = useState<string | null | undefined>();
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => request.current?.abort(), []);
  const cursor = after === undefined ? initialCursor : after;

  async function loadMore() {
    if (!cursor || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setMessage('Chargement des versions…');
    const result = await accountApi.readBriefs(practiceId, recordId, cursor, controller.signal);
    if (controller.signal.aborted) return;
    request.current = undefined;
    if (reportRefusal(result, expire, refuse)) return;
    if (!result.ok) { setMessage('Les versions précédentes n’ont pas pu être chargées.'); return; }
    if (!result.data?.items?.every((brief) => briefBelongsTo(brief, practiceId, recordId))) { refuse(404); return; }
    setMore((items) => [...items, ...result.data.items]);
    setAfter(result.data.nextCursor);
    setMessage('');
  }

  return <Panel title="Versions du brief">
    <ul className="brief-versions">
      {[...initial, ...more].map((item) => <li key={item.id}>
        {item.id === versionId ? <strong>Version {item.versionNumber} · affichée</strong>
          : <Link path={briefPath(base, recordId, item.id)}>Version {item.versionNumber}</Link>}
        {' · '}<DateTime value={item.createdAt} zone={zone} />
        {item.acknowledgements?.length ? ' · Lecture enregistrée' : ''}
      </li>)}
    </ul>
    {message && <p role="status">{message}</p>}
    {cursor && <div><button type="button" className="etaye-bouton etaye-bouton--discret"
      onClick={() => void loadMore()}>Afficher les versions précédentes</button></div>}
  </Panel>;
}
