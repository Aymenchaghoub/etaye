import { describe, expect, it } from 'vitest';
import type { AccessContext, Session } from '../api/generated/types.gen';
import { contextPath, currentContexts } from './access-contexts';
import { OUTSIDE_PATH, READ_PATH } from '../isolation/isolation-journey';
import { preparationPath, preparationRoute } from '../preparation/routes';
import { briefPath } from '../brief/routes';
import { allowsAccountPath, checkPausedWork, isAccountPath, pauseWork, RETURN_TO_MAX, serverReturnTo } from './session-work';

const membership = '11111111-1111-4111-8111-111111111111';
const portal = '22222222-2222-4222-8222-222222222222';
const practicePath = `/compte/pratiques/${membership}`;
const portalPath = `/compte/patient/${portal}`;
const session: Session = {
  account: {
    id: '33333333-3333-4333-8333-333333333333',
    displayName: 'Nora Lefebvre',
    email: 'nora.lefebvre@example.test',
    state: 'ACTIVE',
    locale: 'fr-FR',
    version: 0,
    createdAt: '2026-11-02T16:00:00+01:00',
    updatedAt: '2026-11-02T16:00:00+01:00',
  },
  membershipIds: [membership],
  portalLinkIds: [portal],
  expiresAt: '2026-11-22T18:00:00+01:00',
};

const practiceId = '55555555-5555-4555-8555-555555555555';
const clinicalContext: AccessContext = {
  kind: 'MEMBERSHIP', grantId: membership, practiceId, practiceName: 'Cabinet des Tilleuls', displayRole: 'CLINICAL',
};
const patientContext: AccessContext = {
  kind: 'PORTAL', grantId: portal, practiceId, practiceName: 'Cabinet des Tilleuls', displayRole: 'PATIENT',
};

describe('current access contexts', () => {
  it('keeps separate practice and patient grants even in the same cabinet', () => {
    const contexts = currentContexts({ ...session, contexts: [clinicalContext, patientContext] });
    expect(contexts?.map(contextPath)).toEqual([practicePath, portalPath]);
  });

  it('rejects a partial projection, a duplicate grant and a grant of the wrong kind', () => {
    expect(currentContexts({ ...session, contexts: [clinicalContext] })).toBeUndefined();
    expect(currentContexts({ ...session, contexts: [clinicalContext, clinicalContext, patientContext] })).toBeUndefined();
    expect(currentContexts({ ...session, contexts: [{ ...clinicalContext, grantId: portal }, patientContext] })).toBeUndefined();
  });

  it('distinguishes an absent projection from an account with no active grants', () => {
    const noGrants = { ...session, membershipIds: [], portalLinkIds: [] };
    expect(currentContexts(noGrants)).toBeUndefined();
    expect(currentContexts({ ...noGrants, contexts: [] })).toEqual([]);
  });
});

describe('account route recognition', () => {
  it('recognizes the landing, exact grant paths and directory without accepting unrelated routes', () => {
    expect(isAccountPath('/compte')).toBe(true);
    expect(isAccountPath(practicePath)).toBe(true);
    expect(isAccountPath(portalPath)).toBe(true);
    expect(isAccountPath(`${practicePath}/patients`)).toBe(true);
    expect(isAccountPath(`${practicePath}/extra`)).toBe(false);
    expect(isAccountPath('/compte/pratiques')).toBe(false);
    expect(isAccountPath('/connexion')).toBe(false);
  });

  it('gates brief and task pages through the exact current staff grant', () => {
    const exactBrief = `${practicePath}/patients/${membership}/brief/${practiceId}`;
    const task = `${practicePath}/taches/${practiceId}`;
    expect(isAccountPath(exactBrief)).toBe(true);
    expect(isAccountPath(task)).toBe(true);
    expect(isAccountPath(`${portalPath}/taches/${practiceId}`)).toBe(false);
    expect(allowsAccountPath(session, exactBrief)).toBe(true);
    expect(allowsAccountPath(session, task)).toBe(true);
    expect(allowsAccountPath({ ...session, membershipIds: [] }, exactBrief)).toBe(false);
  });

  it('allows the account landing with no grant and still requires one for the directory', () => {
    const noGrants = { ...session, membershipIds: [], portalLinkIds: [] };
    expect(allowsAccountPath(noGrants, '/compte')).toBe(true);
    expect(allowsAccountPath(noGrants, `${practicePath}/patients`)).toBe(false);
  });
});

