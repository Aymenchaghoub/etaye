import { type FormEvent, type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Dialog, Heading, I18nProvider, Modal, ModalOverlay } from 'react-aria-components';
import { accountApi, type AccountResult } from '../api/browser';
import type { AccessContext, CabinetPreparation, PatientPreparation, PreparationChoice, PreparationInput,
  PreparationSubmission, PreparationVisit, Record as PatientRecord, Session } from '../api/generated/types.gen';
import { ErrorSummary, FocusedHeading } from '../auth/AuthComponents';
import { newIdempotencyKey } from '../patients/attempt-key';
import { setLeaveGuard } from '../patients/leave-guard';
import { PatientIdentityBanner } from '../patients/patient-ui';
import { briefPath } from '../brief/routes';
import { PractitionerShell } from '../patients/PractitionerShell';
import { recordPath } from '../patients/routes';
import { useRemote, type Remote } from '../record/remote';
import { PortalShell } from '../scheduling/PortalShell';
import { schedulingPath } from '../scheduling/routes';
import { collectPages } from '../scheduling/scheduling';
import type { PreparationRecovery, PreparationWork } from './routes';
import './preparation.css';

const CHOICES: Record<PreparationChoice, string> = {
  YES: 'Oui', NO: 'Non', UNKNOWN: 'Je ne sais pas', DECLINED: 'Je préfère ne pas répondre',
};
const CLOSED: Record<Exclude<PreparationVisit['window'], 'OPEN'>, string> = {
  CANCELLED: 'Ce rendez-vous a été annulé.', COMPLETED: 'Ce rendez-vous est terminé.',
  NO_SHOW: 'Ce rendez-vous est clos.', ENCOUNTER_LOCKED: 'La consultation a commencé.',
};
const FIELDS = [
  ['concerns', 'Ce que vous souhaitez aborder'], ['questions', 'Vos questions'],
  ['allergy', 'Allergie ou réaction à un médicament'], ['allergyDetails', 'Détails de la réaction'],
  ['treatmentChange', 'Traitements modifiés depuis la dernière visite'], ['reportedTreatments', 'Détails des traitements'],
] as const;
const SHARING_ERROR = [{ id: 'preparation-sharing', summary: 'Confirmez le partage avec votre cabinet.', detail: 'Le partage doit être explicite.' }];

type View = { data: PatientPreparation; etag: string };
type Target = { practiceId: string; recordId: string; appointmentId: string; grantId: string };
type AreaProps = {
  base: string; appointmentId: string; context: AccessContext; session: Session; contexts: AccessContext[];
  expire: () => void; accessChanged: () => void; signOut: () => void; select: (path: string) => void; recovered: boolean;
  onRecovery: (value: PreparationRecovery) => void;
  work: RefObject<PreparationWork | undefined>;
};

const failed = { ok: false, status: 0, retryAfter: 0 } as const;
const hidden = { ok: false, status: 404, retryAfter: 0 } as const;

function date(value: string, zone: string) {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: zone }).format(new Date(value));
}

function sameAnswers(left: PreparationInput, right: PreparationInput) {
  return FIELDS.every(([name]) => (left[name] ?? '') === (right[name] ?? ''));
}

function initialAnswers(snapshot: PatientPreparation) {
  return snapshot.draft?.answers ?? snapshot.submissions[0]?.answers ?? {};
}

function ownView(result: AccountResult<PatientPreparation>, target: Target): AccountResult<View> {
  if (!result.ok) return result;
  const { data, etag } = result;
  if (data?.visit?.practiceId !== target.practiceId || data.visit.recordId !== target.recordId
    || data.visit.appointmentId !== target.appointmentId || etag !== `"${target.grantId}:${data.version}"`
    || !Array.isArray(data.submissions)) return failed;
  return { ok: true, data: { data, etag } };
}

function Action({ children, primary, onClick, disabled, submit }: {
  children: ReactNode; primary?: boolean; onClick?: () => void; disabled?: boolean; submit?: boolean;
}) {
  return <button type={submit ? 'submit' : 'button'} className={`etaye-bouton etaye-bouton--${primary ? 'principal' : 'secondaire'}`}
    disabled={disabled} onClick={onClick}>{children}</button>;
}

