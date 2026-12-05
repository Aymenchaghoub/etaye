import { type CalendarDate, parseDate } from '@internationalized/date';
import type { Appointment, AppointmentCreate, PatientRegistration, SchedulingPatient, Slot } from '../api/generated/types.gen';
import type { AccountResult, AttendanceAttempt } from '../api/browser';
import type { AttemptSnapshot } from '../patients/attempt-key';

export const bookingStatus: Readonly<Record<string, string>> = {
  BOOKED: 'Réservé', CHECKED_IN: 'Arrivée enregistrée', COMPLETED: 'Terminé', CANCELLED: 'Annulé', NO_SHOW: 'Non honoré',
};

export type Draft = { slot?: Slot; unavailable?: Slot; unavailableForRecord?: string; patient?: SchedulingPatient; reason: string };
export type BookingAttempt = { body: AppointmentCreate; key: string; sentAt: number };
export type RetainedAttendanceAttempt = AttendanceAttempt & { sentAt: number };
export type RegistrationFields = { firstName: string; lastName: string; day: string; month: string; year: string; email: string; phone: string };
export type RegistrationDraft = { values: RegistrationFields; candidates?: SchedulingPatient[];
  uncertain?: PatientRegistration; attempt?: AttemptSnapshot };
export type SavedBooking = { draft: Draft; attempt?: BookingAttempt; ownRecord?: string; registration?: RegistrationDraft; choosingOffer?: boolean };

let activeScope: string | undefined;
let booking: SavedBooking | undefined;
let attendance: RetainedAttendanceAttempt | undefined;

export function keepSchedulingScope(scope: string | undefined) {
  if (activeScope !== scope) {
    activeScope = scope;
    booking = undefined;
    attendance = undefined;
  }
}

export function readBooking(scope: string) {
  return activeScope === scope ? booking : undefined;
}

export function saveBooking(scope: string, value: SavedBooking | undefined) {
  if (activeScope === scope) booking = value;
}

export function readAttendance(scope: string) {
  return activeScope === scope ? attendance : undefined;
}

export function saveAttendance(scope: string, value: RetainedAttendanceAttempt | undefined) {
  if (activeScope === scope) attendance = value;
}

export function slotKey(slot: Slot) {
  return `${slot.practitionerId}/${slot.startAt}/${slot.endAt}`;
}

export function localDay(instant: string, zone: string) {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (key: string) => parts.find((item) => item.type === key)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function dayLabel(day: CalendarDate, width: 'short' | 'long' = 'long') {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC', weekday: width, day: 'numeric', month: width, year: width === 'long' ? 'numeric' : undefined,
  }).format(day.toDate('UTC'));
}

export function range(day: string, days: number, zone: string) {
  const first = parseDate(day);
  return { from: first.toDate(zone).toISOString(), to: first.add({ days }).toDate(zone).toISOString() };
}

export function timeRange(slot: { startAt: string; endAt: string; timezone: string }) {
  const format = new Intl.DateTimeFormat('fr-FR', { timeZone: slot.timezone, hour: '2-digit', minute: '2-digit' });
  return `${format.format(new Date(slot.startAt)).replace(':', ' h ')} – ${format.format(new Date(slot.endAt)).replace(':', ' h ')}`;
}

export function attendanceTime(instant: string, zone: string) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: zone, hour: '2-digit', minute: '2-digit' })
    .format(new Date(instant)).replace(':', ' h ');
}

export function appointmentBody(draft: Draft, ownRecord?: string): AppointmentCreate | undefined {
  const recordId = ownRecord ?? draft.patient?.recordId;
  if (!recordId || !draft.slot) return undefined;
  const { practitionerId, startAt, endAt, timezone } = draft.slot;
  return { recordId, practitionerId, startAt, endAt, timezone,
    schedulingReason: draft.reason.trim() || undefined };
}

/** The server bounds the reason in UTF-16 units and refuses control characters other than line breaks and tabs. */
export const CANCELLATION_REASON_LIMIT = 1000;
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** Mirrors the server: C0 and C1 control characters are refused except tab, line feed and carriage return. */
function hasUnreadable(text: string) {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159)) return true;
  }
  return false;
}
export type ReasonProblem = 'required' | 'too-long' | 'unreadable';

export function reasonProblem(reason: string): ReasonProblem | undefined {
  const text = reason.trim();
  // Text made only of separators or invisible format characters carries no reason.
  if (!text || /^[\p{Z}\p{Cf}\s]*$/u.test(text)) return 'required';
  if (text.length > CANCELLATION_REASON_LIMIT) return 'too-long';
  return hasUnreadable(text) || LONE_SURROGATE.test(text) ? 'unreadable' : undefined;
}

/** A BOOKED appointment can be cancelled only strictly before its start; the server re-checks at commit. */
export function canCancel(appointment: Appointment, now = Date.now()) {
  return appointment.state === 'BOOKED' && Date.parse(appointment.startAt) > now;
}

/** Future cancelled appointments belong to the history, not to the upcoming list (UD-92 E1). */
export function isUpcoming(appointment: Appointment, now = Date.now()) {
  return appointment.state !== 'CANCELLED' && Date.parse(appointment.startAt) >= now;
}

export type DataPage<T> = { items: T[]; nextCursor: string | null };

export async function collectPages<T, P extends DataPage<T>>(get: (cursor?: string) => Promise<AccountResult<P>>,
  signal: AbortSignal): Promise<AccountResult<P>> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  while (!signal.aborted) {
    const result = await get(cursor);
    if (!result.ok) return result;
    items.push(...result.data.items);
    const next = result.data.nextCursor;
    if (!next) return { ok: true, data: { ...result.data, items } };
    if (seen.has(next)) break;
    seen.add(next);
    cursor = next;
  }
  return { ok: false, status: 0, retryAfter: 0 };
}
