import type { PreparationInput } from '../api/generated/types.gen';

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const route = new RegExp(`^(/compte/(patient|pratiques)/(${uuid}))/preparation/(${uuid})$`);

export function preparationRoute(path: string) {
  const match = route.exec(path);
  return match && {
    base: match[1], kind: match[2] === 'patient' ? 'PORTAL' as const : 'MEMBERSHIP' as const,
    grantId: match[3], appointmentId: match[4],
  };
}

export function preparationPath(base: string, appointmentId: string): string {
  return `${base}/preparation/${appointmentId}`;
}

export type PreparationRecovery = { saved: boolean; unsaved: boolean; unconfirmed: boolean };

// Kept by the current AccountGate while the document is hidden. Expiry or a route/grant change discards the gate.
export type PreparationWork = {
  scope: string; version: string; answers: PreparationInput; confirm: boolean; blocked: boolean; unconfirmed: boolean;
};