function VisitHeader({ visit, original }: { visit: PreparationVisit; original?: string }) {
  return <div className="etaye-pile">
    <p>Pour le rendez-vous du <time dateTime={visit.startAt}>{date(visit.startAt, visit.timezone)}</time>
      {' '}avec {visit.practitionerDisplayName}.</p>
    {original && original !== visit.startAt && <p>Ancien horaire{' '}
      <time dateTime={original}>{date(original, visit.timezone)}</time>. La préparation reste liée au même rendez-vous.</p>}
    {visit.window !== 'OPEN' && <p className="schedule-notice">{CLOSED[visit.window]} Déclarations consultables en lecture seule.</p>}
  </div>;
}

function ReadAnswers({ answers }: { answers: PreparationInput }) {
  return <dl className="preparation-answers">
    {FIELDS.map(([name, label]) => {
      const answer = answers[name];
      const value = (name === 'allergy' || name === 'treatmentChange') && answer
        ? CHOICES[answer as PreparationChoice] : answer;
      return <div key={name}><dt>{label}</dt><dd>{value || 'Non renseigné'}</dd></div>;
    })}
  </dl>;
}

function Statement({ submission, zone }: { submission: PreparationSubmission; zone: string }) {
  const acknowledgement = submission.acknowledgement;
  return <article className="schedule-box preparation-statement">
    <h3>Version {submission.version}</h3>
    <p>Déclaration de {submission.authorDisplayName}, envoyée le{' '}
      <time dateTime={submission.submittedAt}>{date(submission.submittedAt, zone)}</time>.</p>
    {submission.hasInformation ? <ReadAnswers answers={submission.answers} /> : <p>Envoyée sans information renseignée.</p>}
    {acknowledgement ? <p>Version {acknowledgement.submissionVersion} lue par {acknowledgement.actorDisplayName} le{' '}
      <time dateTime={acknowledgement.acknowledgedAt}>{date(acknowledgement.acknowledgedAt, zone)}</time>.
      {' '}Cet accusé atteste une lecture sans portée de validation clinique.</p> : <p>Lecture non accusée.</p>}
  </article>;
}

function Loading({ state, retry, back }: { state: Remote<unknown>; retry: () => void; back: () => void }) {
  if (state.phase === 'loading') return <p role="status">Chargement de la préparation…</p>;
  if (state.phase === 'forbidden' || state.phase === 'hidden') return <div className="schedule-notice" role="status">
    <p>Cette préparation est inaccessible.</p><div><Action onClick={back}>Revenir à mon espace</Action></div>
  </div>;
  return <div className="schedule-notice" role="status">
    <p>{state.phase === 'limited' ? 'Trop de demandes. Patientez avant de réessayer.' : 'La préparation n’a pas pu être chargée.'}</p>
    <div><Action onClick={retry}>Réessayer</Action></div>
  </div>;
}

function TextField({ name, label, value, change }: {
  name: string; label: string; value?: string; change: (value: string) => void;
}) {
  return <label className="etaye-champ" htmlFor={name}>{label} (facultatif)
    <textarea id={name} className="etaye-champ__saisie" rows={3} maxLength={5000} value={value ?? ''}
      onChange={(event) => change(event.target.value)} />
  </label>;
}

function ChoiceField({ name, label, value, change }: {
  name: string; label: string; value?: PreparationChoice; change: (value?: PreparationChoice) => void;
}) {
  return <fieldset className="preparation-options">
    <legend>{label}</legend>
    {Object.entries(CHOICES).map(([answer, text]) => <label key={answer}>
      <input type="radio" name={name} value={answer} checked={value === answer}
        onChange={() => change(answer as PreparationChoice)} /> {text}
    </label>)}
    {value && <button type="button" className="etaye-bouton etaye-bouton--discret" onClick={() => change()}>
      Effacer la réponse</button>}
  </fieldset>;
}

