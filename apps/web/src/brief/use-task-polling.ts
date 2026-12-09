import { useEffect, useRef } from 'react';
import { accountApi, type AccountResult } from '../api/browser';
import type { Task } from '../api/generated/types.gen';
import { invalidScope, isActiveTask, POLL_INTERVAL_MS, POLL_LIMIT_MS, taskBelongsTo } from './brief-model';

/** One in-flight read for an active task. A terminal result, refusal, deadline or unmount ends the loop. */
export function useTaskPolling(practiceId: string, task: Task | undefined, receive: (result: AccountResult<Task>) => void,
  paused: boolean) {
  const callback = useRef(receive);
  callback.current = receive;
  const taskId = task && isActiveTask(task) ? task.id : undefined;
  const recordId = task?.recordId;
  useEffect(() => {
    if (!taskId || !recordId || paused) return undefined;
    const activeId = taskId;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      window.clearTimeout(next);
      callback.current({ ok: false, status: 0, retryAfter: 0 });
    }, POLL_LIMIT_MS);
    let next = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);

    async function poll() {
      const result = await accountApi.readBriefTask(practiceId, activeId, controller.signal);
      if (controller.signal.aborted) return;
      if (result.ok && !taskBelongsTo(result.data, practiceId, recordId, taskId)) {
        window.clearTimeout(timeout);
        callback.current(invalidScope());
        return;
      }
      if (result.ok && isActiveTask(result.data)) next = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
      else window.clearTimeout(timeout);
      callback.current(result);
    }

    return () => {
      controller.abort();
      window.clearTimeout(timeout);
      window.clearTimeout(next);
    };
  }, [practiceId, taskId, recordId, paused]);
}
