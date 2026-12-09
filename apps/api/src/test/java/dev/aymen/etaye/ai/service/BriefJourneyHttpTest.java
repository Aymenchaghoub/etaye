package dev.aymen.etaye.ai.service;

import dev.aymen.etaye.AbstractPostgresTest;
import dev.aymen.etaye.TestSessionHelper;
import dev.aymen.etaye.isolation.IsolationMatrix;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"etaye.brief.dispatch-enabled=false", "etaye.brief.daily-quota=3"})
@ExtendWith(IsolationMatrix.Extension.class)
class BriefJourneyHttpTest extends AbstractPostgresTest {

    private static final String CLINICIAN_BRIEF = "CLINICIAN_BRIEF";
    private static final String EXPECTED = "\"1\"";

    @LocalServerPort private int port;
    @Autowired private TestSessionHelper sessions;
    @Autowired private BriefDispatcher dispatcher;
    @Autowired private BriefComposer composer;
    @Autowired private ObjectMapper json;

    private Fixture cabinet;

    private record Browser(String cookie, String csrf) {}

    private record Fixture(UUID practice, UUID record, UUID actor, UUID practitioner, Browser writer) {
        String tasks() {
            return "/api/v1/practices/" + practice + "/tasks";
        }

        String version(String version) {
            return "/api/v1/practices/" + practice + "/document-versions/" + version;
        }

        String versions() {
            return "/api/v1/practices/" + practice + "/records/" + record + "/document-versions";
        }
    }

    @BeforeEach
    void fixture() throws SQLException {
        cabinet = cabinet();
    }

    @Test
    void composesDatedFactsReadsStaleAndPreservesEarlierVersion() throws Exception {
        UUID source = source(cabinet, "Note d’exemple fictive");
        appointment(cabinet);
        String generationKey = key();
        var accepted = generate(cabinet, 2, generationKey);
        assertThat(accepted.getStatusCode().value()).isEqualTo(202);
        String task = field(accepted, "id");
        assertThat(field(accepted, "status")).isEqualTo("QUEUED");
        assertThat(accepted.getHeaders().getETag()).isEqualTo(EXPECTED);
        assertThat(field(generate(cabinet, 2, key()), "id")).isEqualTo(task);
        assertThat(body(generate(cabinet, 2, generationKey)).get("reused").asBoolean()).isTrue();
        problem(generate(cabinet, 1, generationKey), 409, "IDEMPOTENCY_CONFLICT");
        assertThat(body(get(cabinet.writer(), cabinet.tasks() + "?recordId=" + cabinet.record())).get("items"))
                .hasSize(1);

        var running = dispatcher.claim(cabinet.practice()).orElseThrow();
        assertThat(field(get(cabinet.writer(), cabinet.tasks() + "/" + task), "status")).isEqualTo("RUNNING");
        problem(post(cabinet.writer(), cabinet.tasks() + "/" + task + "/cancel", key(), "\"2\"",
                Map.of("reason", "Annulation")), 422, "TASK_NOT_CANCELLABLE");
        dispatcher.process(running);
        String version = completed(cabinet, task);
        var original = get(cabinet.writer(), cabinet.version(version));
        assertThat(original.getHeaders().getETag()).isEqualTo(EXPECTED);
        assertThat(field(original, "businessStatus")).isEqualTo("DRAFT");
        assertThat(field(original, "freshness")).isEqualTo("CURRENT");
        assertThat(field(original, "humanContent")).contains("Note d’exemple fictive", "Allergies");
        assertThat(body(original).get("previousVisitAt")).isNotNull();
        assertThat(body(original).get("statements").valueStream().map(n -> n.get("section").asString()))
                .contains("CHANGES");
        assertThat(body(original).get("citations").get(0).get("sourceRevisionId").asString()).isEqualTo(source.toString());
        assertThat(body(original).get("citations").get(0).get("sourceEventDate").get("precision").asString())
                .isEqualTo("INSTANT");

        var validator = practitioner(cabinet.practice(), "CLINICAL_READ", "CLINICAL_VALIDATE");
        for (String action : List.of("submit-review", "request-changes")) {
            problem(post(cabinet.writer(), cabinet.version(version) + "/" + action, key(), EXPECTED, null),
                    422, "BRIEF_NOT_REVIEWABLE");
        }
        problem(post(cabinet.writer(), cabinet.version(version) + "/validate", key(), EXPECTED, null),
                403, "FORBIDDEN");
        problem(post(validator, cabinet.version(version) + "/validate", key(), EXPECTED, null),
                422, "BRIEF_NOT_REVIEWABLE");
        problem(post(cabinet.writer(), cabinet.version(version) + "/acknowledge", key(), null, null),
                428, "PRECONDITION_REQUIRED");
        problem(post(cabinet.writer(), cabinet.version(version) + "/acknowledge", key(), "\"2\"", null),
                412, "STALE_VERSION");

        source(cabinet, "Source enregistrée ensuite");
        assertThat(field(get(cabinet.writer(), cabinet.version(version)), "freshness")).isEqualTo("STALE");
        String ackKey = key();
        var acknowledged = post(cabinet.writer(), cabinet.version(version) + "/acknowledge", ackKey, EXPECTED, null);
        assertThat(acknowledged.getStatusCode().value()).isEqualTo(200);
        assertThat(field(acknowledged, "acknowledgedBy")).isEqualTo(cabinet.actor().toString());
        var mark = body(acknowledged).get("acknowledgements").get(0);
        assertThat(mark.get("freshness").asString()).isEqualTo("STALE");
        assertThat(mark.get("versionNumber").asLong()).isEqualTo(1);
        assertThat(mark.get("recordRevision").asLong()).isEqualTo(3);
        assertThat(body(post(cabinet.writer(), cabinet.version(version) + "/acknowledge", ackKey, EXPECTED, null)))
                .isEqualTo(body(acknowledged));
        assertThat(body(post(cabinet.writer(), cabinet.version(version) + "/acknowledge", key(), EXPECTED, null)))
                .isEqualTo(body(acknowledged));

        var next = generate(cabinet, 3, key());
        dispatcher.process(dispatcher.claim(cabinet.practice()).orElseThrow());
        var latest = get(cabinet.writer(), cabinet.version(completed(cabinet, field(next, "id"))));
        assertThat(latest.getHeaders().getETag()).isEqualTo("\"2\"");
        assertThat(body(latest).get("acknowledgements")).isEmpty();
        assertThat(body(get(cabinet.writer(), cabinet.version(version))).get("acknowledgements")).containsExactly(mark);
        assertThat(field(get(cabinet.writer(), cabinet.version(version)), "humanContent"))
                .isEqualTo(field(original, "humanContent"));
        var firstPage = get(cabinet.writer(), cabinet.versions() + "?limit=1&purpose=" + CLINICIAN_BRIEF);
        assertThat(body(firstPage).get("items").get(0).get("id").asString()).isEqualTo(field(latest, "id"));
        String cursor = field(firstPage, "nextCursor");
        var secondPage = get(cabinet.writer(), cabinet.versions() + "?limit=1&purpose=" + CLINICIAN_BRIEF + "&cursor=" + cursor);
        assertThat(body(secondPage).get("items").get(0).get("id").asString()).isEqualTo(version);
        problem(get(cabinet.writer(), cabinet.versions() + "?cursor=" + cursor), 400, "INVALID_PARAMETER");
        assertThat(count("audit_event", "event_type='BRIEF_ACKNOWLEDGED'")).isEqualTo(1);
        assertThat(count("audit_event", "event_type='BRIEF_GENERATION_REQUESTED'")).isEqualTo(2);
        assertThat(count("outbox_event", "true")).isZero();
    }