function PatientForm({ answers, cabinet, confirmed, sharingError, change, confirm, send, save, busy }: {
  answers: PreparationInput; cabinet: string; confirmed: boolean; sharingError: boolean;
  change: (values: PreparationInput) => void; confirm: (value: boolean) => void;
  send: (event: FormEvent) => void; save: () => void; busy: boolean;
}) {
  return <form className="etaye-pile etaye-pile--6 schedule-box" aria-label="Préparation de visite" onSubmit={send}>
    {sharingError && <ErrorSummary errors={SHARING_ERROR} />}
    <fieldset className="preparation-fields" disabled={busy}>
      <legend>Tout est facultatif</legend>
      <TextField name="concerns" label="Ce que vous souhaitez aborder" value={answers.concerns}
        change={(concerns) => change({ ...answers, concerns })} />
      <ChoiceField name="allergy" label="Avez-vous eu une allergie ou une réaction à un médicament ?" value={answers.allergy}
        change={(allergy) => change({ ...answers, allergy })} />
      <TextField name="allergy-details" label="Décrivez ce dont vous vous souvenez" value={answers.allergyDetails}
        change={(allergyDetails) => change({ ...answers, allergyDetails })} />
      <ChoiceField name="treatments" label="Vos traitements ont-ils changé depuis votre dernière visite ?"
        value={answers.treatmentChange} change={(treatmentChange) => change({ ...answers, treatmentChange })} />
      <TextField name="treatment-details" label="Détails des traitements" value={answers.reportedTreatments}
        change={(reportedTreatments) => change({ ...answers, reportedTreatments })} />
      <TextField name="questions" label="Vos questions" value={answers.questions}
        change={(questions) => change({ ...answers, questions })} />
      <p>Sans réponse, le cabinet verra « non renseigné ».</p>
      <label className="preparation-share" htmlFor="preparation-sharing">
        <input id="preparation-sharing" type="checkbox" checked={confirmed} aria-invalid={sharingError || undefined}
          onChange={(event) => confirm(event.target.checked)} /> J’accepte de partager cette préparation avec {cabinet}.
      </label>
      <p>L’équipe soignante peut lire cette déclaration. Ce formulaire ne remplace pas une consultation.</p>
      <div className="preparation-actions"><Action submit primary>Envoyer au cabinet</Action>
        <Action onClick={save}>Enregistrer le brouillon</Action></div>
    </fieldset>
  </form>;
}

function usePreparationExit({ select, work, onRecovery }: AreaProps, dirty: boolean, busy = false) {
  const [exit, setExit] = useState<() => void>();
  const intercept = useCallback((next: () => void) => {
    if (busy) return true;
    if (!dirty) return false;
    setExit(() => next);
    return true;
  }, [busy, dirty]);

  useEffect(() => {
    setLeaveGuard((path) => intercept(() => select(path)));
    return () => setLeaveGuard(undefined);
  }, [intercept, select]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  return {
    guard: (next: () => void) => { if (!intercept(next)) next(); },
    dialog: <PreparationExitDialog open={Boolean(exit)} keep={() => setExit(undefined)} discard={() => {
      work.current = undefined;
      onRecovery({ saved: false, unsaved: false, unconfirmed: false });
      exit?.();
    }} />,
  };
}

function PreparationExitDialog({ open, keep, discard }: { open: boolean; keep: () => void; discard: () => void }) {
  const keepEditing = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) keepEditing.current?.focus(); }, [open]);
  return <ModalOverlay className="schedule-overlay preparation-exit" isOpen={open} onOpenChange={(value) => { if (!value) keep(); }}>
    <Modal className="schedule-modal"><Dialog className="schedule-dialog">
      <header><Heading slot="title">Abandonner la saisie ?</Heading></header>
      <div className="schedule-dialog-body"><p>Les modifications saisies seront effacées de cette page. Le dernier brouillon enregistré est conservé.</p></div>
      <footer className="preparation-actions">
        <Button ref={keepEditing} className="etaye-bouton etaye-bouton--secondaire" onPress={keep}>Continuer la saisie</Button>
        <Button className="etaye-bouton etaye-bouton--principal" onPress={discard}>Abandonner les modifications</Button>
      </footer>
    </Dialog></Modal>
  </ModalOverlay>;
}

