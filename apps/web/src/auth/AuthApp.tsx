import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { briefRoute } from '../brief/routes';
import { accountApi } from '../api/browser';
import type { AccessContext, Session } from '../api/generated/types.gen';
import { AuthShell, Banner, FocusedHeading } from './AuthComponents';
import { contextPath, currentContexts } from './access-contexts';
import { PracticeChooser, PracticeChooserHeading, PracticeDestination } from './PracticeContext';
import { IsolationChanged, IsolationExpired, IsolationJourney, IsolationPending, IsolationRechecking } from '../isolation/IsolationJourney';
import { isIsolationArea, isIsolationPath, journeyContext, stepOf } from '../isolation/isolation-journey';
import { interceptLeave } from '../patients/leave-guard';
import { clearPatientMemory, retainScope, scopeKey } from '../patients/memory';
import { PatientsArea } from '../patients/PatientsArea';
import { preparationRoute, type PreparationRecovery, type PreparationWork } from '../preparation/routes';
import { schedulingRoute } from '../scheduling/routes';
import { keepSchedulingScope } from '../scheduling/scheduling';
import { patientRoute } from '../patients/routes';
import { Invitation } from './Invitation';
import { RecoveryRequest, ResetPassword } from './Recovery';
import { SignIn } from './SignIn';
import { ACCOUNT_PATH, allowsAccountPath, checkPausedWork, isAccountPath, pauseWork, serverReturnTo } from './session-work';
import { applyDemoTheme, clearDemoEntry, demoEntry, type FixtureMarker, fixtureChanged,
  fixtureMarker, LOCAL_DEMO, rememberDemo, SHOWCASE } from '../demo/demo-entry';
import './auth.css';

const BriefArea = lazy(() => import('../brief/BriefArea'));
const SchedulingArea = lazy(() => import('../scheduling/SchedulingArea'));
const PreparationArea = lazy(() => import('../preparation/PreparationArea'));

type Notice = 'expired' | 'grant-changed' | 'account-changed' | 'demo-reset';
type Resume = ReturnType<typeof pauseWork<undefined>>;
type DemoTracking = { marker?: FixtureMarker; freshSignIn: boolean };

function isAccountArea(path: string) {
  return path === ACCOUNT_PATH || path.startsWith(`${ACCOUNT_PATH}/`);
}

function readPath() {
  const { pathname } = window.location;
  return pathname === `${ACCOUNT_PATH}/` ? ACCOUNT_PATH : pathname;
}

export function usesAuth(path: string): boolean {
  return isAccountArea(path) || [
    '/connexion', '/connexion/patient', '/recuperation', '/recuperation/nouveau', '/invitation',
  ].includes(path);
}

