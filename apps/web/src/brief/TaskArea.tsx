import { useEffect, useRef, useState } from 'react';
import { accountApi } from '../api/browser';
import type { DocumentVersion, Record as PatientRecord, Task } from '../api/generated/types.gen';
import { AttemptKey } from '../patients/attempt-key';
import { EntryHeader, Notice, patientName } from '../patients/patient-ui';
import { useShell } from '../patients/PractitionerShell';
import { recordPath } from '../patients/routes';
import { useRemote } from '../record/remote';
import { briefBelongsTo, invalidScope, taskBelongsTo } from './brief-model';
import { AccessDenied, DateTime, failureText, Link, Loading, Panel, reportRefusal, taskResultLink, TaskStatus } from './BriefUi';
import { tasksPath } from './routes';
import { useTaskPolling } from './use-task-polling';

type Scope = { practiceId: string; base: string; zone: string; expire: () => void };

export function TaskArea({ taskId, ...scope }: Scope & { taskId?: string }) {
  return taskId ? <TaskDetail {...scope} taskId={taskId} /> : <TaskList {...scope} />;
}

function TaskList({ practiceId, base, zone, expire }: Scope) {
  const { practiceName } = useShell();
  const [cursor, setCursor] = useState<string>();
  const [remote, retry] = useRemote(async (signal) => {
    const result = await accountApi.readBriefTasks(practiceId, { cursor }, signal);
    return result.ok && !result.data?.items?.every((task) => taskBelongsTo(task, practiceId)) ? invalidScope() : result;
  }, `${practiceId}/${cursor ?? ''}`, expire);
  if (remote.phase === 'forbidden' || remote.phase === 'hidden') return <AccessDenied status={remote.phase === 'forbidden' ? 403 : 404} />;
  return <div className="brief-page" data-testid="brief-tasks">
    <EntryHeader title="Tâches" meta="Demandes de brief du cabinet et leur résultat" />
    {remote.phase === 'loading' && <Loading label="Chargement des tâches" />}
    {(remote.phase === 'limited' || remote.phase === 'failed') && <Notice kind="attention" alert
      title={remote.phase === 'limited' ? 'Limite de consultation atteinte' : 'Les tâches n’ont pas pu être chargées'}
      actions={<button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={retry}>Actualiser</button>}>
      L’activité du cabinet reste indisponible.
    </Notice>}
    {remote.phase === 'ready' && <Panel title={`Tâches récentes · ${practiceName}`}>
      {remote.data.items.length ? <table className="brief-tasks-table">
        <thead><tr><th scope="col">Dossier</th><th scope="col">Tâche</th><th scope="col">Demandé</th>
          <th scope="col">Document produit</th><th scope="col">Actions</th></tr></thead>
        <tbody>{remote.data.items.map((task) => <TaskRow key={task.id} task={task} base={base} zone={zone} />)}</tbody>
      </table> : <p>Aucune demande de brief enregistrée.</p>}
      <div className="etaye-ligne">
        <button type="button" className="etaye-bouton etaye-bouton--discret" onClick={retry}>Actualiser</button>
        {cursor && <button type="button" className="etaye-bouton etaye-bouton--discret" onClick={() => setCursor(undefined)}>Revenir aux tâches récentes</button>}
        {remote.data.nextCursor && <button type="button" className="etaye-bouton etaye-bouton--secondaire"
          onClick={() => setCursor(remote.data.nextCursor ?? undefined)}>Tâches précédentes</button>}
      </div>
      <p className="brief-note">L’état de la tâche et l’état du document sont séparés : une tâche terminée produit un brouillon à marquer comme lu, jamais une validation ni une publication.</p>
    </Panel>}
  </div>;
}

function TaskRow({ task, base, zone }: { task: Task; base: string; zone: string }) {
  const result = taskResultLink(base, task);
  return <tr>
    <td data-label="Dossier">{task.recordId && <Link path={recordPath(base, task.recordId)}>Dossier {task.recordId.slice(0, 8)}</Link>}</td>
    <td data-label="Tâche"><TaskStatus task={task} /></td>
    <td data-label="Demandé"><DateTime value={task.queuedAt} zone={zone} /></td>
    <td data-label="Document produit">{result ? <Link path={result}>Ouvrir le résultat</Link> : 'Aucun document'}</td>
    <td data-label="Actions"><Link path={tasksPath(base, task.id)}>Voir le détail</Link></td>
  </tr>;
}

