/** One idempotency key per distinct request body: a retry of the same body replays, a changed body is a new attempt. */
export function newIdempotencyKey(): string {
  return globalThis.crypto.randomUUID();
}

const RECEIPT_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Measure from the first send, which precedes receipt insertion on the server. */
export function receiptRetryExpired(sentAt: number): boolean {
  return Date.now() - sentAt >= RECEIPT_WINDOW_MS;
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, canonical(item)]));
  }
  return value;
}

export type AttemptSnapshot = { body: string; key: string; sentAt: number };

export class AttemptKey {
  private body?: string;
  private key?: string;
  private sentAt?: number;

  /** `restored` brings back the attempt of a form that was unmounted (hidden tab, expired session) before it resolved. */
  constructor(private readonly generate: () => string = newIdempotencyKey, restored?: AttemptSnapshot) {
    this.body = restored?.body;
    this.key = restored?.key;
    this.sentAt = restored?.sentAt;
  }

  keyFor(body: unknown): string {
    const next = JSON.stringify(canonical(body));
    if (next !== this.body || !this.key) {
      this.body = next;
      this.key = this.generate();
      this.sentAt = Date.now();
    }
    return this.key;
  }

  snapshot(): AttemptSnapshot | undefined {
    return this.body !== undefined && this.key !== undefined && this.sentAt !== undefined
      ? { body: this.body, key: this.key, sentAt: this.sentAt } : undefined;
  }

  reset() {
    this.body = undefined;
    this.key = undefined;
    this.sentAt = undefined;
  }
}
