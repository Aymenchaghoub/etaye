package dev.aymen.etaye.scheduling;

import dev.aymen.etaye.AbstractPostgresTest;
import dev.aymen.etaye.TestSessionHelper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class BookingHttpTest extends AbstractPostgresTest {

    @LocalServerPort private int port;
    @Autowired private TestSessionHelper sessions;
    private UUID practice;
    private UUID foreign;
    private UUID claire;
    private UUID louis;
    private UUID nora;
    private UUID sami;
    private UUID portalAccount;
    private Instant start;
    private String scheduler;
    private String administrator;
    private String portal;

    @BeforeEach
    void fixture() {
        practice = createPracticeAsOwner("Synthetic practice A");
        foreign = createPracticeAsOwner("Synthetic practice B");
        UUID schedulerAccount = createAccountAsOwner(email(), "Mila Dubois");
        createMembershipAsOwner(schedulerAccount, practice, "ACTIVE", new String[] {"SCHEDULE_MANAGE", "PATIENT_REGISTER"});
        scheduler = sessions.createSessionCookie(schedulerAccount);
        UUID adminAccount = createAccountAsOwner(email(), "Test administrator");
        createMembershipAsOwner(adminAccount, practice, "ACTIVE", new String[] {"TEAM_MANAGE"});
        administrator = sessions.createSessionCookie(adminAccount);
        portalAccount = createAccountAsOwner(email(), "Claire Martin");
        portal = sessions.createSessionCookie(portalAccount);
        claire = patient("Claire");
        louis = patient("Louis");
        start = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
        nora = practitioner("Dr Nora Lefebvre");
        sami = practitioner("Dr Sami Rahmani");
        for (UUID id : List.of(nora, sami)) {
            offer(id, start, start.plus(30, ChronoUnit.MINUTES));
            offer(id, start.plus(30, ChronoUnit.MINUTES), start.plus(60, ChronoUnit.MINUTES));
        }
        executeAsOwner("INSERT INTO portal_link (account_id, practice_id, record_id, verified_by, state) VALUES ('%s','%s','%s','%s','ACTIVE')"
                .formatted(portalAccount, practice, claire, schedulerAccount));
    }

    @Test
    void staffAndPortalReadOnlyTheirProjectionAndUseExactOffers() throws Exception {
        var slotPage = get(portal, path("/slots"));
        assertThat(code(slotPage)).isEqualTo(200);
        assertThat(body(slotPage)).containsEntry("timezone", "Europe/Paris");
        assertThat(items(slotPage)).hasSize(4).allSatisfy(row -> assertThat(row).doesNotContainKeys("recordId", "patientDisplayName"));
        assertThat(items(get(portal, path("/practitioners")))).hasSize(2)
                .allSatisfy(row -> assertThat(row.keySet()).containsExactlyInAnyOrder("id", "displayName"));
        assertThat(items(get(portal, "/api/v1/account/portal-links"))).singleElement()
                .satisfies(row -> assertThat(row).containsEntry("recordId", claire.toString()));
        assertThat(items(get(administrator, "/api/v1/account/portal-links"))).isEmpty();

        var result = post(scheduler, path("/appointments"), key(), booking(claire, nora, start));
        assertThat(code(result)).isEqualTo(201);
        assertThat(result.getHeaders().getETag()).isEqualTo("\"0\"");
        assertThat(body(result)).containsEntry("state", "BOOKED").containsEntry("patientDisplayName", "Claire Test");
        String appointment = (String) body(result).get("id");
        assertThat(body(get(scheduler, path("/appointments/" + appointment)))).isEqualTo(body(result));
        assertThat(items(get(scheduler, path("/appointments?state=BOOKED")))).singleElement()
                .satisfies(row -> assertThat(row).doesNotContainKey("schedulingReason"));
        assertThat(items(get(portal, own(claire)))).singleElement()
                .satisfies(row -> assertThat(row).containsEntry("id", appointment).doesNotContainKey("patientDisplayName"));
        assertThat(items(get(portal, path("/slots")))).hasSize(3);
        assertThat(count("appointment")).isEqualTo(1);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_BOOKED'")).isEqualTo(1);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_BOOKED'")).isEqualTo(1);
        assertThat(count("idempotency_receipt")).isEqualTo(1);
        assertThat(code(post(portal, own(claire), key(), booking(claire, nora, start.plus(30, ChronoUnit.MINUTES))))).isEqualTo(201);
        assertThat(count("appointment")).isEqualTo(2);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void concurrentStaffAndPortalRequestsHaveOneWinner(boolean sameRecord) throws Exception {
        String staffCsrf = csrf(scheduler);
        String portalCsrf = csrf(portal);
        var synchronize = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var staff = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return post(scheduler, path("/appointments"), key(), booking(sameRecord ? claire : louis, nora, start), staffCsrf);
            });
            var patient = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return post(portal, own(claire), key(), booking(claire, sameRecord ? sami : nora, start), portalCsrf);
            });
            var results = List.of(staff.get(15, TimeUnit.SECONDS), patient.get(15, TimeUnit.SECONDS));
            assertThat(results).extracting(BookingHttpTest::code).containsExactlyInAnyOrder(201, 409);
            assertThat(body(results.stream().filter(row -> code(row) == 409).findFirst().orElseThrow()))
                    .containsEntry("code", sameRecord ? "PATIENT_OVERLAP" : "SLOT_CONFLICT");
        }
        assertThat(count("appointment")).isEqualTo(1);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_BOOKED'")).isEqualTo(1);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_BOOKED'")).isEqualTo(1);
        assertThat(count("idempotency_receipt")).isEqualTo(1);
    }

    @Test
    void patientOverlapAndIdempotencyAreDistinct() throws Exception {
        String key = key();
        var original = booking(claire, nora, start);
        var first = post(portal, own(claire), key, original);
        assertThat(code(first)).isEqualTo(201);
        inPractice("UPDATE idempotency_receipt SET expires_at = clock_timestamp() - interval '1 hour' WHERE practice_id='" + practice + "'");
        assertThat(body(post(portal, own(claire), key, original))).containsEntry("id", body(first).get("id"));
        assertThat(body(post(portal, own(claire), key, booking(claire, sami, start)))).containsEntry("code", "IDEMPOTENCY_CONFLICT");
        assertThat(body(post(scheduler, path("/appointments"), key(), booking(claire, sami, start)))).containsEntry("code", "PATIENT_OVERLAP");
        assertThat(body(post(scheduler, path("/appointments"), key(), original))).containsEntry("code", "SLOT_CONFLICT");
        assertThat(count("appointment")).isEqualTo(1);
    }

    @Test
    void failedSideEffectsRollBackTheAppointmentAuditOutboxAndReceipt() throws Exception {
        String key = key();
        var input = booking(claire, nora, start);
        for (String table : List.of("audit_event", "outbox_event", "idempotency_receipt")) {
            executeAsOwner("ALTER TABLE " + table + " ADD CONSTRAINT test_booking_side_effect_failure "
                    + "CHECK (practice_id <> '" + practice + "') NOT VALID");
            try {
                assertThat(code(post(scheduler, path("/appointments"), key, input))).isEqualTo(500);
                assertThat(count("appointment")).isZero();
                assertThat(count("audit_event", " AND event_type='APPOINTMENT_BOOKED'")).isZero();
                assertThat(count("outbox_event", " AND event_type='APPOINTMENT_BOOKED'")).isZero();
                assertThat(count("idempotency_receipt")).isZero();
            } finally {
                executeAsOwner("ALTER TABLE " + table + " DROP CONSTRAINT test_booking_side_effect_failure");
            }
        }
        assertThat(code(post(scheduler, path("/appointments"), key, input))).isEqualTo(201);
        assertThat(count("appointment")).isEqualTo(1);
    }

    @Test
    void revocationAndForeignSelectorsKeepExistenceHidden() throws Exception {
        var original = booking(claire, nora, start);
        assertThat(code(get(administrator, path("/slots")))).isEqualTo(403);
        assertThat(code(get(portal, "/api/v1/practices/" + foreign + "/slots"))).isEqualTo(404);
        assertThat(code(get(portal, path("/appointments")))).isEqualTo(404);
        assertThat(code(get(portal, own(louis)))).isEqualTo(404);
        assertThat(code(post(portal, own(claire), key(), booking(louis, nora, start)))).isEqualTo(404);
        assertThat(code(post(scheduler, path("/appointments"), key(), booking(claire, UUID.randomUUID(), start)))).isEqualTo(404);
        assertThat(code(post(scheduler, path("/appointments"), key(), booking(UUID.randomUUID(), nora, start)))).isEqualTo(404);
        String key = key();
        assertThat(code(post(portal, own(claire), key, original))).isEqualTo(201);
        executeAsOwner("UPDATE portal_link SET state='REVOKED' WHERE account_id='" + portalAccount + "'");
        assertThat(code(post(portal, own(claire), key, original))).isEqualTo(404);
        assertThat(items(get(portal, "/api/v1/account/portal-links"))).isEmpty();
        assertThat(count("appointment")).isEqualTo(1);
    }

    @Test
    void invalidOffersAndCrossScopeCursorsHaveNoBusinessEffect() throws Exception {
        var noCsrf = client().post().uri(path("/appointments")).header(HttpHeaders.COOKIE, scheduler)
                .header("Idempotency-Key", key()).contentType(MediaType.APPLICATION_JSON).body(booking(claire, nora, start))
                .retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(Map.class);
        assertThat(code(noCsrf)).isEqualTo(403);
        assertThat(body(post(scheduler, path("/appointments"), key(), booking(claire, nora, start.plusSeconds(60)))))
                .containsEntry("code", "INVALID_OFFER");
        var wrongZone = new HashMap<>(booking(claire, nora, start));
        wrongZone.put("timezone", "UTC");
        assertThat(code(post(scheduler, path("/appointments"), key(), wrongZone))).isEqualTo(422);
        var distant = new HashMap<>(booking(claire, nora, start));
        distant.put("startAt", "+10000-01-01T00:00:00Z");
        distant.put("endAt", "+10000-01-01T00:30:00Z");
        assertThat(code(post(scheduler, path("/appointments"), key(), distant))).isEqualTo(422);
        var invalidReason = new HashMap<>(booking(claire, nora, start));
        invalidReason.put("schedulingReason", " ");
        assertThat(code(post(scheduler, path("/appointments"), key(), invalidReason))).isEqualTo(400);
        invalidReason.put("schedulingReason", "Synthetic\u0000note");
        assertThat(code(post(scheduler, path("/appointments"), key(), invalidReason))).isEqualTo(400);
        assertThat(code(post(scheduler, path("/appointments"), key(), booking(claire, nora, start.plusNanos(1))))).isEqualTo(422);
        assertThat(code(post(scheduler, path("/appointments"), key(), booking(claire, nora, start.minus(4, ChronoUnit.DAYS))))).isEqualTo(422);
        assertThat(code(post(scheduler, path("/appointments"), "short", wrongZone))).isEqualTo(400);
        assertThat(code(get(scheduler, path("/slots?limit=0")))).isEqualTo(400);
        assertThat(code(get(scheduler, path("/slots?from=2030-01-31T00:00:00Z&to=2030-01-01T00:00:00Z")))).isEqualTo(400);
        assertThat(items(get(scheduler, path("/slots?from=" + start + "&practitionerId=" + nora)))).hasSize(2);
        assertThat(items(get(scheduler, path("/slots?to=" + start)))).isEmpty();
        assertThat(code(get(scheduler, path("/appointments?state=UNKNOWN")))).isEqualTo(400);
        assertThat(code(get(scheduler, path("/appointments/" + UUID.randomUUID())))).isEqualTo(404);
        String cursor = (String) body(get(scheduler, path("/slots?limit=1"))).get("nextCursor");
        assertThat(cursor).isNotEmpty();
        assertThat(items(get(scheduler, path("/slots?limit=1&cursor=" + cursor)))).hasSize(1);
        assertThat(code(get(portal, path("/slots?limit=1&cursor=" + cursor)))).isEqualTo(400);
        assertThat(count("appointment")).isZero();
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

    private void offer(UUID profile, Instant from, Instant to) {
        inPractice("INSERT INTO schedule_slot (practice_id, practitioner_id, start_at, end_at) VALUES ('%s','%s','%s','%s')"
                .formatted(practice, profile, from, to));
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
