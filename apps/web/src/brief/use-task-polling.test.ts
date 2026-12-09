// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountApi, type AccountResult } from '../api/browser';
import type { Task } from '../api/generated/types.gen';
import { POLL_INTERVAL_MS, POLL_LIMIT_MS } from './brief-model';
import { useTaskPolling } from './use-task-polling';

const queued: Task = {
  id: 'task', recordId: 'record', practiceId: 'practice', purpose: 'CLINICIAN_BRIEF', status: 'QUEUED',
  version: 1, attempt: 0, queuedAt: '', createdAt: '', updatedAt: '',
};
const running: Task = { ...queued, status: 'RUNNING', version: 2, attempt: 1 };
const completed: Task = { ...running, status: 'SUCCEEDED', version: 3, resultId: 'draft' };
const success = (data: Task): AccountResult<Task> => ({ ok: true, data });
const tick = (ms = POLL_INTERVAL_MS) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('brief task polling', () => {
  it('scopes a serial read to an active task and stops at terminal status', async () => {
    const read = vi.spyOn(accountApi, 'readBriefTask')
      .mockResolvedValueOnce(success(running)).mockResolvedValueOnce(success(completed));
    const receive = vi.fn();
    const { rerender } = renderHook(({ task }) => useTaskPolling(queued.practiceId, task, receive, false), {
      initialProps: { task: queued },
    });
    await tick();
    expect(read).toHaveBeenLastCalledWith(queued.practiceId, queued.id, expect.any(AbortSignal));
    expect(receive).toHaveBeenCalledWith(success(running));
    rerender({ task: running });
    await tick();
    expect(receive).toHaveBeenLastCalledWith(success(completed));
    await tick(POLL_LIMIT_MS);
    expect(read).toHaveBeenCalledTimes(2);
    expect(receive).toHaveBeenCalledTimes(2);
  });

  it('empties the poll on a typed denial or mismatched response and never reports protected data', async () => {
    const read = vi.spyOn(accountApi, 'readBriefTask').mockResolvedValue(success({ ...running, recordId: 'foreign' }));
    const receive = vi.fn();
    const { rerender } = renderHook(({ paused }) => useTaskPolling(queued.practiceId, queued, receive, paused), {
      initialProps: { paused: false },
    });
    await tick();
    expect(receive).toHaveBeenLastCalledWith({ ok: false, status: 404, retryAfter: 0 });
    await tick(POLL_LIMIT_MS);
    expect(receive).toHaveBeenCalledTimes(1);
    const denied = { ok: false, status: 403, retryAfter: 0 } as const;
    read.mockResolvedValue(denied);
    rerender({ paused: true });
    await tick();
    expect(read).toHaveBeenCalledTimes(1);
    rerender({ paused: false });
    await tick();
    expect(receive).toHaveBeenLastCalledWith(denied);
    await tick(POLL_LIMIT_MS);
    expect(receive).toHaveBeenCalledTimes(2);
  });

  it('aborts an in-flight read at the deadline and discards its late result', async () => {
    let finish: ((value: AccountResult<Task>) => void) | undefined;
    const read = vi.spyOn(accountApi, 'readBriefTask').mockImplementation(() => new Promise((resolve) => {
      finish = resolve;
    }));
    const receive = vi.fn();
    renderHook(() => useTaskPolling(queued.practiceId, queued, receive, false));
    await tick(POLL_LIMIT_MS);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][2]?.aborted).toBe(true);
    expect(receive).toHaveBeenLastCalledWith({ ok: false, status: 0, retryAfter: 0 });
    await act(async () => { finish?.(success(completed)); });
    expect(receive).toHaveBeenCalledTimes(1);
  });

  it('does no work for an absent, terminal or unscoped task and stops when the scope unmounts', async () => {
    const read = vi.spyOn(accountApi, 'readBriefTask').mockResolvedValue(success(running));
    const receive = vi.fn();
    const { rerender, unmount } = renderHook(({ task }: { task?: Task }) => useTaskPolling(queued.practiceId, task, receive, false), {
      initialProps: {},
    });
    await tick();
    rerender({ task: completed });
    await tick();
    rerender({ task: { ...queued, recordId: undefined } });
    await tick();
    expect(read).not.toHaveBeenCalled();
    rerender({ task: queued });
    await tick();
    expect(read).toHaveBeenCalledTimes(1);
    unmount();
    expect(read.mock.calls[0][2]?.aborted).toBe(true);
    await tick(POLL_LIMIT_MS);
    expect(read).toHaveBeenCalledTimes(1);
    expect(receive).toHaveBeenCalledTimes(1);
  });
});