function ComparedVersion({ snapshot, patient }: { snapshot: PatientPreparation; patient: string }) {
  const { draft, visit: { timezone } } = snapshot;
  const submission = snapshot.submissions[0];
  if (draft) return <p>Révision {snapshot.version}, brouillon de {patient} enregistré le{' '}
    <time dateTime={draft.savedAt}>{date(draft.savedAt, timezone)}</time>.</p>;
  if (submission) return <p>Version {submission.version}, déclaration de {submission.authorDisplayName} envoyée le{' '}
    <time dateTime={submission.submittedAt}>{date(submission.submittedAt, timezone)}</time>.</p>;
  return null;
}

function PatientEditor({ props, target, initial }: { props: AreaProps; target: Target; initial: View }) {
  const scope = `${props.session.account.id}/${props.context.grantId}/${target.practiceId}/${target.recordId}/${target.appointmentId}`;
  const retained = props.work.current?.scope === scope ? props.work.current : undefined;
  const needsComparison = Boolean(retained && (retained.version !== initial.etag || initial.data.visit.window !== 'OPEN'));
  const [snapshot, setSnapshot] = useState(initial);
  const [answers, setAnswers] = useState(() => retained?.answers ?? initialAnswers(initial.data));
  const [view, setView] = useState(retained || initial.data.draft || !initial.data.submissions.length ? 'edit' : 'read');
  const [confirmed, setConfirmed] = useState(Boolean(retained?.confirm && retained.version === initial.etag));
  const [shareError, setShareError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [compare, setCompare] = useState<View | undefined>(() => needsComparison ? initial : undefined);
  const editor = useRef<HTMLDivElement>(null);
  const focusAfterComparison = useRef(false);
  const comparisonHeading = useRef<HTMLHeadingElement>(null);
  const [blocked, setBlocked] = useState(needsComparison || Boolean(retained?.blocked));
  const [uncertain, setUncertain] = useState(Boolean(retained?.unconfirmed));
  const request = useRef<AbortController | undefined>(undefined);
  const touched = view === 'edit' && (!sameAnswers(answers, initialAnswers(snapshot.data)) || confirmed);
  const back = () => props.select(schedulingPath(props.base));
  const { guard, dialog } = usePreparationExit(props, touched || blocked, busy);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (compare) comparisonHeading.current?.focus();
    else if (focusAfterComparison.current) {
      focusAfterComparison.current = false;
      (editor.current?.querySelector('textarea') ?? editor.current?.querySelector('h1'))?.focus();
    }
  }, [compare]);
  useEffect(() => {
    const value = { saved: Boolean(snapshot.data.draft), unsaved: touched, unconfirmed: uncertain || busy };
    props.onRecovery(value);
    props.work.current = touched || blocked || busy ? {
      scope, version: snapshot.etag, answers, confirm: confirmed, blocked: blocked || busy, unconfirmed: uncertain || busy,
    } : undefined;
  }, [props, snapshot.data.draft, snapshot.etag, scope, answers, confirmed, touched, uncertain, blocked, busy]);
  function refuse(status: number) {
    if (status === 401) { props.expire(); return true; }
    if (status === 403 || status === 404) {
      props.work.current = undefined;
      props.accessChanged();
      return true;
    }
    return false;
  }

  function begin() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    return controller;
  }

  function finish() { request.current = undefined; setBusy(false); }

  async function verify() {
    const controller = begin();
    if (!controller) return;
    const result = ownView(await accountApi.ownPreparation(target, controller.signal), target);
    if (controller.signal.aborted) return;
    finish();
    if (result.ok) {
      setCompare(result.data);
      setNote('Le serveur a renvoyé la dernière version enregistrée.');
    } else if (!refuse(result.status)) setNote('La version enregistrée n’a pas pu être vérifiée.');
  }

  async function write(send: boolean) {
    if (blocked || snapshot.data.visit.window !== 'OPEN') return;
    if (send && !confirmed) { setShareError(true); return; }
    const controller = begin();
    if (!controller) return;
    setNote('');
    const result = send
      ? await accountApi.sendPreparation(target, snapshot.etag, newIdempotencyKey(), { answers, sharingConfirmed: true }, controller.signal)
      : ownView(await accountApi.savePreparation(target, snapshot.etag, answers, controller.signal), target);
    if (controller.signal.aborted) return;
    finish();
    if (!result.ok) {
      if (refuse(result.status)) return;
      if (result.status === 412 || result.status === 422 || result.status === 409 || result.status === 0 || result.status >= 500) {
        const ambiguous = result.status === 0 || result.status >= 500;
        setBlocked(true); setUncertain(ambiguous);
        setNote(ambiguous ? 'Le résultat de l’opération n’est pas confirmé. Vérifiez la version enregistrée avant de poursuivre.'
          : result.status === 412 ? 'La préparation a changé. Votre saisie est conservée pour la comparaison.'
            : 'Cette opération a été refusée. Vérifiez l’état actuel de la préparation.');
      } else if (result.code === 'INVALID_PARAMETER' || result.code === 'VALIDATION_FAILED') {
        setNote('Vérifiez les réponses. Elles peuvent contenir un caractère non accepté ou dépasser la longueur autorisée. Votre saisie est conservée.');
      } else setNote('L’opération a échoué. Votre saisie reste affichée.');
      return;
    }
    if ('submission' in result.data) {
      const { submission, version } = result.data;
      if (!submission || version !== snapshot.data.version + 1 || result.etag !== `"${target.grantId}:${version}"`) {
        setBlocked(true); setUncertain(true); setNote('L’envoi reste à vérifier.');
        return;
      }
      setSnapshot({ etag: result.etag, data: { ...snapshot.data, version, draft: undefined,
        submissions: [submission, ...snapshot.data.submissions] } });
      setAnswers(submission.answers); setView('read'); setNote('Préparation envoyée au cabinet.');
    } else {
      setSnapshot(result.data); setAnswers(initialAnswers(result.data.data));
      setNote('Brouillon enregistré. Il reste dans votre espace patient.');
    }
    setConfirmed(false); setShareError(false);
  }

  const { data } = snapshot;
  const latest = data.submissions[0];
  const currentWindow = compare?.data.visit.window ?? data.visit.window;
  return <PortalShell {...props} guard={guard} pending={busy} preparationBack={back}>
    <div ref={editor} className="etaye-pile etaye-pile--6 preparation-page">
      <div><Action disabled={busy} onClick={() => guard(back)}>Retour à mes rendez-vous</Action></div>
      <FocusedHeading>Préparer ma visite</FocusedHeading>
      <VisitHeader visit={compare?.data.visit ?? data.visit} original={data.draft?.originalStartAt ?? latest?.originalStartAt} />
        {props.recovered && <p className="schedule-notice">{data.draft ? 'Dernier brouillon enregistré retrouvé.' : 'Aucun brouillon enregistré pour ce rendez-vous.'}
          {' '}Vérifiez les réponses avant de poursuivre.</p>}
        {!compare && data.draft && <p>Brouillon enregistré le <time dateTime={data.draft.savedAt}>{date(data.draft.savedAt, data.visit.timezone)}</time>.</p>}
        {touched && <p role="status">Enregistrez votre brouillon pour retrouver ces modifications si votre session expire.</p>}
        {note && <p role="status" className="schedule-notice">{note}</p>}
        {blocked && !compare && <div><Action onClick={() => void verify()} disabled={busy}>Vérifier la version enregistrée</Action></div>}
        {compare && <section className="etaye-pile" aria-labelledby="preparation-compare">
          <h2 id="preparation-compare" ref={comparisonHeading} tabIndex={-1}>Comparer les réponses</h2>
          <div className="preparation-comparison">
            <div className="schedule-box"><h3>Ma saisie</h3><ReadAnswers answers={answers} /></div>
            <div className="schedule-box"><h3>Version enregistrée</h3>
              <ComparedVersion snapshot={compare.data} patient={props.session.account.displayName} />
              <ReadAnswers answers={initialAnswers(compare.data)} />
            </div>
          </div>
          <div className="preparation-actions">
            {currentWindow === 'OPEN' && <Action onClick={() => {
              focusAfterComparison.current = true;
              setSnapshot(compare); setCompare(undefined); setBlocked(false); setUncertain(false); setConfirmed(false); setShareError(false);
              setNote('Votre saisie est conservée. Enregistrez-la ou partagez-la quand vous êtes prêt.');
            }}>Poursuivre avec ma saisie</Action>}
            <Action onClick={() => {
              focusAfterComparison.current = true;
              setSnapshot(compare); setAnswers(initialAnswers(compare.data)); setCompare(undefined);
              setView(compare.data.draft || !compare.data.submissions.length ? 'edit' : 'read');
              setBlocked(false); setUncertain(false); setConfirmed(false); setShareError(false);
              setNote('Version enregistrée affichée.');
            }}>Reprendre la version enregistrée</Action>
          </div>
        </section>}
        {currentWindow === 'OPEN' && view === 'edit' && !blocked && <PatientForm answers={answers} cabinet={props.context.practiceName}
          confirmed={confirmed} sharingError={shareError} change={setAnswers} confirm={(value) => {
            setConfirmed(value); setShareError(false);
          }} busy={busy} send={(event) => { event.preventDefault(); void write(true); }} save={() => void write(false)} />}
        {currentWindow === 'OPEN' && view === 'read' && !blocked && <div><Action onClick={() => setView('edit')}>
          Modifier ma préparation</Action></div>}
      <Statements items={data.submissions} zone={data.visit.timezone} />
    </div>
    {dialog}
  </PortalShell>;
}