function TaskDetail({ practiceId, base, taskId, zone, expire }: Scope & { taskId: string }) {
  const { navigate } = useShell();
  const [refusal, refuse] = useState<403 | 404>();
  const [observed, setObserved] = useState<Task>();
  const [pollingFailed, setPollingFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [remote, retry] = useRemote(async (signal) => {
    const result = await accountApi.readBriefTask(practiceId, taskId, signal);
    return result.ok && !taskBelongsTo(result.data, practiceId, undefined, taskId) ? invalidScope() : result;
  }, `${practiceId}/${taskId}`, expire);
  const task = observed ?? (remote.phase === 'ready' ? remote.data : undefined);
  const recordId = task?.recordId;
  const [record, retryRecord] = useRemote<PatientRecord | undefined>(async (signal) => {
    if (!recordId) return { ok: true as const, data: undefined };
    const result = await accountApi.readRecord(practiceId, recordId, signal);
    return result.ok && (result.data?.id !== recordId || result.data.practiceId !== practiceId) ? invalidScope() : result;
  }, `${practiceId}/${recordId ?? ''}`, expire);
  const resultId = task?.status === 'SUCCEEDED' ? task.resultId : undefined;
  const [draft, retryDraft] = useRemote<DocumentVersion | undefined>(async (signal) => {
    if (!resultId || !recordId) return { ok: true as const, data: undefined };
    const result = await accountApi.readBrief(practiceId, resultId, signal);
    return result.ok && !briefBelongsTo(result.data, practiceId, recordId, resultId) ? invalidScope() : result;
  }, `${practiceId}/${recordId ?? ''}/${resultId ?? ''}`, expire);
  const phases = [remote.phase, record.phase, draft.phase];
  const denied = refusal ?? (phases.includes('forbidden') ? 403 : phases.includes('hidden') ? 404 : undefined);
  useTaskPolling(practiceId, task, (result) => {
    if (reportRefusal(result, expire, refuse)) return;
    if (result.ok) setObserved(result.data);
    else setPollingFailed(true);
  }, pollingFailed || busy || denied !== undefined);

  const request = useRef<AbortController | undefined>(undefined);
  const attempt = useRef(new AttemptKey());
  useEffect(() => () => request.current?.abort(), []);

  function verify() {
    setObserved(undefined);
    setPollingFailed(false);
    setMessage('');
    retry();
  }

  async function cancel(value: Task) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    const key = attempt.current.keyFor({ taskId, version: value.version });
    const result = await accountApi.cancelBriefTask(practiceId, taskId, value.version, key, controller.signal);
    if (controller.signal.aborted) return;
    request.current = undefined;
    setBusy(false);
    if (reportRefusal(result, expire, refuse)) return;
    if (result.ok) {
      if (!taskBelongsTo(result.data, practiceId, recordId, taskId)) { refuse(404); return; }
      setObserved(result.data);
      attempt.current.reset();
    } else {
      setPollingFailed(true);
      setMessage('Annulation non confirmée. Vérifiez l’état avant toute autre action.');
    }
  }

  if (denied) return <AccessDenied status={denied} />;
  const path = task && taskResultLink(base, task);
  const patient = record.phase === 'ready' ? record.data?.patient : undefined;
  return <div className="brief-page" data-testid="brief-task">
    <EntryHeader title="Détail de la tâche" crumb="Détail" crumbLabel="Tâches" crumbHref={tasksPath(base)} onCrumb={() => navigate(tasksPath(base))}
      meta={patient ? `Brief de préparation · ${patientName(patient)}` : 'Brief de préparation'}
      actions={path && <Link path={path} className="etaye-bouton etaye-bouton--principal">Ouvrir le résultat</Link>} />
    {!task && (remote.phase === 'failed' || remote.phase === 'limited'
      ? <Notice kind="attention" alert title="La tâche n’a pas pu être chargée"
        actions={<button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={verify}>Actualiser</button>} />
      : <Loading label="Chargement de la tâche" />)}
    {task && <>
      {message && <Notice kind="attention" title={message} />}
      {pollingFailed && <Notice kind="attention" title="Suivi automatique interrompu"
        actions={<button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={verify}>Vérifier l’état</button>} />}
      {(record.phase === 'failed' || record.phase === 'limited') && <Notice kind="attention" alert title="Le dossier n’a pas pu être chargé"
        actions={<button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={retryRecord}>Actualiser</button>}>
        La tâche reste affichée ; les informations du patient sont indisponibles.
      </Notice>}
      {(draft.phase === 'failed' || draft.phase === 'limited') && <Notice kind="attention" alert title="Le brouillon n’a pas pu être chargé"
        actions={<button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={retryDraft}>Actualiser</button>}>
        Les sources citées sont indisponibles. Le résultat reste accessible depuis le lien « Ouvrir le résultat ».
      </Notice>}
      {task.status === 'FAILED' && <Notice kind="attention" alert title="Le calcul a échoué">{failureText(task)}</Notice>}
      <Panel title="Demande de calcul">
        <dl className="brief-def">
          {patient && recordId && <><dt>Patient</dt><dd><Link path={recordPath(base, recordId)}>{patientName(patient)}</Link></dd></>}
          <dt>Tâche</dt><dd><TaskStatus task={task} /></dd>
          <dt>Demandé</dt><dd><DateTime value={task.queuedAt} zone={zone} /></dd>
          {task.finishedAt && <><dt>Terminé</dt><dd><DateTime value={task.finishedAt} zone={zone} /></dd></>}
          <dt>Mode</dt><dd>Composeur déterministe · sans fournisseur de modèle</dd>
          <dt>Document produit</dt><dd>{path ? <Link path={path}>
            Brouillon{draft.phase === 'ready' && draft.data ? ` · version ${draft.data.versionNumber}` : ''}
          </Link> : 'Aucun document'}</dd>
        </dl>
        {task.status === 'QUEUED' && task.canCancel && !pollingFailed &&
          <div><button type="button" className="etaye-bouton etaye-bouton--secondaire" disabled={busy}
            onClick={() => void cancel(task)}>Annuler la demande</button></div>}
        <p className="brief-note">L’état de la tâche et l’état du document sont séparés : une tâche terminée produit un brouillon à marquer comme lu, jamais une validation ni une publication.</p>
      </Panel>
      {draft.phase === 'ready' && draft.data && draft.data.citations.length > 0 && <Panel title="Sources citées dans le brouillon">
        <ul className="brief-versions">{[...new Map(draft.data.citations.map((citation) => [citation.sourceRevisionId, citation])).values()]
          .map((citation) => <li key={citation.sourceRevisionId}>
            {citation.sourceLabel ?? citation.sourceReference ?? citation.locator}
            {citation.sourceRecordedAt && <> · enregistré le <DateTime value={citation.sourceRecordedAt} zone={zone} /></>}
          </li>)}
        </ul>
      </Panel>}
    </>}
  </div>;
}
