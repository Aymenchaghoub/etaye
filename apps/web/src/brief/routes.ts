const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const basePath = `(/compte/pratiques/(${uuid}))`;
const briefPathPattern = new RegExp(`^${basePath}/patients/(${uuid})/brief(?:/(${uuid}))?$`);
const taskPathPattern = new RegExp(`^${basePath}/taches(?:/(${uuid}))?$`);

export function briefRoute(path: string) {
  const brief = briefPathPattern.exec(path);
  if (brief) return { view: 'brief' as const, base: brief[1], grantId: brief[2], recordId: brief[3], versionId: brief[4] };
  const task = taskPathPattern.exec(path);
  return task ? { view: 'tasks' as const, base: task[1], grantId: task[2], taskId: task[3] } : undefined;
}

export const briefPath = (base: string, recordId: string, versionId?: string) =>
  `${base}/patients/${recordId}/brief${versionId ? `/${versionId}` : ''}`;

export const tasksPath = (base: string, taskId?: string) => `${base}/taches${taskId ? `/${taskId}` : ''}`;
