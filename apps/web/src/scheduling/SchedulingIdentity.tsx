import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ComboBox, Input, Label, ListBox, ListBoxItem, Popover, Text } from 'react-aria-components';
import { accountApi } from '../api/browser';
import type { SchedulingPatient, SchedulingPatientPage } from '../api/generated/types.gen';
import { FocusedHeading } from '../auth/AuthComponents';
import { AttemptKey, receiptRetryExpired } from '../patients/attempt-key';
import { formatDate, parseBirthDate } from '../patients/date';
import { hasContactEmailShape } from '../patients/contact-email';
import { patientName } from '../patients/patient-ui';
import type { RegistrationDraft, RegistrationFields } from './scheduling';

const emptyResults: SchedulingPatientPage = { items: [], nextCursor: null };

function usePatientLookup(practiceId: string, query: string, onExpired: () => void) {
  const [results, setResults] = useState(emptyResults);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed' | 'partial' | 'restricted'>('idle');
  const [currentQuery, setCurrentQuery] = useState('');
  const [refresh, setRefresh] = useState(0);
  const active = useRef<AbortController | undefined>(undefined);
  const expire = useRef(onExpired);
  expire.current = onExpired;

  useEffect(() => {
    if (query.length < 2) return;
    const request = new AbortController();
    active.current?.abort();
    active.current = request;
    setResults(emptyResults);
    setStatus('loading');
    const debounce = window.setTimeout(() => {
      void accountApi.lookupSchedulingPatient(practiceId, query, undefined, request.signal).then((response) => {
        if (request.signal.aborted) return;
        active.current = undefined;
        setCurrentQuery(query);
        if (response.ok) {
          setResults(response.data);
          setStatus('ready');
        } else if (response.status === 401) expire.current();
        else {
          setResults(emptyResults);
          setStatus(response.status === 403 || response.status === 404 ? 'restricted' : 'failed');
        }
      });
    }, 170);
    return () => {
      window.clearTimeout(debounce);
      // This search owns the subsequent pages as well as its initial request.
      active.current?.abort();
      active.current = undefined;
    };
  }, [practiceId, query, refresh]);

  async function more() {
    if (active.current || currentQuery !== query || !results.nextCursor) return;
    const request = new AbortController();
    active.current = request;
    setStatus('loading');
    const response = await accountApi.lookupSchedulingPatient(practiceId, query, results.nextCursor, request.signal);
    if (request.signal.aborted) return;
    active.current = undefined;
    if (response.ok) {
      const merged = new Map(results.items.map((row) => [row.recordId, row]));
      for (const row of response.data.items) merged.set(row.recordId, row);
      setResults({ items: [...merged.values()], nextCursor: response.data.nextCursor });
      setStatus('ready');
    } else if (response.status === 401) expire.current();
    else if (response.status === 403 || response.status === 404) {
      setResults(emptyResults);
      setStatus('restricted');
    } else setStatus('partial');
  }

  const visible = query.length >= 2 && currentQuery === query && status !== 'restricted';
  return { results: visible ? results : emptyResults, status: query.length < 2 ? 'idle' : status,
    retry: () => setRefresh((n) => n + 1), more };
}

function lookupMessage(status: ReturnType<typeof usePatientLookup>['status'], count: number) {
  if (status === 'loading') return 'Recherche des patients…';
  if (status === 'restricted') return 'Votre accès actuel ne permet pas cette recherche.';
  if (status === 'failed') return 'Impossible de charger les résultats.';
  if (status === 'partial') return 'La page suivante est indisponible. Les résultats précédents restent affichés.';
  if (status === 'ready') return count ? `${count} résultat${count > 1 ? 's' : ''} affiché${count > 1 ? 's' : ''}.` : 'Aucun patient trouvé.';
  return 'Saisissez au moins deux caractères.';
}

type LookupProps = { practiceId: string; expire: () => void; choose: (patient: SchedulingPatient) => void };

