package dev.aymen.etaye.records.service;

import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.transaction.PracticeTransaction;
import dev.aymen.etaye.records.domain.AssertionCategory;
import dev.aymen.etaye.records.domain.AssertionView;
import dev.aymen.etaye.records.domain.EvidenceRepository;
import dev.aymen.etaye.records.domain.LabResultRepository;
import dev.aymen.etaye.records.domain.LabResultView;
import dev.aymen.etaye.records.domain.MeasurementRepository;
import dev.aymen.etaye.records.domain.MeasurementView;
import dev.aymen.etaye.records.domain.SectionState;
import dev.aymen.etaye.records.domain.SectionStateRule;
import dev.aymen.etaye.records.domain.SourceView;
import dev.aymen.etaye.records.dto.BriefEvidence;
import dev.aymen.etaye.records.dto.BriefEvidence.Fact;
import dev.aymen.etaye.records.dto.BriefEvidence.Kind;
import dev.aymen.etaye.records.dto.BriefEvidence.Section;
import dev.aymen.etaye.records.dto.BriefEvidence.Source;
import dev.aymen.etaye.records.dto.EventDateResponse;
import dev.aymen.etaye.records.dto.LabResultResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Service
public class BriefEvidenceService {

    private static final int EVIDENCE_LIMIT = 300;
    private static final Comparator<AssertionView> ASSERTION_PRIORITY =
            Comparator.<AssertionView, Boolean>comparing(assertion -> assertion.supersedesId() == null)
                    .thenComparing(AssertionView::recordedAt, Comparator.reverseOrder())
                    .thenComparing(AssertionView::id);

    private final JdbcTemplate jdbc;
    private final PracticeTransaction transactions;
    private final EvidenceRepository evidence;
    private final MeasurementRepository measurements;
    private final LabResultRepository labs;
    private final ObjectMapper json;

    public BriefEvidenceService(JdbcTemplate jdbc, PracticeTransaction transactions, EvidenceRepository evidence,
                                MeasurementRepository measurements, LabResultRepository labs, ObjectMapper json) {
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.evidence = evidence;
        this.measurements = measurements;
        this.labs = labs;
        this.json = json;
    }

    /** Caller holds the current clinical grant for this practice. */
    public int currentRevision(UUID practice, UUID record, boolean lock) {
        requireScope(practice);
        Integer revision = lock
                ? jdbc.queryForObject("SELECT public.lock_brief_record_revision(?)", Integer.class, record)
                : jdbc.query("SELECT record_revision FROM patient_record WHERE practice_id = ? AND id = ?",
                        (rs, row) -> rs.getInt(1), practice, record).stream().findFirst().orElse(null);
        if (revision == null) throw new ResourceNotFoundException("Resource not found");
        return revision;
    }

    /** The caller locks the watermark before capture, so no evidence insert can commit during these reads. */
    public BriefEvidence capture(UUID practice, UUID record, String timezone) {
        requireScope(practice);
        Instant asOf = Objects.requireNonNull(jdbc.queryForObject("SELECT clock_timestamp()", OffsetDateTime.class))
                .toInstant();
        var assertions = evidence.allAssertions(practice, record, asOf);
        var measureRows = measurements.page(practice, record, asOf, List.of(), null, null, null, EVIDENCE_LIMIT + 1);
        var labRows = labs.page(new LabResultRepository.Snapshot(practice, record, asOf, timezone),
                new LabResultRepository.Filters(null, null, null), null, EVIDENCE_LIMIT + 1);
        var sourceRows = evidence.pageSources(practice, record, asOf, List.of(), null, null, null, EVIDENCE_LIMIT + 1);
        var sources = new LinkedHashMap<UUID, Source>();
        var facts = new ArrayList<Fact>();
        sourceRows.stream().limit(EVIDENCE_LIMIT).forEach(item -> {
            sources.put(item.id(), source(item));
            sourceFacts(practice, record, item, facts);
        });
        var sections = new ArrayList<Section>();
        for (var category : AssertionCategory.DISPLAY_ORDER) {
            var rows = assertions.stream().filter(assertion -> assertion.category() == category).toList();
            var state = SectionStateRule.derive(rows.stream()
                    .map(a -> new SectionStateRule.Statement(a.kind(), a.recordedAt(), a.id())).toList());
            sections.add(new Section(category.name(), state.name()));
            // Reserve both sides of a conflict before limiting the ordinary assertion list.
            var selected = new LinkedHashMap<UUID, AssertionView>();
            if (state == SectionState.CONFLICTING) {
                for (String kind : List.of("PRESENT", "EXPLICITLY_ABSENT")) {
                    rows.stream().filter(a -> a.kind().name().equals(kind)).findFirst()
                            .ifPresent(a -> selected.put(a.id(), a));
                }
            }
            rows.stream().sorted(ASSERTION_PRIORITY).limit(EVIDENCE_LIMIT)
                    .forEach(a -> selected.put(a.id(), a));
            selected.values().stream().map(BriefEvidenceService::assertion).forEach(facts::add);
        }
        measureRows.stream().limit(EVIDENCE_LIMIT).map(BriefEvidenceService::measurement).forEach(facts::add);
        labRows.stream().limit(EVIDENCE_LIMIT).map(BriefEvidenceService::lab).forEach(facts::add);
        for (Fact fact : facts) {
            if (fact.sourceId() != null) {
                sources.computeIfAbsent(fact.sourceId(), id -> evidence.findSource(practice, id, asOf)
                        .filter(item -> item.recordId().equals(record))
                        .map(BriefEvidenceService::source)
                        .orElseThrow(() -> new IllegalStateException("Missing scoped source revision")));
            }
        }
        long selectedAssertions = facts.stream().filter(fact -> fact.kind() == Kind.ASSERTION).count();
        return new BriefEvidence(List.copyOf(sources.values()), List.copyOf(facts), List.copyOf(sections),
                assertions.size() > selectedAssertions || measureRows.size() > EVIDENCE_LIMIT
                        || labRows.size() > EVIDENCE_LIMIT || sourceRows.size() > EVIDENCE_LIMIT);
    }

