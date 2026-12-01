import { type CalendarDate, parseDate } from '@internationalized/date';
import type { AppointmentCreate, PatientRegistration, SchedulingPatient, Slot } from '../api/generated/types.gen';
import type { AccountResult, AttendanceAttempt } from '../api/browser';
import type { AttemptSnapshot } from '../patients/attempt-key';

export const bookingStatus: Readonly<Record<string, string>> = {
  BOOKED: 'Réservé', CHECKED_IN: 'Arrivée enregistrée', COMPLETED: 'Terminé', CANCELLED: 'Annulé', NO_SHOW: 'Non honoré',
};

export type Draft = { slot?: Slot; unavailable?: Slot; unavailableForRecord?: string; patient?: SchedulingPatient; reason: string };
export type BookingAttempt = { body: AppointmentCreate; key: string };
export type RegistrationFields = { firstName: string; lastName: string; day: string; month: string; year: string; email: string; phone: string };
export type RegistrationDraft = { values: RegistrationFields; candidates?: SchedulingPatient[];
  uncertain?: PatientRegistration; attempt?: AttemptSnapshot };
export type SavedBooking = { draft: Draft; attempt?: BookingAttempt; ownRecord?: string; registration?: RegistrationDraft; choosingOffer?: boolean };

let activeScope: string | undefined;
let booking: SavedBooking | undefined;
let attendance: AttendanceAttempt | undefined;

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

export function saveAttendance(scope: string, value: AttendanceAttempt | undefined) {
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