    @Test
    void rejectsInputsAndHidesForeignObjectsWithPositiveControls() throws Exception {
        Fixture foreign = cabinet();
        var requested = generate(cabinet, 1, key());
        String task = field(requested, "id");
        dispatcher.process(dispatcher.claim(cabinet.practice()).orElseThrow());
        String version = completed(cabinet, task);
        observe("BRIEF-OWN", get(cabinet.writer(), cabinet.version(version)));
        observe("TASK-OWN", get(cabinet.writer(), cabinet.tasks() + "/" + task));
        observe("BRIEF-FOREIGN", get(foreign.writer(), foreign.version(version)));
        observe("TASK-FOREIGN", get(foreign.writer(), foreign.tasks() + "/" + task));
        observe("BRIEF-MISSING", get(foreign.writer(), foreign.version(key())));
        observe("TASK-MISSING", get(foreign.writer(), foreign.tasks() + "/" + key()));
        problem(get(foreign.writer(), cabinet.version(version)), 404, "NOT_FOUND");
        problem(post(foreign.writer(), cabinet.version(version) + "/acknowledge", key(), EXPECTED, null), 404, "NOT_FOUND");
        problem(post(foreign.writer(), foreign.tasks(), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1)), 404, "NOT_FOUND");
        var subset = Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1,
                "sourceRevisionIds", List.of());
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null, subset), 400, "BRIEF_SOURCE_SELECTION_FORBIDDEN");
        problem(generate(cabinet, 0, key()), 409, "STALE_RECORD_REVISION");
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null, Map.of()), 400, "INVALID_PARAMETER");
        problem(post(cabinet.writer(), cabinet.tasks(), "short", null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1)),
                400, "INVALID_IDEMPOTENCY_KEY");

        var admin = browser(createAccountAsOwner("admin-" + key() + "@example.test", "Admin fictif"),
                cabinet.practice(), "PRACTICE_SETTINGS", "SCHEDULE_MANAGE");
        problem(get(admin, cabinet.tasks()), 403, "FORBIDDEN");
        problem(get(admin, cabinet.versions()), 403, "FORBIDDEN");
        problem(post(admin, cabinet.version(version) + "/acknowledge", key(), EXPECTED, null), 403, "FORBIDDEN");

        UUID linkedPatient = account("Patient lié fictif");
        sql(cabinet.practice(), "INSERT INTO portal_link (id, account_id, practice_id, record_id, verified_by, state) "
                + "VALUES ('%s','%s','%s','%s','%s','ACTIVE')"
                .formatted(UUID.randomUUID(), linkedPatient, cabinet.practice(), cabinet.record(), cabinet.actor()));
        var portal = browser(linkedPatient);
        problem(get(portal, cabinet.tasks()), 404, "NOT_FOUND");
        problem(get(portal, cabinet.versions()), 404, "NOT_FOUND");
        problem(get(portal, cabinet.version(version)), 404, "NOT_FOUND");
        problem(post(portal, cabinet.tasks(), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1)), 404, "NOT_FOUND");

        var reader = practitioner(cabinet.practice(), "CLINICAL_READ");
        var view = get(reader, cabinet.versions());
        assertThat(body(view).get("canGenerate").asBoolean()).isFalse();
        assertThat(body(get(reader, cabinet.version(version))).get("canAcknowledge").asBoolean()).isFalse();
        problem(post(reader, cabinet.version(version) + "/acknowledge", key(), EXPECTED, null), 403, "FORBIDDEN");
        problem(post(cabinet.writer(), cabinet.version(version).replace("/" + version, ""), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "humanContent", "Fictif", "citations", List.of())),
                422, "BRIEF_GENERATION_REQUIRED");
        problem(post(cabinet.writer(), cabinet.version(version).replace("/" + version, ""), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", "CONSULTATION_REPORT", "humanContent", "Fictif", "citations", List.of())),
                422, "DOCUMENT_PURPOSE_UNAVAILABLE");
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", "CONSULTATION_REPORT", "recordRevision", 1)),
                422, "DOCUMENT_PURPOSE_UNAVAILABLE");
        UUID otherVersion = nonBriefVersion();
        problem(post(cabinet.writer(), cabinet.version(otherVersion.toString()) + "/acknowledge", key(), EXPECTED, null),
                422, "NOT_A_BRIEF");
        problem(post(cabinet.writer(), cabinet.version(otherVersion.toString()) + "/submit-review", key(), EXPECTED, null),
                422, "DOCUMENT_PURPOSE_UNAVAILABLE");
        assertThat(body(get(cabinet.writer(), cabinet.version(version))).get("statements").valueStream()
                .map(n -> n.get("section").asString())).doesNotContain("CHANGES");
        updateMembershipStateAsOwner(cabinet.actor(), cabinet.practice(), "SUSPENDED");
        observe("TASK-REVOKED", get(cabinet.writer(), cabinet.tasks() + "/" + task));
    }

    @Test
    void queueCancellationQuotaExpiryAndRevocationFenceResults() throws Exception {
        String cancelledTask = field(generate(cabinet, 1, key()), "id");
        String cancellationKey = key();
        var cancelUrl = cabinet.tasks() + "/" + cancelledTask + "/cancel";
        var reason = Map.of("reason", "Annulation");
        assertThat(field(post(cabinet.writer(), cancelUrl, cancellationKey, EXPECTED, reason), "status")).isEqualTo("CANCELLED");
        assertThat(field(post(cabinet.writer(), cancelUrl, cancellationKey, EXPECTED, reason), "status")).isEqualTo("CANCELLED");
        assertThat(dispatcher.claim(cabinet.practice())).isEmpty();

        String revokedTask = field(generate(cabinet, 1, key()), "id");
        var running = dispatcher.claim(cabinet.practice()).orElseThrow();
        var snapshot = dispatcher.read(running);
        var content = composer.compose(snapshot.evidence(), snapshot.previousVisit());
        updateMembershipStateAsOwner(cabinet.actor(), cabinet.practice(), "SUSPENDED");
        dispatcher.complete(running, content);
        updateMembershipStateAsOwner(cabinet.actor(), cabinet.practice(), "ACTIVE");
        assertThat(field(get(cabinet.writer(), cabinet.tasks() + "/" + revokedTask), "failureCode"))
                .isEqualTo("CALCULATION_ACCESS_REVOKED");

        String expiredTask = field(generate(cabinet, 1, key()), "id");
        var expired = dispatcher.claim(cabinet.practice()).orElseThrow();
        sql(cabinet.practice(), "UPDATE processing_task SET lease_expires_at = clock_timestamp() - interval '1 second' "
                + "WHERE id='" + expiredTask + "'");
        dispatcher.complete(expired, content);
        assertThat(dispatcher.claim(cabinet.practice())).isEmpty();
        assertThat(field(get(cabinet.writer(), cabinet.tasks() + "/" + expiredTask), "failureCode"))
                .isEqualTo("CALCULATION_LEASE_EXPIRED");
        assertThat(count("document_version", "true")).isZero();
        var limited = generate(cabinet, 1, key());
        problem(limited, 429, "TASK_QUOTA_EXCEEDED");
        assertThat(Integer.parseInt(limited.getHeaders().getFirst("Retry-After"))).isPositive();
    }

    @Test
    void receiptExpiryAndAtomicRejectionAtTheGenerationAndAcknowledgementBoundaries() throws Exception {
        String receipt = key();
        executeAsOwner("ALTER TABLE audit_event ADD CONSTRAINT test_brief_request "
                + "CHECK (event_type <> 'BRIEF_GENERATION_REQUESTED') NOT VALID");
        try {
            assertThat(generate(cabinet, 1, receipt).getStatusCode().value()).isEqualTo(500);
            assertThat(count("processing_task", "true")).isZero();
            assertThat(count("source_snapshot", "true")).isZero();
            assertThat(count("idempotency_receipt", "true")).isZero();
        } finally {
            executeAsOwner("ALTER TABLE audit_event DROP CONSTRAINT test_brief_request");
        }
        var task = generate(cabinet, 1, receipt);
        dispatcher.process(dispatcher.claim(cabinet.practice()).orElseThrow());
        String existing = completed(cabinet, field(task, "id"));
        sql(cabinet.practice(), "UPDATE idempotency_receipt SET expires_at=clock_timestamp() WHERE operation='requestGeneration'");
        var next = generate(cabinet, 1, receipt);
        assertThat(field(next, "id")).isNotEqualTo(field(task, "id"));
        String ack = cabinet.version(existing) + "/acknowledge";
        executeAsOwner("ALTER TABLE audit_event ADD CONSTRAINT test_brief_ack "
                + "CHECK (event_type <> 'BRIEF_ACKNOWLEDGED') NOT VALID");
        try {
            assertThat(post(cabinet.writer(), ack, receipt, EXPECTED, null).getStatusCode().value()).isEqualTo(500);
            assertThat(count("brief_acknowledgement", "true")).isZero();
            assertThat(count("idempotency_receipt", "operation='acknowledgeBrief'")).isZero();
        } finally {
            executeAsOwner("ALTER TABLE audit_event DROP CONSTRAINT test_brief_ack");
        }
        assertThat(post(cabinet.writer(), ack, receipt, EXPECTED, null).getStatusCode().value()).isEqualTo(200);
        sql(cabinet.practice(), "UPDATE idempotency_receipt SET expires_at=clock_timestamp() WHERE operation='acknowledgeBrief'");
        assertThat(post(cabinet.writer(), ack, receipt, EXPECTED, null).getStatusCode().value()).isEqualTo(200);
        assertThat(count("brief_acknowledgement", "true")).isEqualTo(1);
    }

    @Test
    void concurrentlyAdmitsOneTaskAndRetainsAnExpiredQueueOutcome() throws Exception {
        var barrier = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var a = workers.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return generate(cabinet, 1, key());
            });
            var b = workers.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                return generate(cabinet, 1, key());
            });
            var first = a.get(15, TimeUnit.SECONDS);
            var second = b.get(15, TimeUnit.SECONDS);
            assertThat(first.getStatusCode().value()).isEqualTo(202);
            assertThat(second.getStatusCode().value()).isEqualTo(202);
            assertThat(field(first, "id")).isEqualTo(field(second, "id"));
            assertThat(List.of(body(first).get("reused").asBoolean(), body(second).get("reused").asBoolean()))
                    .containsExactlyInAnyOrder(false, true);
            sql(cabinet.practice(), "UPDATE processing_task SET deadline_at = clock_timestamp() WHERE id='" + field(first, "id") + "'");
            assertThat(dispatcher.claim(cabinet.practice())).isEmpty();
            assertThat(field(get(cabinet.writer(), cabinet.tasks() + "/" + field(first, "id")), "failureCode"))
                    .isEqualTo("CALCULATION_DEADLINE");
        }
    }

    @Test
    void composesStructuredRecordEvidenceAndProjectedPatientReport() throws Exception {
        UUID note = source(cabinet, "Note fictive");
        UUID stamp = UUID.randomUUID();
        UUID patientAccount = account("Claire fictive");
        UUID portalLink = UUID.randomUUID();
        UUID visit = UUID.randomUUID();
        UUID report = UUID.randomUUID();
        sql(cabinet.practice(), """
                INSERT INTO clinical_assertion (practice_id, record_id, lineage_id, revision, category, assertion_kind,
                    text, event_precision, source_revision_id, recorded_at)
                SELECT '%1$s','%2$s',gen_random_uuid(),1,category,kind,text,'UNKNOWN',source,clock_timestamp()
                FROM (VALUES ('ALLERGY','PRESENT','Premier témoignage','%3$s'::uuid),
                    ('ALLERGY','EXPLICITLY_ABSENT',NULL,'%3$s'::uuid),('HISTORY','NOT_ASKED',NULL,NULL),
                    ('REPORTED_TREATMENT','UNKNOWN',NULL,NULL)) sample(category,kind,text,source);
                INSERT INTO measurement (practice_id, record_id, lineage_id, revision, concept, value_decimal, unit,
                    observed_at, recorded_at, author_label, source_revision_id)
                SELECT '%1$s','%2$s',gen_random_uuid(),1,'WEIGHT',value,unit,now(),clock_timestamp(),'Fictive','%3$s'
                FROM (VALUES (68.40,'kg'),(68400,'g')) sample(value,unit);
                INSERT INTO lab_result (practice_id, record_id, lineage_id, revision, analyte, numeric_value,
                    comparator, unit, specimen_on, recorded_at, author_label, source_revision_id, unconfirmed_transcription)
                VALUES ('%1$s','%2$s','%4$s',1,'Analyte fictif',2.30,'LT','mg/L','2026-10-19',clock_timestamp(),'Fictive','%3$s',true);
                INSERT INTO portal_link (id, account_id, practice_id, record_id, verified_by, state)
                    VALUES ('%5$s','%6$s','%1$s','%2$s','%7$s','ACTIVE');
                INSERT INTO appointment (id, practice_id, record_id, practitioner_id, start_at, end_at, timezone)
                    VALUES ('%8$s','%1$s','%2$s','%9$s',now()+interval '1 day',now()+interval '1 day 30 minutes','Europe/Paris');
                SELECT set_config('etaye.account_id','%6$s',true), set_config('etaye.preparation_grant_id','%5$s',true);
                INSERT INTO preparation_submission (id, practice_id, record_id, appointment_id, version, author_id,
                    grant_id, author_display_name, patient_revision, original_start_at, answers)
                VALUES ('%10$s','%1$s','%2$s','%8$s',1,'%6$s','%5$s','Claire fictive',1,now()+interval '1 day',
                    '{"concerns":"Préoccupation fictive","allergy":"UNKNOWN","treatmentChange":"NO","questions":"Question fictive"}');
                """.formatted(cabinet.practice(), cabinet.record(), note, stamp, portalLink, patientAccount,
                cabinet.actor(), visit, cabinet.practitioner(), report));
        var accepted = generate(cabinet, 11, key());
        assertThat(accepted.getStatusCode().value()).describedAs("%s", accepted.getBody()).isEqualTo(202);
        dispatcher.process(dispatcher.claim(cabinet.practice()).orElseThrow());
        String firstId = completed(cabinet, field(accepted, "id"));
        var version = get(cabinet.writer(), cabinet.version(firstId));
        assertThat(field(version, "humanContent")).contains("Déclarations contradictoires", "Premier témoignage",
                "Absence déclarée", "Séries non comparables", "68.40 kg", "68400 g", "Transcription à confirmer",
                "< 2.30 mg/L", "Préoccupation fictive", "Question fictive", "Réponse sur les allergies — Ne sait pas",
                "Réponse sur les changements de traitement — Non", "La question n’a pas été posée",
                "Information inconnue");
        var citations = body(version).get("citations").valueStream().map(n -> n.get("sourceRevisionId").asString());
        assertThat(citations).contains(report.toString(), note.toString());

        UUID correctedNote = UUID.randomUUID();
        sql(cabinet.practice(), """
                INSERT INTO source_revision (id, practice_id, record_id, lineage_id, revision, reference, kind, label,
                    excerpt, source_type, event_precision, event_at, recorded_at, author_label, supersedes_id, correction_reason)
                VALUES ('%1$s','%2$s','%3$s','%4$s',2,'SRC-TEST','CONSULTATION_NOTE','Note fictive corrigée',
                    'Note corrigée fictive','PRACTITIONER_OBSERVED','INSTANT',clock_timestamp()-interval '30 minutes',
                    clock_timestamp(),'Fictive','%4$s','Précision fictive');
                """.formatted(correctedNote, cabinet.practice(), cabinet.record(), note));
        assertThat(field(get(cabinet.writer(), cabinet.version(firstId)), "freshness")).isEqualTo("STALE");
        var regenerated = generate(cabinet, 12, key());
        assertThat(regenerated.getStatusCode().value()).isEqualTo(202);
        dispatcher.process(dispatcher.claim(cabinet.practice()).orElseThrow());
        var secondVersion = get(cabinet.writer(), cabinet.version(completed(cabinet, field(regenerated, "id"))));
        assertThat(field(secondVersion, "humanContent")).contains("Note corrigée fictive", "Correction enregistrée")
                .doesNotContain("Note fictive");
        var noteStatements = body(secondVersion).get("statements").valueStream()
                .filter(s -> s.get("text").asString().contains("Note corrigée fictive"))
                .toList();
        assertThat(noteStatements).hasSize(1);
        assertThat(noteStatements.getFirst().get("citations").valueStream()
                .map(n -> n.get("sourceRevisionId").asString()))
                .containsExactly(correctedNote.toString());
    }

    @Test
    void concurrentClaimsAndConcurrentAcknowledgementsCommitOnce() throws Exception {
        var accepted = generate(cabinet, 1, key());
        assertThat(accepted.getStatusCode().value()).isEqualTo(202);
        var claimBarrier = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var c1 = workers.submit(() -> {
                claimBarrier.await(5, TimeUnit.SECONDS);
                return dispatcher.claim(cabinet.practice());
            });
            var c2 = workers.submit(() -> {
                claimBarrier.await(5, TimeUnit.SECONDS);
                return dispatcher.claim(cabinet.practice());
            });
            var claimed = List.of(c1.get(15, TimeUnit.SECONDS), c2.get(15, TimeUnit.SECONDS)).stream()
                    .flatMap(java.util.Optional::stream).toList();
            assertThat(claimed).hasSize(1);
            dispatcher.process(claimed.getFirst());
        }
        String version = completed(cabinet, field(accepted, "id"));
        var ackBarrier = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var a1 = workers.submit(() -> {
                ackBarrier.await(5, TimeUnit.SECONDS);
                return post(cabinet.writer(), cabinet.version(version) + "/acknowledge", key(), EXPECTED, null);
            });
            var a2 = workers.submit(() -> {
                ackBarrier.await(5, TimeUnit.SECONDS);
                return post(cabinet.writer(), cabinet.version(version) + "/acknowledge", key(), EXPECTED, null);
            });
            assertThat(a1.get(15, TimeUnit.SECONDS).getStatusCode().value()).isEqualTo(200);
            assertThat(a2.get(15, TimeUnit.SECONDS).getStatusCode().value()).isEqualTo(200);
        }
        assertThat(count("brief_acknowledgement", "document_version_id='" + version + "'")).isEqualTo(1);
        assertThat(count("audit_event", "event_type='BRIEF_ACKNOWLEDGED'")).isEqualTo(1);
    }

    @Test
    void rejectsMalformedInputsEnforcesTaskPaginationAndCoversEvidenceVariants() throws Exception {
        // Malformed request inputs and invalid idempotency keys
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null, List.of("bad")), 400, "INVALID_PARAMETER");
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", -1)), 400, "INVALID_PARAMETER");
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1, "targetVersionId", key())),
                400, "INVALID_PARAMETER");
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1, "consultationId", key())),
                400, "INVALID_PARAMETER");
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null,
                Map.of("recordId", "not-a-uuid", "purpose", CLINICIAN_BRIEF, "recordRevision", 1)), 400, "INVALID_PARAMETER");
        problem(post(cabinet.writer(), cabinet.tasks(), "x".repeat(129), null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1)),
                400, "INVALID_IDEMPOTENCY_KEY");
        problem(post(cabinet.writer(), cabinet.tasks(), "   ", null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1)),
                400, "INVALID_IDEMPOTENCY_KEY");

        // Evidence variants: empty preparation submission, YES/DECLINED answers, UPLOADED_DOCUMENT, qualitative/comparator labs,
        // >300 measurements truncation flag
        UUID docSource = UUID.randomUUID();
        UUID docSourceLatest = UUID.randomUUID();
        UUID prepEmptySub = UUID.randomUUID();
        UUID prepYesSub = UUID.randomUUID();
        UUID patientAccount = account("Patient variante fictif");
        UUID portalLink = UUID.randomUUID();
        UUID appointmentId = UUID.randomUUID();
        UUID appointmentId2 = UUID.randomUUID();
        sql(cabinet.practice(), """
                INSERT INTO source_revision (id, practice_id, record_id, lineage_id, revision, reference, kind, label,
                    excerpt, source_type, event_precision, event_at, recorded_at, author_label)
                VALUES ('%1$s','%2$s','%3$s','%1$s',1,'DOC-UPL-OLD','UPLOADED_DOCUMENT','Courrier ancien',
                    'Courrier ancien fictif','DOCUMENT_REPORTED','UNKNOWN',NULL,now()-interval '3 days','Fictive'),
                    ('%12$s','%2$s','%3$s','%12$s',1,'DOC-UPL','UPLOADED_DOCUMENT','Courrier fictif',
                    'Document importé fictif','DOCUMENT_REPORTED','INSTANT',clock_timestamp(),clock_timestamp(),'Fictive');
                INSERT INTO portal_link (id, account_id, practice_id, record_id, verified_by, state)
                    VALUES ('%4$s','%5$s','%2$s','%3$s','%6$s','ACTIVE');
                INSERT INTO appointment (id, practice_id, record_id, practitioner_id, start_at, end_at, timezone)
                    VALUES ('%7$s','%2$s','%3$s','%10$s',now()+interval '1 day',now()+interval '1 day 30 minutes','Europe/Paris'),
                        ('%11$s','%2$s','%3$s','%10$s',now()+interval '2 days',now()+interval '2 days 30 minutes','Europe/Paris');
                SELECT set_config('etaye.account_id','%5$s',true), set_config('etaye.preparation_grant_id','%4$s',true);
                INSERT INTO preparation_submission (id, practice_id, record_id, appointment_id, version, author_id,
                    grant_id, author_display_name, patient_revision, original_start_at, answers)
                VALUES ('%8$s','%2$s','%3$s','%7$s',1,'%5$s','%4$s','Patient fictif',1,now()+interval '1 day','{"concerns":"   "}'),
                    ('%9$s','%2$s','%3$s','%11$s',1,'%5$s','%4$s','Patient fictif',1,now()+interval '2 days','{"allergy":"YES","treatmentChange":"DECLINED"}');
                SELECT set_config('etaye.account_id','',true), set_config('etaye.preparation_grant_id','',true);
                INSERT INTO lab_result (practice_id, record_id, lineage_id, revision, analyte, numeric_value,
                    comparator, unit, qualitative_value, specimen_on, recorded_at, author_label, source_revision_id, unconfirmed_transcription)
                VALUES ('%2$s','%3$s',gen_random_uuid(),1,'Lab LE',1.50,'LE','mg/L',NULL,'2026-12-08',clock_timestamp(),'Fictive','%12$s',false),
                    ('%2$s','%3$s',gen_random_uuid(),1,'Lab GT',2.50,'GT','mg/L',NULL,'2026-12-08',clock_timestamp(),'Fictive','%12$s',false),
                    ('%2$s','%3$s',gen_random_uuid(),1,'Lab GE',3.50,'GE','mg/L',NULL,'2026-12-08',clock_timestamp(),'Fictive','%12$s',false),
                    ('%2$s','%3$s',gen_random_uuid(),1,'Lab Qual',NULL,NULL,NULL,'Positif','2026-12-08',clock_timestamp(),'Fictive','%12$s',false);
                INSERT INTO measurement (practice_id, record_id, lineage_id, revision, concept, value_decimal, unit,
                    observed_at, recorded_at, author_label, source_revision_id)
                SELECT '%2$s','%3$s',gen_random_uuid(),1,'PULSE',60 + s,'bpm','2020-01-01T00:00:00Z'::timestamptz,now()-interval '2 days','Fictive','%1$s'
                FROM generate_series(1, 301) AS s;
                """.formatted(docSource, cabinet.practice(), cabinet.record(), portalLink,
                patientAccount, cabinet.actor(), appointmentId, prepEmptySub, prepYesSub,
                cabinet.practitioner(), appointmentId2, docSourceLatest));

        int currentRev = Integer.parseInt(sqlSingle(cabinet.practice(),
                "SELECT record_revision::text FROM patient_record WHERE id='" + cabinet.record() + "'"));
        String firstKey = key();
        var t1 = generate(cabinet, currentRev, firstKey);
        assertThat(t1.getStatusCode().value()).isEqualTo(202);
        String t1Id = field(t1, "id");

        // Idempotency key reuse on different input fails cleanly; foreign record request returns 404
        Fixture other = cabinet();
        problem(post(cabinet.writer(), cabinet.tasks(), firstKey, null,
                Map.of("recordId", cabinet.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", currentRev - 1)),
                409, "IDEMPOTENCY_CONFLICT");
        problem(post(cabinet.writer(), cabinet.tasks(), key(), null,
                Map.of("recordId", other.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", 1)),
                404, "NOT_FOUND");

        // Reader cannot cancel another writer's queued task; wrong If-Match returns 412; running/terminal returns 422
        var reader = practitioner(cabinet.practice(), "CLINICAL_READ");
        var readerCancel = post(reader, cabinet.tasks() + "/" + t1Id + "/cancel", key(), EXPECTED, Map.of("reason", "Refus"));
        problem(readerCancel, 404, "NOT_FOUND");
        problem(post(cabinet.writer(), cabinet.tasks() + "/" + t1Id + "/cancel", key(), "\"99\"", Map.of("reason", "Obs")),
                412, "STALE_VERSION");

        dispatcher.poll();
        String firstVerId = completed(cabinet, t1Id);
        problem(post(cabinet.writer(), cabinet.tasks() + "/" + t1Id + "/cancel", key(), "\"3\"", Map.of("reason", "Trop tard")),
                422, "TASK_NOT_CANCELLABLE");
        var v1 = get(cabinet.writer(), cabinet.version(firstVerId));
        assertThat(field(v1, "humanContent")).contains("Compte rendu transmis sans réponse renseignée.",
                "Réponse sur les allergies — Oui", "Réponse sur les changements de traitement — N’a pas souhaité répondre",
                "Document importé fictif", "≤ 1.50 mg/L", "> 2.50 mg/L", "≥ 3.50 mg/L",
                "Lab Qual — Positif", "La limite de capture des preuves a aussi été atteinte.");

        // Acknowledge idempotency replay mismatch check
        String ackKey = key();
        assertThat(post(cabinet.writer(), cabinet.version(firstVerId) + "/acknowledge", ackKey, EXPECTED, null)
                .getStatusCode().value()).isEqualTo(200);
        var nextTask = generate(cabinet, currentRev, key());
        dispatcher.poll();
        String secondVerId = completed(cabinet, field(nextTask, "id"));
        problem(post(cabinet.writer(), cabinet.version(secondVerId) + "/acknowledge", ackKey, "\"2\"", null),
                409, "IDEMPOTENCY_CONFLICT");

        // Task list filter & cursor pagination + invalid cursor check
        var page1 = get(cabinet.writer(), cabinet.tasks() + "?recordId=" + cabinet.record() + "&limit=1");
        assertThat(body(page1).get("items")).hasSize(1);
        String cursor = field(page1, "nextCursor");
        assertThat(cursor).isNotBlank();
        var page2 = get(cabinet.writer(), cabinet.tasks() + "?recordId=" + cabinet.record() + "&limit=1&cursor=" + cursor);
        assertThat(body(page2).get("items")).hasSize(1);
        problem(get(cabinet.writer(), cabinet.tasks() + "?cursor=" + cursor), 400, "INVALID_PARAMETER");

        // Expired lease before read returns null without error
        var t3 = generate(cabinet, currentRev, key());
        var claimed = dispatcher.claim(cabinet.practice()).orElseThrow();
        sql(cabinet.practice(), "UPDATE processing_task SET lease_expires_at = clock_timestamp() - interval '1 second' "
                + "WHERE id='" + field(t3, "id") + "'");
        assertThat(dispatcher.read(claimed)).isNull();
    }

    private static String sqlSingle(UUID practice, String query) throws SQLException {
        try (var connection = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), OWNER_USER, OWNER_PASSWORD);
             var statement = connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute("SELECT set_config('etaye.practice_id','" + practice + "', true)");
            try (var rows = statement.executeQuery(query)) {
                rows.next();
                String value = rows.getString(1);
                connection.commit();
                return value;
            }
        }
    }

    private Fixture cabinet() throws SQLException {
        UUID practice = createPracticeAsOwner("Cabinet fictif");
        UUID actor = account("Nora fictive");
        UUID membership = createMembershipAsOwner(actor, practice, "ACTIVE", new String[]{"CLINICAL_READ", "CLINICAL_WRITE"});
        UUID practitioner = UUID.randomUUID();
        UUID record = UUID.randomUUID();
        UUID patient = UUID.randomUUID();
        sql(practice, """
                INSERT INTO patient (id, practice_id, first_name, last_name, date_of_birth)
                    VALUES ('%s','%s','Claire','Fictive','1978-04-18');
                INSERT INTO patient_record (id, practice_id, patient_id) VALUES ('%s','%s','%s');
                INSERT INTO practitioner (id, practice_id, membership_id, display_name) VALUES ('%s','%s','%s','Dr Fictive');
                """.formatted(patient, practice, record, practice, patient, practitioner, practice, membership));
        return new Fixture(practice, record, actor, practitioner, browser(actor));
    }

    private Browser practitioner(UUID practice, String... capabilities) throws SQLException {
        UUID actor = account("Synthetic reader");
        UUID member = createMembershipAsOwner(actor, practice, "ACTIVE", capabilities);
        sql(practice, "INSERT INTO practitioner (practice_id, membership_id, display_name) VALUES ('%s','%s','Fictive')"
                .formatted(practice, member));
        return browser(actor);
    }

    private Browser browser(UUID actor, UUID practice, String... capabilities) throws SQLException {
        createMembershipAsOwner(actor, practice, "ACTIVE", capabilities);
        return browser(actor);
    }

    private Browser browser(UUID actor) {
        String cookie = sessions.createSessionCookie(actor);
        String csrf = field(get(new Browser(cookie, null), "/api/v1/csrf"), "token");
        return new Browser(cookie, csrf);
    }

    private static UUID source(Fixture fixture, String text) throws SQLException {
        UUID id = UUID.randomUUID();
        sql(fixture.practice(), """
                INSERT INTO source_revision (id, practice_id, record_id, lineage_id, revision, reference, kind, label,
                    excerpt, source_type, event_precision, event_at, recorded_at, author_label)
                VALUES ('%s','%s','%s','%s',1,'SRC-TEST','CONSULTATION_NOTE','Note fictive','%s',
                    'PRACTITIONER_OBSERVED','INSTANT',clock_timestamp()-interval '1 hour',clock_timestamp(),'Fictive')
                """.formatted(id, fixture.practice(), fixture.record(), id, text));
        return id;
    }

    private static void appointment(Fixture fixture) throws SQLException {
        sql(fixture.practice(), """
                INSERT INTO appointment (practice_id, record_id, practitioner_id, start_at, end_at, timezone,
                    state, checked_in_at, attendance_completed_at)
                VALUES ('%s','%s','%s', now()-interval '2 days',now()-interval '2 days'+interval '30 minutes',
                    'Europe/Paris','COMPLETED',now()-interval '2 days',now()-interval '2 days'+interval '30 minutes')
                """.formatted(fixture.practice(), fixture.record(), fixture.practitioner()));
    }

    private UUID nonBriefVersion() throws SQLException {
        UUID snapshot = UUID.randomUUID();
        UUID document = UUID.randomUUID();
        UUID version = UUID.randomUUID();
        sql(cabinet.practice(), """
                INSERT INTO source_snapshot (id, practice_id, record_id, record_revision, hash, manifest)
                    VALUES ('%s','%s','%s',1,repeat('a',64),'{}');
                INSERT INTO clinical_document (id, practice_id, record_id, purpose)
                    VALUES ('%s','%s','%s','CONSULTATION_REPORT');
                INSERT INTO document_version (id, practice_id, record_id, document_id, source_snapshot_id,
                    version_number, human_content, statements, citations)
                    VALUES ('%s','%s','%s','%s','%s',1,'Fictif','[]','[]');
                """.formatted(snapshot, cabinet.practice(), cabinet.record(), document, cabinet.practice(), cabinet.record(),
                version, cabinet.practice(), cabinet.record(), document, snapshot));
        return version;
    }

    private String completed(Fixture fixture, String task) {
        var outcome = get(fixture.writer(), fixture.tasks() + "/" + task);
        assertThat(field(outcome, "status")).isEqualTo("SUCCEEDED");
        return field(outcome, "resultId");
    }

    private ResponseEntity<JsonNode> generate(Fixture fixture, int revision, String key) {
        return post(fixture.writer(), fixture.tasks(), key, null,
                Map.of("recordId", fixture.record(), "purpose", CLINICIAN_BRIEF, "recordRevision", revision));
    }

    private ResponseEntity<JsonNode> get(Browser browser, String path) {
        return client().get().uri(path).header(HttpHeaders.COOKIE, browser.cookie())
                .retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(JsonNode.class);
    }

    private ResponseEntity<JsonNode> post(Browser browser, String path, String key, String tag, Object input) {
        var request = client().post().uri(path).header(HttpHeaders.COOKIE, browser.cookie())
                .header("X-CSRF-TOKEN", browser.csrf()).header("Idempotency-Key", key);
        if (tag != null) request.header(HttpHeaders.IF_MATCH, tag);
        if (input != null) request.contentType(MediaType.APPLICATION_JSON).body(input);
        return request.retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(JsonNode.class);
    }

    private RestClient client() {
        return RestClient.create("http://localhost:" + port);
    }

    private static void problem(ResponseEntity<JsonNode> response, int status, String code) {
        assertThat(response.getStatusCode().value()).describedAs("%s", response.getBody()).isEqualTo(status);
        assertThat(field(response, "code")).isEqualTo(code);
    }

    private void observe(String id, ResponseEntity<JsonNode> response) {
        int status = response.getStatusCode().value();
        if (status == 200) {
            IsolationMatrix.observe(id, "200");
            return;
        }
        var problem = json.convertValue(body(response), new tools.jackson.core.type.TypeReference<Map<String, Object>>() {});
        assertThat(response.getHeaders().getETag()).isNull();
        IsolationMatrix.observe(id, IsolationMatrix.outcome(status, problem.get("code")), IsolationMatrix.fingerprint(
                status, String.valueOf(response.getHeaders().getContentType()), response.getHeaders().getCacheControl(),
                response.getHeaders().headerNames(), problem));
    }

    private static JsonNode body(ResponseEntity<JsonNode> response) {
        return java.util.Objects.requireNonNull(response.getBody());
    }

    private static String field(ResponseEntity<JsonNode> response, String name) {
        return body(response).path(name).asString();
    }

    private static String key() {
        return UUID.randomUUID().toString();
    }

    private static UUID account(String label) {
        return createAccountAsOwner("brief-" + key() + "@example.test", label);
    }

    private static void sql(UUID practice, String sql) throws SQLException {
        try (var connection = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), OWNER_USER, OWNER_PASSWORD);
             var statement = connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute("SELECT set_config('etaye.practice_id','" + practice + "', true)");
            statement.execute(sql);
            connection.commit();
        }
    }

    private int count(String table, String where) throws SQLException {
        try (var connection = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), OWNER_USER, OWNER_PASSWORD);
             var statement = connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute("SELECT set_config('etaye.practice_id','" + cabinet.practice() + "', true)");
            try (var rows = statement.executeQuery("SELECT count(*) FROM " + table + " WHERE " + where)) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }
}
