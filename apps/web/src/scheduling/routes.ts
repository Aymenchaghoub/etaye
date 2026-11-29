const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const staff = new RegExp(`^(/compte/pratiques/(${uuid}))/agenda$`);
const portal = new RegExp(`^(/compte/patient/(${uuid}))/rendez-vous$`);

export function schedulingPath(base: string) {
  return `${base}/${base.startsWith('/compte/patient/') ? 'rendez-vous' : 'agenda'}`;
}

export function schedulingRoute(path: string) {
  const member = staff.exec(path);
  if (member) return { base: member[1], grantId: member[2], kind: 'MEMBERSHIP' } as const;
  const own = portal.exec(path);
  if (own) return { base: own[1], grantId: own[2], kind: 'PORTAL' } as const;
  return undefined;
}
