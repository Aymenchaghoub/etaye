import { useEffect, useRef } from 'react';
import type { BriefStatement, Citation, DocumentVersion } from '../api/generated/types.gen';
import { Notice } from '../patients/patient-ui';
import { eventLabel } from '../record/evidence';
import { useScopedSource } from '../record/SourceDisclosure';
import { sourceIndex } from './brief-model';
import { DateTime, Panel } from './BriefUi';

type Scope = Parameters<typeof useScopedSource>[1];
type Sources = ReturnType<typeof sourceIndex>;
type OpenSources = Map<string, (origin?: HTMLElement) => void>;
const markerId = (id: string) => `brief-source-${id}`;

export function BriefContent({ version, zone, expire, refuse, canAcknowledge, ackBusy, ackMessage, acknowledge, verifyVersion }: {
  version: DocumentVersion; zone: string; expire: () => void; refuse: (status: 403 | 404) => void; canAcknowledge: boolean;
  ackBusy: boolean; ackMessage: string; acknowledge: () => void; verifyVersion: () => void;
}) {
  const openSources = useRef<OpenSources>(new Map());
  const feedback = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (ackMessage) feedback.current?.focus(); }, [ackMessage]);
  const history = version.acknowledgements ?? [];
  const read = history.at(-1);
  const stale = version.freshness === 'STALE';
  const statements = version.statements ?? [];
  const sources = sourceIndex(version.citations);
  const selected = (section: BriefStatement['section']) => statements.filter((item) => item.section === section);
  const scope = { practiceId: version.practiceId, recordId: version.recordId, zone, expire, refused: refuse };
  const observations = selected('OBSERVATIONS');
  const gaps = selected('GAPS');
  const contradictions = selected('CONTRADICTIONS');
  // A brief cut by its limits cannot claim that nothing changed.
  const limited = statements.some((item) => item.basis === 'BRIEF_LIMIT_REACHED');

  return <>
    <div className="brief-axes">
      <span className="etaye-statut etaye-statut--neutre">Brouillon calculé · version {version.versionNumber}</span>
      <span>{stale ? 'Sources modifiées depuis le calcul' : 'Dossier inchangé depuis le calcul'}</span>
      {read ? <span>Lu par {read.actorLabel} le <DateTime value={read.acknowledgedAt} zone={zone} /> · version {read.versionNumber}
        {read.freshness === 'STALE' && ' · dossier déjà modifié lors de la lecture'}</span> : <span>Lecture non enregistrée</span>}
      <span>Réservé aux professionnels · jamais publié</span>
    </div>
    {stale && <Notice kind="attention" title="Dossier modifié depuis le calcul">
      Ce brief conserve les sources de sa version. Vous pouvez enregistrer sa lecture ou demander un nouveau calcul.
    </Notice>}
    <div className="etaye-ligne">
      {!ackMessage && canAcknowledge && version.canAcknowledge && <button type="button" disabled={ackBusy}
        className="etaye-bouton etaye-bouton--principal" onClick={acknowledge}>Marquer comme lu</button>}
      {ackMessage && <span ref={feedback} tabIndex={-1} role="status">{ackMessage}</span>}
      {ackMessage.startsWith('Vérifiez') && <button type="button" className="etaye-bouton etaye-bouton--secondaire"
        onClick={verifyVersion}>Actualiser la version</button>}
    </div>
    <p className="brief-note">{read
      ? 'Cette marque atteste une lecture ; ce n’est ni une validation clinique ni une publication.'
      : 'Marquer comme lu enregistre votre lecture de cette version exacte, avec votre nom et l’heure. Ce n’est ni une validation clinique ni une publication.'}</p>
    <Panel title="Résumé préparatoire">
      <div className="brief-annotation">
        <div className="brief-annotation__text">
          {observations.length ? <StatementList statements={observations} sources={sources} openSources={openSources.current} />
            : <p>Aucune observation supplémentaire à afficher dans ce brief.</p>}
        </div>
        <aside aria-label="Annotation et sources" className="brief-annotation__aside">
          <strong><span aria-hidden="true" className="etaye-icone etaye-icone--brouillon" /> Brouillon calculé</strong>
          <div>Calculé le <DateTime value={version.createdAt} zone={zone} /></div>
          {sources.size > 0 && <ol className="brief-sources">
            {[...sources.values()].map(({ number, citation }) =>
              <SourceReference key={citation.sourceRevisionId} citation={citation} number={number} scope={scope} openSources={openSources.current} />)}
          </ol>}
        </aside>
      </div>
    </Panel>
    {version.previousVisitAt && <Panel title="Changements depuis le rendez-vous terminé">
      <p>Rendez-vous terminé le <DateTime value={version.previousVisitAt} zone={zone} /></p>
      {selected('CHANGES').length ? <StatementList statements={selected('CHANGES')} sources={sources} openSources={openSources.current} />
        : <p>{limited ? 'Aucun changement n’est affiché : la limite du brief a pu en écarter. Consultez les sources dans le dossier.'
          : 'Aucun changement consigné après cette date dans les sources du brief.'}</p>}
    </Panel>}
    <div className="brief-grid">
      <Panel title="Informations manquantes">
        {gaps.length ? <StatementList statements={gaps} sources={sources} openSources={openSources.current} /> : <p>Aucun manque signalé dans ce brief.</p>}
      </Panel>
      <Panel title="Sources discordantes">
        {contradictions.length ? <StatementList statements={contradictions} sources={sources} openSources={openSources.current} />
          : <p>Aucune discordance signalée dans ce brief.</p>}
      </Panel>
    </div>
    {history.length > 0 && <Panel title="Historique de lecture">
      <ul className="brief-versions">
        {history.map((item, index) => <li key={`${item.actorId}/${item.acknowledgedAt}/${index}`}>
          {item.actorLabel} · <DateTime value={item.acknowledgedAt} zone={zone} /> · version {item.versionNumber}
          {' · '}{item.freshness === 'CURRENT' ? 'Dossier inchangé lors de la lecture' : 'Dossier modifié lors de la lecture'}
        </li>)}
      </ul>
    </Panel>}
  </>;
}

