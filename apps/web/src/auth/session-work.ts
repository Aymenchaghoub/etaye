import type { Session } from '../api/generated/types.gen';
import { briefRoute } from '../brief/routes';
import { isIsolationPath } from '../isolation/isolation-journey';
import { patientRoute } from '../patients/routes';
import { preparationRoute } from '../preparation/routes';
import { schedulingRoute } from '../scheduling/routes';

export const ACCOUNT_PATH = '/compte';
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const grantPath = new RegExp(`^/compte/(pratiques|patient)/(${uuid})$`);

export function isAccountPath(path: string): boolean {
  return path === ACCOUNT_PATH || grantPath.test(path) || patientRoute(path) !== undefined || schedulingRoute(path) !== undefined || Boolean(preparationRoute(path)) || Boolean(briefRoute(path));
}

// The sign-in endpoint accepts at most 128 characters in `returnTo`. A longer client route, such as an exact-version brief
// link, is restored by the client itself after sign-in, so it is simply not sent.
export const RETURN_TO_MAX = 128;

export function serverReturnTo(path?: string): string | undefined {
  return path && path.length <= RETURN_TO_MAX ? path : undefined;
}

export function allowsAccountPath(session: Session, path: string): boolean {
  if (path === ACCOUNT_PATH) return true;
  // The journey steps are client routes only: the record read they perform is authorized by the server each time.
  if (isIsolationPath(path)) return true;
  // The patient directory belongs to a staff grant: the same current membership gates every sub-route.
  const patients = patientRoute(path);
  if (patients) return session.membershipIds.includes(patients.base.slice(patients.base.lastIndexOf('/') + 1));
  const brief = briefRoute(path);
  if (brief) return session.membershipIds.includes(brief.grantId);
  const schedule = schedulingRoute(path) ?? preparationRoute(path);
  if (schedule) return (schedule.kind === 'PORTAL' ? session.portalLinkIds : session.membershipIds).includes(schedule.grantId);
  const match = grantPath.exec(path);
  if (!match) return false;
  return (match[1] === 'pratiques' ? session.membershipIds : session.portalLinkIds).includes(match[2]);
}

type PausedWork<T> = {
  accountId: string;
  path: string;
  value: T;
};

export function pauseWork<T>(session: Session, path: string, value: T): PausedWork<T> | undefined {
  if (!allowsAccountPath(session, path)) return undefined;
  return { accountId: session.account.id, path, value };
}

export function checkPausedWork<T>(paused: PausedWork<T>, session: Session, path: string) {
  if (paused.accountId !== session.account.id) return { status: 'account-changed' } as const;
  if (paused.path !== path || !allowsAccountPath(session, path)) return { status: 'grant-changed' } as const;
  return { status: 'restored', value: paused.value } as const;
}