export function SchedulingCombobox({ practiceId, expire, choose, selected, disabled, clear, container }: LookupProps & {
  selected?: SchedulingPatient; disabled: boolean; clear: () => void; container?: HTMLElement;
}) {
  const [query, setQuery] = useState('');
  const [text, setText] = useState(selected ? patientName(selected) : '');
  const lookup = usePatientLookup(practiceId, query, expire);
  const items = lookup.results.items;
  return <div className="etaye-pile">
    <ComboBox<SchedulingPatient> items={items} inputValue={text} isDisabled={disabled} allowsCustomValue
      onInputChange={(value) => {
        setText(value);
        if (selected && value !== patientName(selected)) clear();
        setQuery(value.trim());
      }}
      onChange={(key) => {
        const patient = items.find((item) => item.recordId === key);
        if (patient) { setText(patientName(patient)); setQuery(''); choose(patient); }
      }} menuTrigger="input" className="etaye-champ">
      <Label className="etaye-champ__libelle">Patient</Label>
      <Input className="etaye-champ__saisie" autoComplete="off" maxLength={100} />
      <Text slot="description" className="etaye-champ__aide">Nom, prénom ou date de naissance. Deux caractères minimum.</Text>
      <Popover className="etaye-root schedule-suggestions" UNSTABLE_portalContainer={container}>
        <ListBox<SchedulingPatient> aria-label="Patients trouvés">
          {(patient) => <ListBoxItem id={patient.recordId} textValue={patientName(patient)} className="schedule-suggestion">
            <strong>{patientName(patient)}</strong><span>Né(e) le {formatDate(patient.dateOfBirth)}</span>
          </ListBoxItem>}
        </ListBox>
      </Popover>
    </ComboBox>
    {query.length >= 2 && <p role="status">{lookupMessage(lookup.status, items.length)}</p>}
    {lookup.status === 'failed' && <button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={lookup.retry}>Actualiser la recherche</button>}
  </div>;
}

export function SchedulingDirectory({ practiceId, expire, choose, register, back, retained }: LookupProps & {
  register: () => void; back: () => void; retained?: string;
}) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const lookup = usePatientLookup(practiceId, query, expire);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = text.trim();
    if (normalized === query) lookup.retry();
    else setQuery(normalized);
  };
  return <div className="etaye-pile">
    <FocusedHeading>Rechercher un patient</FocusedHeading>
    <p>Répertoire de planification</p>
    {retained && <p className="schedule-retained">Créneau conservé · {retained}</p>}
    <form className="schedule-box" onSubmit={submit}>
      <label className="etaye-champ">Nom, prénom ou date de naissance
        <input type="search" className="etaye-champ__saisie" value={text} maxLength={100}
          onChange={(event) => setText(event.target.value)} />
      </label>
      <div className="etaye-ligne">
        <button type="submit" className="etaye-bouton etaye-bouton--principal">Rechercher</button>
        <button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={register}>Inscrire un patient</button>
        <button type="button" className="etaye-bouton etaye-bouton--discret" onClick={back}>Retour au créneau</button>
      </div>
    </form>
    <p role="status">{lookupMessage(lookup.status, lookup.results.items.length)}</p>
    {lookup.results.items.length > 0 && <ul className="schedule-list">
      {lookup.results.items.map((patient) => <li key={patient.recordId}>
        <div><strong>{patientName(patient)}</strong><p>Né(e) le {formatDate(patient.dateOfBirth)}</p></div>
        <button className="etaye-bouton etaye-bouton--secondaire" type="button" onClick={() => choose(patient)}
          aria-label={`Sélectionner ${patientName(patient)}`}>Sélectionner</button>
      </li>)}
    </ul>}
    {lookup.results.nextCursor && <button type="button" disabled={lookup.status === 'loading'}
      className="etaye-bouton etaye-bouton--secondaire" onClick={() => void lookup.more()}>Afficher plus</button>}
    {lookup.status === 'failed' && <button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={lookup.retry}>Réessayer</button>}
  </div>;
}

const empty: RegistrationFields = { firstName: '', lastName: '', day: '', month: '', year: '', email: '', phone: '' };

