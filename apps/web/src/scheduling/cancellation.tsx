import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Dialog, Modal, ModalOverlay } from 'react-aria-components';
import { parseDate } from '@internationalized/date';
import { accountApi, type AccountResult } from '../api/browser';
import type { Appointment } from '../api/generated/types.gen';
import { AuthLogo } from '../auth/AuthComponents';
import { newIdempotencyKey, receiptRetryExpired } from '../patients/attempt-key';
import { canCancel, collectPages, dayLabel, localDay, reasonProblem, timeRange, type ReasonProblem } from './scheduling';

export type CancelPhase = 'form' | ReasonProblem | 'pending' | 'stale' | 'refreshed' | 'cutoff' | 'terminal' | 'limited'
  | 'unavailable' | 'uncertain' | 'discard' | 'uncertain-exit';
type Attempt = { key: string; version: number; reason: string; sentAt: number };
export type CancelDraft = { appointment: Appointment; reason: string; phase: CancelPhase; before: CancelPhase;
  attempt?: Attempt; uncertain: boolean; notice?: string;
  /** The request may have reached the server before the failure (a 503): leaving asks for an explicit re-read. */
  sent?: boolean };

type Handlers = {
  practice: string; ownRecord?: string; expire: () => void; denied: () => void;
  committed: (appointment: Appointment) => void;
  /** The latest server state, shown behind the dialog and kept when the dialog closes. */
  refreshed: (appointment: Appointment) => void;
  /** Leaving after an unconfirmed reply: the page must offer an explicit re-read. */
  unverified: (id: string) => void;
  /** Leaving a stale dialog: the page keeps the stale detail with an explicit refresh. */
  stale: () => void;
  /** A refusal tells the person to consult the current state: read it again. */
  reread: (id: string) => void;
  closed: () => void;
};

const LOCKED: CancelPhase[] = ['pending', 'stale', 'cutoff', 'terminal', 'uncertain'];

/**
 * The modal dialog restores focus to its trigger in a later frame, and that trigger no longer exists after a
 * cancellation. Keep claiming the result heading for a few frames while focus has fallen back to the page body.
 */
export function focusResultHeading() {
  let frames = 0;
  const claim = () => {
    const heading = document.querySelector<HTMLElement>('.schedule-workspace h1');
    if (heading && document.activeElement !== heading && (frames === 0 || document.activeElement === document.body)) {
      heading.focus({ preventScroll: true });
    }
    frames += 1;
    if (frames < 12) window.requestAnimationFrame(claim);
  };
  window.requestAnimationFrame(claim);
}

export async function fetchLatest(practice: string, ownRecord: string | undefined, id: string,
  signal?: AbortSignal): Promise<AccountResult<Appointment>> {
  if (!ownRecord) return accountApi.appointment(practice, id, signal);
  const list = await collectPages((cursor) => accountApi.ownAppointments(practice, ownRecord, { cursor }, signal),
    signal ?? new AbortController().signal);
  if (!list.ok) return list;
  const found = list.data.items.find((item) => item.id === id);
  return found ? { ok: true, data: found } : { ok: false, status: 404, retryAfter: 0 };
}

