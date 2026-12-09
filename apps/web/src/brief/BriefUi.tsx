import type { ReactNode } from 'react';
import { FocusedHeading } from '../auth/AuthComponents';
import { ACCOUNT_PATH } from '../auth/session-work';
import { useShell } from '../patients/PractitionerShell';
import { Notice, Skeleton } from '../patients/patient-ui';
import type { Task } from '../api/generated/types.gen';
import type { AccountResult } from '../api/browser';
import { formatInstant } from '../record/evidence';
import { taskStatus } from './brief-model';
import { internalHref } from '../internal-href';
import { briefPath, tasksPath } from './routes';

export function Link({ path, children, className }: { path: string; children: ReactNode; className?: string }) {
  const { navigate } = useShell();
  return <a href={internalHref(path)} className={className} onClick={(event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    navigate(path);
  }}>{children}</a>;
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="etaye-panneau">
    <div className="etaye-panneau__tete"><h2>{title}</h2></div>
    <div className="etaye-panneau__corps">{children}</div>
  </section>;
}

export function AccessDenied({ status }: { status: 403 | 404 }) {
  return <div className="etaye-etat-page">
    <span className="etaye-etat-page__code">{status === 403 ? 'Accès non autorisé · 403' : 'Élément introuvable · 404'}</span>
    <FocusedHeading>{status === 403 ? 'Cet espace est réservé aux soins' : 'Élément introuvable'}</FocusedHeading>
    <p>{status === 403 ? 'Votre accès actuel ne permet pas de consulter ces informations.' : 'Vérifiez le lien ou revenez à votre espace.'}</p>
    <div><Link className="etaye-bouton etaye-bouton--principal" path={ACCOUNT_PATH}>Revenir à mon espace</Link></div>
  </div>;
}

export function Loading({ label }: { label: string }) {
  return <Panel title={label}><Skeleton label="Chargement en cours…" /></Panel>;
}

export function TaskStatus({ task }: { task: Task }) {
  return <span className={`etaye-statut etaye-statut--${task.status === 'FAILED' ? 'attention' : 'neutre'}`}>
    {taskStatus[task.status]}
  </span>;
}

export function DateTime({ value, zone }: { value: string; zone: string }) {
  return <time dateTime={value} className="etaye-num">{formatInstant(value, zone)}</time>;
}

export function taskResultLink(base: string, task: Task) {
  return task.status === 'SUCCEEDED' && task.resultId && task.recordId
    ? briefPath(base, task.recordId, task.resultId) : undefined;
}

export function TaskNotice({ base, task, pollingFailed, refresh }: {
  base: string; task: Task; pollingFailed: boolean; refresh: () => void;
}) {
  const result = taskResultLink(base, task);
  const showRefresh = pollingFailed && (task.status === 'QUEUED' || task.status === 'RUNNING');
  return <Notice kind={task.status === 'FAILED' || showRefresh ? 'attention' : 'info'}
    title={showRefresh ? 'Suivi automatique interrompu' : taskStatus[task.status]}
    actions={<>
      {showRefresh && <button className="etaye-bouton etaye-bouton--secondaire" type="button" onClick={refresh}>Vérifier l’état</button>}
      {result ? <Link path={result} className="etaye-bouton etaye-bouton--secondaire">Ouvrir le résultat</Link>
        : <Link path={tasksPath(base, task.id)} className="etaye-bouton etaye-bouton--discret">Voir le détail de la tâche</Link>}
    </>}>
    {showRefresh ? 'Vérifiez l’état avant d’envoyer une autre demande.'
      : task.status === 'FAILED' ? failureText(task)
        : task.status === 'CANCELLED' ? 'La demande a été annulée dans la file d’attente.'
          : task.status === 'SUCCEEDED' ? 'Un brouillon est disponible.'
            : 'Le brouillon est accessible dès que le calcul est terminé.'}
  </Notice>;
}

export function failureText(task: Task) {
  return task.failureCode === 'CALCULATION_DEADLINE'
    ? 'Le calcul n’a pas abouti dans la limite de sécurité prévue.' : 'Le calcul n’a pas produit de brouillon.';
}

export function reportRefusal<T>(result: AccountResult<T>, expire: () => void, refuse: (status: 403 | 404) => void) {
  if (result.ok) return false;
  if (result.status === 401) { expire(); return true; }
  if (result.status === 403 || result.status === 404) { refuse(result.status); return true; }
  return false;
}
