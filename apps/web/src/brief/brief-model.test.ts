import { describe, expect, it } from 'vitest';
import type { Citation, DocumentVersion, Task } from '../api/generated/types.gen';
import { briefBelongsTo, invalidScope, isActiveTask, sourceIndex, taskBelongsTo } from './brief-model';
import { briefPath, briefRoute, tasksPath } from './routes';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [grantId, recordId, versionId, taskId, practiceId] = [1, 2, 3, 4, 5].map(id);
const base = `/compte/pratiques/${grantId}`;

describe('brief routes', () => {
  it('recognizes a grant-bound record view, an exact version and both task paths', () => {
    expect(briefRoute(briefPath(base, recordId))).toEqual({ view: 'brief', base, grantId, recordId, versionId: undefined });
    expect(briefRoute(briefPath(base, recordId, versionId))).toEqual({ view: 'brief', base, grantId, recordId, versionId });
    expect(briefRoute(tasksPath(base))).toEqual({ view: 'tasks', base, grantId, taskId: undefined });
    expect(briefRoute(tasksPath(base, taskId))).toEqual({ view: 'tasks', base, grantId, taskId });
  });

  it('rejects portal, malformed, foreign trailing paths and suffixes', () => {
    expect(briefRoute(briefPath(`/compte/patient/${grantId}`, recordId))).toBeUndefined();
    expect(briefRoute(briefPath(base, recordId, 'not-a-version'))).toBeUndefined();
    expect(briefRoute(`${tasksPath(base, taskId)}/modifier`)).toBeUndefined();
    expect(briefRoute(briefPath(base, 'not-a-record'))).toBeUndefined();
  });
});

describe('brief scope and presentation', () => {
  const task: Task = {
    id: taskId, practiceId, recordId, purpose: 'CLINICIAN_BRIEF', status: 'QUEUED', version: 1,
    createdAt: '', updatedAt: '', queuedAt: '', attempt: 0,
  };
  const brief: DocumentVersion = {
    id: versionId, practiceId, recordId, purpose: 'CLINICIAN_BRIEF', businessStatus: 'DRAFT', freshness: 'CURRENT',
    version: 1, versionNumber: 1, createdAt: '', updatedAt: '', documentId: id(6), humanContent: '', citations: [], sourceSnapshotHash: '',
  };

  it('refuses another task purpose or scope and watches only queued and running work', () => {
    expect(taskBelongsTo(task, practiceId)).toBe(true);
    expect(taskBelongsTo(task, practiceId, recordId, taskId)).toBe(true);
    expect(taskBelongsTo(undefined, practiceId)).toBe(false);
    expect(taskBelongsTo(task, id(6))).toBe(false);
    expect(taskBelongsTo(task, practiceId, id(6))).toBe(false);
    expect(taskBelongsTo(task, practiceId, recordId, id(6))).toBe(false);
    expect(taskBelongsTo({ ...task, purpose: 'OTHER' }, practiceId)).toBe(false);
    expect(taskBelongsTo({ ...task, recordId: undefined }, practiceId)).toBe(false);
    expect(isActiveTask(task)).toBe(true);
    expect(isActiveTask({ ...task, status: 'RUNNING' })).toBe(true);
    expect(isActiveTask({ ...task, status: 'SUCCEEDED' })).toBe(false);
    expect(isActiveTask({ ...task, status: 'FAILED' })).toBe(false);
    expect(isActiveTask({ ...task, status: 'CANCELLED' })).toBe(false);
  });

  it('accepts only a draft in the exact record and practice and hides an invalid scope', () => {
    expect(briefBelongsTo(brief, practiceId, recordId)).toBe(true);
    expect(briefBelongsTo(brief, practiceId, recordId, versionId)).toBe(true);
    expect(briefBelongsTo(undefined, practiceId, recordId)).toBe(false);
    expect(briefBelongsTo(brief, id(6), recordId)).toBe(false);
    expect(briefBelongsTo(brief, practiceId, id(6))).toBe(false);
    expect(briefBelongsTo(brief, practiceId, recordId, id(6))).toBe(false);
    expect(briefBelongsTo({ ...brief, purpose: 'PATIENT_EXPLANATION' }, practiceId, recordId)).toBe(false);
    expect(briefBelongsTo({ ...brief, businessStatus: 'VALIDATED' }, practiceId, recordId)).toBe(false);
    expect(invalidScope()).toEqual({ ok: false, status: 404, retryAfter: 0 });
  });

  it('keeps one numbered label per immutable source version in reading order', () => {
    const citation: Citation = { statementId: id(6), sourceRevisionId: id(7), locator: 'fiche', excerpt: 'Fictif', supportReview: 'TO_REVIEW' };
    const repeated = { ...citation, statementId: id(8) };
    const correction = { ...repeated, sourceRevisionId: id(9) };
    expect([...sourceIndex([citation, repeated, correction]).values()]).toEqual([
      { number: 1, citation }, { number: 2, citation: correction },
    ]);
  });
});