export function useCancellation(handlers: Handlers) {
  const [draft, setDraft] = useState<CancelDraft>();
  const [waiting, setWaiting] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  const waitSeconds = useRef(1);
  const latest = useRef(handlers);
  latest.current = handlers;
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (draft?.phase !== 'limited') return;
    setWaiting(true);
    const timer = window.setTimeout(() => setWaiting(false), 1_000 * Math.min(Math.max(waitSeconds.current, 1), 60));
    return () => window.clearTimeout(timer);
  }, [draft?.phase]);

  const open = useCallback((appointment: Appointment) => {
    setDraft({ appointment, reason: '', phase: 'form', before: 'form', uncertain: false });
  }, []);
  const reset = useCallback(() => {
    request.current?.abort();
    request.current = undefined;
    setDraft(undefined);
  }, []);
  const setReason = useCallback((reason: string) => {
    // Typing never changes the phase, so focus stays in the field while a validation error is corrected.
    setDraft((current) => current && !LOCKED.includes(current.phase) ? { ...current, reason } : current);
  }, []);

  async function send(current: CancelDraft, attempt: Attempt) {
    if (request.current) return;
    const active = new AbortController();
    request.current = active;
    setDraft({ ...current, attempt, phase: 'pending', before: current.phase, notice: undefined });
    const result = await accountApi.cancelAppointment(latest.current.practice, latest.current.ownRecord,
      current.appointment.id, attempt.version, attempt.reason, attempt.key, active.signal);
    if (active.signal.aborted) return;
    request.current = undefined;
    const settle = (phase: CancelPhase, uncertain = false, keep = false, sent = false) =>
      setDraft({ ...current, attempt: keep ? attempt : undefined, phase, before: phase, uncertain, sent });
    if (result.ok) {
      setDraft(undefined);
      latest.current.committed(result.data);
      return;
    }
    if (result.status === 401) { latest.current.expire(); return; }
    // A rejected CSRF token never reached the command: keep the reason and let the same request be retried.
    if (result.status === 403 && result.code === 'CSRF_REJECTED') { settle('unavailable', false, true); return; }
    if (result.status === 403 || result.status === 404) { latest.current.denied(); return; }
    const retained = current.uncertain;
    if (result.status === 429) {
      waitSeconds.current = result.retryAfter;
      settle(retained ? 'uncertain' : 'limited', retained, true, current.sent === true);
    } else if (result.status === 503) {
      settle(retained ? 'uncertain' : 'unavailable', retained, true, true);
    } else if (result.status === 0 || result.status >= 500) {
      settle('uncertain', true, true);
    } else if (result.code === 'APPOINTMENT_NOT_CANCELLABLE') settle('terminal');
    else if (result.code === 'CANCELLATION_CUTOFF') settle('cutoff');
    else if (result.status === 400) settle(reasonProblem(attempt.reason) ?? 'unavailable');
    else settle('stale');
  }

  function submit() {
    if (!draft || request.current) return;
    if (draft.attempt && receiptRetryExpired(draft.attempt.sentAt)) { void refresh(true); return; }
    if (draft.phase === 'uncertain' && draft.attempt) { void send(draft, draft.attempt); return; }
    const reason = draft.reason.trim();
    const problem = reasonProblem(reason);
    if (problem) { setDraft({ ...draft, phase: problem, before: problem }); return; }
    const reuse = draft.attempt && draft.attempt.reason === reason && draft.attempt.version === draft.appointment.version;
    void send(draft, reuse ? draft.attempt! : { key: newIdempotencyKey(), version: draft.appointment.version, reason, sentAt: Date.now() });
  }

  async function refresh(expired = false) {
    if (!draft || request.current) return;
    const current = draft;
    const active = new AbortController();
    request.current = active;
    const result = await fetchLatest(latest.current.practice, latest.current.ownRecord, current.appointment.id, active.signal);
    if (active.signal.aborted) return;
    request.current = undefined;
    if (!result.ok) {
      if (result.status === 401) latest.current.expire();
      else if (result.status === 403 || result.status === 404) latest.current.denied();
      else setDraft((latestDraft) => latestDraft && { ...latestDraft, notice: 'Impossible d’actualiser le rendez-vous. Réessayez dans un instant.' });
      return;
    }
    latest.current.refreshed(result.data);
    if (canCancel(result.data)) {
      setDraft((latestDraft) => latestDraft && { ...latestDraft, appointment: result.data, phase: 'refreshed', before: 'refreshed',
        attempt: undefined, uncertain: false, notice: undefined });
    } else {
      const started = result.data.state === 'BOOKED';
      setDraft((latestDraft) => latestDraft && { ...latestDraft, appointment: result.data, phase: started ? 'cutoff' : 'terminal',
        before: 'terminal', attempt: undefined, uncertain: false, sent: expired || latestDraft.sent, notice: undefined });
    }
  }

  function leave() {
    if (!draft || draft.phase === 'pending') return;
    if (draft.phase === 'cutoff' || draft.phase === 'terminal') {
      const { id } = draft.appointment;
      reset();
      latest.current.reread(id);
      latest.current.closed();
      return;
    }
    if (draft.phase === 'discard' || draft.phase === 'uncertain-exit') { setDraft({ ...draft, phase: draft.before }); return; }
    if (draft.phase === 'uncertain') { setDraft({ ...draft, phase: 'uncertain-exit', before: 'uncertain' }); return; }
    if (draft.reason.trim()) { setDraft({ ...draft, phase: 'discard', before: draft.phase }); return; }
    reset();
    latest.current.closed();
  }

  function discard() {
    if (!draft) return;
    const unconfirmed = draft.phase === 'uncertain-exit' || draft.sent === true;
    const stale = draft.before === 'stale';
    const { id } = draft.appointment;
    reset();
    if (unconfirmed) latest.current.unverified(id);
    else if (stale) { latest.current.stale(); latest.current.closed(); }
    else latest.current.closed();
  }

  function stay() {
    setDraft((current) => current && { ...current, phase: current.before });
  }

  return { draft, waiting, open, reset, setReason, submit, refresh, leave, discard, stay };
}

