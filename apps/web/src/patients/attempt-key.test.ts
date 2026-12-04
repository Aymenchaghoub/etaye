import { describe, expect, it, vi } from 'vitest';
import { AttemptKey, newIdempotencyKey, receiptRetryExpired } from './attempt-key';

function counter() {
  let n = 0;
  return () => `key-${String(++n).padStart(16, '0')}`;
}

describe('idempotency key per attempt', () => {
  it('generates keys long enough for the contract', () => {
    const key = newIdempotencyKey();
    expect(key.length).toBeGreaterThanOrEqual(16);
    expect(key.length).toBeLessThanOrEqual(128);
    expect(newIdempotencyKey()).not.toBe(key);
  });

  it('keeps the key while the body is the same, whatever the property order', () => {
    const keys = new AttemptKey(counter());
    const first = keys.keyFor({ firstName: 'Jeanne', lastName: 'Dupont', phone: null });
    expect(keys.keyFor({ phone: null, lastName: 'Dupont', firstName: 'Jeanne' })).toBe(first);
    expect(keys.keyFor({ firstName: 'Jeanne', lastName: 'Dupont', phone: null, ignored: undefined })).toBe(first);
  });

  it('rotates the key as soon as the body changes, including the confirmation', () => {
    const keys = new AttemptKey(counter());
    const body = { firstName: 'Claire', lastName: 'Martin' };
    const first = keys.keyFor(body);
    const confirmed = keys.keyFor({ ...body, confirmedDistinctRecordIds: ['b', 'a'] });
    expect(confirmed).not.toBe(first);
    // The named record IDs are a set: their order does not make a new attempt.
    expect(keys.keyFor({ ...body, confirmedDistinctRecordIds: ['a', 'b'] })).toBe(confirmed);
    expect(keys.keyFor({ ...body, confirmedDistinctRecordIds: ['a', 'b', 'c'] })).not.toBe(confirmed);
  });

  it('keeps the first-send time across retries and expires exactly at 24 hours', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
      const keys = new AttemptKey(counter());
      const body = { firstName: 'Claire' };
      const key = keys.keyFor(body);
      const attempt = keys.snapshot()!;
      vi.setSystemTime(new Date('2026-12-02T09:59:59.999Z'));
      expect(keys.keyFor(body)).toBe(key);
      expect(keys.snapshot()).toEqual(attempt);
      expect(receiptRetryExpired(attempt.sentAt)).toBe(false);
      vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
      expect(receiptRetryExpired(attempt.sentAt)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts over after a reset', () => {
    const keys = new AttemptKey(counter());
    const first = keys.keyFor({ a: 1 });
    keys.reset();
    expect(keys.keyFor({ a: 1 })).not.toBe(first);
  });

  it('restores the attempt of an unmounted form so the same body is replayed with the same key', () => {
    const body = { firstName: 'Claire', lastName: 'Martin', confirmedDistinctRecordIds: ['a'] };
    const generate = counter();
    const original = new AttemptKey(generate);
    const key = original.keyFor(body);
    const remounted = new AttemptKey(generate, original.snapshot());
    expect(remounted.keyFor(body)).toBe(key);
    // The same body typed again after a remount is still the same attempt; a changed body is not.
    expect(remounted.keyFor({ ...body, confirmedDistinctRecordIds: ['a', 'b'] })).not.toBe(key);
  });

  it('has no snapshot before a first send and none after a reset', () => {
    const keys = new AttemptKey(counter());
    expect(keys.snapshot()).toBeUndefined();
    keys.keyFor({ a: 1 });
    expect(keys.snapshot()).toMatchObject({ key: expect.stringMatching(/^key-/) });
    keys.reset();
    expect(keys.snapshot()).toBeUndefined();
  });
});
