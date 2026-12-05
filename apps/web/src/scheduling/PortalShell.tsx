import type { ReactNode } from 'react';
import type { AccessContext, Session } from '../api/generated/types.gen';
import { AuthLogo } from '../auth/AuthComponents';
import { ACCOUNT_PATH } from '../auth/session-work';
import './scheduling.css';

export function PortalShell({ context, session, select, signOut, guard, pending, preparationBack, children }: {
  context: AccessContext; session: Session; select: (path: string) => void; signOut: () => void;
  guard: (continuation: () => void) => void; pending: boolean; preparationBack?: () => void; children: ReactNode;
}) {
  return <div className="etaye-root etaye-papp etaye-patient schedule-shell">
    <header className="etaye-ptop"><AuthLogo patient />
      <p className="etaye-ptop__cabinet">{context.practiceName}<br />{session.account.displayName}</p>
    </header>
    <nav className="etaye-ptabs" aria-label="Espace patient">
      {preparationBack ? <>
        <button type="button" className="etaye-bouton etaye-bouton--discret" disabled={pending}
          onClick={() => guard(preparationBack)}>Rendez-vous</button>
        <span aria-current="page">Préparer ma visite</span>
      </> : <span aria-current="page">Rendez-vous</span>}
      <button type="button" className="etaye-bouton etaye-bouton--discret" disabled={pending}
        onClick={() => guard(() => select(ACCOUNT_PATH))}>Changer de contexte</button>
    </nav>
    <main className="etaye-pmain">{children}</main>
    <footer className="etaye-ppied">
      <span>Démonstration — personnes et données fictives</span>
      <button type="button" className="etaye-bouton etaye-bouton--discret" disabled={pending}
        onClick={() => guard(signOut)}>Se déconnecter</button>
    </footer>
  </div>;
}
