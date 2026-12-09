package dev.aymen.etaye.scheduling.service;

import dev.aymen.etaye.audit.service.AuditService;
import dev.aymen.etaye.communications.service.OutboxService;
import dev.aymen.etaye.infrastructure.error.InvalidIdempotencyKeyException;
import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.error.SchedulingRefusalException;
import dev.aymen.etaye.infrastructure.error.StaleVersionException;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.VersionedAppointmentReceipt;
import dev.aymen.etaye.infrastructure.transaction.PracticeTransaction;
import dev.aymen.etaye.scheduling.dto.AppointmentInput;
import dev.aymen.etaye.scheduling.dto.CancellationInput;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.Appointment;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.AttendanceOutcome;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.Page;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.Practitioner;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.Slot;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.SlotPage;
import org.postgresql.util.PSQLException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.APPOINTMENT_NOT_CANCELLABLE;
import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.ATTENDANCE_NOT_ALLOWED;
import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.ATTENDANCE_NOT_CONFIRMED;
import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.ATTENDANCE_TOO_EARLY;
import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.CANCELLATION_CUTOFF;
import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.INVALID_OFFER;
import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.PATIENT_OVERLAP;
import static dev.aymen.etaye.infrastructure.error.SchedulingRefusalException.Reason.SLOT_CONFLICT;

@Service
public class SchedulingService {

    private static final String APPOINTMENT_ROWS = """
            SELECT a.*, p.display_name AS practitioner_display_name,
                CASE WHEN :own THEN NULL ELSE concat_ws(' ', patient.first_name, patient.last_name) END AS patient_display_name
            FROM appointment a
            JOIN practitioner p ON p.practice_id = a.practice_id AND p.id = a.practitioner_id
            LEFT JOIN patient_record r ON NOT :own AND r.practice_id = a.practice_id AND r.id = a.record_id
            LEFT JOIN patient ON patient.practice_id = r.practice_id AND patient.id = r.patient_id
            WHERE a.practice_id = :practice
            """;
    private static final String ACTIVE_OVERLAP = """
            FROM appointment a WHERE a.practice_id = :practice AND a.state IN ('BOOKED', 'CHECKED_IN')
              AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(:start, :end, '[)')
            """;
    private static final String PRACTITIONER_OVERLAP =
            "SELECT EXISTS (SELECT " + ACTIVE_OVERLAP + " AND a.practitioner_id = :profile)";
    private static final String RECORD_OVERLAP =
            "SELECT EXISTS (SELECT " + ACTIVE_OVERLAP + " AND a.record_id = :record)";
    private static final String SLOT_ROWS = """
            SELECT p.id AS practitioner_id, p.display_name, s.start_at, s.end_at
            FROM schedule_slot s
            JOIN practitioner p ON p.practice_id = s.practice_id AND p.id = s.practitioner_id
            WHERE s.practice_id = :practice AND s.start_at > clock_timestamp()
              AND s.start_at >= :from AND s.start_at < :to
              AND public.schedulable_practitioner(s.practitioner_id)
              AND NOT EXISTS (
                  SELECT FROM appointment a WHERE a.practice_id = s.practice_id
                  AND a.practitioner_id = s.practitioner_id AND a.state IN ('BOOKED', 'CHECKED_IN')
                  AND tstzrange(a.start_at, a.end_at, '[)') && tstzrange(s.start_at, s.end_at, '[)')
              )
            """;
    private static final String APPOINTMENT_BOOKED = "APPOINTMENT_BOOKED";
    private static final String APPOINTMENT_CANCELLED = "APPOINTMENT_CANCELLED";
    private static final Instant MAXIMUM_BOOKING_INSTANT = Instant.parse("9999-12-31T23:59:59.999999Z");
    private static final Pattern UNSUPPORTED_REASON_CHARACTER = Pattern.compile("[\\p{Cc}&&[^\\r\\n\\t]]");

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;
    private final PracticeTransaction transactions;
    private final IdempotencyService receipts;
    private final AuditService audit;
    private final OutboxService outbox;