describe('paused account work', () => {
  it('keeps access bound to the grant kind and exact local path', () => {
    expect(allowsAccountPath(session, practicePath)).toBe(true);
    expect(allowsAccountPath(session, portalPath)).toBe(true);
    expect(pauseWork(session, `/compte/patient/${membership}`, 'Brouillon fictif')).toBeUndefined();
    expect(pauseWork(session, `${practicePath}/extra`, 'Brouillon fictif')).toBeUndefined();
  });

  it('restores draft work only while the account and selected grant still match', () => {
    const draft = 'Brouillon fictif';
    const paused = pauseWork(session, practicePath, draft);
    expect(paused).toBeDefined();
    if (!paused) throw new Error('Expected authorized work to be paused');

    expect(checkPausedWork(paused, session, practicePath)).toEqual({ status: 'restored', value: draft });
    expect(checkPausedWork(paused, session, portalPath)).toEqual({ status: 'grant-changed' });
    expect(checkPausedWork(paused, { ...session, membershipIds: [] }, practicePath)).toEqual({ status: 'grant-changed' });
    const otherAccount = { ...session.account, id: '44444444-4444-4444-8444-444444444444' };
    expect(checkPausedWork(paused, { ...session, account: otherAccount }, practicePath)).toEqual({ status: 'account-changed' });
  });
});

describe('isolation journey steps', () => {
  it('pause and resume the same step for the same account only', () => {
    for (const path of [READ_PATH, OUTSIDE_PATH]) {
      const paused = pauseWork(session, path, undefined);
      expect(paused?.path).toBe(path);
      expect(checkPausedWork(paused!, session, path)).toEqual({ status: 'restored', value: undefined });
      expect(checkPausedWork(paused!, { ...session, account: { ...session.account, id: 'other' } }, path))
        .toEqual({ status: 'account-changed' });
      expect(checkPausedWork(paused!, session, READ_PATH === path ? OUTSIDE_PATH : READ_PATH))
        .toEqual({ status: 'grant-changed' });
    }
  });

  it('never pauses an unknown path of the namespace', () => {
    expect(allowsAccountPath(session, '/compte/isolation/ancien-lien')).toBe(false);
    expect(pauseWork(session, '/compte/isolation/ancien-lien', undefined)).toBeUndefined();
  });
});

describe('patient directory paths', () => {
  const record = '55555555-5555-4555-8555-555555555555';
  const list = `${practicePath}/patients`;
  const edit = `${practicePath}/patients/${record}/modifier`;

  it('are allowed only under a current staff membership', () => {
    for (const path of [list, `${list}/nouveau`, edit]) {
      expect(allowsAccountPath(session, path)).toBe(true);
      expect(allowsAccountPath({ ...session, membershipIds: [] }, path)).toBe(false);
      expect(allowsAccountPath({ ...session, membershipIds: [portal] }, path)).toBe(false);
    }
    expect(allowsAccountPath(session, `/compte/patient/${portal}/patients`)).toBe(false);
    expect(allowsAccountPath(session, `${practicePath}/patients/inconnu`)).toBe(false);
  });

  it('pause and resume the same page for the same account and grant', () => {
    const paused = pauseWork(session, edit, undefined);
    expect(paused?.path).toBe(edit);
    expect(checkPausedWork(paused!, session, edit)).toEqual({ status: 'restored', value: undefined });
    expect(checkPausedWork(paused!, { ...session, membershipIds: [] }, edit)).toEqual({ status: 'grant-changed' });
    expect(checkPausedWork(paused!, session, list)).toEqual({ status: 'grant-changed' });
    expect(pauseWork({ ...session, membershipIds: [] }, edit, undefined)).toBeUndefined();
  });
});


describe('preparation account routes', () => {
  it('binds recovery to the current grant and exact visit', () => {
    const appointment = '99999999-9999-4999-8999-999999999999';
    const own = preparationPath(portalPath, appointment);
    const staff = preparationPath(practicePath, appointment);
    expect(preparationRoute(own)).toEqual({ base: portalPath, kind: 'PORTAL', grantId: portal, appointmentId: appointment });
    expect(preparationRoute(staff)).toEqual({ base: practicePath, kind: 'MEMBERSHIP', grantId: membership, appointmentId: appointment });
    expect(preparationRoute(preparationPath(portalPath, 'inconnu'))).toBeNull();
    expect(isAccountPath(own)).toBe(true);
    expect(allowsAccountPath(session, staff)).toBe(true);
    expect(allowsAccountPath({ ...session, portalLinkIds: [] }, own)).toBe(false);
    const paused = pauseWork(session, own, undefined);
    if (!paused) throw new Error('Expected an authorized preparation');
    expect(checkPausedWork(paused, session, own)).toEqual({ status: 'restored', value: undefined });
    expect(checkPausedWork(paused, session, staff)).toEqual({ status: 'grant-changed' });
  });

  it('sends only a return path that the sign-in endpoint accepts', () => {
    const record = '33333333-3333-4333-8333-333333333333';
    const version = '44444444-4444-4444-8444-444444444444';
    const withoutVersion = briefPath(practicePath, record);
    const exact = briefPath(practicePath, record, version);
    expect(exact.length).toBeGreaterThan(RETURN_TO_MAX);
    expect(serverReturnTo(withoutVersion)).toBe(withoutVersion);
    expect(serverReturnTo(practicePath)).toBe(practicePath);
    expect(serverReturnTo(exact)).toBeUndefined();
    expect(serverReturnTo(undefined)).toBeUndefined();
    expect(isAccountPath(exact)).toBe(true);
  });
});
