import { type FormEvent, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { parseDate } from '@internationalized/date';
import { accountApi, type AttendanceAttempt } from '../api/browser';
import type { Appointment, AppointmentAttendanceOutcome } from '../api/generated/types.gen';
import { FocusedHeading } from '../auth/AuthComponents';
import { newIdempotencyKey, receiptRetryExpired } from '../patients/attempt-key';
import { Skeleton } from '../patients/patient-ui';
import { useShell } from '../patients/PractitionerShell';
import { attendanceTime, bookingStatus, canCancel, dayLabel, localDay, readAttendance, saveAttendance, timeRange } from './scheduling';

type Feedback = 'idle' | 'stale' | 'partial' | 'refreshed' | 'failed' | 'limited' | 'too-early';
type Detail = { appointment: Appointment; version?: number; clockOffset: number };
type Access = 'loading' | 'failed' | 'restricted' | 'missing' | 'ready';
const completeLabel = 'Confirmer la fin du rendez-vous';
const leaveWarning = 'La demande d’origine a pu être enregistrée. Si vous quittez, vous devrez consulter le rendez-vous depuis l’agenda.';

function Action({ children, primary, busy, onClick, submit, focusId }: {
  children: ReactNode; primary?: boolean; busy?: boolean; onClick?: () => void; submit?: boolean; focusId?: string;
}) {
  return <button type={submit ? 'submit' : 'button'} className={`etaye-bouton etaye-bouton--${primary ? 'principal' : 'secondaire'}`}
    data-focus={focusId} aria-disabled={busy || undefined} onClick={onClick}>{children}</button>;
}

function Notice({ title, children, action, warning = true }: { title: string; children?: ReactNode; action?: ReactNode; warning?: boolean }) {
  return <div className={`schedule-notice${warning ? ' schedule-warning' : ''}`}>
    <div role="status"><strong>{title}</strong>{children && <p>{children}</p>}</div>{action && <div>{action}</div>}
  </div>;
}

export default function StaffAppointmentDetail({ practice, grant, scope, id, confirmed, externalAppointment, cancelNotice,
  onVerifyCancel, onCancel, cancelTrigger, cancelling, back, expire, accessChanged, changed, onPreparation, briefHref }: {
  practice: string; grant: string; scope: string; id: string; confirmed?: 'booked' | 'cancelled';
  externalAppointment?: Appointment; cancelNotice?: 'unverified' | 'stale' | 'partial';
  onVerifyCancel?: () => void; onCancel?: (appointment: Appointment) => void; onPreparation?: () => void;
  briefHref?: (recordId: string) => string;
  cancelTrigger?: RefObject<HTMLButtonElement | null>; cancelling?: boolean;
  back: () => void; expire: () => void; accessChanged: () => void; changed: () => void;
}) {
  const [detail, setDetail] = useState<Detail>();
  const [access, setAccess] = useState<Access>('loading');
  const [outcome, setOutcome] = useState<{ value: AppointmentAttendanceOutcome; verified: boolean }>();
  const [feedback, setFeedback] = useState<Feedback>('idle');
  const [attempt, setAttempt] = useState(() => {
    const saved = readAttendance(scope);
    return saved?.appointmentId === id ? saved : undefined;
  });
  const [pending, setPending] = useState<'arrival' | 'completion' | 'verify' | 'refresh'>();
  const [form, setForm] = useState(false);
  const [checked, setChecked] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [exit, setExit] = useState<'form' | 'detail' | 'uncertain'>();
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const request = useRef<AbortController | undefined>(undefined);
  const container = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ expire, accessChanged });
  callbacks.current = { expire, accessChanged };
  const { setDirty, navigate } = useShell();

  const focus = (id: string) => window.requestAnimationFrame(() => {
    container.current?.querySelector<HTMLElement>(`[data-focus="${id}"]`)?.focus();
  });
  const discard = useCallback(() => {
    saveAttendance(scope, undefined);
    back();
  }, [back, scope]);
  useEffect(() => {
    if (cancelling) return;
    setDirty(attempt || checked || pending ? { label: 'Présence au rendez-vous', crumb: 'Rendez-vous',
      onDiscard: discard, exitWarning: attempt ? leaveWarning : undefined, pending: Boolean(pending) } : null);
  }, [attempt, cancelling, checked, discard, pending, setDirty]);
  useEffect(() => () => setDirty(null), [setDirty]);
  useEffect(() => {
    if (!externalAppointment || externalAppointment.id !== id) return;
    setDetail((current) => ({
      appointment: externalAppointment,
      version: Number.isSafeInteger(externalAppointment.version) ? externalAppointment.version : current?.version,
      clockOffset: current?.clockOffset ?? 0,
    }));
    setAccess('ready');
    setForm(false);
    setChecked(false);
  }, [externalAppointment, id]);

  const read = useCallback(async (signal: AbortSignal, minimumVersion = 0): Promise<'loaded' | 'failed' | 'hidden'> => {
    const result = await accountApi.appointment(practice, id, signal);
    if (signal.aborted) return 'hidden';
    if (result.ok && result.data?.id === id && result.data.practiceId === practice && result.data.version >= minimumVersion) {
      const versioned = Number.isSafeInteger(result.data.version) && result.etag === `"${result.data.version}"`;
      const localTime = Date.now();
      setDetail({ appointment: result.data, version: versioned ? result.data.version : undefined,
        clockOffset: (result.serverTime ?? localTime) - localTime });
      setAccess('ready');
      setNow(localTime);
      return 'loaded';
    }
    if (!result.ok && result.status === 401) {
      callbacks.current.expire();
      return 'hidden';
    }
    if (!result.ok && (result.status === 403 || result.status === 404)) {
      saveAttendance(scope, undefined);
      setAttempt(undefined);
      setDetail(undefined);
      setAccess(result.status === 403 ? 'restricted' : 'missing');
      const session = await accountApi.readSession(signal);
      if (!signal.aborted) {
        if (!session.ok && session.status === 401) callbacks.current.expire();
        if (session.ok && !session.data.membershipIds.includes(grant)) callbacks.current.accessChanged();
      }
      return 'hidden';
    }
    return 'failed';
  }, [grant, id, practice, scope]);

  useEffect(() => {
    const readRequest = new AbortController();
    void read(readRequest.signal).then((result) => { if (result === 'failed') setAccess('failed'); });
    return () => { readRequest.abort(); request.current?.abort(); };
  }, [read]);

  const appointment = detail?.appointment;
  const start = Date.parse(appointment?.startAt ?? '');
  const localStart = start - (detail?.clockOffset ?? 0);
  const nextChange = Math.min(localStart > now ? localStart : Infinity, retryAt > now ? retryAt : Infinity);
  useEffect(() => {
    if (!Number.isFinite(nextChange)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(nextChange - Date.now(), 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [nextChange, now]);

  async function refresh() {
    if (request.current) return;
    const active = new AbortController();
    request.current = active;
    setPending('refresh');
    const hadDetail = Boolean(detail);
    const result = await read(active.signal, Math.max(detail?.version ?? 0, outcome?.value.version ?? 0));
    if (active.signal.aborted) return;
    request.current = undefined;
    setPending(undefined);
    if (result === 'loaded') {
      setFeedback('refreshed');
      focus(hadDetail ? 'presence' : 'detail');
      changed();
    } else if (result === 'failed') {
      if (detail) setFeedback('partial');
      else {
        setAccess('failed');
        focus('retry-detail');
      }
    }
  }

  async function write(action: AttendanceAttempt['action'], replay = attempt) {
    if (request.current || detail?.version === undefined && !replay || retryAt > Date.now()) return;
    if (replay && receiptRetryExpired(replay.sentAt)) {
      saveAttendance(scope, undefined);
      setAttempt(undefined);
      setForm(false);
      setChecked(false);
      await refresh();
      return;
    }
    if (!replay && action === 'complete' && !checked) {
      setInvalid(true);
      focus('confirmation');
      return;
    }
    const exact = replay ?? { appointmentId: id, action, version: detail!.version!, key: newIdempotencyKey(), sentAt: Date.now() };
    const active = new AbortController();
    request.current = active;
    saveAttendance(scope, exact);
    setPending(replay ? 'verify' : action === 'check-in' ? 'arrival' : 'completion');
    setFeedback('idle');
    setOutcome(undefined);
    const result = await accountApi.recordAttendance(practice, exact, active.signal);
    if (active.signal.aborted) return;
    if (!result.ok && result.status === 401) { expire(); return; }
    if (!result.ok && (result.status === 0 || result.status >= 500 || replay && (result.status === 429 || result.code === 'CSRF_REJECTED'))) {
      setAttempt(exact);
      if (result.retryAfter) { setRetryAt(Date.now() + result.retryAfter * 1000); setNow(Date.now()); }
      focus('verify');
    } else {
      saveAttendance(scope, undefined);
      setAttempt(undefined);
      if (result.ok) {
        setForm(false);
        setChecked(false);
        const refreshed = await read(active.signal, result.data.version);
        if (active.signal.aborted) return;
        if (refreshed !== 'hidden') {
          setOutcome({ value: result.data, verified: Boolean(replay) });
          if (refreshed === 'failed') setFeedback('partial');
          changed();
        }
      } else if (result.status === 404 || result.status === 403 && result.code !== 'CSRF_REJECTED') {
        setDetail(undefined);
        setForm(false);
        setChecked(false);
        // The authorized detail read determines whether the resource or the entire practice disappeared.
        const refreshed = await read(active.signal);
        if (active.signal.aborted) return;
        if (refreshed === 'loaded') setFeedback('stale');
        if (refreshed === 'failed') setAccess('failed');
      } else if ([409, 412, 428].includes(result.status) || result.code === 'ATTENDANCE_NOT_ALLOWED') {
        setForm(false);
        setChecked(false);
        setFeedback('stale');
      } else if (result.code === 'ATTENDANCE_TOO_EARLY') {
        setForm(false);
        setChecked(false);
        setFeedback('too-early');
      } else if (result.status === 429) {
        setRetryAt(Date.now() + (result.retryAfter || 1) * 1000);
        setNow(Date.now());
        setFeedback('limited');
      } else setFeedback('failed');
      focus('presence');
    }
    request.current = undefined;
    setPending(undefined);
  }

  function closeForm() {
    setExit(undefined);
    setForm(false);
    setChecked(false);
    setInvalid(false);
    focus('open');
  }

  function leave(target: 'form' | 'detail' = 'detail') {
    if (pending || request.current) return;
    if (attempt || checked) {
      setExit(attempt ? 'uncertain' : target);
      focus('stay');
    } else if (target === 'form') closeForm();
    else back();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void write('complete');
  }

  const early = localStart > now;
  const serverNow = now + (detail?.clockOffset ?? 0);
  const cancelable = Boolean(appointment && onCancel && canCancel(appointment, serverNow) && !attempt && !form && !pending && !cancelNotice);
  const preparationBlocked = Boolean(pending || attempt || form);
  const title = confirmed === 'cancelled' ? 'Rendez-vous annulé' : confirmed === 'booked' ? 'Rendez-vous confirmé' : 'Rendez-vous';
  const eligible = appointment?.state === 'BOOKED' || appointment?.state === 'CHECKED_IN';
  const limited = retryAt > now;
  const reload = feedback === 'stale' || feedback === 'partial' || eligible && detail?.version === undefined;
  const meta = appointment && `${dayLabel(parseDate(localDay(appointment.startAt, appointment.timezone)))} · ${timeRange(appointment)} · ${appointment.timezone}`;
  const zone = appointment?.timezone ?? 'UTC';
  const recorded = outcome && attendanceTime(outcome.value.recordedAt, zone);
  const arrived = outcome?.value.state === 'CHECKED_IN';
  const commandName = form ? 'La fin' : 'L’arrivée';
  const exitUncertain = exit === 'uncertain';

  return <div className="attendance-page etaye-pile etaye-pile--6" ref={container}
    onPointerMove={(event) => { if (event.pointerType === 'mouse') event.currentTarget.dataset.mouseHover = ''; }}
    onPointerDown={(event) => {
      delete event.currentTarget.dataset.keyboard;
      if (event.pointerType !== 'mouse') delete event.currentTarget.dataset.mouseHover;
    }}
    onPointerLeave={(event) => { delete event.currentTarget.dataset.mouseHover; }}
    onKeyDownCapture={(event) => {
      event.currentTarget.dataset.keyboard = '';
      delete event.currentTarget.dataset.mouseHover;
      if (event.key === 'Escape' && form && !attempt && !exit) leave('form');
    }}>
    <div><button type="button" className="attendance-back" aria-disabled={Boolean(pending) || undefined}
      onClick={() => leave()}>Retour à l’agenda</button></div>
    <header className="attendance-title">
      <FocusedHeading focusKey={title}>{title}</FocusedHeading>
      {meta && <p>{meta}</p>}
    </header>
    {confirmed === 'cancelled' && <Notice title="Votre annulation est confirmée." warning={false} />}
    {cancelNotice === 'unverified' && <Notice title="État du rendez-vous à vérifier"
      action={<Action onClick={onVerifyCancel}>Vérifier l’état du rendez-vous</Action>}>
      L’annulation a pu être enregistrée.</Notice>}
    {cancelNotice === 'stale' && <Notice title="Ce rendez-vous a été modifié"
      action={<Action onClick={onVerifyCancel}>Actualiser le rendez-vous</Action>}>
      Actualisez le détail avant de poursuivre.</Notice>}
    {cancelNotice === 'partial' && <Notice title="Le détail n’a pas pu être actualisé"
      action={<Action onClick={onVerifyCancel}>Réessayer</Action>}>
      Le dernier détail chargé est affiché.</Notice>}
    {appointment && appointment.state === 'BOOKED' && !canCancel(appointment, serverNow)
      && <Notice title="Le rendez-vous ne peut plus être annulé en ligne">L’heure de début est atteinte.</Notice>}
    {appointment && appointment.state === 'CHECKED_IN' && !outcome
      && <Notice title="Arrivée enregistrée — annulation indisponible" warning={false}>
        Ce rendez-vous ne peut plus être annulé en ligne.</Notice>}
    {!appointment && (access === 'loading' || pending === 'refresh' ? <div className="schedule-box">
      <Skeleton label={pending === 'refresh' ? 'Actualisation du rendez-vous…' : 'Chargement du rendez-vous…'} />
    </div>
      : access === 'failed' ? <>
        <Notice title="Le détail est indisponible">Le rendez-vous n’a pas pu être chargé.</Notice>
        <div><Action onClick={() => { void refresh(); }} focusId="retry-detail">Réessayer</Action></div>
      </> : access === 'restricted'
        ? <Notice title="Vous ne pouvez pas consulter ce rendez-vous">Le droit de gestion de l’agenda est requis.</Notice>
        : <Notice title="Rendez-vous introuvable">Vérifiez votre sélection dans l’agenda.</Notice>)}
    {appointment && <>
      <section className="schedule-box" aria-labelledby="appointment-detail-title">
        <h2 id="appointment-detail-title" tabIndex={-1} data-focus="detail">Détail</h2>
        <dl>
          <div><dt>Statut du rendez-vous</dt><dd><span className="etaye-statut etaye-statut--neutre">{bookingStatus[appointment.state] ?? 'État indisponible'}</span></dd></div>
          {appointment.patientDisplayName && <div><dt>Patient</dt><dd>{appointment.patientDisplayName}</dd></div>}
          <div><dt>Praticien</dt><dd>{appointment.practitionerDisplayName ?? 'Praticien du cabinet'}</dd></div>
          {appointment.checkedInAt && <div><dt>Arrivée</dt><dd><time dateTime={appointment.checkedInAt}>{attendanceTime(appointment.checkedInAt, zone)}</time></dd></div>}
          {appointment.attendanceCompletedAt && <div><dt>Fin enregistrée</dt><dd><time dateTime={appointment.attendanceCompletedAt}>{attendanceTime(appointment.attendanceCompletedAt, zone)}</time></dd></div>}
          {appointment.schedulingReason && <div><dt>Motif du rendez-vous</dt><dd>{appointment.schedulingReason}</dd></div>}
          {appointment.cancellationReason && <div><dt>Motif d’annulation</dt><dd>{appointment.cancellationReason}</dd></div>}
        </dl>
        {onPreparation && <div className="etaye-ligne">
          <Action busy={preparationBlocked} onClick={preparationBlocked ? undefined : onPreparation}>Préparation de visite</Action>
          {briefHref && !preparationBlocked && <a className="etaye-bouton etaye-bouton--secondaire" href={briefHref(appointment.recordId)}
            onClick={(event) => { event.preventDefault(); navigate(briefHref(appointment.recordId)); }}>Brief de préparation</a>}
        </div>}
        {cancelable && <div className="schedule-detail-actions">
          <button ref={cancelTrigger} type="button" className="etaye-bouton etaye-bouton--secondaire"
            onClick={() => onCancel?.(appointment)}>Annuler le rendez-vous</button>
        </div>}
      </section>
      {!cancelNotice && (eligible || attempt || outcome || reload || feedback === 'refreshed') && <section className="schedule-box" aria-labelledby="presence-title">
        <h2 id="presence-title" tabIndex={-1} data-focus="presence">Présence au rendez-vous</h2>
        {outcome && <Notice title={arrived ? (outcome.verified ? 'Votre demande d’arrivée a été confirmée' : 'Arrivée enregistrée')
          : (outcome.verified ? 'Fin du rendez-vous confirmée' : 'Fin du rendez-vous enregistrée')} warning={false}>
          Heure enregistrée pour ce rendez-vous · {recorded} ({zone}).
          {arrived && appointment.state === 'COMPLETED' && ' Le détail actualisé affiche maintenant « Terminé ».'}
        </Notice>}
        {exit ? <>
          <Notice title={exitUncertain ? 'Quitter avec un résultat incertain ?' : 'Quitter la confirmation de présence ?'}>
            {exitUncertain ? leaveWarning : 'La confirmation en cours sera abandonnée.'}
          </Notice>
          <div className="attendance-actions">
            <Action primary focusId="stay" onClick={() => { setExit(undefined); focus(exitUncertain ? 'verify' : 'confirmation'); }}>
              {exitUncertain ? 'Reprendre la vérification' : 'Reprendre la confirmation'}
            </Action>
            <Action onClick={() => { if (exit === 'form') closeForm(); else discard(); }}>
              {exitUncertain ? 'Quitter vers l’agenda' : 'Abandonner la confirmation'}
            </Action>
          </div>
        </> : attempt ? <>
          <Notice title="Résultat de la demande à vérifier">
            {attempt.action === 'check-in' ? 'L’arrivée a pu être enregistrée.' : 'La fin du rendez-vous a pu être enregistrée.'}
            {' Vérifiez le résultat de la demande d’origine avant toute nouvelle action.'}
          </Notice>
          {pending === 'verify' && <p role="status">Vérification de la demande d’origine en cours…</p>}
          <div className="attendance-actions">
            <Action primary focusId="verify" busy={Boolean(pending) || limited}
              onClick={() => { void write(attempt.action, attempt); }}>Vérifier l’enregistrement</Action>
            <Action busy={Boolean(pending)} onClick={() => leave()}>Quitter la vérification</Action>
          </div>
        </> : reload ? <>
          {feedback === 'stale' ? <Notice title="Ce rendez-vous a été modifié">Votre demande n’a pas été enregistrée. Actualisez le détail avant de décider à nouveau.</Notice>
            : <Notice title="Le détail n’a pas pu être actualisé">Le dernier détail chargé reste affiché. Actualisez-le pour reprendre la saisie.</Notice>}
          <div><Action busy={Boolean(pending)} onClick={() => { void refresh(); }}>
            {feedback === 'stale' ? 'Actualiser le rendez-vous' : 'Réessayer'}
          </Action></div>
        </> : !eligible && feedback === 'refreshed' && !outcome ? (appointment.state === 'CANCELLED'
          ? <Notice title="Ce rendez-vous a été annulé">Le détail ci-dessus affiche le statut actualisé.</Notice>
          : <p role="status">Le détail est à jour.</p>) : eligible && <>
          {feedback === 'refreshed' && <p role="status">Le détail est à jour. Choisissez l’action à effectuer sur ce rendez-vous.</p>}
          {feedback === 'too-early' && <Notice title="La fin n’a pas été enregistrée">L’heure prévue du rendez-vous n’est pas encore atteinte.</Notice>}
          {feedback === 'failed' && <Notice title={`${commandName} n’a pas été enregistrée`}>
            Le service a confirmé le refus.{form && ' Votre confirmation a été conservée.'}
          </Notice>}
          {feedback === 'limited' && <Notice title="Trop de demandes">
            {commandName} n’a pas été enregistrée. Réessayez quand une nouvelle demande est possible.
          </Notice>}
          {form ? <form className="attendance-form" onSubmit={submit}>
            {invalid && <p role="alert" className="attendance-error" id="attendance-confirmation-error">Confirmez que le rendez-vous a eu lieu pour enregistrer sa fin.</p>}
            <label className="attendance-confirmation">
              <input type="checkbox" checked={checked} disabled={Boolean(pending)} data-focus="confirmation"
                aria-invalid={invalid || undefined} aria-describedby={invalid ? 'attendance-confirmation-error' : undefined}
                onChange={(event) => { setChecked(event.target.checked); setInvalid(false); }} />
              Je confirme que le rendez-vous a eu lieu.
            </label>
            <div className="attendance-actions">
              <Action primary submit busy={Boolean(pending) || limited}>{completeLabel}</Action>
              <Action busy={Boolean(pending)} onClick={() => leave('form')}>Retour au détail</Action>
            </div>
          </form> : <>
            {early && <p>La fin peut être enregistrée à partir de {attendanceTime(appointment.startAt, zone)}, l’heure prévue du rendez-vous.</p>}
            <div className="attendance-actions">
              {appointment.state === 'BOOKED' && <Action primary busy={Boolean(pending) || limited}
                onClick={() => { void write('check-in'); }}>Enregistrer l’arrivée</Action>}
              {!early && pending !== 'arrival' && <Action primary={appointment.state === 'CHECKED_IN'} busy={Boolean(pending)}
                focusId="open" onClick={() => { if (!request.current) { setForm(true); setFeedback('idle'); focus('presence'); } }}>
                {completeLabel}
              </Action>}
            </div>
          </>}
        </>}
        {pending && pending !== 'verify' && <p role="status">{{ arrival: 'Enregistrement de l’arrivée en cours…', completion: 'Enregistrement de la fin en cours…',
          refresh: 'Actualisation du rendez-vous…' }[pending]}</p>}
      </section>}
    </>}
  </div>;
}