    public SchedulingService(JdbcTemplate jdbc, PracticeTransaction transactions, IdempotencyService receipts,
                             AuditService audit, OutboxService outbox) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
        this.transactions = transactions;
        this.receipts = receipts;
        this.audit = audit;
        this.outbox = outbox;
    }

    public record Filter(Instant from, Instant to, UUID practitioner, String state, String cursor, Integer limit) {}
    public enum AttendanceAction {
        CHECK_IN("appointmentCheckIn", "CHECKED_IN", "APPOINTMENT_CHECKED_IN"),
        COMPLETE("appointmentComplete", "COMPLETED", "APPOINTMENT_ATTENDANCE_COMPLETED");

        private final String operation;
        private final String state;
        private final String event;

        AttendanceAction(String operation, String state, String event) {
            this.operation = operation;
            this.state = state;
            this.event = event;
        }

        private AttendanceOutcome outcome(VersionedAppointmentReceipt receipt) {
            return new AttendanceOutcome(receipt.appointmentId(), state, receipt.version(), receipt.recordedAt().toInstant());
        }
    }
    private record Access(String timezone, boolean staff, boolean portal) {}
    private record AttendanceTarget(long version, String state, Instant startAt) {}
    private record Window(Instant from, Instant to) {}
    private record LockedAppointment(long version, String state) {}
    private record Pagination(String scope, int offset, int limit) {}

    public record PreparationAppointment(UUID id, UUID recordId, Instant startAt, String timezone,
                                         String state, String practitionerDisplayName) {}

    /** Caller holds the exact portal or clinical grant inside the practice transaction. */
    public PreparationAppointment preparationAppointment(UUID practice, UUID record, UUID id, boolean write) {
        if (!practice.equals(transactions.getActivePracticeId())) {
            throw new IllegalStateException("Preparation lookup requires the matching practice transaction");
        }
        var values = new MapSqlParameterSource().addValue("practice", practice)
                .addValue("record", record).addValue("id", id);
        return named.query("""
                SELECT a.id, a.record_id, a.start_at, a.timezone, a.state, p.display_name
                FROM appointment a
                JOIN practitioner p ON p.practice_id = a.practice_id AND p.id = a.practitioner_id
                WHERE a.practice_id = :practice AND a.id = :id
                    AND (CAST(:record AS uuid) IS NULL OR a.record_id = :record)
                """ + (write ? "FOR UPDATE OF a" : "FOR SHARE OF a"), values,
                (rs, _) -> new PreparationAppointment(uuid(rs, "id"), uuid(rs, "record_id"),
                        instant(rs, "start_at"), rs.getString("timezone"), rs.getString("state"),
                        rs.getString("display_name")))
                .stream().findFirst().orElseThrow(SchedulingService::hidden);
    }

    public record BriefVisitContext(String timezone, Instant completion) {}

    /** Baseline for a brief. A completed appointment with no recorded completion supplies no instant. */
    public BriefVisitContext briefVisitContext(UUID practice, UUID record, UUID actor) {
        if (!practice.equals(transactions.getActivePracticeId())) {
            throw new IllegalStateException("Visit baseline requires the matching practice transaction");
        }
        return jdbc.query("""
                SELECT scope.timezone, (
                    SELECT attendance_completed_at FROM appointment
                    WHERE practice_id = ? AND record_id = ? AND state = 'COMPLETED'
                        AND attendance_completed_at IS NOT NULL
                    ORDER BY attendance_completed_at DESC LIMIT 1
                ) AS completion
                FROM public.scheduling_access(?, NULL) scope
                """, (rs, row) -> new BriefVisitContext(rs.getString("timezone"), nullableInstant(rs, "completion")),
                practice, record, actor).stream().findFirst().orElseThrow(SchedulingService::hidden);
    }

    public SlotPage slots(UUID practice, UUID actor, Filter filter) {
        return scoped(practice, actor, () -> {
            Access access = access(null, actor);
            requireSlots(access);
            Window window = window(filter, 31, 0, 31);
            Pagination page = pagination("slots", practice, actor, null, filter);
            var values = parameters(practice, window, page).addValue("profile", filter.practitioner());
            validatePractitionerFilter(practice, filter.practitioner());
            List<Slot> rows = named.query(SLOT_ROWS + """
                    AND (CAST(:profile AS uuid) IS NULL OR s.practitioner_id = :profile)
                    ORDER BY s.start_at, s.id LIMIT :limit OFFSET :offset
                    """, values,
                    (rs, _) -> new Slot(uuid(rs, "practitioner_id"), instant(rs, "start_at"), instant(rs, "end_at"),
                            access.timezone(), rs.getString("display_name")));
            Page<Slot> result = paginate(rows, page);
            return new SlotPage(result.items(), result.nextCursor(), access.timezone());
        });
    }

    public Page<Practitioner> practitioners(UUID practice, UUID actor, String cursor, Integer limit) {
        return scoped(practice, actor, () -> {
            requireSlots(access(null, actor));
            Pagination page = pagination("practitioners", practice, actor, null, new Filter(null, null, null, null, cursor, limit));
            List<Practitioner> rows = jdbc.query("""
                    SELECT id, display_name FROM practitioner WHERE practice_id = ?
                    AND public.schedulable_practitioner(id) ORDER BY display_name, id LIMIT ? OFFSET ?
                    """, (rs, _) -> new Practitioner(uuid(rs, "id"), rs.getString("display_name")),
                    practice, page.limit() + 1, page.offset());
            return paginate(rows, page);
        });
    }

    public Page<Appointment> appointments(UUID practice, UUID actor, UUID ownRecord, Filter filter) {
        return scoped(practice, actor, () -> {
            requireBookingAccess(access(ownRecord, actor), ownRecord != null);
            Window window = window(filter, 366, 30, 90);
            Pagination page = pagination("appointments", practice, actor, ownRecord, filter);
            var values = parameters(practice, window, page).addValue("own", ownRecord != null)
                    .addValue("record", ownRecord).addValue("profile", filter.practitioner()).addValue("state", filter.state());
            validatePractitionerFilter(practice, filter.practitioner());
            if (filter.state() != null
                    && !List.of("BOOKED", "CHECKED_IN", "COMPLETED", "CANCELLED", "NO_SHOW").contains(filter.state())) {
                throw new InvalidParameterException("Unknown appointment state");
            }
            List<Appointment> rows = named.query(APPOINTMENT_ROWS + """
                    AND (CAST(:profile AS uuid) IS NULL OR a.practitioner_id = :profile)
                    AND (NOT :own OR a.record_id = :record)
                    AND (CAST(:state AS text) IS NULL OR a.state = :state)
                    AND a.start_at >= :from AND a.start_at < :to
                    ORDER BY a.start_at, a.id LIMIT :limit OFFSET :offset
                    """,
                    values, appointmentMapper(ownRecord != null, false, false));
            return paginate(rows, page);
        });
    }

    public Appointment detail(UUID practice, UUID actor, UUID appointmentId) {
        return scoped(practice, actor, () -> {
            requireBookingAccess(access(null, actor), false);
            return loadAppointment(practice, appointmentId, null, true);
        });
    }

    public AttendanceOutcome recordAttendance(UUID practice, UUID actor, UUID appointmentId, String correlation,
            String key, long expectedVersion, AttendanceAction action, boolean confirmed) {
        requireKey(key);
        return scoped(practice, actor, () -> recordAttendanceScoped(practice, actor, appointmentId,
                correlation, key, expectedVersion, action, confirmed));
    }

    private AttendanceOutcome recordAttendanceScoped(UUID practice, UUID actor, UUID id, String correlation,
            String key, long expectedVersion, AttendanceAction action, boolean confirmed) {
        requireBookingAccess(access(null, actor), false);
        String keyDigest = receipts.computeSha256(key);
        String bodyHash = receipts.computeCanonicalBodyHash(Map.of(
                "appointmentId", id, "version", expectedVersion, "attendanceConfirmed", confirmed));
        receipts.acquireLock(practice, actor, action.operation, keyDigest);
        if (!exists("SELECT public.lock_booking_grant(?, NULL, false)", actor)) throw hidden();

        var target = jdbc.query("""
                SELECT version, state, start_at FROM appointment WHERE practice_id = ? AND id = ? FOR UPDATE
                """, (rs, _) -> new AttendanceTarget(rs.getLong("version"), rs.getString("state"), instant(rs, "start_at")),
                practice, id).stream().findFirst().orElseThrow(SchedulingService::hidden);
        var previous = receipts.checkVersionedAppointmentReceipt(practice, actor, action.operation, keyDigest, bodyHash);
        if (previous.isPresent()) return action.outcome(previous.get());

        if (target.version() != expectedVersion) throw new StaleVersionException("The appointment version is not current");
        if (!confirmed) throw refused(ATTENDANCE_NOT_CONFIRMED);
        boolean checkIn = action == AttendanceAction.CHECK_IN;
        if (!"BOOKED".equals(target.state()) && (checkIn || !"CHECKED_IN".equals(target.state()))) {
            throw refused(ATTENDANCE_NOT_ALLOWED);
        }

        // Sample the database clock after waiting for the exact appointment's row lock.
        OffsetDateTime recordedAt = jdbc.queryForObject("SELECT clock_timestamp()", OffsetDateTime.class);
        if (!checkIn && recordedAt.toInstant().isBefore(target.startAt())) throw refused(ATTENDANCE_TOO_EARLY);
        long version = expectedVersion + 1;
        jdbc.update("""
                UPDATE appointment SET state = ?, version = ?, updated_at = ?,
                    checked_in_at = CASE WHEN ? THEN ? ELSE checked_in_at END,
                    attendance_completed_at = CASE WHEN ? THEN ? ELSE attendance_completed_at END
                WHERE practice_id = ? AND id = ?
                """, action.state, version, recordedAt, checkIn, recordedAt, !checkIn, recordedAt, practice, id);
        audit.recordEvent(practice, actor, action.event, "APPOINTMENT", id, version, "SUCCESS", correlation,
                "{\"previousVersion\":" + expectedVersion + "}");
        outbox.publish(practice, action.event, id, version, action.event + ":" + id, "{}");
        var receipt = new VersionedAppointmentReceipt(id, version, recordedAt);
        receipts.recordVersionedAppointmentReceipt(practice, actor, action.operation, keyDigest, bodyHash, receipt);
        return action.outcome(receipt);
    }

    public Appointment book(UUID practice, UUID actor, UUID ownRecord, String correlation, String key,
                            AppointmentInput input) {
        requireKey(key);
        if (ownRecord != null && !ownRecord.equals(input.recordId())) throw hidden();

        try {
            return scoped(practice, actor, () -> bookScoped(practice, actor, ownRecord, correlation, key, input));
        } catch (DataIntegrityViolationException ex) {
            if (ex.getMostSpecificCause() instanceof PSQLException sql && "23P01".equals(sql.getSQLState())
                    && sql.getServerErrorMessage() != null) {
                String constraint = sql.getServerErrorMessage().getConstraint();
                if ("appointment_practitioner_overlap".equals(constraint)) throw refused(SLOT_CONFLICT);
                if ("appointment_record_overlap".equals(constraint)) throw refused(PATIENT_OVERLAP);
            }
            throw ex;
        }
    }

    public Appointment cancel(UUID practice, UUID actor, UUID ownRecord, UUID appointmentId, String correlation,
                              String key, long expectedVersion, CancellationInput input) {
        if (key == null || key.length() < 16 || key.length() > 128) {
            throw new InvalidIdempotencyKeyException("Idempotency-Key must be between 16 and 128 characters");
        }
        return scoped(practice, actor, () -> cancelScoped(practice, actor, ownRecord, appointmentId, correlation, key,
                expectedVersion, input.reason()));
    }

    private Appointment cancelScoped(UUID practice, UUID actor, UUID ownRecord, UUID id, String correlation, String key,
                                     long expectedVersion, String reason) {
        boolean own = ownRecord != null;
        requireBookingAccess(access(ownRecord, actor), own);
        if (hasNoReadableText(reason) || UNSUPPORTED_REASON_CHARACTER.matcher(reason).find()) {
            throw new InvalidParameterException("Cancellation reason must contain readable text");
        }
        String operation = own ? "cancelOwnAppointment" : "cancelAppointment";
        String keyDigest = receipts.computeSha256(key);
        var body = new HashMap<String, Object>();
        body.put("appointmentId", id.toString());
        body.put("recordId", own ? ownRecord.toString() : null);
        body.put("version", Long.toString(expectedVersion));
        body.put("reason", reason);
        String hash = receipts.computeCanonicalBodyHash(body);

        receipts.acquireLock(practice, actor, operation, keyDigest);
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT public.lock_booking_grant(?, ?, ?)",
                Boolean.class, actor, ownRecord, own))) throw hidden();

        var previous = receipts.checkReceipt(practice, actor, operation, keyDigest, hash);
        if (previous.isPresent()) return loadAppointment(practice, previous.get(), ownRecord);

        var locked = named.query("""
                SELECT version, state FROM appointment
                WHERE practice_id = :practice AND id = :id
                  AND (CAST(:record AS uuid) IS NULL OR record_id = :record) FOR UPDATE
                """, new MapSqlParameterSource().addValue("practice", practice).addValue("id", id)
                        .addValue("record", ownRecord),
                (rs, _) -> new LockedAppointment(rs.getLong("version"), rs.getString("state")))
                .stream().findFirst().orElseThrow(SchedulingService::hidden);
        if (locked.version() != expectedVersion) {
            throw new StaleVersionException("The appointment was changed by another request");
        }
        if (!"BOOKED".equals(locked.state())) throw refused(APPOINTMENT_NOT_CANCELLABLE);

        // The guard is repeated in the write: the clock may pass the start between the lock and the update.
        int updated = jdbc.update("""
                UPDATE appointment SET state = 'CANCELLED', version = version + 1, updated_at = clock_timestamp(),
                    cancellation_reason = ?, cancelled_at = clock_timestamp()
                WHERE practice_id = ? AND id = ? AND version = ? AND state = 'BOOKED' AND start_at > clock_timestamp()
                """, reason, practice, id, expectedVersion);
        if (updated != 1) throw refused(CANCELLATION_CUTOFF);

        long version = expectedVersion + 1;
        audit.recordEvent(practice, actor, APPOINTMENT_CANCELLED, "APPOINTMENT", id, version, "SUCCESS", correlation,
                "{\"previousVersion\":" + expectedVersion + "}");
        outbox.publish(practice, APPOINTMENT_CANCELLED, id, version, APPOINTMENT_CANCELLED + ":" + id, "{}");
        receipts.recordAppointmentReceipt(practice, actor, operation, keyDigest, hash, id);
        return loadAppointment(practice, id, ownRecord);
    }

    private Appointment bookScoped(UUID practice, UUID actor, UUID ownRecord, String correlation, String key,
                                   AppointmentInput input) {
        boolean own = ownRecord != null;
        Access access = access(ownRecord, actor);
        requireBookingAccess(access, own);
        String operation = own ? "bookOwnAppointment" : "bookAppointment";
        String keyDigest = receipts.computeSha256(key);
        var body = new HashMap<String, Object>();
        body.put("recordId", input.recordId().toString());
        body.put("practitionerId", input.practitionerId().toString());
        body.put("startAt", input.startAt().toString());
        body.put("endAt", input.endAt().toString());
        body.put("timezone", input.timezone());
        if (input.schedulingReason() != null) body.put("schedulingReason", input.schedulingReason());
        String hash = receipts.computeCanonicalBodyHash(body);

        receipts.acquireLock(practice, actor, operation, keyDigest);
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT public.lock_booking_grant(?, ?, ?)",
                Boolean.class, actor, input.recordId(), own))) throw hidden();

        var previous = receipts.checkReceipt(practice, actor, operation, keyDigest, hash);
        if (previous.isPresent()) return loadAppointment(practice, previous.get(), ownRecord);

        if (!exists("SELECT EXISTS (SELECT FROM patient_record WHERE practice_id = ? AND id = ?)",
                practice, input.recordId())) throw hidden();
        requirePractitioner(practice, input.practitionerId());
        requireEligibleShape(access.timezone(), input);

        // Always take the practitioner lock before the record lock. The separate namespaces keep the
        // precheck deterministic for dual overlaps while PostgreSQL constraints still enforce the invariant.
        lockCalendar(42001, practice, input.practitionerId());
        lockCalendar(42002, practice, input.recordId());
        if (!exists("SELECT public.lock_scheduling_offer(?, ?, ?)", input.practitionerId(),
                input.startAt().atOffset(ZoneOffset.UTC), input.endAt().atOffset(ZoneOffset.UTC))) {
            throw refused(INVALID_OFFER);
        }

        var values = new MapSqlParameterSource().addValue("practice", practice)
                .addValue("record", input.recordId()).addValue("profile", input.practitionerId())
                .addValue("start", input.startAt().atOffset(ZoneOffset.UTC)).addValue("end", input.endAt().atOffset(ZoneOffset.UTC))
                .addValue("timezone", access.timezone()).addValue("reason", input.schedulingReason());
        if (overlaps(PRACTITIONER_OVERLAP, values)) throw refused(SLOT_CONFLICT);
        if (overlaps(RECORD_OVERLAP, values)) throw refused(PATIENT_OVERLAP);

        UUID id = named.queryForObject("""
                INSERT INTO appointment (practice_id, record_id, practitioner_id, start_at, end_at, timezone, scheduling_reason)
                VALUES (:practice, :record, :profile, :start, :end, :timezone, :reason) RETURNING id
                """, values, UUID.class);
        audit.recordEvent(practice, actor, APPOINTMENT_BOOKED, "APPOINTMENT", id, 0L, "SUCCESS", correlation, "{}");
        outbox.publish(practice, APPOINTMENT_BOOKED, id, 0L, APPOINTMENT_BOOKED + ":" + id, "{}");
        receipts.recordAppointmentReceipt(practice, actor, operation, keyDigest, hash, id);
        return loadAppointment(practice, id, ownRecord);
    }

    private <T> T scoped(UUID practice, UUID actor, Supplier<T> action) {
        return transactions.execute(practice, () -> {
            jdbc.queryForObject("SELECT set_config('etaye.account_id', ?, true)", String.class, actor.toString());
            return action.get();
        });
    }

    private Access access(UUID record, UUID actor) {
        return jdbc.query("SELECT * FROM public.scheduling_access(?, ?)",
                (rs, _) -> new Access(rs.getString("timezone"), rs.getBoolean("staff"), rs.getBoolean("portal")),
                actor, record).stream().findFirst().orElseThrow(SchedulingService::hidden);
    }

    private static void requireSlots(Access access) {
        if (!access.staff() && !access.portal()) throw hidden();
    }

    private static void requireBookingAccess(Access access, boolean own) {
        if (own && !access.portal()) throw hidden();
        if (!own && !access.staff()) throw new AccessDeniedException("Access denied");
    }

    private void validatePractitionerFilter(UUID practice, UUID practitioner) {
        if (practitioner != null) requirePractitioner(practice, practitioner);
    }

    private void requirePractitioner(UUID practice, UUID practitioner) {
        if (!exists("SELECT EXISTS (SELECT FROM practitioner WHERE practice_id = ? AND id = ?)", practice, practitioner)) {
            throw hidden();
        }
    }

    private boolean exists(String sql, Object... args) {
        return Boolean.TRUE.equals(jdbc.queryForObject(sql, Boolean.class, args));
    }

    private boolean overlaps(String query, MapSqlParameterSource values) {
        return Boolean.TRUE.equals(named.queryForObject(query, values, Boolean.class));
    }

    private void lockCalendar(int namespace, UUID practice, UUID id) {
        jdbc.query("SELECT pg_advisory_xact_lock(?, hashtext(?))", rs -> {}, namespace, practice + "/" + id);
    }

    private static void requireEligibleShape(String actualZone, AppointmentInput input) {
        String reason = input.schedulingReason();
        if (reason != null && (reason.isBlank() || UNSUPPORTED_REASON_CHARACTER.matcher(reason).find())) {
            throw new InvalidParameterException("Scheduling reason must contain readable text");
        }
        if (!actualZone.equals(input.timezone()) || !input.startAt().isBefore(input.endAt())
                || input.endAt().isAfter(MAXIMUM_BOOKING_INSTANT)
                || input.endAt().isAfter(input.startAt().plus(Duration.ofDays(1)))
                || !input.startAt().isAfter(Instant.now()) || input.startAt().getNano() % 1_000 != 0
                || input.endAt().getNano() % 1_000 != 0) {
            throw refused(INVALID_OFFER);
        }
    }

    /** Separators and invisible format characters alone are no reason, and a lone surrogate cannot be stored. */
    private static boolean hasNoReadableText(String text) {
        boolean visible = false;
        for (int i = 0; i < text.length(); ) {
            int codePoint = text.codePointAt(i);
            if (Character.isSurrogate(text.charAt(i)) && !Character.isSupplementaryCodePoint(codePoint)) return true;
            if (!Character.isWhitespace(codePoint) && !Character.isSpaceChar(codePoint)
                    && Character.getType(codePoint) != Character.FORMAT) {
                visible = true;
            }
            i += Character.charCount(codePoint);
        }
        return !visible;
    }

    private Appointment loadAppointment(UUID practice, UUID id, UUID ownRecord) {
        return loadAppointment(practice, id, ownRecord, false);
    }

    private Appointment loadAppointment(UUID practice, UUID id, UUID ownRecord, boolean includeAttendance) {
        var values = new MapSqlParameterSource().addValue("practice", practice).addValue("own", ownRecord != null)
                .addValue("id", id).addValue("record", ownRecord);
        return named.query(APPOINTMENT_ROWS + " AND a.id = :id AND (NOT :own OR a.record_id = :record)",
                        values, appointmentMapper(true, ownRecord == null, includeAttendance))
                .stream().findFirst().orElseThrow(SchedulingService::hidden);
    }

    private static RowMapper<Appointment> appointmentMapper(boolean includeReason, boolean includeCancellation,
                                                            boolean includeAttendance) {
        return (rs, _) -> new Appointment(uuid(rs, "id"), rs.getLong("version"), instant(rs, "created_at"),
                instant(rs, "updated_at"), uuid(rs, "practice_id"), uuid(rs, "record_id"), uuid(rs, "practitioner_id"),
                instant(rs, "start_at"), instant(rs, "end_at"), rs.getString("timezone"), rs.getString("state"),
                includeReason ? rs.getString("scheduling_reason") : null,
                includeCancellation ? rs.getString("cancellation_reason") : null, rs.getString("practitioner_display_name"),
                rs.getString("patient_display_name"),
                includeAttendance ? nullableInstant(rs, "checked_in_at") : null,
                includeAttendance ? nullableInstant(rs, "attendance_completed_at") : null);
    }

    private Pagination pagination(String operation, UUID practice, UUID actor, UUID record, Filter filter) {
        int limit = filter.limit() == null ? 25 : filter.limit();
        if (limit < 1 || limit > 100) throw new InvalidParameterException("Limit must be between 1 and 100");
        String scope = receipts.computeSha256(String.join("|", operation, practice.toString(), actor.toString(),
                String.valueOf(record), String.valueOf(filter.from()), String.valueOf(filter.to()),
                String.valueOf(filter.practitioner()), String.valueOf(filter.state())));
        String cursor = filter.cursor();
        if (cursor == null) return new Pagination(scope, 0, limit);
        if (!cursor.matches("[0-9]{1,9}\\.[0-9a-f]{64}") || !cursor.endsWith("." + scope)) {
            throw new InvalidParameterException("Cursor does not belong to this result");
        }
        try {
            return new Pagination(scope, Integer.parseInt(cursor.substring(0, cursor.indexOf('.'))), limit);
        } catch (NumberFormatException ex) {
            throw new InvalidParameterException("Cursor does not belong to this result");
        }
    }

    private static <T> Page<T> paginate(List<T> rows, Pagination page) {
        if (rows.size() <= page.limit()) return new Page<>(rows, null);
        return new Page<>(List.copyOf(rows.subList(0, page.limit())), (page.offset() + page.limit()) + "." + page.scope());
    }

    private static Window window(Filter filter, int max, int before, int after) {
        try {
            Instant now = Instant.now();
            Instant from = filter.from();
            Instant to = filter.to();
            if (from == null) from = to == null ? now.minus(Duration.ofDays(before)) : to.minus(Duration.ofDays(max));
            if (to == null) to = filter.from() == null ? now.plus(Duration.ofDays(after)) : from.plus(Duration.ofDays(max));
            if (!from.isBefore(to) || Duration.between(from, to).compareTo(Duration.ofDays(max)) > 0
                    || from.atOffset(ZoneOffset.UTC).getYear() < 1 || to.atOffset(ZoneOffset.UTC).getYear() > 9999) {
                throw new InvalidParameterException("Invalid date range");
            }
            return new Window(from, to);
        } catch (DateTimeException | ArithmeticException ex) {
            throw new InvalidParameterException("Invalid date range");
        }
    }

    private static MapSqlParameterSource parameters(UUID practice, Window window, Pagination page) {
        return new MapSqlParameterSource().addValue("practice", practice).addValue("from", window.from().atOffset(ZoneOffset.UTC))
                .addValue("to", window.to().atOffset(ZoneOffset.UTC)).addValue("limit", page.limit() + 1)
                .addValue("offset", page.offset());
    }

    private static UUID uuid(ResultSet rs, String column) throws SQLException {
        return rs.getObject(column, UUID.class);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        return rs.getTimestamp(column).toInstant();
    }

    private static Instant nullableInstant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime time = rs.getObject(column, OffsetDateTime.class);
        return time == null ? null : time.toInstant();
    }

    private static void requireKey(String key) {
        if (key == null || key.length() < 16 || key.length() > 128) {
            throw new InvalidIdempotencyKeyException("Idempotency-Key must be between 16 and 128 characters");
        }
    }

    private static ResourceNotFoundException hidden() {
        return new ResourceNotFoundException("Resource not found");
    }

    private static SchedulingRefusalException refused(SchedulingRefusalException.Reason reason) {
        return new SchedulingRefusalException(reason);
    }
}
