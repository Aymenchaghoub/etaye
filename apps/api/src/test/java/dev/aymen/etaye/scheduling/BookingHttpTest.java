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
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class BookingHttpTest extends AbstractPostgresTest {

    private static final String CONFIRMED = "{\"attendanceConfirmed\":true}";
    private static final String DECLINED = "{\"attendanceConfirmed\":false}";

    @LocalServerPort private int port;
    @Autowired private TestSessionHelper sessions;
    private UUID practice;
    private UUID foreign;
    private UUID claire;
    private UUID louis;
    private UUID nora;
    private UUID sami;
    private UUID portalAccount;
    private UUID schedulerAccount;
    private UUID noraAccount;
    private Instant start;
    private String scheduler;
    private String administrator;
    private String portal;

    @BeforeEach
    void fixture() {
        practice = createPracticeAsOwner("Synthetic practice A");
        foreign = createPracticeAsOwner("Synthetic practice B");
        schedulerAccount = createAccountAsOwner(email(), "Mila Dubois");
        createMembershipAsOwner(schedulerAccount, practice, "ACTIVE", new String[] {"SCHEDULE_MANAGE"});
        scheduler = sessions.createSessionCookie(schedulerAccount);
        UUID adminAccount = createAccountAsOwner(email(), "Test administrator");
        createMembershipAsOwner(adminAccount, practice, "ACTIVE", new String[] {"TEAM_MANAGE"});
        administrator = sessions.createSessionCookie(adminAccount);
        portalAccount = createAccountAsOwner(email(), "Claire Martin");
        portal = sessions.createSessionCookie(portalAccount);
        claire = patient("Claire");
        louis = patient("Louis");
        start = Instant.now().plus(2, ChronoUnit.DAYS).truncatedTo(ChronoUnit.MINUTES);
        noraAccount = createAccountAsOwner(email(), "Dr Nora Lefebvre");
        nora = practitioner(noraAccount, "Dr Nora Lefebvre", "SCHEDULE_MANAGE");
        sami = practitioner(createAccountAsOwner(email(), "Dr Sami Rahmani"), "Dr Sami Rahmani", "SCHEDULE_MANAGE");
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
        assertThat(body(post(portal, own(claire), key, original))).containsEntry("id", body(first).get("id"));
        assertProblem(post(portal, own(claire), key, booking(claire, sami, start)), 409, "IDEMPOTENCY_CONFLICT");
        inPractice("UPDATE idempotency_receipt SET expires_at = clock_timestamp() WHERE operation = 'bookOwnAppointment'");
        assertProblem(post(portal, own(claire), key, original), 409, "SLOT_CONFLICT");
        assertProblem(post(portal, own(claire), key, booking(claire, sami, start)), 409, "PATIENT_OVERLAP");
        assertThat(count("idempotency_receipt", " AND expires_at <= clock_timestamp()")).isEqualTo(1);
        assertThat(body(post(scheduler, path("/appointments"), key(), booking(claire, sami, start)))).containsEntry("code", "PATIENT_OVERLAP");
        assertThat(body(post(scheduler, path("/appointments"), key(), original))).containsEntry("code", "SLOT_CONFLICT");
        assertThat(count("appointment")).isEqualTo(1);
    }

    @Test
    void concurrentReuseOfAnExpiredKeyCommitsOneReplacementAfterRollback() throws Exception {
        String key = key();
        var original = post(scheduler, path("/appointments"), key, booking(claire, nora, start));
        assertThat(code(original)).isEqualTo(201);
        inPractice("UPDATE idempotency_receipt SET expires_at = clock_timestamp() WHERE operation = 'bookAppointment'");
        var next = booking(claire, nora, start.plus(30, ChronoUnit.MINUTES));

        executeAsOwner("ALTER TABLE outbox_event ADD CONSTRAINT test_replacement_failure "
                + "CHECK (practice_id <> '" + practice + "') NOT VALID");
        try {
            assertThat(code(post(scheduler, path("/appointments"), key, next))).isEqualTo(500);
            assertThat(count("appointment")).isEqualTo(1);
            assertThat(count("idempotency_receipt", " AND expires_at <= clock_timestamp() AND response_appointment='"
                    + body(original).get("id") + "'")).isEqualTo(1);
        } finally {
            executeAsOwner("ALTER TABLE outbox_event DROP CONSTRAINT test_replacement_failure");
        }

        String csrf = csrf(scheduler);
        var barrier = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            java.util.concurrent.Callable<ResponseEntity<?>> retry = () -> {
                barrier.await(5, TimeUnit.SECONDS);
                return post(scheduler, path("/appointments"), key, next, csrf);
            };
            var first = workers.submit(retry);
            var second = workers.submit(retry);
            var results = List.of(first.get(15, TimeUnit.SECONDS), second.get(15, TimeUnit.SECONDS));
            assertThat(results).extracting(BookingHttpTest::code).containsExactly(201, 201);
            assertThat(body(results.getFirst())).isEqualTo(body(results.getLast()));
            assertThat(body(results.getFirst()).get("id")).isNotEqualTo(body(original).get("id"));
        }
        assertProblem(post(scheduler, path("/appointments"), key, booking(claire, nora, start)), 409, "IDEMPOTENCY_CONFLICT");
        assertThat(count("appointment")).isEqualTo(2);
        assertThat(count("audit_event", " AND event_type='APPOINTMENT_BOOKED'")).isEqualTo(2);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_BOOKED'")).isEqualTo(2);
        assertThat(count("idempotency_receipt")).isEqualTo(1);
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

    @Test
    void earlyArrivalAndLaterCompletionReplayTheOriginalOutcome() throws Exception {
        String id = bookForAttendance(claire, nora);
        String detailUri = path("/appointments/" + id);
        var original = body(get(scheduler, detailUri));
        long records = count("patient_record");
        long originalRecord = count("patient_record", " AND id='" + claire + "' AND version=0 AND record_revision=1");
        assertThat(originalRecord).isEqualTo(1);
        assertProblem(attendance(scheduler, id, "/no-show", key(), "\"0\"", "{\"reason\":\"Synthetic\"}"), 404, "NOT_FOUND");
        assertThat(body(get(scheduler, detailUri))).containsEntry("state", "BOOKED").containsEntry("version", 0);
        assertAttendanceEffects(0);
        String arrivalKey = key();
        var arrival = attendance(scheduler, id, "/check-in", arrivalKey, "\"0\"", null);
        assertOutcome(arrival, id, "CHECKED_IN", 1);
        var recordedArrival = body(arrival).get("recordedAt");
        assertThat(Instant.parse((String) recordedArrival)).isBefore(start);
        assertThat(body(get(scheduler, detailUri))).containsAllEntriesOf(Map.of(
                "recordId", original.get("recordId"), "practitionerId", original.get("practitionerId"),
                "startAt", original.get("startAt"), "endAt", original.get("endAt"), "timezone", original.get("timezone"),
                "schedulingReason", original.get("schedulingReason"), "state", "CHECKED_IN", "checkedInAt", recordedArrival))
                .doesNotContainKey("attendanceCompletedAt");
        assertThat(items(get(scheduler, path("/slots?practitionerId=" + nora)))).hasSize(1);
        assertProblem(attendance(scheduler, id, "/complete", key(), "\"1\"", CONFIRMED), 422, "ATTENDANCE_TOO_EARLY");

        // Move only the test interval to simulate the scheduled start passing between HTTP requests.
        moveToPast(id);
        String sameInterval = "INSERT INTO appointment (practice_id, record_id, practitioner_id, start_at, end_at, timezone) "
                + "SELECT practice_id, record_id, practitioner_id, start_at, end_at, timezone FROM appointment WHERE id='" + id + "'";
        assertThatThrownBy(() -> inPractice(sameInterval)).rootCause().hasMessageContaining("exclusion constraint");
        String practitioner = sessions.createSessionCookie(noraAccount);
        String completionKey = key();
        var completion = attendance(practitioner, id, "/complete", completionKey, "\"1\"", CONFIRMED);
        assertOutcome(completion, id, "COMPLETED", 2);
        var detail = get(scheduler, detailUri);
        assertThat(detail.getHeaders().getETag()).isEqualTo("\"2\"");
        assertThat(body(detail)).containsEntry("checkedInAt", recordedArrival)
                .containsEntry("attendanceCompletedAt", body(completion).get("recordedAt"))
                .containsEntry("updatedAt", body(completion).get("recordedAt"));
        assertThat(Instant.parse((String) body(completion).get("recordedAt")))
                .isAfterOrEqualTo(Instant.parse((String) body(detail).get("startAt")));

        var replay = attendance(scheduler, id, "/check-in", arrivalKey, "\"0\"", null);
        assertThat(body(replay)).isEqualTo(body(arrival));
        assertThat(replay.getHeaders().getETag()).isEqualTo("\"1\"");
        assertThat(body(attendance(practitioner, id, "/complete", completionKey, "\"1\"", CONFIRMED)))
                .isEqualTo(body(completion));
        assertProblem(attendance(practitioner, id, "/complete", completionKey, "\"1\"", DECLINED), 409, "IDEMPOTENCY_CONFLICT");
        assertProblem(attendance(scheduler, id, "/check-in", arrivalKey, "\"2\"", null), 409, "IDEMPOTENCY_CONFLICT");
        inPractice("UPDATE idempotency_receipt SET expires_at = clock_timestamp() - interval '1 hour'"
                + " WHERE operation = 'appointmentCheckIn'");
        assertProblem(attendance(scheduler, id, "/check-in", arrivalKey, "\"0\"", null), 412, "STALE_VERSION");
        assertProblem(attendance(scheduler, id, "/check-in", arrivalKey, "\"2\"", null), 422, "ATTENDANCE_NOT_ALLOWED");
        assertProblem(attendance(scheduler, id, "/check-in", key(), "\"0\"", null), 412, "STALE_VERSION");
        assertThat(items(get(scheduler, path("/appointments?state=COMPLETED")))).singleElement()
                .satisfies(row -> assertThat(row).doesNotContainKeys("checkedInAt", "attendanceCompletedAt"));
        assertThat(items(get(portal, own(claire)))).singleElement()
                .satisfies(row -> assertThat(row).containsEntry("state", "COMPLETED")
                        .doesNotContainKeys("checkedInAt", "attendanceCompletedAt", "patientDisplayName"));
        assertAttendanceEffects(2);
        assertThat(count("patient_record")).isEqualTo(records);
        assertThat(count("patient_record", " AND id='" + claire + "' AND version=0 AND record_revision=1")).isEqualTo(originalRecord);
        assertThat(count("audit_event", " AND actor_account_id='" + noraAccount
                + "' AND event_type='APPOINTMENT_ATTENDANCE_COMPLETED' AND resource_version=2")).isEqualTo(1);
        assertThat(count("outbox_event", " AND event_type='APPOINTMENT_CHECKED_IN' AND resource_version=1 AND safe_payload='{}'"))
                .isEqualTo(1);
        inPractice(sameInterval);
        assertThat(count("appointment", " AND state='BOOKED'")).isEqualTo(1);
    }

    @Test
    void attendanceValidatesExactInputAndPreservesLegacyStates() throws Exception {
        String id = bookForAttendance(claire, nora);
        assertProblem(attendance(scheduler, id, "/check-in", key(), null, null), 428, "PRECONDITION_REQUIRED");
        for (String invalid : List.of("0", "W/\"0\"", "\"0\",\"1\"", "\"9999999999999999999\"")) {
            assertProblem(attendance(scheduler, id, "/check-in", key(), invalid, null), 400, "INVALID_PARAMETER");
        }
        assertProblem(attendance(scheduler, id, "/check-in", "short", "\"0\"", null), 400, "INVALID_IDEMPOTENCY_KEY");
        assertProblem(attendance(scheduler, id, "/check-in", key(), "\"0\"", "{}"), 400, "INVALID_PARAMETER");
        assertProblem(attendance(scheduler, id, "/complete", key(), "\"0\"", null), 400, "MALFORMED_REQUEST");
        for (String invalid : List.of("{}", "{\"attendanceConfirmed\":\"true\"}",
                "{\"attendanceConfirmed\":true,\"reason\":\"Synthetic\"}", "[]", "null")) {
            assertThat(code(attendance(scheduler, id, "/complete", key(), "\"0\"", invalid))).isEqualTo(400);
        }
        assertProblem(attendance(scheduler, id, "/complete", key(), "\"0\"", DECLINED), 422, "ATTENDANCE_NOT_CONFIRMED");
        assertProblem(attendance(scheduler, id, "/complete", key(), "\"0\"", CONFIRMED), 422, "ATTENDANCE_TOO_EARLY");
        assertAttendanceEffects(0);

        moveToPast(id);
        var completed = attendance(scheduler, id, "/complete", key(), "\"0\"", CONFIRMED);
        assertOutcome(completed, id, "COMPLETED", 1);
        assertThat(body(get(scheduler, path("/appointments/" + id))))
                .doesNotContainKey("checkedInAt").containsEntry("attendanceCompletedAt", body(completed).get("recordedAt"));
        assertProblem(attendance(scheduler, id, "/check-in", key(), "\"1\"", null), 422, "ATTENDANCE_NOT_ALLOWED");
        String historical = bookForAttendance(louis, sami);
        for (String terminal : List.of("CANCELLED", "NO_SHOW", "COMPLETED")) {
            inPractice("UPDATE appointment SET state='" + terminal + "' WHERE id='" + historical + "'");
            assertThat(body(get(scheduler, path("/appointments/" + historical))))
                    .containsEntry("state", terminal).doesNotContainKeys("checkedInAt", "attendanceCompletedAt");
            assertProblem(attendance(scheduler, historical, "/check-in", key(), "\"0\"", null), 422, "ATTENDANCE_NOT_ALLOWED");
            assertProblem(attendance(scheduler, historical, "/complete", key(), "\"0\"", CONFIRMED), 422, "ATTENDANCE_NOT_ALLOWED");
        }
        assertAttendanceEffects(1);
    }

    @Test
    void currentCapabilityAndExactTargetAreRequiredBeforeReplaying() throws Exception {
        String id = bookForAttendance(claire, nora);
        String second = bookForAttendance(louis, sami);
        String key = key();
        UUID clinicalAccount = createAccountAsOwner(email(), "Synthetic clinical staff");
        practitioner(clinicalAccount, "Clinical practitioner", "CLINICAL_READ");
        var clinical = sessions.createSessionCookie(clinicalAccount);
        var suspended = sessions.createSessionCookie(createAccountWithGrant("SUSPENDED", "SCHEDULE_MANAGE"));
        assertProblem(attendance(administrator, id, "/check-in", key, "\"0\"", null), 403, "FORBIDDEN");
        assertProblem(attendance(clinical, id, "/check-in", key, "\"0\"", null), 403, "FORBIDDEN");
        assertThat(code(attendance(suspended, id, "/check-in", key, "\"0\"", null))).isIn(403, 404);
        assertProblem(attendance(portal, id, "/check-in", key, "\"0\"", null), 404, "NOT_FOUND");
        assertProblem(attendance(portal, second, "/check-in", key, "\"0\"", null), 404, "NOT_FOUND");
        assertProblem(attendanceRequest(scheduler, pathFor(foreign, id) + "/check-in", key, "\"0\"", null, csrf(scheduler)), 404, "NOT_FOUND");
        var noCsrf = attendanceRequest(scheduler, pathFor(practice, id) + "/check-in", key, "\"0\"", null, null);
        assertProblem(noCsrf, 403, "CSRF_REJECTED");
        assertProblem(attendanceRequest(null, pathFor(practice, id) + "/check-in", key, "\"0\"", null, null), 403, "CSRF_REJECTED");
        var anonymous = client().get().uri("/api/v1/csrf").retrieve().toEntity(Map.class);
        String anonymousCookie = anonymous.getHeaders().getFirst(HttpHeaders.SET_COOKIE).split(";", 2)[0];
        assertThat(code(attendanceRequest(anonymousCookie, pathFor(practice, id) + "/check-in", key, "\"0\"", null,
                (String) body(anonymous).get("token")))).isEqualTo(401);
        assertOutcome(attendance(scheduler, id, "/check-in", key, "\"0\"", null), id, "CHECKED_IN", 1);
        assertProblem(attendance(scheduler, UUID.randomUUID().toString(), "/check-in", key, "\"0\"", null), 404, "NOT_FOUND");
        assertProblem(attendance(scheduler, second, "/check-in", key, "\"0\"", null), 409, "IDEMPOTENCY_CONFLICT");
        executeAsOwner("UPDATE membership SET capabilities = ARRAY['CLINICAL_READ'] WHERE account_id = '%s' AND practice_id = '%s'"
                .formatted(schedulerAccount, practice));
        assertProblem(attendance(scheduler, id, "/check-in", key, "\"0\"", null), 403, "FORBIDDEN");
        assertAttendanceEffects(1);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void attendanceSerializesCompetingWritesAndCopiesOnlyTheIdenticalReceipt(boolean sameAttempt) throws Exception {
        String id = bookForAttendance(claire, nora);
        moveToPast(id);
        String key = key();
        String token = csrf(scheduler);
        String practitioner = sessions.createSessionCookie(noraAccount);
        String otherCookie = sameAttempt ? scheduler : practitioner;
        String otherToken = sameAttempt ? token : csrf(practitioner);
        String uri = pathFor(practice, id);
        var synchronize = new CyclicBarrier(2);
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return attendanceRequest(scheduler, uri + "/check-in", key, "\"0\"", null, token);
            });
            var second = workers.submit(() -> {
                synchronize.await(5, TimeUnit.SECONDS);
                return sameAttempt ? attendanceRequest(otherCookie, uri + "/check-in", key, "\"0\"", null, otherToken)
                        : attendanceRequest(otherCookie, uri + "/complete", key, "\"0\"", CONFIRMED, otherToken);
            });
            var left = first.get(15, TimeUnit.SECONDS);
            var right = second.get(15, TimeUnit.SECONDS);
            if (sameAttempt) {
                assertOutcome(left, id, "CHECKED_IN", 1);
                assertThat(body(right)).isEqualTo(body(left));
                assertThat(code(right)).isEqualTo(200);
            } else {
                assertThat(List.of(code(left), code(right))).containsExactlyInAnyOrder(200, 412);
                var won = code(left) == 200 ? left : right;
                assertOutcome(won, id, code(left) == 200 ? "CHECKED_IN" : "COMPLETED", 1);
                assertProblem(code(left) == 200 ? right : left, 412, "STALE_VERSION");
            }
        }
        assertAttendanceEffects(1);
    }

    @Test
    void attendanceRollsBackWhenAnyEffectCannotCommit() throws Exception {
        String id = bookForAttendance(claire, nora);
        String key = key();
        for (String table : List.of("audit_event", "outbox_event", "idempotency_receipt")) {
            executeAsOwner("ALTER TABLE " + table + " ADD CONSTRAINT test_attendance_failure "
                    + "CHECK (practice_id <> '" + practice + "') NOT VALID");
            try {
                assertProblem(attendance(scheduler, id, "/check-in", key, "\"0\"", null), 500, "INTERNAL_ERROR");
                var detail = get(scheduler, path("/appointments/" + id));
                assertThat(detail.getHeaders().getETag()).isEqualTo("\"0\"");
                assertThat(body(detail)).containsEntry("state", "BOOKED").doesNotContainKey("checkedInAt");
                assertAttendanceEffects(0);
            } finally {
                executeAsOwner("ALTER TABLE " + table + " DROP CONSTRAINT test_attendance_failure");
            }
        }
        assertOutcome(attendance(scheduler, id, "/check-in", key, "\"0\"", null), id, "CHECKED_IN", 1);
        assertAttendanceEffects(1);
    }

    private UUID practitioner(UUID account, String name, String... capabilities) {
        UUID membership = createMembershipAsOwner(account, practice, "ACTIVE", capabilities);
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

    private UUID createAccountWithGrant(String state, String capability) {
        UUID account = createAccountAsOwner(email(), "Synthetic staff");
        createMembershipAsOwner(account, practice, state, new String[] {capability});
        return account;
    }

    private String bookForAttendance(UUID record, UUID profile) {
        var result = post(scheduler, path("/appointments"), key(), booking(record, profile, start));
        assertThat(code(result)).isEqualTo(201);
        return (String) body(result).get("id");
    }

    private void moveToPast(String id) {
        inPractice("UPDATE appointment SET start_at=clock_timestamp()-interval '31 minutes',"
                + " end_at=clock_timestamp()-interval '1 minute' WHERE id='" + id + "'");
    }

    private void assertAttendanceEffects(int expected) throws Exception {
        String events = " AND event_type IN ('APPOINTMENT_CHECKED_IN', 'APPOINTMENT_ATTENDANCE_COMPLETED')";
        assertThat(count("audit_event", events)).isEqualTo(expected);
        assertThat(count("outbox_event", events)).isEqualTo(expected);
        assertThat(count("idempotency_receipt", " AND operation IN ('appointmentCheckIn', 'appointmentComplete')"))
                .isEqualTo(expected);
    }

    private static void assertOutcome(ResponseEntity<?> response, String id, String state, int version) {
        assertThat(code(response)).isEqualTo(200);
        assertThat(response.getHeaders().getETag()).isEqualTo("\"" + version + "\"");
        assertThat(response.getHeaders().getCacheControl()).contains("no-store");
        assertThat(body(response)).hasSize(4).containsEntry("appointmentId", id).containsEntry("state", state)
                .containsEntry("version", version).containsKey("recordedAt");
        assertThat(Instant.parse((String) body(response).get("recordedAt"))).isBeforeOrEqualTo(Instant.now());
    }

    private static void assertProblem(ResponseEntity<?> response, int status, String problem) {
        assertThat(code(response)).isEqualTo(status);
        assertThat(body(response)).containsEntry("code", problem)
                .doesNotContainKeys("appointmentId", "state", "version", "recordedAt");
        assertThat(response.getHeaders().getETag()).isNull();
    }

    private ResponseEntity<?> attendance(String cookie, String id, String action, String key, String version, String payload) {
        return attendanceRequest(cookie, pathFor(practice, id) + action, key, version, payload, csrf(cookie));
    }

    private ResponseEntity<?> attendanceRequest(String cookie, String uri, String key, String version, String payload, String token) {
        var request = client().post().uri(uri).header("Idempotency-Key", key);
        if (cookie != null) request.header(HttpHeaders.COOKIE, cookie);
        if (version != null) request.header(HttpHeaders.IF_MATCH, version);
        if (token != null) request.header("X-CSRF-TOKEN", token);
        if (payload != null) request.contentType(MediaType.APPLICATION_JSON).body(payload);
        return request.retrieve().onStatus(status -> true, (_, _) -> {}).toEntity(Map.class);
    }

    private static String pathFor(UUID practice, String id) {
        return "/api/v1/practices/" + practice + "/appointments/" + id;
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
