package dev.aymen.etaye.records;

import dev.aymen.etaye.AbstractPostgresTest;
import dev.aymen.etaye.TestSessionHelper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestClient;

import java.sql.DriverManager;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class PreparationHttpTest extends AbstractPostgresTest {

    private static final ParameterizedTypeReference<Map<String, Object>> JSON = new ParameterizedTypeReference<>() {};
    private static final Map<String, Object> ANSWERS = Map.of("concerns", "Questions fictives", "allergy", "UNKNOWN");
    private static final Map<String, Object> SHARE = Map.of("answers", ANSWERS, "sharingConfirmed", true);

    @LocalServerPort private int port;
    @Autowired private TestSessionHelper sessions;
    private UUID practice;
    private UUID actor;
    private UUID patient;
    private UUID portalGrant;
    private UUID record;
    private UUID appointment;
    private String staff;
    private String portal;
    private String administrative;
    private String readOnly;
    private UUID readerProfile;
    private String unrelated;
    private String own;
    private String cabinet;

    @BeforeEach
    void fixture() {
        practice = createPracticeAsOwner("Synthetic cabinet");
        actor = account("Nora fictive");
        UUID membership = createMembershipAsOwner(actor, practice, "ACTIVE", new String[]{"CLINICAL_READ", "CLINICAL_WRITE"});
        staff = sessions.createSessionCookie(actor);
        patient = account("Claire fictive");
        portal = sessions.createSessionCookie(patient);
        portalGrant = UUID.randomUUID();
        administrative = withGrant(practice, "TEAM_MANAGE", "SCHEDULE_MANAGE");
        UUID reader = account("Synthetic clinical reader");
        UUID readerMembership = createMembershipAsOwner(reader, practice, "ACTIVE", new String[]{"CLINICAL_READ"});
        readOnly = sessions.createSessionCookie(reader);
        readerProfile = UUID.randomUUID();
        unrelated = withGrant(createPracticeAsOwner("Other synthetic cabinet"), "CLINICAL_READ", "CLINICAL_WRITE");
        appointment = UUID.randomUUID();
        record = UUID.randomUUID();
        UUID identity = UUID.randomUUID();
        UUID practitioner = UUID.randomUUID();
        inPractice("""
                INSERT INTO patient (id, practice_id, first_name, last_name, date_of_birth)
                    VALUES ('%s','%s','Claire','Fictive','1978-04-18');
                INSERT INTO patient_record (id, practice_id, patient_id) VALUES ('%s','%s','%s');
                INSERT INTO practitioner (id, practice_id, membership_id, display_name) VALUES ('%s','%s','%s','Dr Fictive');
                INSERT INTO practitioner (id, practice_id, membership_id, display_name) VALUES ('%s','%s','%s','Dr Lectrice');
                INSERT INTO portal_link (id, account_id, practice_id, record_id, verified_by, state)
                    VALUES ('%s','%s','%s','%s','%s','ACTIVE');
                INSERT INTO appointment (id, practice_id, record_id, practitioner_id, start_at, end_at, timezone)
                    VALUES ('%s','%s','%s','%s',clock_timestamp()+interval '2 days',clock_timestamp()+interval '2 days 30 minutes','Europe/Paris');
                """.formatted(identity, practice, record, practice, identity, practitioner, practice, membership,
                readerProfile, practice, readerMembership, portalGrant, patient, practice, record, actor,
                appointment, practice, record, practitioner));
        cabinet = "/api/v1/practices/" + practice + "/appointments/" + appointment + "/preparation";
        own = "/api/v1/portal/practices/" + practice + "/records/" + record + "/appointments/" + appointment + "/preparation";
    }

    @Test
    void privateDraftSharesNothingAndAcknowledgementPinsTheSubmittedVersion() throws Exception {
        var empty = read(staff, cabinet);
        assertThat(empty.getBody()).containsEntry("submissions", List.of()).doesNotContainKeys("draft", "version");
        assertThat(read(portal, own).getHeaders().getETag()).isEqualTo(patientTag(0));
        var saved = write(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS);
        assertThat(saved.getStatusCode().value()).isEqualTo(200);
        assertThat(saved.getBody()).containsKey("draft");
        assertThat(saved.getHeaders().getETag()).isEqualTo(patientTag(1));
        assertThat(read(staff, cabinet).getBody()).isEqualTo(empty.getBody());
        assertThat(read(staff, cabinet).getHeaders().getETag()).isEqualTo(empty.getHeaders().getETag());
        assertThat(count("audit_event", "event_type LIKE 'PREPARATION_%'")).isZero();
        assertThat(count("outbox_event", "event_type LIKE 'PREPARATION_%'")).isZero();
        assertProblem(write(portal, HttpMethod.POST, own, null, key(), SHARE), 428, "PRECONDITION_REQUIRED");
        assertProblem(write(portal, HttpMethod.POST, own, patientTag(1), key(), Map.of("answers", ANSWERS)), 422, "PREPARATION_SHARING_REQUIRED");

        String submitKey = key();
        var created = write(portal, HttpMethod.POST, own, patientTag(1), submitKey, SHARE);
        assertThat(created.getStatusCode().value()).isEqualTo(201);
        assertThat(created.getHeaders().getETag()).isEqualTo(patientTag(2));
        Map<?, ?> submission = (Map<?, ?>) created.getBody().get("submission");
        assertThat(submission.get("sourceType")).isEqualTo("PATIENT_REPORTED");
        assertThat(submission.get("authorId")).isEqualTo(patient.toString());
        assertThat(submission.get("answers")).isEqualTo(ANSWERS);
        assertThat(read(portal, own).getBody()).doesNotContainKey("draft");
        assertThat(read(staff, cabinet).getBody()).containsEntry("canAcknowledge", true);
        assertThat(read(readOnly, cabinet).getBody()).containsEntry("canAcknowledge", false);
        inPractice("UPDATE practitioner SET active=false WHERE id='" + readerProfile + "'");
        assertThat(read(readOnly, cabinet).getStatusCode().value()).isEqualTo(404);
        String withoutProfile = withGrant(practice, "CLINICAL_READ", "CLINICAL_WRITE");
        assertThat(read(withoutProfile, cabinet).getStatusCode().value()).isEqualTo(404);
        assertThat(write(withoutProfile, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", key(), null)
                .getStatusCode().value()).isEqualTo(404);
        assertProblem(write(portal, HttpMethod.POST, own, patientTag(1), submitKey,
                Map.of("answers", Map.of(), "sharingConfirmed", true)), 409, "IDEMPOTENCY_CONFLICT");

        String acknowledgeKey = key();
        var acknowledgement = write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", acknowledgeKey, null);
        assertThat(acknowledgement.getStatusCode().value()).isEqualTo(200);
        assertThat(acknowledgement.getBody()).containsEntry("actorId", actor.toString())
                .containsEntry("submissionId", submission.get("id")).containsEntry("submissionVersion", 1);
        assertThat(Instant.parse((String) acknowledgement.getBody().get("acknowledgedAt"))).isBeforeOrEqualTo(Instant.now());
        String repeatedReadingKey = key();
        var repeatedReading = write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"2\"", repeatedReadingKey, null);
        assertThat(repeatedReading.getStatusCode().value()).isEqualTo(200);
        assertThat(repeatedReading.getBody()).isEqualTo(acknowledgement.getBody());
        assertThat(write(portal, HttpMethod.POST, own, patientTag(1), submitKey, SHARE).getBody()).isEqualTo(created.getBody());
        var next = write(portal, HttpMethod.POST, own, patientTag(2), key(), Map.of("answers", Map.of(), "sharingConfirmed", true));
        assertThat(next.getStatusCode().value()).isEqualTo(201);
        Map<?, ?> nextStatement = (Map<?, ?>) next.getBody().get("submission");
        assertThat(nextStatement.get("hasInformation")).isEqualTo(false);
        assertThat(nextStatement.get("version")).isEqualTo(2);
        assertThat(write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", acknowledgeKey, null).getBody())
                .isEqualTo(acknowledgement.getBody());
        assertThat(write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"2\"", repeatedReadingKey, null).getBody())
                .isEqualTo(acknowledgement.getBody());
        assertThat(read(staff, cabinet).getBody()).containsEntry("canAcknowledge", true);
        assertThat(count("preparation_submission", "true")).isEqualTo(2);
        assertThat(count("preparation_acknowledgement", "true")).isEqualTo(1);
        assertThat(count("audit_event", "event_type='PREPARATION_ACKNOWLEDGED'")).isEqualTo(1);
        assertThat(count("outbox_event", "event_type='PREPARATION_ACKNOWLEDGED'")).isEqualTo(1);
        assertThat(count("idempotency_receipt", "response_target_type='PREPARATION' AND response_resource IS NULL")).isEqualTo(4);
    }

    @Test
    void grantChangesHiddenAppointmentAndLifecycleDisableWrites() {
        assertThat(read(administrative, cabinet).getStatusCode().value()).isEqualTo(403);
        assertThat(read(unrelated, cabinet).getStatusCode().value()).isEqualTo(404);
        assertThat(read(portal, own.replace(record.toString(), UUID.randomUUID().toString())).getStatusCode().value()).isEqualTo(404);
        assertThat(write(readOnly, HttpMethod.POST, cabinet + "/acknowledge", "\"0\"", key(), null)
                .getStatusCode().value()).isEqualTo(403);
        inPractice("UPDATE appointment SET state='CHECKED_IN', checked_in_at=clock_timestamp() WHERE id='" + appointment + "'");
        assertThat(write(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS).getStatusCode().value()).isEqualTo(200);
        inPractice("INSERT INTO preparation_fence (practice_id, record_id, appointment_id) VALUES ('%s','%s','%s')"
                .formatted(practice, record, appointment));
        assertProblem(write(portal, HttpMethod.POST, own, patientTag(1), key(), SHARE), 422, "PREPARATION_CLOSED");
        assertThat(read(portal, own).getBody()).containsKey("draft");
        inPractice("UPDATE portal_link SET state='REVOKED' WHERE account_id='" + patient + "'");
        assertThat(read(portal, own).getStatusCode().value()).isEqualTo(404);
    }

    @Test
    void competingSavesAndExpiredSubmitCannotOverwriteCommittedData() throws Exception {
        String csrf = (String) read(portal, "/api/v1/csrf").getBody().get("token");
        var start = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = workers.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return writeWithCsrf(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS, csrf);
            });
            var second = workers.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return writeWithCsrf(portal, HttpMethod.PATCH, own, patientTag(0), null, Map.of("concerns", "Version concurrente"), csrf);
            });
            assertThat(List.of(first.get(15, TimeUnit.SECONDS).getStatusCode().value(),
                    second.get(15, TimeUnit.SECONDS).getStatusCode().value())).containsExactlyInAnyOrder(200, 412);
        }
        assertThat(read(portal, own).getHeaders().getETag()).isEqualTo(patientTag(1));
        assertProblem(write(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS), 412, "STALE_VERSION");
        String key = key();
        assertThat(write(portal, HttpMethod.POST, own, patientTag(1), key, SHARE).getStatusCode().value()).isEqualTo(201);
        inPractice("UPDATE idempotency_receipt SET expires_at=clock_timestamp() WHERE operation='submitOwnPreparation'");
        assertProblem(write(portal, HttpMethod.POST, own, patientTag(1), key, SHARE), 412, "STALE_VERSION");
        assertThat(count("preparation_submission", "true")).isEqualTo(1);
        assertThat(count("idempotency_receipt", "operation='submitOwnPreparation' AND expires_at <= clock_timestamp()")).isEqualTo(1);
    }

    @Test
    void competingAcknowledgementsAndCancellationPreserveExactHistory() throws Exception {
        assertProblem(write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"0\"", key(), null),
                422, "PREPARATION_NOT_SUBMITTED");
        assertThat(write(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS).getStatusCode().value()).isEqualTo(200);
        var saved = read(portal, own).getBody();
        var draft = (Map<?, ?>) saved.get("draft");
        inPractice("UPDATE appointment SET start_at=start_at+interval '1 hour', end_at=end_at+interval '1 hour'"
                + " WHERE id='" + appointment + "'");
        String submitKey = key();
        var sent = write(portal, HttpMethod.POST, own, patientTag(1), submitKey, SHARE);
        assertThat(sent.getStatusCode().value()).isEqualTo(201);
        var submission = (Map<?, ?>) sent.getBody().get("submission");
        assertThat(submission.get("originalStartAt")).isEqualTo(draft.get("originalStartAt"));
        var visit = (Map<?, ?>) read(staff, cabinet).getBody().get("visit");
        assertThat(Instant.parse((String) visit.get("startAt")))
                .isEqualTo(Instant.parse((String) draft.get("originalStartAt")).plusSeconds(3600));

        String csrf = (String) read(staff, "/api/v1/csrf").getBody().get("token");
        var start = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = workers.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return writeWithCsrf(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", key(), null, csrf);
            });
            var second = workers.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return writeWithCsrf(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", key(), null, csrf);
            });
            assertThat(List.of(first.get(15, TimeUnit.SECONDS).getStatusCode().value(),
                    second.get(15, TimeUnit.SECONDS).getStatusCode().value())).containsExactlyInAnyOrder(200, 412);
        }
        assertThat(count("preparation_acknowledgement", "true")).isEqualTo(1);
        assertThat(count("audit_event", "event_type='PREPARATION_ACKNOWLEDGED'")).isEqualTo(1);
        assertThat(count("outbox_event", "event_type='PREPARATION_ACKNOWLEDGED'")).isEqualTo(1);
        inPractice("UPDATE appointment SET state='CANCELLED', cancelled_at=clock_timestamp() WHERE id='" + appointment + "'");
        assertProblem(write(portal, HttpMethod.PATCH, own, patientTag(2), null, ANSWERS), 422, "PREPARATION_CLOSED");
        assertThat(read(staff, cabinet).getBody()).containsEntry("canAcknowledge", false);
        assertThat(read(portal, own).getBody()).containsKey("submissions");
        assertThat(write(portal, HttpMethod.POST, own, patientTag(1), submitKey, SHARE).getBody()).isEqualTo(sent.getBody());
        inPractice("UPDATE portal_link SET state='REVOKED' WHERE account_id='" + patient + "'");
        assertThat(write(portal, HttpMethod.POST, own, patientTag(1), submitKey, SHARE).getStatusCode().value()).isEqualTo(404);
    }

    @Test
    void failedInternalEventLeavesDraftVersionAndReceiptsIntact() throws Exception {
        String key = key();
        assertThat(write(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS).getStatusCode().value()).isEqualTo(200);
        executeAsOwner("ALTER TABLE outbox_event ADD CONSTRAINT test_preparation_refusal "
                + "CHECK (event_type <> 'PREPARATION_SUBMITTED') NOT VALID");
        try {
            assertThat(write(portal, HttpMethod.POST, own, patientTag(1), key, SHARE).getStatusCode().value()).isEqualTo(500);
            assertThat(read(portal, own).getHeaders().getETag()).isEqualTo(patientTag(1));
            assertThat(read(portal, own).getBody()).containsKey("draft");
            assertThat(count("preparation_submission", "true")).isZero();
            assertThat(count("audit_event", "event_type='PREPARATION_SUBMITTED'")).isZero();
            assertThat(count("idempotency_receipt", "operation='submitOwnPreparation'")).isZero();
        } finally {
            executeAsOwner("ALTER TABLE outbox_event DROP CONSTRAINT test_preparation_refusal");
        }
        assertThat(write(portal, HttpMethod.POST, own, patientTag(1), key, SHARE).getStatusCode().value()).isEqualTo(201);
    }

    @Test
    void failedAcknowledgementRollsBackAndAnExpiredReceiptCannotRepeatTheReading() throws Exception {
        assertProblem(write(portal, HttpMethod.PATCH, own, null, null, ANSWERS), 428, "PRECONDITION_REQUIRED");
        assertThat(write(portal, HttpMethod.POST, own, patientTag(0), key(), SHARE).getStatusCode().value()).isEqualTo(201);
        assertProblem(write(staff, HttpMethod.POST, cabinet + "/acknowledge", null, key(), null), 428, "PRECONDITION_REQUIRED");
        String key = key();
        executeAsOwner("ALTER TABLE outbox_event ADD CONSTRAINT test_acknowledgement_refusal "
                + "CHECK (event_type <> 'PREPARATION_ACKNOWLEDGED') NOT VALID");
        try {
            assertThat(write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", key, null)
                    .getStatusCode().value()).isEqualTo(500);
            assertThat(read(staff, cabinet).getHeaders().getETag()).isEqualTo("\"1\"");
            assertThat(count("preparation_acknowledgement", "true")).isZero();
            assertThat(count("audit_event", "event_type='PREPARATION_ACKNOWLEDGED'")).isZero();
            assertThat(count("outbox_event", "event_type='PREPARATION_ACKNOWLEDGED'")).isZero();
            assertThat(count("idempotency_receipt", "operation='acknowledgePreparation'")).isZero();
        } finally {
            executeAsOwner("ALTER TABLE outbox_event DROP CONSTRAINT test_acknowledgement_refusal");
        }
        assertThat(write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", key, null)
                .getStatusCode().value()).isEqualTo(200);
        inPractice("UPDATE idempotency_receipt SET expires_at=clock_timestamp() WHERE operation='acknowledgePreparation'");
        assertProblem(write(staff, HttpMethod.POST, cabinet + "/acknowledge", "\"1\"", key, null), 412, "STALE_VERSION");
        assertThat(count("preparation_acknowledgement", "true")).isEqualTo(1);
    }

    @Test
    void answersRejectInvalidUnicodeAndKeepSupplementaryCharacters() {
        String csrf = (String) read(portal, "/api/v1/csrf").getBody().get("token");
        var invalid = client().patch().uri(own).header(HttpHeaders.COOKIE, portal).header("X-CSRF-TOKEN", csrf)
                .header(HttpHeaders.IF_MATCH, patientTag(0)).contentType(MediaType.APPLICATION_JSON)
                .body("{\"concerns\":\"\\ud800\"}").retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(JSON);
        assertProblem(invalid, 400, "INVALID_PARAMETER");
        var saved = write(portal, HttpMethod.PATCH, own, patientTag(0), null, Map.of("concerns", "Exemple fictif 👋"));
        assertThat(saved.getStatusCode().value()).isEqualTo(200);
        assertThat(saved.getBody()).isEqualTo(read(portal, own).getBody());
    }

    @Test
    void replacementLinkCannotReuseAnEditorVersionFromTheSameAccount() {
        assertProblem(write(portal, HttpMethod.PATCH, own, "\"0\"", null, ANSWERS), 400, "INVALID_PARAMETER");
        assertThat(write(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS).getStatusCode().value()).isEqualTo(200);
        UUID replacementGrant = UUID.randomUUID();
        inPractice("""
                UPDATE portal_link SET state='REVOKED' WHERE id='%s';
                INSERT INTO portal_link (id, account_id, practice_id, record_id, verified_by, state)
                    VALUES ('%s','%s','%s','%s','%s','ACTIVE');
                """.formatted(portalGrant, replacementGrant, patient, practice, record, actor));
        String firstTag = read(portal, own).getHeaders().getETag();
        assertThat(firstTag).isEqualTo("\"" + replacementGrant + ":0\"");
        assertProblem(write(portal, HttpMethod.PATCH, own, patientTag(0), null, ANSWERS), 412, "STALE_VERSION");
        var saved = write(portal, HttpMethod.PATCH, own, firstTag, null, Map.of("concerns", "Nouvelle saisie fictive"));
        assertThat(saved.getStatusCode().value()).isEqualTo(200);
        assertProblem(write(portal, HttpMethod.PATCH, own, patientTag(1), null, ANSWERS), 412, "STALE_VERSION");
        assertProblem(write(portal, HttpMethod.POST, own, patientTag(1), key(), SHARE), 412, "STALE_VERSION");
        assertThat(read(portal, own).getBody()).isEqualTo(saved.getBody());
    }

    @Test
    void competingSendsDoNotCopyPriorHistoryToAReplacementLink() throws Exception {
        assertProblem(write(portal, HttpMethod.PATCH, own, patientTag(0), null,
                Map.of("concerns", "Questions\f fictives")), 400, "INVALID_PARAMETER");
        String csrf = (String) read(portal, "/api/v1/csrf").getBody().get("token");
        var start = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = workers.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return writeWithCsrf(portal, HttpMethod.POST, own, patientTag(0), key(), SHARE, csrf);
            });
            var second = workers.submit(() -> {
                start.await(5, TimeUnit.SECONDS);
                return writeWithCsrf(portal, HttpMethod.POST, own, patientTag(0), key(), SHARE, csrf);
            });
            assertThat(List.of(first.get(15, TimeUnit.SECONDS).getStatusCode().value(),
                    second.get(15, TimeUnit.SECONDS).getStatusCode().value())).containsExactlyInAnyOrder(201, 412);
        }
        assertThat(write(portal, HttpMethod.PATCH, own, patientTag(1), null, ANSWERS).getStatusCode().value()).isEqualTo(200);
        UUID replacement = account("Synthetic replacement patient");
        inPractice("""
                UPDATE portal_link SET state='REVOKED' WHERE account_id='%s';
                INSERT INTO portal_link (account_id, practice_id, record_id, verified_by, state)
                    VALUES ('%s','%s','%s','%s','ACTIVE');
                """.formatted(patient, replacement, practice, record, actor));
        String replacementSession = sessions.createSessionCookie(replacement);
        assertThat(read(portal, own).getStatusCode().value()).isEqualTo(404);
        var replacementView = read(replacementSession, own);
        String replacementTag = replacementView.getHeaders().getETag();
        assertThat(replacementTag).endsWith(":0\"").isNotEqualTo(patientTag(0));
        assertThat(replacementView.getBody()).containsEntry("submissions", List.of()).doesNotContainKey("draft");
        assertThat(count("preparation_submission", "true")).isEqualTo(1);
        assertThat((List<?>) read(staff, cabinet).getBody().get("submissions")).hasSize(1);
        inPractice("UPDATE appointment SET state='COMPLETED' WHERE id='" + appointment + "'");
        assertProblem(write(replacementSession, HttpMethod.PATCH, own, replacementTag, null, ANSWERS), 422, "PREPARATION_CLOSED");
        assertThat(read(staff, cabinet).getBody()).containsEntry("canAcknowledge", false);
    }

    private static UUID account(String name) { return createAccountAsOwner(UUID.randomUUID() + "@example.test", name); }
    private String withGrant(UUID scope, String... capabilities) {
        UUID account = account("Synthetic staff");
        createMembershipAsOwner(account, scope, "ACTIVE", capabilities);
        return sessions.createSessionCookie(account);
    }
    private void inPractice(String sql) {
        executeAsOwner("BEGIN; SELECT set_config('etaye.practice_id','" + practice + "',true); " + sql + "; COMMIT;");
    }
    private String patientTag(long revision) { return "\"" + portalGrant + ":" + revision + "\""; }
    private static String key() { return UUID.randomUUID().toString(); }
    private RestClient client() { return RestClient.create("http://localhost:" + port); }
    private ResponseEntity<Map<String, Object>> read(String cookie, String route) {
        return client().get().uri(route).header(HttpHeaders.COOKIE, cookie).retrieve()
                .onStatus(status -> true, (_, _) -> {}).toEntity(JSON);
    }
    private ResponseEntity<Map<String, Object>> write(String cookie, HttpMethod method, String route,
            String version, String key, Map<String, Object> body) {
        String csrf = (String) read(cookie, "/api/v1/csrf").getBody().get("token");
        return writeWithCsrf(cookie, method, route, version, key, body, csrf);
    }
    private ResponseEntity<Map<String, Object>> writeWithCsrf(String cookie, HttpMethod method, String route,
            String version, String key, Map<String, Object> body, String csrf) {
        var request = client().method(method).uri(route).header(HttpHeaders.COOKIE, cookie).header("X-CSRF-TOKEN", csrf);
        if (version != null) request.header(HttpHeaders.IF_MATCH, version);
        if (key != null) request.header("Idempotency-Key", key);
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).body(body);
        return request.retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(JSON);
    }
    private static void assertProblem(ResponseEntity<Map<String, Object>> result, int status, String code) {
        assertThat(result.getStatusCode().value()).isEqualTo(status);
        assertThat(result.getBody()).containsEntry("code", code);
    }
    private long count(String table, String where) throws Exception {
        try (var connection = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), POSTGRES_CONTAINER.getUsername(), POSTGRES_CONTAINER.getPassword());
             var statement = connection.createStatement();
             var result = statement.executeQuery("SELECT count(*) FROM " + table + " WHERE practice_id='" + practice + "' AND (" + where + ")")) {
            result.next();
            return result.getLong(1);
        }
    }
}
