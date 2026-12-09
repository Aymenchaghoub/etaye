import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { accountApi } from '../api/browser';
import type { DocumentVersion, Generation, HistorySummary, Source, Task } from '../api/generated/types.gen';
import { AttemptKey, receiptRetryExpired } from '../patients/attempt-key';
import { Notice, Skeleton } from '../patients/patient-ui';
import { eventLabel, sourceHeading } from '../record/evidence';
import { DateTime, reportRefusal } from './BriefUi';
import { BRIEF_PURPOSE, invalidScope, taskBelongsTo } from './brief-model';

type Preview = { recordRevision: number; items: Source[]; nextCursor: string | null };
type Problem = 'preview' | 'stale' | 'expired' | 'quota' | 'request';

const issue: Record<Problem, { title: string; detail: string }> = {
  preview: { title: 'Les sources n’ont pas pu être chargées', detail: 'Rouvrez leur aperçu avant d’envoyer la demande.' },
  stale: { title: 'Dossier modifié', detail: 'Actualisez l’aperçu des sources avant d’envoyer une nouvelle demande.' },
  expired: { title: 'Délai de reprise dépassé', detail: 'La fenêtre de reprise de 24 heures de cette demande est terminée. Actualisez les sources pour envoyer une nouvelle demande.' },
  quota: { title: 'Limite de calcul atteinte', detail: 'Le cabinet a atteint sa limite de demandes. Les briefs existants restent disponibles.' },
  request: { title: 'Envoi non confirmé', detail: 'Renvoyez la même demande pour retrouver son résultat ou l’enregistrer une seule fois.' },
};