export function SchedulingRegistration({ practiceId, allowed, expire, choose, back, retained, restored, remember }: Omit<LookupProps, 'choose'> & {
  choose: (patient: SchedulingPatient, registered: boolean) => void;
  allowed: boolean; back: () => void; retained?: string; restored?: RegistrationDraft;
  remember: (value: RegistrationDraft | undefined) => void;
}) {
  const [values, setValues] = useState(restored?.values ?? empty);
  const [failure, setFailure] = useState('');
  const [candidates, setCandidates] = useState(restored?.candidates);
  const [rechecked, setRechecked] = useState<SchedulingPatient[]>();
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(restored?.uncertain);
  const [refused, setRefused] = useState(false);
  const restricted = !allowed || refused;
  const [exit, setExit] = useState(false);
  const idempotency = useRef(new AttemptKey(undefined, restored?.attempt));
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (restricted) {
      active.current?.abort();
      active.current = undefined;
      idempotency.current.reset();
      setValues(empty);
      setCandidates(undefined);
      setUncertain(undefined);
      setPending(false);
      remember(undefined);
    }
  }, [remember, restricted]);

  function update(key: keyof RegistrationFields, next: string) {
    const updated = { ...values, [key]: next };
    setValues(updated);
    remember({ values: updated });
    setCandidates(undefined);
    setRechecked(undefined);
    setFailure('');
  }

  async function submit(confirm = false) {
    if (active.current || restricted) return;
    let body = uncertain;
    if (!body) {
      const birth = parseBirthDate(values);
      if (!birth.ok || !values.firstName.trim() || !values.lastName.trim()
        || (values.email.trim() && !hasContactEmailShape(values.email.trim()))) {
        setFailure('Vérifiez le prénom, le nom, la date de naissance et l’adresse e-mail.');
        return;
      }
      body = { firstName: values.firstName.trim(), lastName: values.lastName.trim(), dateOfBirth: birth.iso,
        contactEmail: values.email.trim() || null, phone: values.phone.trim() || null,
        confirmedDistinctRecordIds: confirm ? candidates?.map((candidate) => candidate.recordId) : undefined };
    }
    const request = new AbortController();
    active.current = request;
    setPending(true);
    setFailure('');
    const retained = idempotency.current.snapshot();
    if (retained && receiptRetryExpired(retained.sentAt)) {
      const current = await accountApi.lookupSchedulingPatient(practiceId, body.lastName, undefined, request.signal);
      if (request.signal.aborted) return;
      active.current = undefined;
      setPending(false);
      if (!current.ok) {
        if (current.status === 401) expire();
        else if (current.status === 403 || current.status === 404) setRefused(true);
        else setFailure('Impossible de vérifier les dossiers du cabinet. Réessayez dans un instant.');
        return;
      }
      idempotency.current.reset();
      setUncertain(undefined);
      setCandidates(undefined);
      setRechecked(current.data.items);
      remember({ values });
      setFailure('Le délai de vérification du premier envoi est passé. Consultez les dossiers avant une nouvelle inscription.');
      return;
    }
    const key = idempotency.current.keyFor(body);
    const attempt = idempotency.current.snapshot();
    remember({ values, candidates, uncertain: body, attempt });
    const response = await accountApi.registerSchedulingPatient(practiceId, body, key, request.signal);
    if (request.signal.aborted) return;
    active.current = undefined;
    setPending(false);
    if (response.ok) { remember(undefined); choose(response.data, true); }
    else if (response.status === 401) expire();
    else if (response.status === 403 || response.status === 404) {
      setRefused(true);
    } else if (response.code === 'DUPLICATE_PATIENT') {
      const matches = response.problem?.candidates ?? [];
      setUncertain(undefined);
      setCandidates(matches);
      remember({ values, candidates: matches, attempt });
    } else if (response.status === 0 || response.status >= 500 || (uncertain && response.status === 429)) {
      setUncertain(body);
      setFailure('L’inscription a peut-être abouti. Vérifiez le résultat avant de recommencer.');
    } else {
      setUncertain(undefined);
      remember({ values, candidates, attempt });
      setFailure(response.status === 429 ? 'Trop de demandes. Réessayez dans un instant.' : 'Impossible d’inscrire ce patient. Vérifiez la saisie.');
    }
  }

  const locked = pending || uncertain !== undefined;
  const field = (key: keyof RegistrationFields, text: string, options: { max?: number; numeric?: boolean; required?: boolean } = {}) =>
    <label className="etaye-champ" key={key}>{text}
      <input className="etaye-champ__saisie" value={values[key]} maxLength={options.max}
        inputMode={options.numeric ? 'numeric' : undefined} required={options.required}
        onChange={(event) => update(key, event.target.value)} />
    </label>;
  return <div className="etaye-pile">
    <FocusedHeading>Inscrire un patient</FocusedHeading>
    {retained && <p className="schedule-retained">Créneau conservé · {retained}</p>}
    {restricted ? <div className="schedule-notice" role="status">
      <strong>Inscription indisponible avec votre accès</strong>
      <p>Sélectionnez un patient déjà inscrit ou demandez l’aide d’un membre habilité.</p>
      <button type="button" className="etaye-bouton etaye-bouton--principal" onClick={back}>Retour au créneau</button>
    </div> : exit ? <div className="schedule-notice">
      <h2>Quitter l’inscription ?</h2><p>Le créneau est conservé. Les modifications de la fiche seront perdues.</p>
      <button type="button" className="etaye-bouton etaye-bouton--principal" onClick={() => setExit(false)}>Rester sur la fiche</button>
      <button type="button" className="etaye-bouton etaye-bouton--secondaire" onClick={() => { remember(undefined); back(); }}>Quitter la fiche</button>
    </div> : <form className="schedule-box" aria-label="Identité du patient"
      onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {failure && <p role="alert" className="schedule-notice">{failure}</p>}
      <fieldset className="schedule-registration-fields" disabled={locked}>
        <legend>Identité du patient</legend>
        <div className="schedule-identity-pair">{field('firstName', 'Prénom', { max: 100, required: true })}{field('lastName', 'Nom', { max: 100, required: true })}</div>
        <fieldset className="schedule-birth"><legend>Date de naissance</legend>
          <div className="schedule-birth-parts">
            {field('day', 'Jour', { max: 2, numeric: true, required: true })}
            {field('month', 'Mois', { max: 2, numeric: true, required: true })}
            {field('year', 'Année', { max: 4, numeric: true, required: true })}
          </div>
        </fieldset>
        {field('email', 'E-mail (facultatif)', { max: 255 })}
        {field('phone', 'Téléphone (facultatif)', { max: 40 })}
      </fieldset>
      {rechecked && <section className="schedule-box">
        <h2>Dossiers trouvés</h2>
        {rechecked.length ? <ul className="schedule-list">{rechecked.map((match) => <li key={match.recordId}>
          <span>{patientName(match)} · {formatDate(match.dateOfBirth)}</span>
          <button type="button" className="etaye-bouton etaye-bouton--secondaire" disabled={locked}
            onClick={() => { remember(undefined); choose(match, false); }}>Sélectionner</button>
        </li>)}</ul> : <p>Aucun dossier trouvé pour ce nom.</p>}
      </section>}
      {candidates && <section className="schedule-box">
        <h2>Doublon possible</h2>
        <p>Vérifiez les identités de ce cabinet avant d’inscrire une nouvelle personne.</p>
        <ul className="schedule-list">{candidates.map((candidate) => <li key={candidate.recordId}>
          <div><strong>{patientName(candidate)}</strong><p>{formatDate(candidate.dateOfBirth)}</p>
            {(candidate.contactEmail || candidate.phone) && <p>{[candidate.contactEmail, candidate.phone].filter(Boolean).join(' · ')}</p>}</div>
          <button type="button" className="etaye-bouton etaye-bouton--secondaire" disabled={locked}
            onClick={() => { remember(undefined); choose(candidate, false); }}>Sélectionner</button>
        </li>)}</ul>
        {candidates.length > 0 && <button type="button" disabled={locked}
          className="etaye-bouton etaye-bouton--secondaire" onClick={() => void submit(true)}>Créer quand même</button>}
      </section>}
      <div className="etaye-ligne">
        {!candidates && !uncertain && <button type="submit" className="etaye-bouton etaye-bouton--principal" disabled={pending}>
          {pending ? 'Inscription en cours…' : 'Inscrire le patient'}</button>}
        {uncertain && <button type="button" className="etaye-bouton etaye-bouton--principal" disabled={pending}
          onClick={() => void submit()}>Vérifier l’inscription</button>}
        <button type="button" className="etaye-bouton etaye-bouton--discret" disabled={locked}
          onClick={() => Object.values(values).some(Boolean) ? setExit(true) : back()}>Retour au créneau</button>
      </div>
    </form>}
  </div>;
}