    private void sourceFacts(UUID practice, UUID record, SourceView item, List<Fact> facts) {
        switch (item.kind()) {
            case PATIENT_PREPARATION -> {
                var answers = jdbc.query("""
                        SELECT p.answers::text FROM source_revision s JOIN preparation_submission p
                            ON p.practice_id = s.practice_id AND p.record_id = s.record_id
                            AND p.id = s.preparation_submission_id
                        WHERE s.practice_id = ? AND s.record_id = ? AND s.id = ?
                        """, (rs, row) -> json.readTree(rs.getString(1)), practice, record, item.id());
                if (answers.isEmpty()) {
                    addSourceFact(item, item.excerpt(), facts);
                } else {
                    addPreparationFacts(item, answers.getFirst(), facts);
                }
            }
            case CONSULTATION_NOTE -> addSourceFact(item, item.excerpt(), facts);
            case UPLOADED_DOCUMENT -> addSourceFact(item, item.excerpt(), facts);
            case PRACTITIONER_MEASUREMENT -> {
                // Values from this source come from its structured rows.
            }
            case MANUAL_LAB_PANEL -> {
                // Values from this source come from its structured rows.
            }
        }
    }

    private static void addPreparationFacts(SourceView item, JsonNode answers, List<Fact> facts) {
        int before = facts.size();
        addAnswer(item, answers, "concerns", "Préoccupations déclarées", facts);
        addAnswer(item, answers, "questions", "Questions déclarées", facts);
        addAnswer(item, answers, "allergy", "Réponse sur les allergies", facts);
        addAnswer(item, answers, "allergyDetails", "Précisions déclarées sur les allergies", facts);
        addAnswer(item, answers, "treatmentChange", "Réponse sur les changements de traitement", facts);
        addAnswer(item, answers, "reportedTreatments", "Traitements déclarés", facts);
        if (before == facts.size()) {
            addSourceFact(item, "Compte rendu transmis sans réponse renseignée.", facts);
        }
    }

    private static void addAnswer(SourceView item, JsonNode answers, String key, String label, List<Fact> facts) {
        JsonNode answer = answers.get(key);
        if (answer != null && answer.isString() && !answer.asString().isBlank()) {
            String value = switch (key) {
                case "allergy", "treatmentChange" -> switch (answer.asString()) {
                    case "YES" -> "Oui";
                    case "NO" -> "Non";
                    case "UNKNOWN" -> "Ne sait pas";
                    case "DECLINED" -> "N’a pas souhaité répondre";
                    default -> answer.asString();
                };
                default -> answer.asString();
            };
            addSourceFact(item, label + " — " + value, facts);
        }
    }

    private static void addSourceFact(SourceView item, String text, List<Fact> facts) {
        if (text == null || text.isBlank()) return;
        facts.add(new Fact(item.id(), Kind.SOURCE, item.kind().name(), null, null, null, text,
                EventDateResponse.of(item.eventDate()), item.recordedAt(), item.id(), item.supersedesId() != null));
    }

    private static Fact assertion(AssertionView a) {
        String state = switch (a.kind()) {
            case PRESENT -> "Présence consignée";
            case EXPLICITLY_ABSENT -> "Absence déclarée";
            case UNKNOWN -> "Information inconnue";
            case NOT_ASKED -> "Question non posée";
        };
        String text = a.text() == null ? state : state + " — " + a.text();
        return new Fact(a.id(), Kind.ASSERTION, a.category().name(), a.kind().name(), null, null, text,
                EventDateResponse.of(a.eventDate()), a.recordedAt(), a.sourceRevisionId(), a.supersedesId() != null);
    }

    private static Fact measurement(MeasurementView measurement) {
        return new Fact(measurement.id(), Kind.MEASUREMENT, null, null, measurement.concept(), measurement.unit(),
                measurement.concept() + " — " + measurement.value().toPlainString() + " " + measurement.unit(),
                new EventDateResponse("INSTANT", measurement.observedAt(), null, null), measurement.recordedAt(),
                measurement.sourceRevisionId(), measurement.supersedesId() != null);
    }

    private static Fact lab(LabResultView result) {
        var view = LabResultResponse.of(result);
        String value = view.numericValue() == null ? view.qualitativeValue() : view.numericValue();
        String comparison = switch (view.comparator()) {
            case "LT" -> "< ";
            case "LE" -> "≤ ";
            case "GT" -> "> ";
            case "GE" -> "≥ ";
            case null, default -> "";
        };
        String unit = view.unit() == null ? "" : " " + view.unit();
        String transcription = result.unconfirmedTranscription() ? " · Transcription à confirmer" : "";
        return new Fact(result.id(), Kind.LAB_RESULT, null, null, result.analyte(), result.unit(),
                result.analyte() + " — " + comparison + value + unit + transcription, view.eventDate(),
                result.recordedAt(), result.sourceRevisionId(), result.supersedesId() != null);
    }

    private static Source source(SourceView source) {
        return new Source(source.id(), source.reference(), source.label(), source.locator(),
                EventDateResponse.of(source.eventDate()), source.recordedAt(), source.supersedesId());
    }

    private void requireScope(UUID practice) {
        if (!practice.equals(transactions.getActivePracticeId())) {
            throw new IllegalStateException("Brief evidence requires the matching practice transaction");
        }
    }
}