export function GenerationDialog({ practiceId, recordId, zone, existing, history, attempt, close, received, expire, refuse }: {
  practiceId: string; recordId: string; zone: string; existing?: DocumentVersion; history?: HistorySummary; attempt: AttemptKey;
  close: () => void; received: (task: Task) => void; expire: () => void; refuse: (status: 403 | 404) => void;
}) {
  const [preview, setPreview] = useState<Preview>();
  const [problem, setProblem] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const request = useRef<AbortController | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const access = useRef({ expire, refuse });
  access.current = { expire, refuse };

  useEffect(() => {
    const controller = new AbortController();
    async function readPreview() {
      const first = await accountApi.readRecord(practiceId, recordId, controller.signal);
      if (controller.signal.aborted) return;
      if (!first.ok) {
        if (!reportRefusal(first, access.current.expire, access.current.refuse)) setProblem('preview');
        return;
      }
      if (first.data?.practiceId !== practiceId || first.data.id !== recordId) { access.current.refuse(404); return; }
      const sources = await accountApi.readRecordSources(practiceId, recordId, undefined, controller.signal);
      if (controller.signal.aborted) return;
      if (!sources.ok) {
        if (!reportRefusal(sources, access.current.expire, access.current.refuse)) setProblem('preview');
        return;
      }
      if (!sources.data?.items?.every((source) => source.practiceId === practiceId && source.recordId === recordId)) {
        access.current.refuse(404);
        return;
      }
      const latest = await accountApi.readRecord(practiceId, recordId, controller.signal);
      if (controller.signal.aborted) return;
      if (!latest.ok) {
        if (!reportRefusal(latest, access.current.expire, access.current.refuse)) setProblem('preview');
        return;
      }
      if (latest.data?.id !== recordId || latest.data.practiceId !== practiceId) { access.current.refuse(404); return; }
      if (latest.data.recordRevision !== first.data.recordRevision) { setProblem('stale'); return; }
      setPreview({ recordRevision: first.data.recordRevision, ...sources.data });
    }
    void readPreview();
    return () => controller.abort();
  }, [practiceId, recordId, refresh]);
  useEffect(() => () => request.current?.abort(), []);

  function reload() {
    setPreview(undefined);
    setProblem(undefined);
    setRefresh((value) => value + 1);
  }

  async function submit() {
    if (!preview || request.current) return;
    const saved = attempt.snapshot();
    if (saved && receiptRetryExpired(saved.sentAt)) {
      attempt.reset();
      setProblem('expired');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setProblem(undefined);
    const body: Generation = { recordId, purpose: BRIEF_PURPOSE, recordRevision: preview.recordRevision };
    const result = await accountApi.generateBrief(practiceId, body, attempt.keyFor(body), controller.signal);
    if (controller.signal.aborted) return;
    request.current = undefined;
    setBusy(false);
    if (reportRefusal(result, expire, refuse)) return;
    if (result.ok) {
      if (!taskBelongsTo(result.data, practiceId, recordId)) { refuse(404); return; }
      attempt.reset();
      received(result.data);
    } else if (result.status === 429) setProblem('quota');
    else if (result.code === 'STALE_RECORD_REVISION' || result.code === 'IDEMPOTENCY_CONFLICT') {
      attempt.reset();
      setProblem('stale');
    } else setProblem('request');
  }

  async function loadMore() {
    if (!preview?.nextCursor || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    const result = await accountApi.readRecordSources(practiceId, recordId, preview.nextCursor, controller.signal);
    const latest = result.ok ? await accountApi.readRecord(practiceId, recordId, controller.signal) : result;
    if (controller.signal.aborted) return;
    request.current = undefined;
    setBusy(false);
    if (reportRefusal(latest, expire, refuse)) return;
    if (!result.ok || !latest.ok) { setProblem('preview'); return; }
    if (latest.data?.id !== recordId || latest.data.practiceId !== practiceId
      || !result.data?.items?.every((source) => source.practiceId === practiceId && source.recordId === recordId)) {
      reportRefusal(invalidScope(), expire, refuse);
      return;
    }
    if (latest.data.recordRevision !== preview.recordRevision) { setProblem('stale'); return; }
    setPreview({ ...preview, items: [...preview.items, ...result.data.items], nextCursor: result.data.nextCursor });
  }

  const gaps = history?.sections.some((section) => ['NOT_RECORDED', 'UNKNOWN', 'NOT_ASKED'].includes(section.state));
  const conflicting = history?.sections.some((section) => section.state === 'CONFLICTING');
  const currentIssue = problem && issue[problem];
  const canSend = preview && (!problem || problem === 'request');

  return <ModalOverlay className="etaye-root schedule-overlay brief-overlay" isOpen isKeyboardDismissDisabled={busy}
    onOpenChange={(open) => { if (!open && !busy) close(); }}>
    <Modal className="schedule-modal">
      <Dialog className="schedule-dialog brief-dialog">
        <header><Heading slot="title" ref={heading} tabIndex={-1}>Générer un brouillon sourcé</Heading></header>
        <div className="schedule-dialog-body" role="region" aria-label="Sources et état de la demande">
        <p>Objet · Brief de préparation</p>
        {existing && <Notice kind="neutre" title={`Brief v${existing.versionNumber} déjà disponible`}>
          Le calcul crée une nouvelle version. Vous pourrez toujours relire les versions précédentes.
        </Notice>}
        {!preview && !problem && <Skeleton label="Chargement des sources datées…" />}
        {preview && <section aria-labelledby="brief-preview-heading">
          <h3 id="brief-preview-heading" tabIndex={-1}>Sources datées retenues par le serveur · lecture seule</h3>
          {preview.items.length ? <ul className="brief-preview">
            {preview.items.map((source) => <li key={source.id}>
              <strong>{source.label ?? (source.kind ? sourceHeading(source.kind) : 'Source du dossier')}</strong>
              <span>{eventLabel(source.eventDate, zone) ?? 'Date de survenue inconnue'}{source.reference && ` · ${source.reference}`}</span>
              <span>Enregistré le <DateTime value={source.recordedAt} zone={zone} /></span>
            </li>)}
          </ul> : <p>Aucune source datée disponible. Le brief rendra ce manque visible.</p>}
          {preview.nextCursor && !problem && <Button className="etaye-bouton etaye-bouton--discret" isDisabled={busy}
            onPress={() => void loadMore()}>Afficher plus de sources</Button>}
        </section>}
        {(gaps || conflicting) && <Notice kind="attention" title="Points à préciser">
          {gaps && 'Certaines informations sont manquantes. '}{conflicting && 'Le dossier contient des déclarations discordantes.'}
        </Notice>}
        {currentIssue && <Notice kind="attention" alert title={currentIssue.title}>{currentIssue.detail}</Notice>}
        {busy && <p role="status">Demande en cours…</p>}
        </div>
        <footer className="etaye-ligne">
          <Button className="etaye-bouton etaye-bouton--secondaire" isDisabled={busy} onPress={close}>Fermer</Button>
          {(problem === 'stale' || problem === 'expired' || problem === 'preview') && <Button className="etaye-bouton etaye-bouton--principal" onPress={reload}>
            Actualiser les sources
          </Button>}
          {canSend && <Button className="etaye-bouton etaye-bouton--principal" isDisabled={busy} onPress={() => void submit()}>
            {problem === 'request' ? 'Renvoyer la même demande' : 'Générer un nouveau brouillon'}
          </Button>}
        </footer>
      </Dialog>
    </Modal>
  </ModalOverlay>;
}
