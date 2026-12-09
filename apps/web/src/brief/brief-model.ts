import type { AccountResult } from '../api/browser';
import type { Citation, DocumentVersion, Task } from '../api/generated/types.gen';

export const BRIEF_PURPOSE = 'CLINICIAN_BRIEF';
export const POLL_INTERVAL_MS = 1_000;
export const POLL_LIMIT_MS = 36_000;

export function isActiveTask(task: Task) {
  return task.status === 'QUEUED' || task.status === 'RUNNING';
}

export function taskBelongsTo(task: Task | undefined, practiceId: string, recordId?: string, taskId?: string) {
  return Boolean(task && task.purpose === BRIEF_PURPOSE && task.practiceId === practiceId && task.recordId
    && (!recordId || task.recordId === recordId) && (!taskId || task.id === taskId));
}

export function briefBelongsTo(brief: DocumentVersion | undefined, practiceId: string, recordId: string, versionId?: string) {
  return Boolean(brief && brief.purpose === BRIEF_PURPOSE && brief.businessStatus === 'DRAFT'
    && brief.practiceId === practiceId && brief.recordId === recordId && (!versionId || brief.id === versionId));
}

export function invalidScope(): AccountResult<never> {
  return { ok: false, status: 404, retryAfter: 0 };
}

export function sourceIndex(citations: Citation[]) {
  const sources = new Map<string, { number: number; citation: Citation }>();
  for (const citation of citations) {
    if (!sources.has(citation.sourceRevisionId)) sources.set(citation.sourceRevisionId, { number: sources.size + 1, citation });
  }
  return sources;
}

export const taskStatus: Record<Task['status'], string> = {
  QUEUED: 'En file d’attente',
  RUNNING: 'Calcul en cours',
  SUCCEEDED: 'Tâche terminée',
  FAILED: 'Tâche en échec',
  CANCELLED: 'Tâche annulée',
};