const feedback: Partial<Record<CancelPhase, [string, string, boolean]>> = {
  pending: ['Annulation en cours…', 'Veuillez patienter pendant l’enregistrement.', false],
  stale: ['Le rendez-vous a changé pendant votre saisie',
    'Votre motif est conservé. Actualisez le rendez-vous pour vérifier son état actuel.', true],
  refreshed: ['Rendez-vous actualisé', 'Il peut encore être annulé. Relisez le récapitulatif et confirmez de nouveau.', false],
  cutoff: ['L’heure de début est atteinte', 'Cette demande n’a pas annulé le rendez-vous.', true],
  terminal: ['Ce rendez-vous a déjà changé d’état', 'Cette demande n’a pas annulé le rendez-vous. Consultez son état actuel.', true],
  limited: ['Trop de demandes', 'Votre motif est conservé. Réessayez dans un instant.', true],
  unavailable: ['L’annulation est momentanément indisponible', 'Votre motif est conservé. Réessayez dans un instant.', true],
  uncertain: ['Impossible de confirmer le résultat', 'L’annulation a pu être enregistrée. Vérifiez la demande en cours.', true],
};

const problemText: Record<ReasonProblem, string> = {
  required: 'Indiquez un motif d’annulation.',
  'too-long': 'Le motif doit compter 1 000 caractères ou moins.',
  unreadable: 'Retirez les caractères non lisibles du motif.',
};

function Button({ children, onClick, variant = 'secondaire', disabled, destructive, patient }: { children: ReactNode;
  onClick: () => void; variant?: 'principal' | 'secondaire'; disabled?: boolean; destructive?: boolean; patient?: boolean }) {
  return <button type="button"
    className={`etaye-bouton etaye-bouton--${variant}${patient ? ' etaye-bouton--patient' : ''}${destructive ? ' cancel-destructive' : ''}`}
    aria-disabled={disabled || undefined} onClick={() => { if (!disabled) onClick(); }}>{children}</button>;
}

type DialogProps = {
  state: ReturnType<typeof useCancellation>; visible?: boolean; patient: boolean; patientName?: string; practiceName: string; accountName: string;
};