function StatementList({ statements, sources, openSources }: {
  statements: BriefStatement[]; sources: Sources; openSources: OpenSources;
}) {
  return <ul className="brief-statements">{statements.map((item) => <li key={item.id}>
    <span>{item.text}</span>{' '}
    {item.kind === 'MISSING_INFORMATION' && !item.citations.length && <span className="etaye-etat etaye-etat--manquant">Manquant</span>}
    {item.citations.map((citation) => {
      const entry = sources.get(citation.sourceRevisionId);
      return entry && <a key={citation.sourceRevisionId} className="etaye-repere"
        href={`#${markerId(citation.sourceRevisionId)}`}
        aria-label={`Source ${entry.number} : ${citation.sourceReference ?? citation.locator}`}
        onClick={(event) => {
          const activate = openSources.get(citation.sourceRevisionId);
          if (!activate) return;
          event.preventDefault();
          activate(event.currentTarget);
        }}>{entry.number}</a>;
    })}
  </li>)}</ul>;
}

function SourceReference({ citation, number, scope, openSources }: {
  citation: Citation; number: number; scope: Scope; openSources: OpenSources;
}) {
  const reference = citation.sourceReference ?? citation.locator;
  const source = useScopedSource({ id: citation.sourceRevisionId, reference, number }, scope, 'alone', {
    markerId: markerId(citation.sourceRevisionId), failureText: 'L’extrait est indisponible. Le brouillon reste affiché.',
  });
  const { activate } = source;
  useEffect(() => {
    openSources.set(citation.sourceRevisionId, activate);
    return () => { openSources.delete(citation.sourceRevisionId); };
  }, [activate, citation.sourceRevisionId, openSources]);
  const date = citation.sourceEventDate && eventLabel(citation.sourceEventDate, scope.zone);
  return <li>
    <div className="brief-source__label">
      {source.marker}
      <span>{citation.sourceLabel ?? reference}{' · '}{date ?? 'Date de survenue inconnue'}</span>
    </div>
    {citation.sourceRecordedAt && <div>Enregistré le <DateTime value={citation.sourceRecordedAt} zone={scope.zone} /></div>}
    {source.panel}
  </li>;
}
