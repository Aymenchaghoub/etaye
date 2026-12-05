// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createBrowserApi, type AttendanceAttempt } from './browser';
import type { AppointmentCreate } from './generated/types.gen';

const practice = '01234567-1111-4111-8111-012345678901';
const record = '01234567-2222-4222-8222-012345678901';
const appointment = '01234567-3333-4333-8333-012345678901';
const staff = `/api/v1/practices/${practice}`;
const own = `/api/v1/portal/practices/${practice}/records/${record}/appointments`;
const origin = 'https://etaye.example.test';

const body = {
  recordId: record,
  practitionerId: '01234567-4444-4444-8444-012345678901',
  startAt: '2026-12-01T09:00:00Z',
  endAt: '2026-12-01T09:30:00Z',
  timezone: 'Europe/Paris',
} satisfies AppointmentCreate;

function browser(respond: (request: Request) => Response) {
  const requests: Request[] = [];
  const send = async (input: RequestInfo | URL, options?: RequestInit) => {
    const request = new Request(input, options);
    requests.push(request);
    return respond(request);
  };
  return { api: createBrowserApi(origin, true, { fetch: send }), requests };
}

describe('scheduling transport', () => {
  it('sends no-store reads to the exact staff or patient resource', async () => {
    const page = { items: [], nextCursor: null };
    const { api, requests } = browser(() => Response.json(page));
    const results = await Promise.all([
      api.offeredSlots(practice, { limit: 10 }), api.practitioners(practice, 'next'),
      api.appointments(practice, { state: 'BOOKED' }), api.appointment(practice, appointment),
      api.ownPortalLinks('next'), api.ownAppointments(practice, record, { limit: 10 }),
      api.lookupSchedulingPatient(practice, 'Léa', 'next'),
    ]);
    expect(results).toEqual(Array.from({ length: 7 }, () => ({ ok: true, data: page })));
    expect(requests.map(({ url }) => url)).toEqual([
      `${origin}${staff}/slots?limit=10`, `${origin}${staff}/practitioners?cursor=next`,
      `${origin}${staff}/appointments?state=BOOKED`, `${origin}${staff}/appointments/${appointment}`,
      `${origin}/api/v1/account/portal-links?cursor=next`, `${origin}${own}?limit=10`,
      `${origin}${staff}/scheduling/patients?q=L%C3%A9a&cursor=next`,
    ]);
    expect(requests.map(({ method, cache, credentials }) => [method, cache, credentials]))
      .toEqual(Array.from({ length: 7 }, () => ['GET', 'no-store', 'same-origin']));
  });

  it('keeps the selected booking route, exact body and idempotency key through CSRF', async () => {
    const saved = { ...body, id: appointment, state: 'BOOKED' };
    const { api, requests } = browser((req) => new URL(req.url).pathname === '/api/v1/csrf'
      ? Response.json({ token: 'synthetic-token' })
      : Response.json(saved, { status: 201, headers: { ETag: '"0"' } }));
    for (const [selector, route] of [[undefined, `${staff}/appointments`], [record, own]] as const) {
      const result = await api.book(practice, selector, body, 'synthetic-booking-key');
      expect(result).toEqual({ ok: true, data: saved, etag: '"0"' });
      const request = requests.at(-1)!;
      expect(request.url).toBe(origin + route);
      expect(request.method).toBe('POST');
      expect(request.headers.get('Idempotency-Key')).toBe('synthetic-booking-key');
      expect(request.headers.get('X-CSRF-TOKEN')).toBe('synthetic-token');
      expect(await request.json()).toEqual(body);
    }
    expect(requests).toHaveLength(4);
  });

  it('keeps typed registration refusals and skips the mutation when CSRF fails', async () => {
    const input = { firstName: 'Léa', lastName: 'Fictive', dateOfBirth: '1980-01-01' };
    const { api, requests } = browser((req) => new URL(req.url).pathname === '/api/v1/csrf'
      ? Response.json({ token: 'synthetic-token' })
      : Response.json({ code: 'DUPLICATE_PATIENT' }, { status: 409 }));
    expect(await api.registerSchedulingPatient(practice, input, 'synthetic-registration-key'))
      .toMatchObject({ ok: false, status: 409, code: 'DUPLICATE_PATIENT' });
    expect(requests.at(-1)?.url).toBe(`${origin}${staff}/scheduling/patients`);

    const refused = browser(() => Response.json({ code: 'CSRF_REJECTED' }, { status: 403 }));
    expect(await refused.api.book(practice, record, body, 'synthetic-booking-key'))
      .toMatchObject({ ok: false, status: 403, code: 'CSRF_REJECTED' });
    expect(refused.requests).toHaveLength(1);
  });

  it('treats a lost or malformed successful response body as an unknown outcome', async () => {
    const { api } = browser((req) => {
      if (new URL(req.url).pathname === '/api/v1/csrf') return Response.json({ token: 'synthetic-token' });
      return new Response('{', { status: req.method === 'POST' ? 201 : 200,
        headers: { 'Content-Type': 'application/json' } });
    });
    const uncertain = { ok: false, status: 0, retryAfter: 0 };
    expect(await api.ownAppointments(practice, record, {})).toEqual(uncertain);
    expect(await api.book(practice, record, body, 'synthetic-booking-key')).toEqual(uncertain);
  });

  it('sends and replays the exact attendance commands and precondition', async () => {
    const saved = { appointmentId: appointment, state: 'CHECKED_IN', version: 3, recordedAt: body.startAt };
    const { api, requests } = browser((request) => new URL(request.url).pathname === '/api/v1/csrf'
      ? Response.json({ token: 'synthetic-token' })
      : Response.json({ ...saved, state: request.url.endsWith('/complete') ? 'COMPLETED' : saved.state }, { headers: { ETag: '"3"' } }));
    for (const [action, state] of [['check-in', 'CHECKED_IN'], ['complete', 'COMPLETED']] as const) {
      const attempt = { appointmentId: appointment, action, version: 2, key: 'synthetic-attendance-key' };
      for (let replay = 0; replay < 2; replay += 1) {
        expect(await api.recordAttendance(practice, attempt)).toEqual({ ok: true, data: { ...saved, state }, etag: '"3"' });
        const request = requests.at(-1)!;
        expect(request.url).toBe(`${origin}${staff}/appointments/${appointment}/${action}`);
        expect(request.method).toBe('POST');
        expect(request.cache).toBe('no-store');
        expect(request.headers.get('X-CSRF-TOKEN')).toBe('synthetic-token');
        expect(request.headers.get('If-Match')).toBe('"2"');
        expect(request.headers.get('Idempotency-Key')).toBe(attempt.key);
        expect(await request.text()).toBe(action === 'check-in' ? '' : '{"attendanceConfirmed":true}');
      }
    }
  });

  it('requires an exact committed outcome and keeps typed refusals', async () => {
    const attempt: AttendanceAttempt = { appointmentId: appointment, action: 'complete', version: 2, key: 'synthetic-attendance-key' };
    const valid = { appointmentId: appointment, version: 3, state: 'COMPLETED', recordedAt: body.startAt };
    const replies = [
      Response.json({ ...valid, appointmentId: record }, { headers: { ETag: '"3"' } }),
      Response.json({ ...valid, version: 4 }, { headers: { ETag: '"4"' } }),
      Response.json(valid, { headers: { ETag: '"2"' } }),
      Response.json({ ...valid, state: 'CHECKED_IN' }, { headers: { ETag: '"3"' } }),
      Response.json({ ...valid, recordedAt: 123 }, { headers: { ETag: '"3"' } }),
      Response.json({ ...valid, recordedAt: 'unreadable' }, { headers: { ETag: '"3"' } }),
      new Response('{', { headers: { 'Content-Type': 'application/json' } }),
    ];
    const { api } = browser((request) => new URL(request.url).pathname === '/api/v1/csrf'
      ? Response.json({ token: 'synthetic-token' })
      : replies.shift() ?? Response.json({ code: 'STALE_VERSION' }, { status: 412 }));
    while (replies.length) expect(await api.recordAttendance(practice, attempt)).toEqual({ ok: false, status: 0, retryAfter: 0 });
    expect(await api.recordAttendance(practice, attempt)).toMatchObject({ ok: false, status: 412, code: 'STALE_VERSION' });
  });

  it('sends the exact cancellation route, quoted version, reason, key and CSRF header', async () => {
    const cancelled = { ...body, id: appointment, state: 'CANCELLED', version: 4 };
    const { api, requests } = browser((req) => new URL(req.url).pathname === '/api/v1/csrf'
      ? Response.json({ token: 'synthetic-token' })
      : Response.json(cancelled, { headers: { ETag: '"4"' } }));
    for (const [selector, route] of [
      [undefined, `${staff}/appointments/${appointment}/cancel`], [record, `${own}/${appointment}/cancel`],
    ] as const) {
      const result = await api.cancelAppointment(practice, selector, appointment, 3, 'Motif fictif', 'synthetic-cancel-key');
      expect(result).toEqual({ ok: true, data: cancelled, etag: '"4"' });
      const request = requests.at(-1)!;
      expect(request.url).toBe(origin + route);
      expect(request.method).toBe('POST');
      expect(request.headers.get('If-Match')).toBe('"3"');
      expect(request.headers.get('Idempotency-Key')).toBe('synthetic-cancel-key');
      expect(request.headers.get('X-CSRF-TOKEN')).toBe('synthetic-token');
      expect(await request.json()).toEqual({ reason: 'Motif fictif' });
    }
  });

  it('keeps typed cancellation refusals, the retry delay and an unknown outcome distinct', async () => {
    const refusal = (status: number, code: string, headers: Record<string, string> = {}) =>
      browser((req) => new URL(req.url).pathname === '/api/v1/csrf'
        ? Response.json({ token: 'synthetic-token' }) : Response.json({ code }, { status, headers }));
    for (const [status, code] of [[412, 'STALE_VERSION'], [422, 'APPOINTMENT_NOT_CANCELLABLE'],
      [422, 'CANCELLATION_CUTOFF'], [404, 'NOT_FOUND']] as const) {
      expect(await refusal(status, code).api.cancelAppointment(practice, undefined, appointment, 0, 'x', 'synthetic-cancel-key'))
        .toMatchObject({ ok: false, status, code });
    }
    expect(await refusal(429, 'RATE_LIMITED', { 'Retry-After': '7' }).api
      .cancelAppointment(practice, record, appointment, 0, 'x', 'synthetic-cancel-key'))
      .toMatchObject({ ok: false, status: 429, retryAfter: 7 });
    const lost = browser((req) => new URL(req.url).pathname === '/api/v1/csrf'
      ? Response.json({ token: 'synthetic-token' })
      : new Response('{', { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect(await lost.api.cancelAppointment(practice, record, appointment, 0, 'x', 'synthetic-cancel-key'))
      .toEqual({ ok: false, status: 0, retryAfter: 0 });
    const closed = browser(() => Response.json({ code: 'CSRF_REJECTED' }, { status: 403 }));
    expect(await closed.api.cancelAppointment(practice, undefined, appointment, 0, 'x', 'synthetic-cancel-key'))
      .toMatchObject({ ok: false, status: 403 });
    expect(closed.requests).toHaveLength(1);
  });
});


describe('preparation transport', () => {
  it('keeps patient and cabinet paths, exact version, body and CSRF on preparation operations', async () => {
    const path = { practiceId: practice, appointmentId: appointment, recordId: record };
    const { api, requests } = browser((request) => new URL(request.url).pathname === '/api/v1/csrf'
      ? Response.json({ token: 'synthetic-token' })
      : Response.json({}, { headers: { ETag: '"2"' } }));
    const answers = { concerns: 'Brouillon fictif' };
    await api.ownPreparation(path);
    await api.cabinetPreparation(practice, appointment);
    await api.savePreparation(path, '"1"', answers);
    await api.sendPreparation(path, '"2"', 'synthetic-send-key', { answers, sharingConfirmed: true });
    await api.acknowledgePreparation(practice, appointment, '"1"', 'synthetic-read-key');
    const operations = requests.filter((request) => !request.url.endsWith('/csrf'));
    expect(operations.map((request) => [request.method, request.url, request.cache, request.headers.get('If-Match')])).toEqual([
      ['GET', `${origin}${own}/${appointment}/preparation`, 'no-store', null],
      ['GET', `${origin}${staff}/appointments/${appointment}/preparation`, 'no-store', null],
      ['PATCH', `${origin}${own}/${appointment}/preparation`, 'no-store', '"1"'],
      ['POST', `${origin}${own}/${appointment}/preparation`, 'no-store', '"2"'],
      ['POST', `${origin}${staff}/appointments/${appointment}/preparation/acknowledge`, 'no-store', '"1"'],
    ]);
    expect(operations.slice(2).map((request) => request.headers.get('X-CSRF-TOKEN'))).toEqual([
      'synthetic-token', 'synthetic-token', 'synthetic-token',
    ]);
    expect(operations.slice(2).map((request) => request.headers.get('Idempotency-Key'))).toEqual([
      null, 'synthetic-send-key', 'synthetic-read-key',
    ]);
    expect(await operations[2].json()).toEqual(answers);
    expect(await operations[3].json()).toEqual({ answers, sharingConfirmed: true });
    expect(await operations[4].text()).toBe('');
  });
});
