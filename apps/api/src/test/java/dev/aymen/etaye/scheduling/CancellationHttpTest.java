package dev.aymen.etaye.scheduling;

import dev.aymen.etaye.AbstractPostgresTest;
import dev.aymen.etaye.TestSessionHelper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestClient;

import java.sql.DriverManager;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class CancellationHttpTest extends AbstractPostgresTest {

    private static final String REASON = "Synthetic cancellation reason";

    @LocalServerPort private int port;
    @Autowired private TestSessionHelper sessions;
    private UUID practice;
    private UUID foreign;
    private UUID claire;
    private UUID louis;
    private UUID nora;
    private UUID portalAccount;
    private UUID schedulerAccount;
    private Instant start;
    private String scheduler;
    private String foreignScheduler;
    private String administrator;
    private String portal;
    private String otherPortal;

    @BeforeEach
    void fixture() {
        practice = createPracticeAsOwner("Synthetic practice A");
        foreign = createPracticeAsOwner("Synthetic practice B");
        schedulerAccount = createAccountAsOwner(email(), "Mila Dubois");
        createMembershipAsOwner(schedulerAccount, practice, "ACTIVE", new String[] {"SCHEDULE_MANAGE"});
        scheduler = sessions.createSessionCookie(schedulerAccount);
        UUID otherAccount = createAccountAsOwner(email(), "Other scheduler");
        createMembershipAsOwner(otherAccount, foreign, "ACTIVE", new String[] {"SCHEDULE_MANAGE"});
        foreignScheduler = sessions.createSessionCookie(otherAccount);
        UUID adminAccount = createAccountAsOwner(email(), "Test administrator");
        createMembershipAsOwner(adminAccount, practice, "ACTIVE", new String[] {"TEAM_MANAGE"});
        administrator = sessions.createSessionCookie(adminAccount);
        portalAccount = createAccountAsOwner(email(), "Claire Martin");
        portal = sessions.createSessionCookie(portalAccount);
        UUID louisAccount = createAccountAsOwner(email(), "Louis Bernard");
        otherPortal = sessions.createSessionCookie(louisAccount);
        claire = patient("Claire");
        louis = patient("Louis");
        start = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
        nora = practitioner("Dr Nora Lefebvre");
        offer(nora, start);
        offer(nora, start.plus(30, ChronoUnit.MINUTES));
        link(portalAccount, claire);
        link(louisAccount, louis);
    }

    @Test
    void staffCancellationKeepsIdentityAndIntervalAndReleasesTheOffer() throws Exception {
        var booked = book(claire, start);
        String id = (String) body(booked).get("id");
        assertThat(items(get(portal, path("/slots")))).hasSize(1);

        var cancelled = cancel(scheduler, path("/appointments/" + id + "/cancel"), key(), "\"0\"", REASON);
        assertThat(code(cancelled)).isEqualTo(200);
        assertThat(cancelled.getHeaders().getETag()).isEqualTo("\"1\"");
        assertThat(body(cancelled)).containsEntry("id", id).containsEntry("state", "CANCELLED")
                .containsEntry("version", 1).containsEntry("startAt", body(booked).get("startAt"))
                .containsEntry("endAt", body(booked).get("endAt")).containsEntry("timezone", "Europe/Paris")
                .containsEntry("cancellationReason", REASON).containsEntry("schedulingReason", "Synthetic follow-up");
        assertThat(body(get(scheduler, path("/appointments/" + id)))).isEqualTo(body(cancelled));
        assertThat(items(get(scheduler, path("/appointments?state=CANCELLED")))).singleElement()
                .satisfies(row -> assertThat(row).doesNotContainKeys("cancellationReason", "schedulingReason"));
        assertThat(items(get(portal, own(claire)))).singleElement().satisfies(row -> assertThat(row)
                .containsEntry("state", "CANCELLED").containsEntry("version", 1).doesNotContainKey("cancellationReason"));
        assertThat(items(get(portal, path("/slots")))).hasSize(2);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED' AND resource_version=1")).isEqualTo(1);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("idempotency_receipt", " AND operation='cancelAppointment'")).isEqualTo(1);
        assertThat(count("appointment", " AND state='CANCELLED' AND cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL"))
                .isEqualTo(1);
        // The reason is protected: it never enters the audit metadata or the outbox payload.
        assertThat(count("audit_event", " AND safe_metadata::text LIKE '%cancellation reason%'")).isZero();
        assertThat(count("outbox_event", " AND safe_payload::text LIKE '%cancellation reason%'")).isZero();

        var rebooked = post(scheduler, path("/appointments"), key(), booking(louis, nora, start));
        assertThat(code(rebooked)).isEqualTo(201);
    }

    @Test
    void linkedPatientCancelsOnlyOwnAppointmentWithoutSeeingTheStaffReason() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        var cancelled = cancel(portal, own(claire) + "/" + id + "/cancel", key(), "\"0\"", REASON);
        assertThat(code(cancelled)).isEqualTo(200);
        assertThat(body(cancelled)).containsEntry("state", "CANCELLED").containsEntry("version", 1)
                .doesNotContainKeys("cancellationReason", "patientDisplayName");
        assertThat(body(get(scheduler, path("/appointments/" + id)))).containsEntry("cancellationReason", REASON);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("idempotency_receipt", " AND operation='cancelOwnAppointment'")).isEqualTo(1);
    }

    @Test
    void refusalsLeaveTheBookingAndEveryEffectUnchanged() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        String url = path("/appointments/" + id + "/cancel");
        assertThat(code(cancel(scheduler, url, key(), null, REASON))).isEqualTo(428);
        for (String malformed : List.of("0", "W/\"0\"", "\"0\", \"1\"", "\"-1\"", "\"99999999999999999999\"")) {
            assertThat(code(cancel(scheduler, url, key(), malformed, REASON))).as(malformed).isEqualTo(400);
        }
        assertThat(body(cancel(scheduler, url, key(), "\"7\"", REASON))).containsEntry("code", "STALE_VERSION");
        assertThat(code(cancel(scheduler, url, "short", "\"0\"", REASON))).isEqualTo(400);
        for (String reason : new String[] {" ", "", "Synthetic\u0000note", "x".repeat(1001)}) {
            assertThat(code(cancel(scheduler, url, key(), "\"0\"", reason))).as("reason length " + reason.length())
                    .isEqualTo(400);
        }
        var control = cancel(scheduler, url, key(), "\"0\"", "Synthetic\u0001note");
        assertThat(body(control)).containsEntry("code", "VALIDATION_FAILED");
        assertThat((List<?>) body(control).get("fieldErrors")).isNotEmpty();
        for (String invisible : List.of("\u00a0", "\u200b\u200d", "\u00a0\ufeff\u2007")) {
            var refused = cancel(scheduler, url, key(), "\"0\"", invisible);
            assertThat(code(refused)).as("invisible reason").isEqualTo(400);
            assertThat(body(refused)).containsEntry("code", "INVALID_PARAMETER");
        }
        assertThat(code(cancel(scheduler, url, key(), "\"0\"", "x".repeat(1000)))).isEqualTo(200);
        var again = cancel(scheduler, url, key(), "\"1\"", REASON);
        assertThat(code(again)).isEqualTo(422);
        assertThat(body(again)).containsEntry("code", "APPOINTMENT_NOT_CANCELLABLE");
        assertThat(body(cancel(scheduler, url, key(), "\"0\"", REASON))).containsEntry("code", "STALE_VERSION");
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("appointment", " AND version=1")).isEqualTo(1);
    }

    @Test
    void terminalCheckedInAndElapsedAppointmentsAreRefused() throws Exception {
        for (String state : List.of("CHECKED_IN", "COMPLETED", "NO_SHOW")) {
            UUID id = insertAppointment(state, start.plus(10, ChronoUnit.DAYS), claire);
            var refused = cancel(scheduler, path("/appointments/" + id + "/cancel"), key(), "\"0\"", REASON);
            assertThat(body(refused)).as(state).containsEntry("code", "APPOINTMENT_NOT_CANCELLABLE");
        }
        UUID elapsed = insertAppointment("BOOKED", Instant.now().minusSeconds(60), louis);
        var refused = cancel(scheduler, path("/appointments/" + elapsed + "/cancel"), key(), "\"0\"", REASON);
        assertThat(code(refused)).isEqualTo(422);
        assertThat(body(refused)).containsEntry("code", "CANCELLATION_CUTOFF");
        var ownRefused = cancel(otherPortal, own(louis) + "/" + elapsed + "/cancel", key(), "\"0\"", REASON);
        assertThat(body(ownRefused)).containsEntry("code", "CANCELLATION_CUTOFF");
        assertThat(count("appointment", " AND state='BOOKED' AND version=0")).isEqualTo(1);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED'")).isZero();
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CANCELLED'")).isZero();
        assertThat(count("idempotency_receipt", " AND operation LIKE 'cancel%'")).isZero();
    }

    @Test
    void hiddenForeignAndUnauthorizedRequestsHaveNoBusinessEffect() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        String louisId = (String) body(post(scheduler, path("/appointments"), key(),
                booking(louis, nora, start.plus(30, ChronoUnit.MINUTES)))).get("id");
        String url = path("/appointments/" + id + "/cancel");
        assertThat(code(cancel(administrator, url, key(), "\"0\"", REASON))).isEqualTo(403);
        assertThat(code(cancel(portal, url, key(), "\"0\"", REASON))).isEqualTo(404);
        assertThat(code(cancel(foreignScheduler, url, key(), "\"0\"", REASON))).isEqualTo(404);
        assertThat(code(cancel(scheduler, path("/appointments/" + UUID.randomUUID() + "/cancel"), key(), "\"0\"", REASON)))
                .isEqualTo(404);
        assertThat(code(cancel(portal, own(claire) + "/" + louisId + "/cancel", key(), "\"0\"", REASON))).isEqualTo(404);
        assertThat(code(cancel(portal, own(louis) + "/" + louisId + "/cancel", key(), "\"0\"", REASON))).isEqualTo(404);
        assertThat(code(cancel(otherPortal, own(louis) + "/" + id + "/cancel", key(), "\"0\"", REASON))).isEqualTo(404);
        assertThat(code(cancel(scheduler, "/api/v1/practices/" + foreign + "/appointments/" + id + "/cancel", key(), "\"0\"", REASON)))
                .isEqualTo(404);
        var noCsrf = client().post().uri(url).header(HttpHeaders.COOKIE, scheduler).header("Idempotency-Key", key())
                .header(HttpHeaders.IF_MATCH, "\"0\"").contentType(MediaType.APPLICATION_JSON).body(Map.of("reason", REASON))
                .retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(Map.class);
        assertThat(code(noCsrf)).isEqualTo(403);
        executeAsOwner("UPDATE portal_link SET state='REVOKED' WHERE account_id='" + portalAccount + "'");
        assertThat(code(cancel(portal, own(claire) + "/" + id + "/cancel", key(), "\"0\"", REASON))).isEqualTo(404);
        assertThat(count("appointment", " AND state='BOOKED' AND version=0")).isEqualTo(2);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED'")).isZero();
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CANCELLED'")).isZero();
    }

    @Test
    void sameKeyReplayRecoversTheOutcomeAndAChangedRequestConflicts() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        String url = own(claire) + "/" + id + "/cancel";
        String key = key();
        var first = cancel(portal, url, key, "\"0\"", REASON);
        assertThat(code(first)).isEqualTo(200);
        var replay = cancel(portal, url, key, "\"0\"", REASON);
        assertThat(code(replay)).isEqualTo(200);
        assertThat(body(replay)).isEqualTo(body(first));
        assertThat(body(cancel(portal, url, key, "\"0\"", "Another synthetic reason"))).containsEntry("code", "IDEMPOTENCY_CONFLICT");
        assertThat(body(cancel(portal, url, key, "\"1\"", REASON))).containsEntry("code", "IDEMPOTENCY_CONFLICT");
        inPractice("UPDATE idempotency_receipt SET expires_at = clock_timestamp() WHERE operation = 'cancelOwnAppointment'");
        var expiredReplay = cancel(portal, url, key, "\"0\"", REASON);
        assertThat(code(expiredReplay)).isEqualTo(412);
        assertThat(body(expiredReplay)).containsEntry("code", "STALE_VERSION");
        var expiredChanged = cancel(portal, url, key, "\"1\"", REASON);
        assertThat(code(expiredChanged)).isEqualTo(422);
        assertThat(body(expiredChanged)).containsEntry("code", "APPOINTMENT_NOT_CANCELLABLE");
        assertThat(count("idempotency_receipt", " AND operation='cancelOwnAppointment' AND expires_at <= clock_timestamp()")).isEqualTo(1);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("idempotency_receipt", " AND operation='cancelOwnAppointment'")).isEqualTo(1);
    }

    @Test
    void oldBookingReceiptReplaysTheTerminalAppointmentAfterCancellation() throws Exception {
        String bookingKey = key();
        var input = booking(claire, nora, start);
        var booked = post(portal, own(claire), bookingKey, input);
        String id = (String) body(booked).get("id");
        assertThat(code(cancel(scheduler, path("/appointments/" + id + "/cancel"), key(), "\"0\"", REASON))).isEqualTo(200);
        var replay = post(portal, own(claire), bookingKey, input);
        assertThat(body(replay)).containsEntry("id", id).containsEntry("state", "CANCELLED").containsEntry("version", 1);
        assertThat(count("appointment")).isEqualTo(1);
    }

    @Test
    void concurrentCancellationsHaveOneWinnerAndOneStaleLoser() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        String staffCsrf = csrf(scheduler);
        String portalCsrf = csrf(portal);
        var synchronize = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var staff = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return cancel(scheduler, path("/appointments/" + id + "/cancel"), key(), "\"0\"", REASON, staffCsrf);
            });
            var patient = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return cancel(portal, own(claire) + "/" + id + "/cancel", key(), "\"0\"", REASON, portalCsrf);
            });
            var results = List.of(staff.get(15, TimeUnit.SECONDS), patient.get(15, TimeUnit.SECONDS));
            assertThat(results).extracting(CancellationHttpTest::code).containsExactlyInAnyOrder(200, 412);
        }
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CANCELLED'")).isEqualTo(1);
        assertThat(count("appointment", " AND state='CANCELLED' AND version=1")).isEqualTo(1);
    }

    @Test
    void aBookingRacingTheCancellationOfTheSameIntervalNeverOverlapsAnActiveAppointment() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        String staffCsrf = csrf(scheduler);
        var synchronize = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var cancelling = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return cancel(scheduler, path("/appointments/" + id + "/cancel"), key(), "\"0\"", REASON, staffCsrf);
            });
            var booking = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return post(scheduler, path("/appointments"), key(), booking(louis, nora, start), staffCsrf);
            });
            assertThat(code(cancelling.get(15, TimeUnit.SECONDS))).isEqualTo(200);
            assertThat(code(booking.get(15, TimeUnit.SECONDS))).isIn(201, 409);
        }
        assertThat(count("appointment", " AND state IN ('BOOKED','CHECKED_IN')")).isLessThanOrEqualTo(1);
        // After the commit the released interval is bookable by the first eligible request.
        var after = post(scheduler, path("/appointments"), key(), booking(louis, nora, start));
        assertThat(code(after)).isIn(201, 409);
        assertThat(count("appointment", " AND state IN ('BOOKED','CHECKED_IN') AND start_at='" + start + "'")).isEqualTo(1);
    }

    @Test
    void failedSideEffectsRollBackTheCancellation() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        String key = key();
        for (String table : List.of("audit_event", "outbox_event", "idempotency_receipt")) {
            executeAsOwner("ALTER TABLE " + table + " ADD CONSTRAINT test_cancel_side_effect_failure "
                    + "CHECK (practice_id <> '" + practice + "' OR " + (table.equals("idempotency_receipt")
                    ? "operation <> 'cancelAppointment'" : "event_type <> 'APPOINTMENT_CANCELLED'") + ") NOT VALID");
            try {
                assertThat(code(cancel(scheduler, path("/appointments/" + id + "/cancel"), key, "\"0\"", REASON))).isEqualTo(500);
                assertThat(count("appointment", " AND state='BOOKED' AND version=0 AND cancellation_reason IS NULL")).isEqualTo(1);
                assertThat(count("audit_event", " AND event_type='APPOINTMENT_CANCELLED'")).isZero();
                assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CANCELLED'")).isZero();
                assertThat(count("idempotency_receipt", " AND operation LIKE 'cancel%'")).isZero();
            } finally {
                executeAsOwner("ALTER TABLE " + table + " DROP CONSTRAINT test_cancel_side_effect_failure");
            }
        }
        assertThat(code(cancel(scheduler, path("/appointments/" + id + "/cancel"), key, "\"0\"", REASON))).isEqualTo(200);
    }

    @Test
    void invisibleFormatCharactersInsideVisibleTextAreKept() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        String reason = "👩\u200d⚕️ suivi annulé";
        var cancelled = cancel(scheduler, path("/appointments/" + id + "/cancel"), key(), "\"0\"", reason);
        assertThat(code(cancelled)).isEqualTo(200);
        assertThat(body(get(scheduler, path("/appointments/" + id)))).containsEntry("cancellationReason", reason);
    }

    @Test
    void replayIsBoundToTheAppointmentAndFollowsCurrentAccess() throws Exception {
        String first = (String) body(book(claire, start)).get("id");
        String second = (String) body(book(claire, start.plus(30, ChronoUnit.MINUTES))).get("id");
        String key = key();
        String url = own(claire) + "/" + first + "/cancel";
        assertThat(code(cancel(portal, url, key, "\"0\"", REASON))).isEqualTo(200);
        // The same key for another appointment of the same record is a changed request.
        assertThat(body(cancel(portal, own(claire) + "/" + second + "/cancel", key, "\"0\"", REASON)))
                .containsEntry("code", "IDEMPOTENCY_CONFLICT");
        assertThat(count("appointment", " AND id='" + second + "' AND state='BOOKED'")).isEqualTo(1);
        // A revoked link gets the generic refusal even for a committed receipt.
        executeAsOwner("UPDATE portal_link SET state='REVOKED' WHERE account_id='" + portalAccount + "'");
        assertThat(code(cancel(portal, url, key, "\"0\"", REASON))).isEqualTo(404);
    }

    @Test
    void aBookingConflictsUntilTheCancellationCommitsThenTheFirstEligibleBookingWins() throws Exception {
        String id = (String) body(book(claire, start)).get("id");
        try (var connection = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), POSTGRES_CONTAINER.getUsername(),
                POSTGRES_CONTAINER.getPassword()); var statement = connection.createStatement()) {
            connection.setAutoCommit(false);
            statement.execute("SELECT set_config('etaye.practice_id','" + practice + "',true)");
            statement.executeUpdate("UPDATE appointment SET state='CANCELLED', version=1, cancellation_reason='x', "
                    + "cancelled_at=clock_timestamp() WHERE id='" + id + "'");
            // The cancellation is not committed yet: the interval is still active for every other transaction.
            assertThat(body(post(scheduler, path("/appointments"), key(), booking(louis, nora, start))))
                    .containsEntry("code", "SLOT_CONFLICT");
            connection.commit();
        }
        assertThat(code(post(scheduler, path("/appointments"), key(), booking(louis, nora, start)))).isEqualTo(201);
        assertThat(count("appointment", " AND state IN ('BOOKED','CHECKED_IN') AND start_at='" + start + "'")).isEqualTo(1);
    }

    private ResponseEntity<?> book(UUID record, Instant from) {
        return post(scheduler, path("/appointments"), key(), booking(record, nora, from));
    }

    private UUID insertAppointment(String state, Instant from, UUID record) {
        UUID id = UUID.randomUUID();
        inPractice("INSERT INTO appointment (id, practice_id, record_id, practitioner_id, start_at, end_at, timezone, state) "
                + "VALUES ('%s','%s','%s','%s','%s','%s','Europe/Paris','%s')".formatted(id, practice, record, nora, from,
                from.plus(30, ChronoUnit.MINUTES), state));
        return id;
    }

    private UUID practitioner(String name) {
        UUID account = createAccountAsOwner(email(), name);
        UUID membership = createMembershipAsOwner(account, practice, "ACTIVE", new String[] {"SCHEDULE_MANAGE"});
        UUID id = UUID.randomUUID();
        inPractice("INSERT INTO practitioner (id, practice_id, membership_id, display_name) VALUES ('%s','%s','%s','%s')"
                .formatted(id, practice, membership, name));
        return id;
    }

    private UUID patient(String firstName) {
        UUID patient = UUID.randomUUID();
        UUID record = UUID.randomUUID();
        inPractice("""
                INSERT INTO patient (id,practice_id,first_name,last_name,date_of_birth) VALUES ('%s','%s','%s','Test','1978-04-18');
                INSERT INTO patient_record (id,practice_id,patient_id) VALUES ('%s','%s','%s')
                """.formatted(patient, practice, firstName, record, practice, patient));
        return record;
    }

    private void link(UUID account, UUID record) {
        executeAsOwner("INSERT INTO portal_link (account_id, practice_id, record_id, verified_by, state) VALUES ('%s','%s','%s','%s','ACTIVE')"
                .formatted(account, practice, record, schedulerAccount));
    }

    private void offer(UUID profile, Instant from) {
        inPractice("INSERT INTO schedule_slot (practice_id, practitioner_id, start_at, end_at) VALUES ('%s','%s','%s','%s')"
                .formatted(practice, profile, from, from.plus(30, ChronoUnit.MINUTES)));
    }

    private void inPractice(String sql) {
        executeAsOwner("BEGIN; SELECT set_config('etaye.practice_id','" + practice + "',true); " + sql + "; COMMIT;");
    }

    private String path(String suffix) { return "/api/v1/practices/" + practice + suffix; }
    private String own(UUID record) { return "/api/v1/portal/practices/" + practice + "/records/" + record + "/appointments"; }
    private static String key() { return UUID.randomUUID().toString(); }
    private static String email() { return UUID.randomUUID() + "@example.test"; }

    private static Map<String, String> booking(UUID record, UUID profile, Instant from) {
        return Map.of("recordId", record.toString(), "practitionerId", profile.toString(), "startAt", from.toString(),
                "endAt", from.plus(30, ChronoUnit.MINUTES).toString(), "timezone", "Europe/Paris", "schedulingReason", "Synthetic follow-up");
    }

    private RestClient client() { return RestClient.create("http://localhost:" + port); }
    private static int code(ResponseEntity<?> response) { return response.getStatusCode().value(); }
    @SuppressWarnings("unchecked")
    private static Map<String,Object> body(ResponseEntity<?> response) { return (Map<String,Object>) response.getBody(); }
    @SuppressWarnings("unchecked")
    private static List<Map<String,Object>> items(ResponseEntity<?> response) { return (List<Map<String,Object>>) body(response).get("items"); }

    private String csrf(String cookie) { return (String) body(get(cookie, "/api/v1/csrf")).get("token"); }
    private ResponseEntity<?> get(String cookie, String uri) {
        return client().get().uri(uri).header(HttpHeaders.COOKIE, cookie).retrieve()
                .onStatus(status -> true, (_, _) -> {}).toEntity(Map.class);
    }
    private ResponseEntity<?> post(String cookie, String uri, String key, Map<String,String> payload) {
        return post(cookie, uri, key, payload, csrf(cookie));
    }
    private ResponseEntity<?> post(String cookie, String uri, String key, Map<String,String> payload, String csrf) {
        return client().method(HttpMethod.POST).uri(uri).header(HttpHeaders.COOKIE, cookie)
                .header("X-CSRF-TOKEN", csrf).header("Idempotency-Key", key).contentType(MediaType.APPLICATION_JSON)
                .body(payload).retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(Map.class);
    }
    private ResponseEntity<?> cancel(String cookie, String uri, String key, String ifMatch, String reason) {
        return cancel(cookie, uri, key, ifMatch, reason, csrf(cookie));
    }
    private ResponseEntity<?> cancel(String cookie, String uri, String key, String ifMatch, String reason, String csrf) {
        var request = client().method(HttpMethod.POST).uri(uri).header(HttpHeaders.COOKIE, cookie)
                .header("X-CSRF-TOKEN", csrf).header("Idempotency-Key", key).contentType(MediaType.APPLICATION_JSON);
        if (ifMatch != null) request = request.header(HttpHeaders.IF_MATCH, ifMatch);
        return request.body(Map.of("reason", reason)).retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(Map.class);
    }

    private long count(String table) throws Exception { return count(table, ""); }
    private long count(String table, String extra) throws Exception {
        try (var connection = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), POSTGRES_CONTAINER.getUsername(),
                POSTGRES_CONTAINER.getPassword()); var statement = connection.createStatement();
             var result = statement.executeQuery("SELECT count(*) FROM " + table + " WHERE practice_id='" + practice + "'" + extra)) {
            result.next();
            return result.getLong(1);
        }
    }
}
