import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, CalendarCell, CalendarGrid, Button, Dialog, Heading, I18nProvider, Modal, ModalOverlay } from 'react-aria-components';
import { getDayOfWeek, parseDate, today, type CalendarDate } from '@internationalized/date';
import { accountApi, type AccountResult } from '../api/browser';
import type { AccessContext, Appointment, SchedulingPatient, Session, Slot } from '../api/generated/types.gen';
import { ACCOUNT_PATH } from '../auth/session-work';
import { AuthLogo, FocusedHeading } from '../auth/AuthComponents';
import { setLeaveGuard } from '../patients/leave-guard';
import { PractitionerShell, useShell } from '../patients/PractitionerShell';
import { newIdempotencyKey, receiptRetryExpired } from '../patients/attempt-key';
import { patientName, Skeleton } from '../patients/patient-ui';
import { SchedulingCombobox, SchedulingDirectory, SchedulingRegistration } from './SchedulingIdentity';
import StaffAppointmentDetail from './StaffAppointmentDetail';
import { appointmentBody, bookingStatus, canCancel, collectPages, dayLabel, isUpcoming, localDay, range, readAttendance, readBooking,
  saveAttendance, saveBooking, slotKey, timeRange, type BookingAttempt, type Draft, type RegistrationDraft } from './scheduling';
import { CancelDialog, fetchLatest, focusResultHeading, useCancellation } from './cancellation';
import './scheduling.css';

type AreaProps = { session: Session; context: AccessContext; contexts: AccessContext[];
  select: (path: string) => void; signOut: () => void; expire: () => void; accessChanged: () => void };

type QueryState<T> = { data?: T; issue?: 'failed' | 'restricted'; pending: boolean; key?: string };
type Confirmed = 'booked' | 'cancelled';
type View = 'list' | 'offers' | 'booking' | 'directory' | 'registration' | 'detail';

const blankDraft: Draft = { reason: '' };
const cancelExitWarning = 'L’annulation a pu être enregistrée. Si vous quittez, cet écran ne pourra plus vérifier cette demande.';
const uncertainExitWarning = 'Le rendez-vous peut avoir été enregistré. Si vous quittez, cet écran ne pourra plus vérifier cette demande.';

function useRead<T>(load: (signal: AbortSignal) => Promise<AccountResult<T>>, enabled: boolean, expire: () => void,
  key?: string) {
  const [value, setValue] = useState<QueryState<T>>({ pending: enabled, key });
  const [retry, setRetry] = useState(0);
  const expireRef = useRef(expire);
  expireRef.current = expire;
  useEffect(() => {
    if (!enabled) return;
    const request = new AbortController();
    setValue({ pending: true, key });
    void load(request.signal).then((result) => {
      if (request.signal.aborted) return;
      if (result.ok) setValue({ pending: false, data: result.data, key });
      else if (result.status === 401) expireRef.current();
      else if (result.status === 403 || result.status === 404) setValue({ pending: false, issue: 'restricted', key });
      else setValue({ pending: false, issue: 'failed', key });
    });
    return () => request.abort();
  }, [enabled, key, load, retry]);
  return { ...(value.key === key ? value : { pending: enabled }), refresh: useCallback(() => setRetry((n) => n + 1), []) };
}

function Notice({ title, children, action, warning = true }: { title: string; children?: ReactNode;
  action?: ReactNode; warning?: boolean }) {
  return <div className={`schedule-notice${warning ? ' schedule-warning' : ''}`}>
    <div role="status"><strong>{title}</strong>{children && <p>{children}</p>}</div>{action && <div>{action}</div>}
  </div>;
}

