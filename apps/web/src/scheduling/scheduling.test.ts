import { parseDate } from '@internationalized/date';
import { afterEach, describe, expect, it } from 'vitest';
import type { SchedulingPatient, Slot } from '../api/generated/types.gen';
import type { AttendanceAttempt } from '../api/browser';
import { appointmentBody, attendanceTime, collectPages, dayLabel, keepSchedulingScope, localDay, range,
  readAttendance, readBooking, saveAttendance, saveBooking, slotKey, timeRange } from './scheduling';
import { schedulingPath, schedulingRoute } from './routes';

const record = '12345678-1234-1234-1234-123456789abc';
const profile = '98765432-1234-1234-1234-123456789abc';
const slot: Slot = { startAt: '2026-10-25T00:30:00Z', endAt: '2026-10-25T01:00:00Z',
  timezone: 'Europe/Paris', practitionerId: profile };
const patient: SchedulingPatient = { id: record, practiceId: profile, recordId: record,
  firstName: 'Claire', lastName: 'Martin', dateOfBirth: '1978-04-18', contactEmail: null, phone: null };

afterEach(() => keepSchedulingScope(undefined));

describe('scheduling date and transport values', () => {
  it('uses practice dates and zoned midnight across a 25-hour day', () => {
    expect(localDay('2026-10-24T22:30:00Z', slot.timezone)).toBe('2026-10-25');
    expect(range('2026-10-25', 1, slot.timezone)).toEqual({
      from: '2026-10-24T22:00:00.000Z', to: '2026-10-25T23:00:00.000Z',
    });
    expect(dayLabel(parseDate('2026-10-25'))).toContain('octobre 2026');
    expect(dayLabel(parseDate('2026-10-25'), 'short')).toContain('25');
    expect(timeRange(slot)).toBe('02 h 30 – 02 h 00');
    expect(attendanceTime(slot.startAt, slot.timezone)).toBe('02 h 30');
    expect(slotKey(slot)).toContain(profile);
  });

  it('requires a selected offer and authorized record selector, and omits blank reasons', () => {
    expect(appointmentBody({ reason: '', patient })).toBeUndefined();
    expect(appointmentBody({ reason: '', slot })).toBeUndefined();
    expect(appointmentBody({ reason: ' ', slot, patient })).toEqual({
      recordId: record, practitionerId: profile, startAt: slot.startAt, endAt: slot.endAt,
      timezone: slot.timezone, schedulingReason: undefined,
    });
    expect(appointmentBody({ reason: ' Suivi ', slot }, record)?.schedulingReason).toBe('Suivi');
  });

  it('matches only exact staff and patient paths without putting private input in the URL', () => {
    const staff = `/compte/pratiques/${record}`;
    const own = `/compte/patient/${record}`;
    expect(schedulingRoute(schedulingPath(staff))).toEqual({ base: staff, grantId: record, kind: 'MEMBERSHIP' });
    expect(schedulingRoute(schedulingPath(own))).toEqual({ base: own, grantId: record, kind: 'PORTAL' });
    expect(schedulingRoute(`${staff}/rendez-vous`)).toBeUndefined();
  });

  it('keeps uncertain work in memory for the same grant only', () => {
    keepSchedulingScope('a/practice-one');
    saveBooking('b/practice-one', { draft: { slot, reason: 'ignored' } });
    expect(readBooking('a/practice-one')).toBeUndefined();
    const draft = { slot, reason: 'Retained', patient };
    saveBooking('a/practice-one', { draft, attempt: { body: appointmentBody(draft)!, key: 'fixed-key' } });
    keepSchedulingScope('a/practice-one');
    expect(readBooking('a/practice-one')?.attempt?.key).toBe('fixed-key');
    keepSchedulingScope('a/practice-two');
    expect(readBooking('a/practice-one')).toBeUndefined();
    expect(readBooking('a/practice-two')).toBeUndefined();
  });

  it('keeps the original attendance attempt only in the same account and grant', () => {
    const exact: AttendanceAttempt = { appointmentId: record, action: 'complete', key: 'fixed-key', version: 1 };
    keepSchedulingScope('a/practice-one');
    saveAttendance('b/practice-one', exact);
    expect(readAttendance('a/practice-one')).toBeUndefined();
    saveAttendance('a/practice-one', exact);
    keepSchedulingScope('a/practice-one');
    expect(readAttendance('a/practice-one')).toEqual(exact);
    expect(readAttendance('b/practice-one')).toBeUndefined();
    keepSchedulingScope('a/practice-two');
    expect(readAttendance('a/practice-two')).toBeUndefined();
    keepSchedulingScope('a/practice-one');
    expect(readAttendance('a/practice-one')).toBeUndefined();
  });

  it('follows a cursor exactly and refuses cycles, network failures and aborts', async () => {
    const signal = new AbortController();
    const result = await collectPages((cursor) => Promise.resolve({ ok: true,
      data: { items: [cursor ? 2 : 1], nextCursor: cursor ? null : 'next', timezone: 'UTC' } }), signal.signal);
    expect(result).toEqual({ ok: true, data: { items: [1, 2], nextCursor: null, timezone: 'UTC' } });
    const failure = { ok: false, status: 503, retryAfter: 2 } as const;
    expect(await collectPages(() => Promise.resolve(failure), signal.signal)).toEqual(failure);
    expect(await collectPages(() => Promise.resolve({ ok: true, data: { items: [], nextCursor: 'cycle' } }), signal.signal))
      .toMatchObject({ ok: false, status: 0 });
    signal.abort();
    expect(await collectPages(() => Promise.resolve(failure), signal.signal)).toMatchObject({ ok: false, status: 0 });
  });
});