export function CancelDialog({ state, visible = true, patient, patientName, practiceName, accountName }: DialogProps) {
  const { draft, waiting } = state;
  const title = useRef<HTMLHeadingElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const phase = draft?.phase;
  useEffect(() => {
    (summary.current ?? title.current)?.focus({ preventScroll: true });
  }, [phase]);
  if (!draft) return null;
  const { appointment } = draft;
  const invalid = phase === 'required' || phase === 'too-long' || phase === 'unreadable' ? phase : undefined;
  const locked = LOCKED.includes(draft.phase);
  const exiting = phase === 'discard' || phase === 'uncertain-exit';
  const message = draft.notice ? ['Actualisation impossible', draft.notice, true] as const : phase && feedback[phase];
  const when = `${dayLabel(parseDate(localDay(appointment.startAt, appointment.timezone)))} · ${timeRange(appointment)} · ${appointment.timezone}`;

  function buttons() {
    if (phase === 'pending') return <Button patient={patient} disabled destructive onClick={() => undefined}>Annulation en cours…</Button>;
    if (phase === 'cutoff' || phase === 'terminal') return <Button patient={patient} variant="principal" onClick={state.leave}>Voir le rendez-vous</Button>;
    if (phase === 'uncertain') return <><Button patient={patient} onClick={state.leave}>Quitter</Button>
      <Button patient={patient} variant="principal" onClick={state.submit}>Vérifier l’annulation</Button></>;
    const keep = <Button patient={patient} onClick={state.leave}>Conserver le rendez-vous</Button>;
    // The safe action comes first, as in the approved specimens.
    if (phase === 'stale') return <>{keep}<Button patient={patient} variant="principal" onClick={() => void state.refresh()}>Actualiser le rendez-vous</Button></>;
    if (phase === 'limited') return <>{keep}<Button patient={patient} destructive disabled={waiting} onClick={state.submit}>Réessayer l’annulation</Button></>;
    return <>{keep}<Button patient={patient} destructive onClick={state.submit}>{phase === 'unavailable' ? 'Réessayer l’annulation' : 'Annuler le rendez-vous'}</Button></>;
  }

  const heading = exiting
    ? (phase === 'uncertain-exit' ? 'Quitter sans résultat confirmé ?' : 'Quitter cette annulation ?') : 'Annuler ce rendez-vous';
  return <ModalOverlay className="etaye-root schedule-overlay" isOpen={visible}
    onOpenChange={(open) => { if (!open) state.leave(); }}>
    <Modal className="schedule-modal">
      <Dialog className={`schedule-dialog cancel-dialog${patient ? ' cancel-patient' : ''}`} aria-labelledby="cancel-title">
        <header>
          <div className="cancel-mobile-context"><AuthLogo patient={patient} /><span>{practiceName}<br />{accountName}</span></div>
          <h2 id="cancel-title" tabIndex={-1} ref={title}>{heading}</h2>
        </header>
        <div className="schedule-dialog-body">
          {exiting ? <p>{phase === 'uncertain-exit'
            ? 'L’annulation a pu être enregistrée. Vérifiez le rendez-vous avant toute nouvelle demande.'
            : 'Le motif saisi sera effacé.'}</p> : <>
            {message && <div className={`schedule-notice${message[2] ? ' schedule-warning' : ''}`} role="status">
              <strong>{message[0]}</strong>
              <p>{draft.sent && (phase === 'cutoff' || phase === 'terminal')
                ? 'Consultez l’état actuel du rendez-vous.' : message[1]}</p></div>}
            {invalid && <div className="cancel-error" id="reason-summary" tabIndex={-1} role="alert" ref={summary}>
              <strong>Un champ à corriger</strong>
              <a className="cancel-link" href="#cancel-reason" onClick={(event) => { event.preventDefault(); field.current?.focus(); }}>Motif d’annulation</a></div>}
            <div className="cancel-summary">
              {!patient && patientName && <p><strong>{patientName}</strong></p>}
              <p className="cancel-time">{when}</p>
              {appointment.practitionerDisplayName && <p>{appointment.practitionerDisplayName}</p>}
            </div>
            <div className="etaye-champ">
              <label className="etaye-champ__libelle" htmlFor="cancel-reason">Motif d’annulation (obligatoire)</label>
              <textarea id="cancel-reason" ref={field} className={`etaye-champ__saisie${invalid ? ' field-invalid' : ''}`} rows={3}
                required readOnly={locked} aria-invalid={invalid ? true : undefined}
                aria-describedby={`reason-hint${invalid ? ' reason-error' : ''}`} value={draft.reason}
                onChange={(event) => state.setReason(event.target.value)} />
              <p className="etaye-champ__aide" id="reason-hint">{patient ? 'Ce motif est destiné au cabinet. '
                : 'Ce motif sera visible dans le détail autorisé au cabinet. '}1 000 caractères maximum.</p>
              {invalid && <p className="field-error" id="reason-error">{problemText[invalid]}</p>}
            </div>
            <p>Une fois confirmée, l’annulation est définitive. Le rendez-vous reste dans l’historique. Le créneau pourra être proposé de nouveau s’il est encore disponible.</p>
          </>}
        </div>
        <footer className="cancel-actions">
          {exiting ? <>
            <Button patient={patient} variant="principal" onClick={state.stay}>{phase === 'uncertain-exit' ? 'Rester et vérifier' : 'Continuer la saisie'}</Button>
            <Button patient={patient} destructive onClick={state.discard}>{phase === 'uncertain-exit' ? 'Quitter quand même' : 'Effacer la saisie'}</Button>
          </> : buttons()}
        </footer>
      </Dialog>
    </Modal>
  </ModalOverlay>;
}