function Secondary({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button type="button" className="etaye-bouton etaye-bouton--secondaire" disabled={disabled} onClick={onClick}>{children}</button>;
}

function ReasonField({ value, change, readOnly }: { value: string; change: (value: string) => void; readOnly?: boolean }) {
  return <label className="etaye-champ">Motif du rendez-vous (facultatif)
    <textarea className="etaye-champ__saisie" rows={2} maxLength={500} readOnly={readOnly} value={value}
      onChange={(event) => change(event.target.value)} />
    <span className="etaye-champ__aide">Indiquez seulement ce qui est utile à l’organisation du rendez-vous.</span>
  </label>;
}

function StaffSchedule(props: AreaProps) {
  const { setDirty, leavePromptOpen } = useShell();
  const markDirty = useCallback((dirty: boolean, discard: () => void, uncertain: boolean, cancelling = false) => {
    setDirty(dirty ? cancelling
      ? { label: 'Annuler le rendez-vous', crumb: 'Annulation', onDiscard: discard,
        exitWarning: uncertain ? cancelExitWarning : undefined }
      : { label: 'Prendre rendez-vous', crumb: 'Réservation', onDiscard: discard,
        exitWarning: uncertain ? uncertainExitWarning : undefined } : null);
  }, [setDirty]);
  return <ScheduleWorkspace {...props} guard={markDirty} leavePromptOpen={leavePromptOpen} />;
}

export default function SchedulingArea(props: AreaProps) {
  if (props.context.kind === 'PORTAL') return <ScheduleWorkspace {...props} />;
  return <PractitionerShell {...props} area="schedule"><StaffSchedule {...props} /></PractitionerShell>;
}

function PortalShell({ context, session, select, signOut, guard, pending, children }: AreaProps & {
  guard: (continuation: () => void) => void; pending: boolean; children: ReactNode;
}) {
  return <div className="etaye-root etaye-papp etaye-patient schedule-shell">
    <header className="etaye-ptop"><AuthLogo patient />
      <p className="etaye-ptop__cabinet">{context.practiceName}<br />{session.account.displayName}</p>
    </header>
    <nav className="etaye-ptabs" aria-label="Espace patient">
      <span aria-current="page">Rendez-vous</span>
      <button type="button" className="etaye-bouton etaye-bouton--discret" disabled={pending}
        onClick={() => guard(() => select(ACCOUNT_PATH))}>Changer de contexte</button>
    </nav>
    <main className="etaye-pmain">{children}</main>
    <footer className="etaye-ppied">
      <span>Démonstration — personnes et données fictives</span>
      <button type="button" className="etaye-bouton etaye-bouton--discret" disabled={pending}
        onClick={() => guard(signOut)}>Se déconnecter</button>
    </footer>
  </div>;
}

function AppointmentDetail({ appointment, confirmed, patient, back, cancelable, onCancel, trigger, notice, onVerify }: {
  appointment: Appointment; confirmed?: Confirmed; patient: boolean; back: () => void; cancelable: boolean;
  onCancel: () => void; trigger: RefObject<HTMLButtonElement | null>; notice?: 'unverified' | 'stale' | 'partial';
  onVerify: () => void;
}) {
  const cancelled = appointment.state === 'CANCELLED';
  const started = appointment.state === 'BOOKED' && !canCancel(appointment);
  const title = confirmed === 'cancelled' ? 'Rendez-vous annulé' : confirmed === 'booked' ? 'Rendez-vous confirmé' : 'Détail du rendez-vous';
  return <div className="etaye-pile">
    <div><Secondary onClick={back}>{patient ? (cancelled ? 'Voir l’historique' : 'Retour à mes rendez-vous') : 'Retour à l’agenda'}</Secondary></div>
    <FocusedHeading focusKey={title}>{title}</FocusedHeading>
    <p>{dayLabel(parseDate(localDay(appointment.startAt, appointment.timezone)))} · {timeRange(appointment)} · {appointment.timezone}</p>
    {confirmed === 'cancelled' && <Notice title="Votre annulation est confirmée." warning={false} />}
    {notice === 'unverified' && <Notice title="État du rendez-vous à vérifier"
      action={<Secondary onClick={onVerify}>Vérifier l’état du rendez-vous</Secondary>}>
      L’annulation a pu être enregistrée.</Notice>}
    {notice === 'stale' && <Notice title="Ce rendez-vous a été modifié"
      action={<Secondary onClick={onVerify}>Actualiser le rendez-vous</Secondary>}>
      Actualisez le détail avant de poursuivre.</Notice>}
    {notice === 'partial' && <Notice title="Le détail n’a pas pu être actualisé"
      action={<Secondary onClick={onVerify}>Réessayer</Secondary>}>Le dernier détail chargé est affiché.</Notice>}
    {started && <Notice title="Le rendez-vous ne peut plus être annulé en ligne">L’heure de début est atteinte.</Notice>}
    {appointment.state === 'CHECKED_IN' && <Notice title="Arrivée enregistrée" warning={false}>
      Ce rendez-vous est consultable en lecture seule.</Notice>}
    <dl className="schedule-box schedule-facts">
      {appointment.patientDisplayName && <div><dt>Patient</dt><dd>{appointment.patientDisplayName}</dd></div>}
      <div><dt>Praticien</dt><dd>{appointment.practitionerDisplayName ?? 'Praticien du cabinet'}</dd></div>
      <div><dt>Statut</dt><dd><span className="schedule-status">{bookingStatus[appointment.state] ?? 'État indisponible'}</span></dd></div>
      {appointment.schedulingReason && !(cancelled && patient) && <div><dt>Motif du rendez-vous</dt><dd>{appointment.schedulingReason}</dd></div>}
      {appointment.cancellationReason && !patient && <div><dt>Motif d’annulation</dt><dd>{appointment.cancellationReason}</dd></div>}
    </dl>
    {cancelable && <div className="schedule-detail-actions">
      <button ref={trigger} type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={onCancel}>Annuler le rendez-vous</button>
    </div>}
  </div>;
}

function DayStrip({ days, value, changed }: { days: CalendarDate[]; value: string; changed: (value: string) => void }) {
  return <div className="schedule-days" role="group" aria-label="Choisir un jour">
    {days.map((day) => <button className="schedule-day" type="button" key={day.toString()}
      aria-pressed={day.toString() === value} onClick={() => changed(day.toString())}>{dayLabel(day, 'short')}</button>)}
  </div>;
}

function DayNavigation({ current, value, changed }: { current: CalendarDate; value: string; changed: (value: string) => void }) {
  const selected = parseDate(value);
  const first = selected.compare(current.add({ days: 4 })) > 0 ? selected : selected.compare(current) < 0 ? selected : current;
  return <div className="etaye-pile">
    <div className="etaye-ligne">
      <Secondary onClick={() => changed(selected.subtract({ days: 1 }).toString())}>Jour précédent</Secondary>
      <Secondary onClick={() => changed(current.toString())}>Aujourd’hui</Secondary>
      <Secondary onClick={() => changed(selected.add({ days: 1 }).toString())}>Jour suivant</Secondary>
    </div>
    <DayStrip days={Array.from({ length: 5 }, (_, index) => first.add({ days: index }))} value={value} changed={changed} />
  </div>;
}

function CalendarPicker({ day, changed, closed }: { day: string; changed: (value: string) => void; closed: (value: CalendarDate) => boolean }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const close = useCallback(() => { setOpen(false); trigger.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return;
    region.current?.querySelector<HTMLElement>('[data-selected]')?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && region.current?.contains(document.activeElement)) close();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [close, open]);
  return <div ref={region} className="schedule-calendar-wrap">
    <button ref={trigger} type="button" className="etaye-bouton etaye-bouton--secondaire" aria-expanded={open}
      onClick={() => setOpen(!open)}>Calendrier</button>
    {open && <div className="schedule-calendar-row"><Calendar aria-label="Date de l’agenda" value={parseDate(day)} defaultFocusedValue={parseDate(day)}
      onChange={(value) => { changed(value.toString()); close(); }}
      className="schedule-box schedule-calendar">
      <header className="etaye-ligne">
        <Button slot="previous" className="etaye-bouton etaye-bouton--secondaire" aria-label="Mois précédent">‹</Button>
        <Heading />
        <Button slot="next" className="etaye-bouton etaye-bouton--secondaire" aria-label="Mois suivant">›</Button>
      </header>
      <CalendarGrid>{(date) => {
        const noOffers = closed(parseDate(date.toString()));
        return <CalendarCell className="schedule-calendar-day" date={date}
          data-no-offers={noOffers || undefined}>
          {({ formattedDate }) => <span title={noOffers ? 'Aucun créneau proposé' : undefined}>{formattedDate}</span>}
        </CalendarCell>;
      }}</CalendarGrid>
    </Calendar></div>}
  </div>;
}

function SlotList({ slots, select, draft, disabled }: { slots: Slot[]; select: (slot: Slot) => void; draft?: Draft; disabled?: boolean }) {
  const unavailable = !draft?.unavailableForRecord || draft.unavailableForRecord === draft.patient?.recordId
    ? draft?.unavailable : undefined;
  return <div className="schedule-slots" role="group" aria-label="Horaires proposés">
    {unavailable && <p className="schedule-taken">{timeRange(unavailable)} · horaire précédent</p>}
    {slots.filter((slot) => !unavailable || slotKey(slot) !== slotKey(unavailable)).map((slot) =>
      <button key={slotKey(slot)} type="button" className="schedule-slot"
      aria-pressed={draft?.slot && slotKey(draft.slot) === slotKey(slot) || false} disabled={disabled}
      onClick={() => select(slot)}>
      <span>{timeRange(slot)}</span><small>{slot.practitionerDisplayName ?? 'Praticien du cabinet'}</small>
    </button>)}
  </div>;
}

function AppointmentRows({ rows, onSelect }: { rows: Appointment[]; onSelect: (appointment: Appointment) => void }) {
  return <ul className="schedule-list">
    {rows.map((row) => <li key={row.id}>
      <div>
        <strong>{dayLabel(parseDate(localDay(row.startAt, row.timezone)), 'short')} · {timeRange(row)}</strong>
        {row.patientDisplayName && <p>{row.patientDisplayName}</p>}
        <p>{row.practitionerDisplayName ?? 'Praticien du cabinet'} · {row.timezone}</p>
      </div>
      <span className="schedule-status">{bookingStatus[row.state] ?? 'État indisponible'}</span>
      <Secondary onClick={() => onSelect(row)}>Voir le rendez-vous</Secondary>
    </li>)}
  </ul>;
}

type AgendaEntry = { kind: 'appointment'; value: Appointment } | { kind: 'offer'; value: Slot };

function StaffAgendaGrid({ appointments, slots, week, zone, onDetail, onOffer }: {
  appointments: Appointment[]; slots: Slot[]; week: boolean; zone: string;
  onDetail: (appointment: Appointment) => void; onOffer: (slot: Slot) => void;
}) {
  const entries: AgendaEntry[] = [
    ...appointments.map((value) => ({ kind: 'appointment' as const, value })),
    ...slots.map((value) => ({ kind: 'offer' as const, value })),
  ];
  if (!entries.length) return null;
  const labels = new Map<string, string>();
  const columns = (entry: AgendaEntry) => week
    ? localDay(entry.value.startAt, zone) : entry.value.practitionerId;
  for (const entry of entries) {
    labels.set(columns(entry), week ? dayLabel(parseDate(columns(entry)), 'short')
      : entry.value.practitionerDisplayName ?? 'Praticien du cabinet');
  }
  const columnIds = [...labels.keys()].sort((a, b) => week ? a.localeCompare(b) : labels.get(a)!.localeCompare(labels.get(b)!, 'fr'));
  const rows = new Map<string, AgendaEntry[]>();
  for (const entry of entries.sort((a, b) => Date.parse(a.value.startAt) - Date.parse(b.value.startAt))) {
    const time = timeRange(entry.value);
    rows.set(time, [...(rows.get(time) ?? []), entry]);
  }
  return <table className="schedule-grid">
    <caption>{week ? 'Agenda de la semaine' : 'Rendez-vous et créneaux proposés'}</caption>
    <thead><tr><th scope="col">Heure</th>{columnIds.map((id) => <th key={id} scope="col">{labels.get(id)}</th>)}</tr></thead>
    <tbody>{[...rows].map(([time, matching]) => <tr key={time}>
      <th scope="row">{time}</th>
      {columnIds.map((id) => <td key={id}>{matching.filter((entry) => columns(entry) === id).map((entry) =>
        entry.kind === 'appointment'
          ? <button type="button" className="schedule-grid-booked" key={entry.value.id} onClick={() => onDetail(entry.value)}>
              <strong>{entry.value.patientDisplayName ?? 'Rendez-vous'}</strong>
              <span>{bookingStatus[entry.value.state] ?? 'État indisponible'}{week && ` · ${entry.value.practitionerDisplayName ?? ''}`}</span>
            </button>
          : <button type="button" className="etaye-bouton etaye-bouton--discret" key={slotKey(entry.value)}
              aria-label={`Choisir ce créneau · ${time} · ${entry.value.practitionerDisplayName ?? ''}`}
              onClick={() => onOffer(entry.value)}>Choisir ce créneau</button>
      )}</td>)}
    </tr>)}</tbody>
  </table>;
}

function ScheduleWorkspace(props: AreaProps & {
  guard?: (dirty: boolean, discard: () => void, uncertain: boolean, cancelling?: boolean) => void;
  leavePromptOpen?: boolean;
}) {
  const { session, context, expire, guard, leavePromptOpen, select } = props;
  const practice = context.practiceId;
  const patient = context.kind === 'PORTAL';
  const scope = `${session.account.id}/${context.grantId}`;
  const [restored] = useState(() => readBooking(scope));
  const [restoredAttendance] = useState(() => patient ? undefined : readAttendance(scope));
  const [draft, setDraft] = useState<Draft>(restored?.draft ?? blankDraft);
  const [uncertain, setUncertain] = useState<BookingAttempt | undefined>(restored?.attempt);
  const [registrationQuery, setRegistrationQuery] = useState('');
  const [view, setView] = useState<View>(() => {
    if (!restored) return restoredAttendance ? 'detail' : 'list';
    if (restored.registration) return 'registration';
    return restored.choosingOffer ? 'offers' : 'booking';
  });
  const [pending, setPending] = useState(false);
  const [registration, setRegistration] = useState(restored?.registration);
  const [exit, setExit] = useState<(() => void) | undefined>();
  const [detailId, setDetailId] = useState(restoredAttendance?.appointmentId);
  const [ownDetail, setOwnDetail] = useState<Appointment>();
  const [confirmed, setConfirmed] = useState<Confirmed>();
  const [fresh, setFresh] = useState<Appointment>();
  const [pageNotice, setPageNotice] = useState<'unverified' | 'stale' | 'partial'>();
  const cancelTrigger = useRef<HTMLButtonElement>(null);
  const selectedId = useRef<string | undefined>(undefined);
  const [failure, setFailure] = useState('');
  const [status, setStatus] = useState('');
  const [denied, setDenied] = useState(false);
  const [inputCleared, setInputCleared] = useState(false);
  const [chosenDay, setChosenDay] = useState(() => {
    const lastSlot = restored?.draft.slot ?? restored?.draft.unavailable;
    return lastSlot && localDay(lastSlot.startAt, lastSlot.timezone);
  });
  const [week, setWeek] = useState(false);
  const [profile, setProfile] = useState('');
  const [dialogElement, setDialogElement] = useState<HTMLElement | null>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const opening = useRef<HTMLButtonElement>(null);
  useEffect(() => () => request.current?.abort(), []);

  const staffAllowed = Boolean(context.scheduling);
  const links = useRead(useCallback(async (signal) => {
    const result = await collectPages((cursor) => accountApi.ownPortalLinks(cursor, signal), signal);
    if (!result.ok) return result;
    const link = result.data.items.find((item) => item.id === context.grantId && item.practiceId === practice && item.state === 'ACTIVE');
    return link ? { ok: true, data: link.recordId } : { ok: false, status: 404, retryAfter: 0 };
  }, [context.grantId, practice]), patient, expire);
  const ownRecord = links.data;
  const allowed = !denied && (patient ? Boolean(ownRecord) : staffAllowed);
  const slots = useRead(useCallback((signal) =>
    collectPages((cursor) => accountApi.offeredSlots(practice, { limit: 100, cursor }, signal), signal),
  [practice]), allowed, expire);
  const practitioners = useRead(useCallback((signal) =>
    collectPages((cursor) => accountApi.practitioners(practice, cursor, signal), signal),
  [practice]), allowed && !patient, expire);
  const knownZone = slots.data?.timezone ?? context.timezone;
  const zone = knownZone ?? 'UTC';
  const currentDay = today(zone);
  const day = chosenDay ?? currentDay.toString();
  const first = week ? parseDate(day).subtract({ days: getDayOfWeek(parseDate(day), 'fr-FR') }) : parseDate(day);
  const periodFrom = first.toString();
  const interval = patient ? undefined : range(periodFrom, week ? 7 : 1, zone);
  const from = interval?.from;
  const to = interval?.to;
  const practitionerId = patient ? undefined : profile || undefined;
  const appointmentKey = patient ? `${practice}/${ownRecord}` : `${practice}/${from}/${to}/${zone}/${practitionerId}`;
  const appointments = useRead(useCallback((signal) => {
    return collectPages((cursor) => patient && ownRecord
      ? accountApi.ownAppointments(practice, ownRecord, { cursor }, signal)
      : accountApi.appointments(practice, { from, to, practitionerId, cursor }, signal), signal);
  }, [from, ownRecord, patient, practice, practitionerId, to]), allowed, expire, appointmentKey);
  const invalidAccess = denied || links.issue === 'restricted' || slots.issue === 'restricted' || appointments.issue === 'restricted'
    || Boolean(patient && restored?.ownRecord && ownRecord && restored.ownRecord !== ownRecord);

  const cancellation = useCancellation({
    practice, ownRecord, expire,
    denied: () => setDenied(true),
    committed: (cancelled) => {
      setFresh(cancelled);
      setConfirmed(cancelled.state === 'CANCELLED' ? 'cancelled' : undefined);
      setPageNotice(undefined);
      slots.refresh();
      appointments.refresh();
      focusResultHeading();
    },
    refreshed: (latest) => {
      setFresh(latest);
      setConfirmed(undefined);
      slots.refresh();
      appointments.refresh();
    },
    unverified: (id) => {
      setPageNotice('unverified');
      void verifyDetail(id);
    },
    stale: () => setPageNotice('stale'),
    reread: (id) => void verifyDetail(id),
    closed: () => window.requestAnimationFrame(() =>
      (cancelTrigger.current ?? document.querySelector<HTMLElement>('.schedule-workspace h1'))?.focus()),
  });
  const { reset: resetCancellation, draft: cancelDraft } = cancellation;
  const cancelling = Boolean(cancelDraft && (cancelDraft.reason.trim() || cancelDraft.attempt || cancelDraft.uncertain));
  const cancelUnconfirmed = cancelDraft?.phase === 'pending' || cancelDraft?.uncertain === true;

  const dirty = view === 'booking' || view === 'directory' || view === 'registration' || view === 'offers';
  const hasDraft = (dirty && Boolean(draft.slot || draft.unavailable || draft.patient || draft.reason || uncertain || registration))
    || cancelling;
  const discard = useCallback(() => {
    setRegistrationQuery('');
    saveBooking(scope, undefined);
    setDraft(blankDraft);
    setUncertain(undefined);
    setFailure('');
    setStatus('');
    setRegistration(undefined);
    resetCancellation();
  }, [resetCancellation, scope]);
  const hasUnconfirmedRequest = pending || uncertain !== undefined || cancelUnconfirmed;
  const staffDetail = !patient && !invalidAccess && staffAllowed && !exit && view === 'detail' && Boolean(detailId);
  useEffect(() => {
    if (!staffDetail || cancelling) guard?.(hasDraft, discard, hasUnconfirmedRequest, cancelling);
  }, [guard, hasDraft, discard, hasUnconfirmedRequest, cancelling, staffDetail]);
  useEffect(() => () => guard?.(false, discard, false), [guard, discard]);

  useEffect(() => {
    if (invalidAccess) {
      if (hasDraft) setInputCleared(true);
      discard();
      saveAttendance(scope, undefined);
    }
    else if (allowed && dirty) {
      const attempt = request.current ? readBooking(scope)?.attempt : uncertain;
      saveBooking(scope, dirty && hasDraft ? { draft, attempt, ownRecord, registration, choosingOffer: view === 'offers' } : undefined);
    }
  }, [allowed, dirty, discard, draft, hasDraft, invalidAccess, ownRecord, registration, scope, uncertain, view]);

  const rememberRegistration = useCallback((latest: RegistrationDraft | undefined) => {
    setRegistration(latest);
    if (latest) saveBooking(scope, { draft, attempt: uncertain, ownRecord, registration: latest });
    else {
      const saved = readBooking(scope);
      if (saved?.registration) saveBooking(scope, { ...saved, registration: undefined });
    }
  }, [draft, ownRecord, scope, uncertain]);

  const offerDays = useMemo(() => new Set((slots.data?.items ?? []).map((slot) => localDay(slot.startAt, slot.timezone))), [slots.data]);
  const offers = (slots.data?.items ?? []).filter((slot) => (!profile || slot.practitionerId === profile) &&
    localDay(slot.startAt, slot.timezone) === day);
  const now = Date.now();
  const upcoming = (appointments.data?.items ?? []).filter((item) => isUpcoming(item, now));
  const past = (appointments.data?.items ?? []).filter((item) => !isUpcoming(item, now))
    .sort((a, b) => Date.parse(b.startAt) - Date.parse(a.startAt));
  const slotStale = Boolean(draft.slot && slots.data && !slots.data.items.some((slot) => slotKey(slot) === slotKey(draft.slot!)));
  const selection = draft.slot ?? draft.unavailable;
  const retained = selection && `${dayLabel(parseDate(localDay(selection.startAt, selection.timezone)))} · ${timeRange(selection)} · ${selection.timezone}`;
  const locked = hasUnconfirmedRequest;
  const offerUnavailable = !draft.slot || slots.pending || Boolean(slots.issue) || slotStale;
  const overlapForAnotherPatient = draft.unavailableForRecord !== undefined && draft.unavailableForRecord !== draft.patient?.recordId;
  const failureNotice = failure && !overlapForAnotherPatient ? <Notice title={failure}>
    {uncertain ? 'Le résultat sera vérifié avec la demande d’origine.' :
      draft.unavailable ? 'Votre saisie est conservée. Choisissez un autre horaire.' : undefined}
  </Notice> : null;

  function selectSlot(slot: Slot) {
    setDraft((previous) => ({ ...previous, slot, unavailable: undefined, unavailableForRecord: undefined }));
    setFailure('');
  }

  function changeReason(reason: string) { setDraft((previous) => ({ ...previous, reason })); }

  const attemptExit = useCallback((continuation: () => void) => {
    if (pending) return;
    if (hasDraft) setExit(() => continuation);
    else continuation();
  }, [hasDraft, pending]);

  useEffect(() => {
    if (!patient || invalidAccess || (!hasDraft && !pending)) return;
    setLeaveGuard((target) => {
      attemptExit(() => select(target));
      return true;
    });
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      setLeaveGuard(undefined);
      window.removeEventListener('beforeunload', warn);
    };
  }, [attemptExit, hasDraft, invalidAccess, patient, pending, select]);

  const backToList = useCallback(() => {
    selectedId.current = undefined;
    setConfirmed(undefined);
    setFresh(undefined);
    setPageNotice(undefined);
    resetCancellation();
    setView('list');
    window.requestAnimationFrame(() => opening.current?.focus());
  }, [resetCancellation]);

  function closeBooking() { attemptExit(() => { discard(); backToList(); }); }

  function backToBooking() {
    setRegistrationQuery('');
    setRegistration(undefined);
    setView('booking');
    slots.refresh();
  }

  function choose(person: SchedulingPatient, registered = false) {
    setRegistrationQuery('');
    setDraft((previous) => ({ ...previous, patient: person }));
    setView('booking');
    setRegistration(undefined);
    setStatus(registered ? `${patientName(person)} a été inscrit. Vérifiez le créneau avant de confirmer.` : '');
    if (registered || view === 'directory') slots.refresh();
  }

  async function verifyDetail(id = fresh?.id ?? detailId) {
    if (!id) return;
    const result = await fetchLatest(practice, ownRecord, id);
    // A late answer for an appointment that is no longer selected must not replace the one on screen.
    if (selectedId.current !== undefined && selectedId.current !== id) return;
    if (result.ok) {
      setFresh(result.data);
      // A re-read that finds a terminal row must not keep announcing a confirmed booking.
      setConfirmed((current) => result.data.state === 'BOOKED' ? current : undefined);
      setPageNotice(undefined);
      slots.refresh();
      appointments.refresh();
      focusResultHeading();
    } else if (result.status === 401) expire();
    else if (result.status === 403 || result.status === 404) setDenied(true);
    else setPageNotice((current) => current === 'unverified' ? current : 'partial');
  }

  function openDetail(appointment: Appointment) {
    selectedId.current = appointment.id;
    setConfirmed(undefined);
    setFresh(undefined);
    setPageNotice(undefined);
    cancellation.reset();
    setDetailId(appointment.id);
    setOwnDetail(patient ? appointment : undefined);
    setView('detail');
  }

  async function confirm() {
    if (request.current || !allowed || invalidAccess) return;
    if (uncertain && receiptRetryExpired(uncertain.sentAt)) {
      discard();
      backToList();
      appointments.refresh();
      slots.refresh();
      setStatus('Consultez les rendez-vous actualisés avant de confirmer une nouvelle réservation.');
      return;
    }
    const body = uncertain?.body ?? appointmentBody(draft, ownRecord);
    if (!body) {
      setFailure(!patient && !draft.patient ? 'Sélectionnez un patient pour continuer.' : 'Choisissez un horaire proposé.');
      return;
    }
    const attempt = uncertain ?? { body, key: newIdempotencyKey(), sentAt: Date.now() };
    saveBooking(scope, { draft, attempt, ownRecord });
    const active = new AbortController();
    request.current = active;
    setPending(true);
    setFailure('');
    setStatus('');
    const result = await accountApi.book(practice, ownRecord, body, attempt.key, active.signal);
    if (active.signal.aborted) return;
    request.current = undefined;
    setPending(false);
    if (result.ok) {
      discard();
      selectedId.current = result.data.id;
      setDetailId(result.data.id);
      setOwnDetail(patient ? result.data : undefined);
      setFresh(undefined);
      setPageNotice(undefined);
      // A replayed booking receipt can return a row that is no longer BOOKED: show it as terminal, never as new.
      setConfirmed(result.data.state === 'BOOKED' ? 'booked' : undefined);
      setView('detail');
      slots.refresh();
      appointments.refresh();
      return;
    }
    if (result.status === 401) { expire(); return; }
    if (result.status === 403 || result.status === 404) { setDenied(true); return; }
    if (result.status === 0 || result.status >= 500 || (uncertain && result.status === 429)) {
      setUncertain(attempt);
      setFailure('La confirmation n’a pas été reçue. Vérifiez le résultat de la même demande.');
      return;
    }
    setUncertain(undefined);
    saveBooking(scope, { draft, ownRecord });
    if (result.code === 'SLOT_CONFLICT' || result.code === 'PATIENT_OVERLAP' || result.code === 'INVALID_OFFER') {
      setFailure(result.code === 'PATIENT_OVERLAP' ? (patient ? 'Cet horaire chevauche l’un de vos rendez-vous.'
        : 'Ce patient a déjà un rendez-vous qui chevauche cet horaire.')
        : result.code === 'SLOT_CONFLICT' ? 'Ce créneau vient d’être réservé.' : 'Ce créneau n’est plus proposé.');
      setDraft((previous) => ({ ...previous, unavailable: previous.slot, slot: undefined,
        unavailableForRecord: !patient && result.code === 'PATIENT_OVERLAP' ? body.recordId : undefined }));
      if (patient) setView('offers');
      slots.refresh();
    } else {
      setFailure(result.status === 429 ? 'Trop de demandes. Réessayez dans un instant.' : 'Impossible de confirmer le rendez-vous. Vérifiez la saisie.');
    }
  }

  if (invalidAccess && patient) return <div className="etaye-root etaye-auth">
    <main className="etaye-auth__corps"><div className="etaye-auth__carte">
      <FocusedHeading>Accès à l’espace patient indisponible</FocusedHeading>
      <p>Votre accès à cet espace a changé.</p>
      {inputCleared && <p role="status">La saisie de la réservation a été effacée.</p>}
      <Secondary onClick={() => { discard(); select(ACCOUNT_PATH); }}>Revenir au choix d’accès</Secondary>
    </div></main>
  </div>;
  let content: ReactNode;

  if (invalidAccess || !patient && !staffAllowed) {
    content = <><FocusedHeading>Accès à l’agenda refusé</FocusedHeading>
      <p>Votre accès actuel ne permet pas d’ouvrir cet agenda.</p>
      {inputCleared && <p role="status">La saisie de la réservation a été effacée.</p>}</>;
  } else if (patient && !ownRecord) {
    content = links.issue === 'failed'
      ? <Notice title="Impossible de vérifier votre accès" action={<Secondary onClick={links.refresh}>Réessayer</Secondary>} />
      : <Skeleton label="Vérification de l’accès à vos rendez-vous…" />;
  } else if (exit) {
    content = <div className="schedule-box">
      <FocusedHeading>{cancelling ? 'Quitter cette annulation ?' : 'Quitter la réservation ?'}</FocusedHeading>
      <p>{cancelling
        ? (hasUnconfirmedRequest ? cancelExitWarning : 'Le motif saisi sera effacé si vous quittez.')
        : uncertain ? uncertainExitWarning : 'Votre choix et votre motif seront effacés si vous quittez.'}</p>
      <Secondary onClick={() => setExit(undefined)}>{cancelling ? 'Rester sur l’annulation' : 'Rester sur la réservation'}</Secondary>
      <Secondary onClick={() => { discard(); setExit(undefined); exit(); }}>Quitter sans enregistrer</Secondary>
    </div>;
  } else if (view === 'detail') {
    const detail = patient ? (fresh ?? ownDetail) : undefined;
    content = patient ? detail && <>
      <AppointmentDetail appointment={detail} confirmed={confirmed} patient back={backToList}
        cancelable={canCancel(detail)} trigger={cancelTrigger}
        onCancel={() => cancellation.open(detail)} notice={pageNotice}
        onVerify={() => void verifyDetail(detail.id)} />
      <CancelDialog state={cancellation} patient patientName={detail.patientDisplayName}
        practiceName={context.practiceName} accountName={session.account.displayName} visible={!leavePromptOpen} />
    </>
      : detailId && <>
        <StaffAppointmentDetail key={`${scope}/${detailId}`} practice={practice} grant={context.grantId}
          scope={scope} id={detailId} confirmed={confirmed} externalAppointment={fresh}
          cancelNotice={pageNotice} onVerifyCancel={() => void verifyDetail(detailId)}
          onCancel={(appointment) => cancellation.open(appointment)} cancelTrigger={cancelTrigger}
          cancelling={cancelling} back={backToList} expire={expire} accessChanged={props.accessChanged}
          changed={() => { appointments.refresh(); slots.refresh(); }} />
        <CancelDialog state={cancellation} patient={false} patientName={cancelDraft?.appointment.patientDisplayName}
          practiceName={context.practiceName} accountName={session.account.displayName} visible={!leavePromptOpen} />
      </>;
  } else if (view === 'directory') {
    content = <SchedulingDirectory practiceId={practice} expire={expire} choose={choose}
      register={() => { setRegistrationQuery(''); setView('registration'); }} back={backToBooking} retained={retained}
      initialQuery={registrationQuery} />;
  } else if (view === 'registration') {
    content = <SchedulingRegistration practiceId={practice} expire={expire} allowed={context.scheduling?.canRegisterPatient === true}
      choose={choose} back={backToBooking} retained={retained} restored={registration}
      remember={rememberRegistration} reviewExpired={(query) => {
        setRegistrationQuery(query);
        setView('directory');
      }} />;
  } else if (patient && view === 'offers') {
    content = <>
      <div><Secondary onClick={closeBooking}>Retour à mes rendez-vous</Secondary></div>
      <FocusedHeading>Prendre rendez-vous</FocusedHeading>
      <p>{context.practiceName}{knownZone && ` · ${knownZone}`}</p>
      <DayNavigation current={currentDay} value={day} changed={(nextDay) => {
        setChosenDay(nextDay);
        if (nextDay !== day) setDraft((previous) => ({ ...previous, slot: undefined }));
      }} />
      {failureNotice}
      {slots.pending ? <Skeleton label="Chargement des créneaux…" /> : slots.issue === 'failed'
        ? <Notice title="Impossible de charger les créneaux"
            action={<Secondary onClick={slots.refresh}>Réessayer</Secondary>}>Vos rendez-vous restent accessibles.</Notice>
        : <section className="schedule-box" aria-label="Horaires du jour">
          <h2>{dayLabel(parseDate(day))}</h2>
          {offers.length ? <SlotList slots={offers} select={selectSlot} draft={draft} />
            : <p>Aucun créneau proposé ce jour. Choisissez un autre jour.</p>}
          <ReasonField value={draft.reason} change={changeReason} />
          <div><button className="etaye-bouton etaye-bouton--principal" type="button" disabled={offerUnavailable}
            onClick={() => { setFailure(''); setView('booking'); }}>Vérifier le rendez-vous</button></div>
        </section>}
    </>;
  } else if (patient && view === 'booking') {
    const slot = draft.slot;
    content = <>
      <FocusedHeading>Vérifier votre rendez-vous</FocusedHeading>
      {slot && <section className="schedule-box" aria-label="Détails de la réservation">
        <h2>{dayLabel(parseDate(localDay(slot.startAt, slot.timezone)))}</h2>
        <p>{timeRange(slot)}</p>
        <p>{slot.practitionerDisplayName ?? 'Praticien du cabinet'} · {slot.timezone}</p>
        {draft.reason.trim() && <dl className="schedule-facts"><div><dt>Motif</dt><dd>{draft.reason}</dd></div></dl>}
      </section>}
      {failureNotice}
      {!locked && slotStale && <Notice title="Ce créneau n’est plus proposé.">Votre motif est conservé. Choisissez un autre horaire.</Notice>}
      {!locked && slots.issue === 'failed' && <Notice title="Impossible d’actualiser les horaires"
        action={<Secondary onClick={slots.refresh}>Réessayer</Secondary>} />}
      <div className="etaye-ligne">
        <button className="etaye-bouton etaye-bouton--principal" type="button" disabled={pending || !uncertain && offerUnavailable}
          onClick={() => void confirm()}>{pending ? 'Confirmation en cours…' : uncertain ? 'Vérifier la réservation' : 'Confirmer le rendez-vous'}</button>
        {!locked && <Secondary onClick={() => setView('offers')}>Modifier mon choix</Secondary>}
      </div>
    </>;
  } else {
    const showGrid = !patient && !slots.pending && !appointments.pending && !slots.issue && !appointments.issue;
    const last = first.add({ days: week ? 7 : 1 }).toString();
    const gridOffers = (slots.data?.items ?? []).filter((slot) => {
      const date = localDay(slot.startAt, zone);
      return date >= periodFrom && date < last && (!profile || slot.practitionerId === profile);
    });
    const displayedOffers = week ? gridOffers : offers;
    const offersByDay = new Map<string, Slot[]>();
    for (const slot of displayedOffers) {
      const date = localDay(slot.startAt, zone);
      const group = offersByDay.get(date) ?? [];
      group.push(slot);
      offersByDay.set(date, group);
    }
    function openOffer(slot: Slot) {
      setChosenDay(localDay(slot.startAt, slot.timezone));
      setDraft({ ...blankDraft, slot });
      setView('booking');
    }
    const list = <>
      <header className="schedule-title">
        <div><h1>{patient ? 'Mes rendez-vous' : 'Agenda du cabinet'}</h1>
          <p>{context.practiceName}{knownZone && ` · ${knownZone}`}</p></div>
        <button ref={opening} className="etaye-bouton etaye-bouton--principal" type="button"
          onClick={() => setView(patient ? 'offers' : 'booking')}>Prendre rendez-vous</button>
      </header>
      {view === 'list' && status && <p role="status">{status}</p>}
      {!patient && context.displayRole !== 'CLINICAL' && <Notice title="Accès planification" warning={false}>
        Consultez les informations nécessaires à l’organisation des rendez-vous.</Notice>}
      {!patient && <section className="etaye-pile" aria-label="Dates et créneaux">
        <DayNavigation current={currentDay} value={day} changed={setChosenDay} />
        <div className="schedule-filters">
          <label className="etaye-champ">Vue
            <select className="etaye-champ__saisie" value={week ? 'week' : 'day'} onChange={(event) => setWeek(event.target.value === 'week')}>
              <option value="day">Jour</option><option value="week">Semaine</option>
            </select>
          </label>
          <label className="etaye-champ">Praticien
            <select className="etaye-champ__saisie" value={profile} onChange={(event) => setProfile(event.target.value)}>
              <option value="">Tous les praticiens</option>
              {practitioners.data?.items.map((item) => <option value={item.id} key={item.id}>{item.displayName}</option>)}
            </select>
          </label>
          <CalendarPicker day={day} changed={setChosenDay}
            closed={(value) => Boolean(slots.data) && value.compare(currentDay) >= 0 && !offerDays.has(value.toString())} />
        </div>
        {practitioners.issue === 'failed' && <Notice title="Impossible de charger les praticiens"
          action={<Secondary onClick={practitioners.refresh}>Réessayer</Secondary>} />}
        {slots.issue === 'failed' && <Notice title="Impossible de charger les créneaux"
          action={<Secondary onClick={slots.refresh}>Réessayer</Secondary>}>Les rendez-vous déjà chargés restent affichés.</Notice>}
        {slots.pending ? <Skeleton label="Chargement des créneaux…" /> : !slots.issue && <>
          {displayedOffers.length === 0 ? <p className="schedule-empty">{week
            ? 'Aucun créneau proposé cette semaine.' : 'Aucun créneau proposé ce jour. Choisissez un autre jour.'}</p> :
            <div className={showGrid ? 'etaye-pile schedule-narrow' : 'etaye-pile'}>
              {[...offersByDay].map(([date, datedSlots]) => <div key={date}>
                {week && <h2>{dayLabel(parseDate(date))}</h2>}
                <SlotList slots={datedSlots} select={openOffer} />
              </div>)}
            </div>}
        </>}
      </section>}
      {showGrid && <StaffAgendaGrid appointments={appointments.data?.items ?? []} slots={gridOffers}
        week={week} zone={zone} onDetail={openDetail} onOffer={openOffer} />}
      <section className={`etaye-pile${showGrid && (appointments.data?.items.length ?? 0) > 0
        ? ' schedule-narrow' : ''}`} aria-label="Rendez-vous confirmés">
        {appointments.issue === 'failed' && <Notice title="Impossible de charger les rendez-vous"
          action={<Secondary onClick={appointments.refresh}>Réessayer</Secondary>} />}
        {appointments.pending && <Skeleton label="Chargement des rendez-vous…" />}
        {appointments.data && (patient ? <>
          <h2>À venir</h2>{upcoming.length ? <AppointmentRows rows={upcoming} onSelect={openDetail} /> : <p>Vous n’avez pas de rendez-vous à venir.</p>}
          <h2>Historique</h2>{past.length ? <AppointmentRows rows={past} onSelect={openDetail} /> : <p>Aucun rendez-vous dans l’historique sur la période affichée.</p>}
        </> : <>
          <h2>{week ? 'Agenda de la semaine' : dayLabel(parseDate(day))}</h2>
          {appointments.data.items.length ? <AppointmentRows rows={appointments.data.items} onSelect={openDetail} />
            : <p className="schedule-empty">Aucun rendez-vous sur cette période.</p>}
        </>)}
      </section>
    </>;

    const form = <>
      {failureNotice}
      {status && <Notice title={status} warning={false} />}
      {!patient && <>
        <SchedulingCombobox practiceId={practice} expire={expire}
          choose={choose} selected={draft.patient} disabled={locked} container={dialogElement ?? undefined}
          clear={() => setDraft((previous) => ({ ...previous, patient: undefined }))} />
        {!locked && <div className="etaye-ligne">
          <Secondary onClick={() => setView('directory')}>Ouvrir le répertoire</Secondary>
          <Secondary onClick={() => setView('registration')}>Inscrire un patient</Secondary>
        </div>}
      </>}
      <section className="etaye-pile" aria-label="Praticien et horaire">
        <h2>Praticien et horaire</h2>
        {!retained && <p>Choisissez un horaire proposé pour continuer.</p>}
        {retained && <p className="schedule-retained">{draft.unavailable ? 'Horaire précédent' : 'Créneau choisi'} · {retained}
          {selection?.practitionerDisplayName && ` · ${selection.practitionerDisplayName}`}</p>}
        {!locked && <>
          {slotStale && <Notice title="Ce créneau n’est plus proposé.">Votre saisie est conservée. Choisissez un autre horaire.</Notice>}
          <DayNavigation current={currentDay} value={day} changed={setChosenDay} />
          {slots.pending && <Skeleton label="Actualisation des créneaux…" />}
          {slots.issue === 'failed' && <Notice title="Impossible d’actualiser les horaires"
            action={<Secondary onClick={slots.refresh}>Réessayer</Secondary>} />}
          {!slots.pending && !slots.issue && (offers.length
            ? <SlotList slots={offers} select={selectSlot} draft={draft} />
            : <p>Aucun créneau proposé ce jour.</p>)}
        </>}
      </section>
      <ReasonField value={draft.reason} change={changeReason} readOnly={locked} />
    </>;
    const buttons = <div className="etaye-ligne">
      <button className="etaye-bouton etaye-bouton--principal" type="button"
        disabled={pending || (!uncertain && offerUnavailable)}
        onClick={() => void confirm()}>{pending ? 'Confirmation en cours…' : uncertain ? 'Vérifier la réservation' : 'Confirmer le rendez-vous'}</button>
      {!locked && <Secondary onClick={closeBooking}>Annuler</Secondary>}
    </div>;
    if (view === 'booking') content = <>{list}
      <ModalOverlay className="etaye-root schedule-overlay" isOpen={!leavePromptOpen} isKeyboardDismissDisabled={locked}
        onOpenChange={(open) => { if (!open) closeBooking(); }}>
        <Modal className="schedule-modal">
          <Dialog className="schedule-dialog" ref={setDialogElement}>
            <header><Heading slot="title" level={1}>Prendre rendez-vous</Heading>
              <Secondary onClick={closeBooking} disabled={locked}>Fermer</Secondary></header>
            <div className="schedule-dialog-body">{form}</div>
            <footer>{buttons}</footer>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>;
    else content = list;
  }

  const page = <I18nProvider locale="fr-FR"><div className="etaye-pile etaye-pile--6 schedule-workspace">{content}</div></I18nProvider>;
  return patient ? <PortalShell {...props} guard={attemptExit} pending={pending}>{page}</PortalShell> : page;
}
