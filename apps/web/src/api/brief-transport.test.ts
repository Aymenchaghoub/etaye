// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createBrowserApi } from './browser';
import type { Generation } from './generated/types.gen';

const practice = '00000000-0000-4000-8000-000000000001';
const record = '00000000-0000-4000-8000-000000000002';
const id = '00000000-0000-4000-8000-000000000003';
const origin = 'https://etaye.example.test';
const base = `/api/v1/practices/${practice}`;
const page = { items: [], nextCursor: null };

function transport() {
  const requests: Request[] = [];
  const api = createBrowserApi(origin, true, { fetch: async (input, options) => {
    const request = new Request(input, options);
    requests.push(request);
    if (new URL(request.url).pathname.endsWith('/csrf')) return Response.json({ token: 'synthetic' });
    return Response.json(page, { headers: { ETag: '"4"' } });
  } });
  return { api, requests };
}

it('reads brief resources under the selected practice and record with no-store', async () => {
  const { api, requests } = transport();
  const signal = new AbortController().signal;
  await api.readRecordSources(practice, record, 'next', signal);
  await api.readBriefs(practice, record, undefined, signal);
  expect(await api.readBrief(practice, id, signal)).toEqual({ ok: true, data: page, etag: '"4"' });
  await api.readBriefTasks(practice, { recordId: record }, signal);
  await api.readBriefTask(practice, id, signal);
  expect(requests.map(({ url, cache, method }) => [url.slice(origin.length), cache, method])).toEqual([
    [`${base}/records/${record}/sources?cursor=next&limit=25`, 'no-store', 'GET'],
    [`${base}/records/${record}/document-versions?purpose=CLINICIAN_BRIEF`, 'no-store', 'GET'],
    [`${base}/document-versions/${id}`, 'no-store', 'GET'],
    [`${base}/tasks?recordId=${record}`, 'no-store', 'GET'],
    [`${base}/tasks/${id}`, 'no-store', 'GET'],
  ]);
});

it('keeps exact request bodies, idempotency keys and optimistic tokens through CSRF', async () => {
  const { api, requests } = transport();
  const signal = new AbortController().signal;
  const body: Generation = { recordId: record, purpose: 'CLINICIAN_BRIEF', recordRevision: 7 };
  await api.generateBrief(practice, body, 'generation', signal);
  await api.acknowledgeBrief(practice, id, '"3"', 'read', signal);
  await api.cancelBriefTask(practice, id, 2, 'cancel', signal);

  const writes = requests.filter((request) => request.method === 'POST');
  expect(writes.map((request) => [request.url.slice(origin.length), request.cache, request.headers.get('X-CSRF-TOKEN'),
    request.headers.get('Idempotency-Key'), request.headers.get('If-Match')])).toEqual([
    [`${base}/tasks`, 'no-store', 'synthetic', 'generation', null],
    [`${base}/document-versions/${id}/acknowledge`, 'no-store', 'synthetic', 'read', '"3"'],
    [`${base}/tasks/${id}/cancel`, 'no-store', 'synthetic', 'cancel', '"2"'],
  ]);
  expect(await writes[0].json()).toEqual(body);
  expect(await writes[1].text()).toBe('');
  expect(await writes[2].json()).toEqual({ reason: 'Annulation demandée' });
});