export function AuthApp() {
  const [path, setPath] = useState(readPath);
  const pathRef = useRef(path);
  pathRef.current = path;
  const [notice, setNotice] = useState<Notice>();
  const [resetVersion, setResetVersion] = useState<string>();
  const [returning, setReturning] = useState(false);
  const [journeyNotice, setJourneyNotice] = useState(false);
  const [patientJourney, setPatientJourney] = useState(false);
  const [reconnected, setReconnected] = useState(false);
  const [initial, setInitial] = useState<Session>();
  const [retry, setRetry] = useState(0);
  const paused = useRef<Resume>(undefined);
  const preparationRecovery = useRef<PreparationRecovery | undefined>(undefined);
  const [preparationReconnected, setPreparationReconnected] = useState(false);
  const rememberPreparation = useCallback((value: PreparationRecovery) => { preparationRecovery.current = value; }, []);
  const demo = useRef<DemoTracking>({ marker: demoEntry(), freshSignIn: false });
  const requestedPath = new URLSearchParams(window.location.search).get('retour');
  // A patient who reconnects to a journey step returns to the patient sign-in, not the professional one.
  const patient = path === '/connexion/patient' || path.startsWith('/compte/patient/')
    || (isIsolationArea(path) && patientJourney);

  useEffect(applyDemoTheme, []);

  useEffect(() => {
    const onPopState = () => {
      // Unsaved input keeps its page: the shell asks first, and only a chosen discard follows the browser's target.
      if (interceptLeave(readPath())) {
        window.history.pushState(null, '', pathRef.current);
        return;
      }
      paused.current = undefined;
      preparationRecovery.current = undefined;
      setPreparationReconnected(false);
      demo.current.freshSignIn = false;
      setNotice(undefined);
      setReturning(false);
      setReconnected(false);
      setJourneyNotice(false);
      setInitial(undefined);
      setRetry((attempt) => attempt + 1);
      setPath(readPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(target: string) {
    window.history.replaceState(null, '', target);
    setPath(target);
  }

  const navigateContext = useCallback((target: string, session: Session, replace = false) => {
    if (target === window.location.pathname) return;
    preparationRecovery.current = undefined;
    setPreparationReconnected(false);
    setReconnected(false);
    setInitial(session);
    if (replace) window.history.replaceState(null, '', target);
    else window.history.pushState(null, '', target);
    setPath(target);
  }, []);

  const halt = useCallback((reason: Notice, target: string, previous?: Session) => {
    // An expired session keeps the in-memory drafts of the same account for the reconnection; a changed grant does not.
    if (reason !== 'expired') {
      clearPatientMemory(); keepSchedulingScope(undefined); preparationRecovery.current = undefined;
    }
    setPreparationReconnected(false);
    paused.current = reason === 'expired' && previous ? pauseWork(previous, target, undefined) : undefined;
    setInitial(undefined);
    setReconnected(false);
    setJourneyNotice(isIsolationArea(target));
    setPatientJourney(isIsolationArea(target) && journeyContext(previous?.contexts ?? [])?.audience === 'patient');
    setNotice(reason);
  }, []);

  const onDemoReset = useCallback((marker: FixtureMarker) => {
    clearPatientMemory();
    keepSchedulingScope(undefined);
    preparationRecovery.current = undefined;
    setPreparationReconnected(false);
    clearDemoEntry();
    demo.current = { freshSignIn: false };
    paused.current = undefined;
    setInitial(undefined);
    setResetVersion(marker.version);
    setNotice('demo-reset');
  }, []);

  function leave() {
    clearPatientMemory();
    keepSchedulingScope(undefined);
    paused.current = undefined;
    preparationRecovery.current = undefined;
    setPreparationReconnected(false);
    setNotice(undefined);
    setReturning(false);
    setReconnected(false);
    setJourneyNotice(false);
    setInitial(undefined);
    if (LOCAL_DEMO || demo.current.marker) {
      clearDemoEntry();
      demo.current = { freshSignIn: false };
      window.location.assign(SHOWCASE);
      return;
    }
    navigate('/connexion');
  }

  function signedIn(session: Session) {
    demo.current.freshSignIn = true;
    const safe = session.returnTo && allowsAccountPath(session, session.returnTo) ? session.returnTo : ACCOUNT_PATH;
    const work = paused.current;
    paused.current = undefined;
    setReturning(false);
    setInitial(session);

    // A journey step and a patient-directory page are client routes: the server's return path only names a grant home,
    // so the paused page itself brings the same account back (checkPausedWork still demands the same account and grant).
    const pausedStep = work && (isIsolationPath(work.path) || patientRoute(work.path) || schedulingRoute(work.path)
      || preparationRoute(work.path) || briefRoute(work.path)) ? work.path : undefined;
    const direct = preparationRoute(path) || briefRoute(path) ? path : requestedPath;
    const allowedDirect = direct && (preparationRoute(direct) || briefRoute(direct)) && allowsAccountPath(session, direct)
      ? direct : undefined;
    const step = pausedStep ?? allowedDirect ?? (isIsolationPath(requestedPath) ? requestedPath : undefined);
    const target = step ?? safe;
    // The previous route is restored only after both the identity and current grant match.
    if (work) {
      const result = checkPausedWork(work, session, target);
      if (result.status !== 'restored') {
        clearPatientMemory();
        keepSchedulingScope(undefined);
        preparationRecovery.current = undefined;
        setNotice(result.status);
        setJourneyNotice(isIsolationPath(work.path));
        navigate(ACCOUNT_PATH);
        return;
      }
      setReconnected(isIsolationPath(work.path));
      setPreparationReconnected(Boolean(preparationRoute(work.path)));
    }
    setNotice(undefined);
    setJourneyNotice(false);
    navigate(target);
  }

  if (notice === 'demo-reset') return (
    <AuthShell>
      <FocusedHeading>Votre session a expiré</FocusedHeading>
      <Banner title="Démonstration réinitialisée" information>
        <p>Le jeu {resetVersion} a été rechargé. Les sessions ouvertes ont été fermées.</p>
      </Banner>
      <div className="etaye-auth__actions">
        <a className="etaye-bouton etaye-bouton--principal" href={SHOWCASE}>Revenir à la démonstration</a>
      </div>
    </AuthShell>
  );

  if (notice && (journeyNotice || isIsolationArea(path))) return notice === 'expired'
    ? <IsolationExpired leave={leave} reconnect={() => {
      setNotice(undefined);
      setReturning(true);
    }} />
    : <IsolationChanged />;

  if (notice) return (
    <SessionNotice reason={notice} standalone={path === ACCOUNT_PATH}
      preparation={preparationRoute(path)?.kind === 'PORTAL' ? preparationRecovery.current : undefined}
      staffScheduling={schedulingRoute(path)?.kind === 'MEMBERSHIP'} reconnect={() => {
      setNotice(undefined);
      setReturning(true);
    }} leave={leave} continueToAccount={() => {
      setNotice(undefined);
      setRetry((attempt) => attempt + 1);
      navigate(ACCOUNT_PATH);
    }} />
  );

  if (returning || path === '/connexion' || path === '/connexion/patient') {
    return <SignIn key={path} patient={patient} returning={returning} demo={demoEntry()}
      returnTo={serverReturnTo(isAccountPath(path) ? path : requestedPath && isAccountPath(requestedPath) ? requestedPath : undefined)}
      onSignedIn={signedIn} />;
  }
  if (path === '/invitation') return <Invitation onAccepted={(session) => {
    demo.current.freshSignIn = true;
    const portal = session.activatedPortalLinkId;
    const target = portal ? `/compte/patient/${portal}` : ACCOUNT_PATH;
    setInitial(session);
    navigate(allowsAccountPath(session, target) ? target : ACCOUNT_PATH);
  }} />;
  if (path === '/recuperation/nouveau') return <ResetPassword />;
  if (path === '/recuperation') {
    return <RecoveryRequest patient={new URLSearchParams(window.location.search).get('espace') === 'patient'} />;
  }
  if (!isAccountArea(path)) return null;

  return <AccountGate key={`${path}-${retry}`} target={path} initial={initial} onHalt={halt} onDemoReset={onDemoReset} leave={leave}
    enter={navigateContext} demo={demo} askToSignIn={() => setReturning(true)} reconnected={reconnected}
    preparationReconnected={preparationReconnected} rememberPreparation={rememberPreparation} />;
}

function SessionNotice({ reason, standalone, staffScheduling, reconnect, leave, continueToAccount, preparation }: {
  reason: Exclude<Notice, 'demo-reset'>; standalone: boolean; staffScheduling: boolean;
  reconnect: () => void; leave: () => void; continueToAccount: () => void; preparation?: PreparationRecovery;
}) {
  const descriptions = {
    expired: {
      title: 'Votre session a expiré',
      detail: 'Reconnectez-vous pour revenir à la page demandée. Aucune opération ne sera rejouée automatiquement.',
    },
    'grant-changed': { title: 'Accès modifié', detail: 'Votre accès à cet espace a changé.' },
    'account-changed': {
      title: 'Autre compte connecté',
      detail: "Un autre compte s'est connecté sur cet appareil. Les informations de la session précédente ont été effacées.",
    },
  };
  const notice = descriptions[reason];
  const actions = reason === 'expired' ? <>
    <button type="button" className="etaye-bouton etaye-bouton--principal" onClick={reconnect}>Se reconnecter</button>
    <button type="button" className="etaye-bouton etaye-bouton--discret" onClick={leave}>Quitter la session</button>
  </> : <button type="button" className="etaye-bouton etaye-bouton--principal" onClick={continueToAccount}>
    Continuer
  </button>;

  if (staffScheduling && reason === 'grant-changed') return <AuthShell>
    <FocusedHeading>Votre accès au cabinet a changé</FocusedHeading>
    <div className="etaye-auth__carte">
      <p>Revenez au choix d’accès pour retrouver les espaces autorisés.</p>
      <div className="etaye-auth__actions">
        <button type="button" className="etaye-bouton etaye-bouton--principal" onClick={continueToAccount}>Revenir au choix d’accès</button>
      </div>
    </div>
  </AuthShell>;

  if (standalone && reason === 'expired') return (
    <AuthShell>
      <div>
        <FocusedHeading>{notice.title}</FocusedHeading>
        <p className="etaye-2 etaye-auth__introduction">
          Pour protéger les dossiers, la session se ferme après une période d'inactivité.
        </p>
      </div>
      <div className="etaye-auth__carte">
        <p>{notice.detail}</p>
        <div className="etaye-auth__actions">{actions}</div>
      </div>
    </AuthShell>
  );

  return (
    <main className="etaye-root etaye-session-scene">
      <section className="etaye-session-panel">
        <div className="etaye-session-panel__heading">
          <FocusedHeading>{notice.title}</FocusedHeading>
        </div>
        <p className="etaye-session-panel__body">{notice.detail}</p>
        {reason === 'expired' && preparation && <div className="etaye-pile">
          <p>{preparation.saved ? 'Le dernier brouillon dont l’enregistrement a été confirmé reste disponible après vérification de votre accès.'
            : 'Aucun enregistrement de brouillon n’a été confirmé dans cette session.'}</p>
          {preparation.unsaved && <p>Les modifications non enregistrées devront être ressaisies.</p>}
          {preparation.unconfirmed && <p>Vérifiez sur le serveur le résultat de la dernière demande.</p>}
        </div>}
        <div className="etaye-session-panel__actions">{actions}</div>
      </section>
    </main>
  );
}

function AccountGate({ target, initial, onHalt, onDemoReset, leave, enter, demo, askToSignIn, reconnected,
  preparationReconnected, rememberPreparation }: {
  target: string;
  initial?: Session;
  onHalt: (reason: Notice, target: string, previous?: Session) => void;
  onDemoReset: (marker: FixtureMarker) => void;
  demo: { current: DemoTracking };
  leave: () => void;
  enter: (path: string, session: Session, replace?: boolean) => void;
  askToSignIn: () => void;
  reconnected: boolean;
  preparationReconnected: boolean;
  rememberPreparation: (value: PreparationRecovery) => void;
}) {
  const [view, setView] = useState<{ session: Session; contexts: AccessContext[] }>();
  const [rechecking, setRechecking] = useState(reconnected);
  const [unavailable, setUnavailable] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [retry, setRetry] = useState(0);
  // Keep authorization checks independent of a re-render of the login callback.
  const signIn = useRef(askToSignIn);
  signIn.current = askToSignIn;
  const verifiedAccount = useRef<Session | undefined>(initial);
  const preparationWork = useRef<PreparationWork | undefined>(undefined);

  useEffect(() => {
    if (leaving) return;
    let current = verifiedAccount.current ?? initial;
    let pending: AbortController | undefined;
    let deadline: number | undefined;

    function halt(reason: Notice) {
      pending?.abort();
      window.clearTimeout(deadline);
      verifiedAccount.current = undefined;
      onHalt(reason, target, current);
    }

    async function check(hideWhileChecking = false) {
      if (hideWhileChecking) {
        setView(undefined);
        setUnavailable(false);
      }
      pending?.abort();
      const request = new AbortController();
      pending = request;
      const entry = demo.current.marker;
      let marker: FixtureMarker | undefined;
      if (entry || LOCAL_DEMO) {
        const meta = await accountApi.readMeta(request.signal);
        if (request.signal.aborted) return;
        marker = meta.ok ? fixtureMarker(meta.data) : undefined;
        if (!marker) {
          setView(undefined);
          setUnavailable(true);
          return;
        }
      }
      // Sample the fixture before reading the session so an old session is never
      // associated with a generation published after its authorization check.
      const result = await accountApi.readSession(request.signal);
      if (request.signal.aborted) return;
      if (entry && marker && !result.ok && result.status === 401 && !fixtureChanged(entry, marker)) {
        const latest = await accountApi.readMeta(request.signal);
        if (request.signal.aborted) return;
        marker = latest.ok ? fixtureMarker(latest.data) : undefined;
        if (!marker) {
          setView(undefined);
          setUnavailable(true);
          return;
        }
      }
      const fresh = demo.current.freshSignIn && result.ok;
      if (entry && marker && !fresh && fixtureChanged(entry, marker)) {
        window.clearTimeout(deadline);
        verifiedAccount.current = undefined;
        setView(undefined);
        onDemoReset(marker);
        return;
      }
      if (result.ok) {
        demo.current.freshSignIn = false;
        if (marker && (!entry || fresh)) {
          demo.current.marker = marker;
          rememberDemo(marker);
        }
      }
      if (!result.ok) {
        setView(undefined);
        if (result.status === 401) {
          if (current) halt('expired');
          else signIn.current();
        } else if (result.status === 403) {
          halt('grant-changed');
        } else {
          setUnavailable(true);
        }
        return;
      }
      const latest = result.data;
      const contexts = latest?.account && currentContexts(latest);
      if (!contexts) {
        setView(undefined);
        setUnavailable(true);
        return;
      }
      if (current && current.account.id !== latest.account.id) {
        halt('account-changed');
        return;
      }
      const remaining = Date.parse(latest.expiresAt) - Date.now();
      if (!Number.isFinite(remaining) || remaining <= 0) {
        halt('expired');
        return;
      }
      current = latest;
      verifiedAccount.current = latest;
      setUnavailable(false);
      if (target === ACCOUNT_PATH && contexts.length === 1 && latest.contexts?.length === 1) {
        // A direct entry still gates the exact grant through a fresh status read.
        enter(contextPath(contexts[0]), latest, true);
        return;
      }
      setView({ session: latest, contexts });
      setRechecking(false);
      window.clearTimeout(deadline);
      deadline = window.setTimeout(() => {
        if (demo.current.marker || LOCAL_DEMO) void check(true);
        else halt('expired');
      }, remaining);
    }
    void check(true);
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, 20_000);
    const clearBeforeHide = () => {
      pending?.abort();
      // Do not let the browser restore a protected view from its history snapshot.
      flushSync(() => setView(undefined));
    };
    const checkOnReturn = () => {
      if (document.visibilityState === 'visible') void check(true);
    };
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') clearBeforeHide();
      else checkOnReturn();
    };
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('pageshow', checkOnReturn);
    window.addEventListener('pagehide', clearBeforeHide);
    return () => {
      pending?.abort();
      window.clearTimeout(deadline);
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('pageshow', checkOnReturn);
      window.removeEventListener('pagehide', clearBeforeHide);
    };
  }, [demo, enter, initial, leaving, onDemoReset, onHalt, retry, target]);

  async function performSignOut() {
    clearPatientMemory();
    keepSchedulingScope(undefined);
    verifiedAccount.current = undefined;
    setView(undefined);
    setUnavailable(false);
    setLeaving(true);
    const result = await accountApi.signOut();
    if (result.ok || result.status === 401) leave();
    else setUnavailable(true);
  }

  const signOut = () => { void performSignOut(); };
  const retryRead = () => setRetry((attempt) => attempt + 1);
  const journey = isIsolationArea(target);
  if (!view && journey && !leaving) return rechecking && !unavailable
    ? <IsolationRechecking /> : <IsolationPending failed={unavailable} retry={retryRead} />;
  if (!view) return (
    <AuthShell wide>
      {leaving ? <FocusedHeading>Se déconnecter</FocusedHeading> : <PracticeChooserHeading />}
      {unavailable ? <>
        <Banner title="Impossible de charger vos accès">
          <p>Le service est temporairement indisponible.</p>
        </Banner>
        <button type="button" className="etaye-bouton etaye-bouton--secondaire"
          onClick={() => leaving ? void signOut() : retryRead()}>Réessayer</button>
      </> : <p role="status">
        {leaving ? 'Déconnexion en cours…' : target === ACCOUNT_PATH ? 'Chargement de vos accès…' : 'Vérification de l’accès…'}
      </p>}
    </AuthShell>
  );

  const { session, contexts } = view;
  const select = (path: string) => enter(path, session);
  const schedule = schedulingRoute(target);
  const scheduleOwner = schedule && contexts.find((context) => contextPath(context) === schedule.base);
  keepSchedulingScope(scheduleOwner ? `${session.account.id}/${scheduleOwner.grantId}` : undefined);
  const patients = patientRoute(target);
  const patientOwner = patients && contexts.find((context) => contextPath(context) === patients.base);
  const selected = contexts.find((context) => contextPath(context) === target);
  // Memory of a practice directory survives only while that practice's own destinations are shown.
  const owner = patientOwner?.kind === 'MEMBERSHIP' ? patientOwner : selected;
  retainScope(owner ? scopeKey(session.account.id, owner.grantId) : undefined);
  if (journey) return (
    <IsolationJourney step={stepOf(target)} session={session} contexts={contexts} fixtureVersion={demo.current.marker?.version}
      enter={select} expire={() => {
        const previous = verifiedAccount.current;
        verifiedAccount.current = undefined;
        setView(undefined);
        onHalt('expired', target, previous);
      }} />
  );
  const preparation = preparationRoute(target);
  const preparationOwner = preparation && contexts.find((context) => contextPath(context) === preparation.base);
  if (preparation && preparationOwner) return <Suspense fallback={<AuthShell wide><p role="status">Chargement de la préparation…</p></AuthShell>}>
    <PreparationArea key={`${session.account.id}/${target}`} session={session} context={preparationOwner} contexts={contexts}
      base={preparation.base} appointmentId={preparation.appointmentId} select={select} signOut={signOut}
      recovered={preparationReconnected} onRecovery={rememberPreparation} work={preparationWork} accessChanged={() => {
        preparationWork.current = undefined;
        verifiedAccount.current = undefined;
        setView(undefined);
        onHalt('grant-changed', target, undefined);
      }} expire={() => {
        const previous = verifiedAccount.current;
        verifiedAccount.current = undefined;
        setView(undefined);
        onHalt('expired', target, previous);
      }} />
  </Suspense>;
  const brief = briefRoute(target);
  const briefOwner = brief && contexts.find((context) => context.kind === 'MEMBERSHIP' && contextPath(context) === brief.base);
  if (brief && briefOwner) return <Suspense fallback={<AuthShell wide><p role="status">Vérification de l’accès…</p></AuthShell>}>
    <BriefArea key={`${session.account.id}/${briefOwner.practiceId}/${briefOwner.displayRole}/${target}`} session={session} context={briefOwner} contexts={contexts}
      route={brief} select={select} signOut={signOut} expire={() => {
        const previous = verifiedAccount.current;
        verifiedAccount.current = undefined;
        setView(undefined);
        onHalt('expired', target, previous);
      }} />
  </Suspense>;
  if (scheduleOwner) return <Suspense fallback={<AuthShell wide><p role="status">Chargement de vos rendez-vous…</p></AuthShell>}>
    <SchedulingArea key={`${session.account.id}/${scheduleOwner.grantId}`} session={session} context={scheduleOwner}
      contexts={contexts} select={select} signOut={signOut} accessChanged={() => {
        verifiedAccount.current = undefined;
        setView(undefined);
        onHalt('grant-changed', target, undefined);
      }} expire={() => {
        const previous = verifiedAccount.current;
        verifiedAccount.current = undefined;
        setView(undefined);
        onHalt('expired', target, previous);
      }} />
  </Suspense>;
  // Any staff grant may open the route: the server answers 403 where the capability is missing and the page says so.
  if (patients && patientOwner?.kind === 'MEMBERSHIP') return (
    <PatientsArea session={session} context={patientOwner} contexts={contexts} route={patients} select={select}
      signOut={signOut} expire={() => {
        const previous = verifiedAccount.current;
        verifiedAccount.current = undefined;
        setView(undefined);
        onHalt('expired', target, previous);
      }} />
  );
  if (selected) return (
    <PracticeDestination context={selected} contexts={contexts} session={session} select={select} signOut={signOut} />
  );
  return <PracticeChooser session={session} contexts={contexts} restricted={target !== ACCOUNT_PATH}
    select={select} retry={retryRead} signOut={signOut} />;
}
