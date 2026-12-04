import { parseDate } from '@internationalized/date';
import { afterEach, describe, expect, it } from 'vitest';
import type { Appointment, SchedulingPatient, Slot } from '../api/generated/types.gen';
import { appointmentBody, attendanceTime, canCancel, collectPages, dayLabel, isUpcoming, keepSchedulingScope, localDay, range,
  readAttendance, readBooking, reasonProblem, saveAttendance, saveBooking, slotKey, timeRange, type RetainedAttendanceAttempt } from './scheduling';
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
    saveBooking('a/practice-one', { draft, attempt: { body: appointmentBody(draft)!, key: 'fixed-key', sentAt: 123 } });
    keepSchedulingScope('a/practice-one');
    expect(readBooking('a/practice-one')?.attempt?.key).toBe('fixed-key');
    keepSchedulingScope('a/practice-two');
    expect(readBooking('a/practice-one')).toBeUndefined();
    expect(readBooking('a/practice-two')).toBeUndefined();
  });

  it('keeps the original attendance attempt only in the same account and grant', () => {
    const exact: RetainedAttendanceAttempt = { appointmentId: record, action: 'complete', key: 'fixed-key', version: 1, sentAt: 123 };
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

describe('cancellation rules', () => {
  const now = Date.parse('2026-11-30T07:00:00Z');
  const booked = { ...slot, id: record, version: 0, state: 'BOOKED', startAt: '2026-11-30T08:00:00Z' } as Appointment;

  it('validates the reason like the server: required, 1000 UTF-16 units and no control characters', () => {
    expect(reasonProblem('')).toBe('required');
    expect(reasonProblem(' \n\t ')).toBe('required');
    expect(reasonProblem('A'.repeat(1000))).toBeUndefined();
    expect(reasonProblem('A'.repeat(1001))).toBe('too-long');
    expect(reasonProblem('😀'.repeat(501))).toBe('too-long');
    expect(reasonProblem(`  ${'A'.repeat(1000)}  `)).toBeUndefined();
    expect(reasonProblem('Ligne 1\r\nLigne\t2')).toBeUndefined();
    for (const code of [0, 8, 11, 31, 127, 159]) expect(reasonProblem(`a${String.fromCharCode(code)}b`)).toBe('unreadable');
    expect(reasonProblem('\u00a0\u200b\u200d\ufeff')).toBe('required');
    expect(reasonProblem('👩\u200d⚕️ suivi')).toBeUndefined();
    expect(reasonProblem('a\ud800b')).toBe('unreadable');
    expect(reasonProblem('a\udc00')).toBe('unreadable');
    expect(reasonProblem('😀')).toBeUndefined();
    expect(reasonProblem(`a${String.fromCharCode(160)}b`)).toBeUndefined();
  });

  it('allows cancelling only a BOOKED appointment strictly before its start', () => {
    expect(canCancel(booked, now)).toBe(true);
    expect(canCancel({ ...booked, startAt: new Date(now).toISOString() }, now)).toBe(false);
    expect(canCancel({ ...booked, startAt: new Date(now - 1).toISOString() }, now)).toBe(false);
    for (const state of ['CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const) {
      expect(canCancel({ ...booked, state }, now)).toBe(false);
    }
  });

  it('keeps a future cancelled appointment in the history, not among the upcoming ones', () => {
    expect(isUpcoming(booked, now)).toBe(true);
    expect(isUpcoming({ ...booked, state: 'CANCELLED' }, now)).toBe(false);
    expect(isUpcoming({ ...booked, state: 'COMPLETED', startAt: '2026-11-29T08:00:00Z' }, now)).toBe(false);
    expect(isUpcoming({ ...booked, startAt: new Date(now).toISOString() }, now)).toBe(true);
  });
});