function Statements({ items, zone }: { items: PreparationSubmission[]; zone: string }) {
  return items.length > 0 && <section className="etaye-pile" aria-labelledby="preparation-submissions">
    <h2 id="preparation-submissions">Déclarations envoyées</h2>
    {items.map((submission) => <Statement key={submission.id} submission={submission} zone={zone} />)}
  </section>;
}

function PatientPending({ props, remote, retry }: { props: AreaProps; remote: Remote<unknown>; retry: () => void }) {
  const denied = remote.phase === 'forbidden' || remote.phase === 'hidden';
  const { work, onRecovery } = props;
  const { guard, dialog } = usePreparationExit(props, !denied && Boolean(work.current));
  useEffect(() => {
    if (!denied) return;
    work.current = undefined;
    onRecovery({ saved: false, unsaved: false, unconfirmed: false });
  }, [denied, work, onRecovery]);
  const back = () => props.select(schedulingPath(props.base));
  return <PortalShell {...props} guard={guard} pending={false} preparationBack={back}>
    <FocusedHeading>Préparer ma visite</FocusedHeading>
    <Loading state={remote} retry={retry} back={() => guard(back)} />
    {!denied && dialog}
  </PortalShell>;
}

function PatientArea(props: AreaProps) {
  const { context, appointmentId } = props;
  const [remote, retry] = useRemote(async (signal): Promise<AccountResult<{ target: Target; view: View }>> => {
    const links = await collectPages((cursor) => accountApi.ownPortalLinks(cursor, signal), signal);
    if (!links.ok) return links;
    const own = links.data.items.find((item) => item.id === context.grantId && item.practiceId === context.practiceId && item.state === 'ACTIVE');
    if (!own) return hidden;
    const target = { practiceId: context.practiceId, recordId: own.recordId, appointmentId, grantId: context.grantId };
    const view = ownView(await accountApi.ownPreparation(target, signal), target);
    return view.ok ? { ok: true, data: { target, view: view.data } } : view;
  }, `${props.session.account.id}/${context.grantId}/${appointmentId}`, props.expire);
  return remote.phase === 'ready' ? <PatientEditor props={props} initial={remote.data.view} target={remote.data.target} />
    : <PatientPending props={props} remote={remote} retry={retry} />;
}

function CabinetArea(props: AreaProps) {
  const { context, appointmentId } = props;
  const [remote, retry] = useRemote(async (signal): Promise<AccountResult<{ view: CabinetPreparation; etag: string; patient: PatientRecord['patient'] }>> => {
    const result = await accountApi.cabinetPreparation(context.practiceId, appointmentId, signal);
    if (!result.ok) return result;
    const { data, etag } = result;
    if (data?.visit?.practiceId !== context.practiceId || data.visit.appointmentId !== appointmentId
      || etag !== `"${data.version ?? 0}"` || !Array.isArray(data.submissions)) return failed;
    const identity = await accountApi.readRecord(context.practiceId, data.visit.recordId, signal);
    if (!identity.ok) return identity;
    if (identity.data.id !== data.visit.recordId || identity.data.practiceId !== context.practiceId
      || identity.data.patient?.practiceId !== context.practiceId) return failed;
    return { ok: true, data: { view: data, etag, patient: identity.data.patient } };
  }, `${props.session.account.id}/${context.grantId}/${appointmentId}`, props.expire);
  const request = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const back = () => props.select(schedulingPath(props.base));
  useEffect(() => () => request.current?.abort(), []);

  async function acknowledge(etag: string) {
    if (request.current || needsRefresh) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setMessage('');
    const result = await accountApi.acknowledgePreparation(context.practiceId, appointmentId, etag,
      newIdempotencyKey(), controller.signal);
    if (controller.signal.aborted) return;
    request.current = undefined;
    setBusy(false);
    if (result.ok) { setMessage('Accusé de lecture enregistré.'); retry(); }
    else if (result.status === 401) props.expire();
    else if (result.status === 403 || result.status === 404) props.accessChanged();
    else { setNeedsRefresh(true); setMessage('Vérifiez la version courante avant un nouvel accusé.'); }
  }

  return <PractitionerShell {...props} area="schedule"><div className="preparation-page etaye-pile etaye-pile--6">
    <div><Action onClick={back}>Retour à l’agenda</Action></div>
    {remote.phase === 'ready' && <PatientIdentityBanner patient={remote.data.patient} />}
    <FocusedHeading>Préparation de visite</FocusedHeading>
    {remote.phase !== 'ready' ? <Loading state={remote} retry={retry} back={() => props.select(props.base)} />
        : <>
          <VisitHeader visit={remote.data.view.visit} original={remote.data.view.submissions[0]?.originalStartAt} />
          <div className="etaye-ligne"><a href={recordPath(props.base, remote.data.view.visit.recordId)} onClick={(event) => {
            event.preventDefault(); props.select(recordPath(props.base, remote.data.view.visit.recordId));
          }}>Ouvrir le dossier patient</a>
          {context.displayRole === 'CLINICAL' && <a href={briefPath(props.base, remote.data.view.visit.recordId)}
            onClick={(event) => {
              event.preventDefault(); props.select(briefPath(props.base, remote.data.view.visit.recordId));
            }}>Brief de préparation</a>}</div>
          {message && <p className="schedule-notice" role="status">{message}</p>}
          {remote.data.view.submissions.length ? <Statements items={remote.data.view.submissions} zone={remote.data.view.visit.timezone} />
            : <p className="schedule-empty">Aucune préparation reçue pour ce rendez-vous.</p>}
          {needsRefresh && <div><Action onClick={() => { setNeedsRefresh(false); setMessage(''); retry(); }}>
            Vérifier la déclaration</Action></div>}
          {!needsRefresh && remote.data.view.canAcknowledge && <div><Action primary disabled={busy}
            onClick={() => void acknowledge(remote.data.etag)}>Marquer comme lue</Action></div>}
        </>}
  </div></PractitionerShell>;
}

export default function PreparationArea(props: AreaProps) {
  return <I18nProvider locale="fr-FR">{props.context.kind === 'PORTAL' ? <PatientArea {...props} /> : <CabinetArea {...props} />}</I18nProvider>;
}
