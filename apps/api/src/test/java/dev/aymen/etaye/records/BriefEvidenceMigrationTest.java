package dev.aymen.etaye.records;

import dev.aymen.etaye.AbstractPostgresTest;
import org.junit.jupiter.api.Test;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

class BriefEvidenceMigrationTest extends AbstractPostgresTest {

    @Test
    void everyEvidenceInsertAdvancesTheWatermarkAndRolledBackReportsLeaveNoProjection() throws Exception {
        Fixture fixture = fixture();
        try (var owner = scopedConnection(fixture.practice(), OWNER_USER, OWNER_PASSWORD);
             var portal = scopedConnection(fixture.practice(), RUNTIME_USER, RUNTIME_PASSWORD)) {
            preparePortal(portal, fixture);
            UUID source = UUID.randomUUID();
            assertThat(watermark(owner, fixture)).isEqualTo(1);
            appendNote(owner, fixture, source);
            assertThat(watermark(owner, fixture)).isEqualTo(2);

            update(owner, """
                    INSERT INTO clinical_assertion (practice_id, record_id, lineage_id, revision, category, assertion_kind,
                        event_precision, recorded_at)
                    VALUES (?, ?, gen_random_uuid(), 1, 'ALLERGY', 'UNKNOWN', 'UNKNOWN', clock_timestamp())
                    """, fixture.practice(), fixture.record());
            assertThat(watermark(owner, fixture)).isEqualTo(3);

            update(owner, """
                    INSERT INTO measurement (practice_id, record_id, lineage_id, revision, concept, value_decimal, unit,
                        observed_at, recorded_at, author_label, source_revision_id)
                    VALUES (?, ?, gen_random_uuid(), 1, 'WEIGHT', 70, 'kg', clock_timestamp(), clock_timestamp(), 'Synthetic', ?)
                    """, fixture.practice(), fixture.record(), source);
            assertThat(watermark(owner, fixture)).isEqualTo(4);

            update(owner, """
                    INSERT INTO lab_result (practice_id, record_id, lineage_id, revision, analyte, numeric_value,
                        recorded_at, author_label, source_revision_id)
                    VALUES (?, ?, gen_random_uuid(), 1, 'Synthetic result', 1, clock_timestamp(), 'Synthetic', ?)
                    """, fixture.practice(), fixture.record(), source);
            assertThat(watermark(owner, fixture)).isEqualTo(5);

            appendReport(portal, fixture, UUID.randomUUID(), 1);
            assertThat(watermark(owner, fixture)).isEqualTo(7);
            assertThat(projectedReports(owner, fixture)).isEqualTo(1);

            update(owner, "UPDATE appointment SET scheduling_reason = 'Synthetic appointment edit' WHERE id = ?", fixture.visit());
            assertThat(watermark(owner, fixture)).isEqualTo(7);

            portal.setAutoCommit(false);
            appendReport(portal, fixture, UUID.randomUUID(), 2);
            assertThat(watermark(portal, fixture)).isEqualTo(9);
            assertThat(projectedReports(portal, fixture)).isEqualTo(2);
            portal.rollback();
            portal.setAutoCommit(true);
            assertThat(watermark(owner, fixture)).isEqualTo(7);
            assertThat(projectedReports(owner, fixture)).isEqualTo(1);

            assertThatThrownBy(() -> appendReport(portal, fixture, source, 2))
                    .isInstanceOfSatisfying(SQLException.class, ex -> assertThat(ex.getSQLState()).isEqualTo("23505"));
            assertThat(watermark(owner, fixture)).isEqualTo(7);
            assertThat(projectedReports(owner, fixture)).isEqualTo(1);
            assertThat(scalar(portal, "SELECT count(*)::int FROM preparation_submission WHERE record_id = ?",
                    Integer.class, fixture.record())).isEqualTo(1);

            // A privileged fixture connection reaches the trigger even though the scoped roles have no delete policy.
            try (var admin = scopedConnection(fixture.practice(), POSTGRES_CONTAINER.getUsername(), POSTGRES_CONTAINER.getPassword())) {
                assertThatThrownBy(() -> update(admin, "DELETE FROM preparation_submission WHERE record_id = ?", fixture.record()))
                        .isInstanceOfSatisfying(SQLException.class, ex -> assertThat(ex.getSQLState()).isEqualTo("23001"));
            }
            assertThatThrownBy(() -> update(owner, "UPDATE source_revision SET excerpt = 'replacement' WHERE preparation_submission_id IS NOT NULL"))
                    .isInstanceOfSatisfying(SQLException.class, ex -> assertThat(ex.getSQLState()).isEqualTo("23001"));
        }
    }

    @Test
    void concurrentEvidenceWaitsForTheRecordFenceAndKeepsBothIncrements() throws Exception {
        Fixture fixture = fixture();
        try (var first = scopedConnection(fixture.practice(), RUNTIME_USER, RUNTIME_PASSWORD);
             var second = scopedConnection(fixture.practice(), OWNER_USER, OWNER_PASSWORD);
             var observer = scopedConnection(fixture.practice(), OWNER_USER, OWNER_PASSWORD);
             var executor = Executors.newSingleThreadExecutor()) {
            preparePortal(first, fixture);
            first.setAutoCommit(false);
            assertThat(scalar(first, "SELECT public.lock_brief_record_revision(?)", Integer.class, fixture.record())).isEqualTo(1);
            appendReport(first, fixture, UUID.randomUUID(), 1);
            assertThat(projectedReports(observer, fixture)).isZero();
            assertThat(watermark(observer, fixture)).isEqualTo(1);

            int blockedPid = scalar(second, "SELECT pg_backend_pid()", Integer.class);
            var concurrentWrite = executor.submit(() -> {
                appendNote(second, fixture, UUID.randomUUID());
                return true;
            });
            try {
                await().atMost(Duration.ofSeconds(5)).until(() -> scalar(observer,
                        "SELECT cardinality(pg_blocking_pids(?)) > 0", Boolean.class, blockedPid));
                assertThat(watermark(observer, fixture)).isEqualTo(1);
            } finally {
                first.commit();
            }
            assertThat(concurrentWrite.get(5, TimeUnit.SECONDS)).isTrue();
            assertThat(projectedReports(observer, fixture)).isEqualTo(1);
            assertThat(watermark(observer, fixture)).isEqualTo(4);
        }
    }

    @Test
    void dispatcherReturnsOnlyActionablePracticeKeysAndCannotBroadenRuntimeScope() throws Exception {
        Fixture fixture = fixture();
        UUID foreign = createPracticeAsOwner("Synthetic outside scope");
        UUID task = UUID.randomUUID();
        UUID snapshot = UUID.randomUUID();
        try (var writer = scopedConnection(fixture.practice(), RUNTIME_USER, RUNTIME_PASSWORD);
             var reader = scopedConnection(foreign, RUNTIME_USER, RUNTIME_PASSWORD)) {
            update(writer, """
                    INSERT INTO source_snapshot (id, practice_id, record_id, record_revision, hash, manifest)
                    VALUES (?, ?, ?, 1, repeat('0', 64), '{}'::jsonb)
                    """, snapshot, fixture.practice(), fixture.record());
            update(writer, """
                    INSERT INTO processing_task (id, practice_id, record_id, source_snapshot_id, purpose, requester_id,
                        deadline_at, correlation_id)
                    VALUES (?, ?, ?, ?, 'CLINICIAN_BRIEF', ?, clock_timestamp() + interval '30 seconds', 'synthetic')
                    """, task, fixture.practice(), fixture.record(), snapshot, fixture.author());
            assertThat(dispatched(reader, fixture)).isTrue();
            assertThat(scalar(reader, "SELECT count(*)::int FROM processing_task WHERE id = ?", Integer.class, task)).isZero();
            assertThat(scalar(reader, "SELECT public.lock_brief_record_revision(?)", Integer.class, fixture.record())).isNull();
            assertThat(scalar(reader, "SELECT current_setting('etaye.brief_dispatch', true)", String.class)).isIn(null, "");
            update(reader, "SELECT set_config('etaye.brief_dispatch', 'on', false)");
            assertThat(scalar(reader, "SELECT count(*)::int FROM processing_task WHERE id = ?", Integer.class, task)).isZero();

            update(writer, """
                    UPDATE processing_task SET status = 'RUNNING', attempt = 1, lease_token = gen_random_uuid(),
                        lease_expires_at = clock_timestamp() + interval '10 seconds' WHERE id = ?
                    """, task);
            assertThat(dispatched(reader, fixture)).isFalse();
            update(writer, "UPDATE processing_task SET lease_expires_at = clock_timestamp() WHERE id = ?", task);
            assertThat(dispatched(reader, fixture)).isTrue();
            update(writer, """
                    UPDATE processing_task SET status = 'FAILED', failure_code = 'LEASE_EXPIRED', finished_at = clock_timestamp(),
                        lease_token = NULL, lease_expires_at = NULL WHERE id = ?
                    """, task);
            assertThat(dispatched(reader, fixture)).isFalse();
        }
    }

    private static Fixture fixture() throws SQLException {
        var practice = createPracticeAsOwner("Synthetic watermark");
        var author = createAccountAsOwner(UUID.randomUUID() + "@example.test", "Synthetic author");
        var membership = createMembershipAsOwner(author, practice, "ACTIVE", new String[]{"CLINICAL_READ"});
        var patient = UUID.randomUUID();
        var record = UUID.randomUUID();
        var practitioner = UUID.randomUUID();
        var visit = UUID.randomUUID();
        var grant = UUID.randomUUID();
        try (var owner = scopedConnection(practice, OWNER_USER, OWNER_PASSWORD)) {
            update(owner, "INSERT INTO patient (id, practice_id, first_name, last_name, date_of_birth) VALUES (?, ?, 'Synthetic', 'Patient', DATE '1990-01-01')", patient, practice);
            update(owner, "INSERT INTO patient_record (id, practice_id, patient_id) VALUES (?, ?, ?)", record, practice, patient);
            update(owner, "INSERT INTO practitioner (id, practice_id, membership_id, display_name) VALUES (?, ?, ?, 'Synthetic practitioner')", practitioner, practice, membership);
            update(owner, """
                    INSERT INTO appointment (id, practice_id, record_id, practitioner_id, start_at, end_at, timezone)
                    VALUES (?, ?, ?, ?, '2030-01-01T10:00:00Z', '2030-01-01T10:30:00Z', 'Europe/Paris')
                    """, visit, practice, record, practitioner);
            update(owner, """
                    INSERT INTO portal_link (id, practice_id, record_id, account_id, verified_by, verified_at, state)
                    VALUES (?, ?, ?, ?, ?, clock_timestamp(), 'ACTIVE')
                    """, grant, practice, record, author, author);
        }
        return new Fixture(practice, record, visit, author, grant);
    }

    private static void preparePortal(Connection connection, Fixture fixture) throws SQLException {
        update(connection, "SELECT set_config('etaye.account_id', ?, false), set_config('etaye.preparation_grant_id', ?, false)",
                fixture.author().toString(), fixture.grant().toString());
    }

    private static Connection scopedConnection(UUID practice, String user, String password) throws SQLException {
        Connection connection = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), user, password);
        try {
            update(connection, "SELECT set_config('etaye.practice_id', ?, false)", practice.toString());
            return connection;
        } catch (SQLException ex) {
            connection.close();
            throw ex;
        }
    }

    private static void appendNote(Connection connection, Fixture fixture, UUID source) throws SQLException {
        update(connection, """
                INSERT INTO source_revision (id, practice_id, record_id, lineage_id, revision, reference, kind, label,
                    source_type, event_precision, recorded_at, author_label)
                VALUES (?, ?, ?, ?, 1, 'SYNTH', 'CONSULTATION_NOTE', 'Synthetic note', 'PRACTITIONER_OBSERVED',
                    'UNKNOWN', clock_timestamp(), 'Synthetic')
                """, source, fixture.practice(), fixture.record(), source);
    }

    private static void appendReport(Connection connection, Fixture fixture, UUID report, int version) throws SQLException {
        update(connection, """
                INSERT INTO preparation_submission (id, practice_id, record_id, appointment_id, version, author_id,
                    grant_id, author_display_name, patient_revision, original_start_at, answers)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'Synthetic author', ?, '2030-01-01T10:00:00Z', '{"concerns":"Synthetic answer"}')
                """, report, fixture.practice(), fixture.record(), fixture.visit(), version, fixture.author(), fixture.grant(), version);
    }

    private static int projectedReports(Connection connection, Fixture fixture) throws SQLException {
        return scalar(connection, "SELECT count(*)::int FROM source_revision WHERE record_id = ? AND preparation_submission_id IS NOT NULL",
                Integer.class, fixture.record());
    }

    private static int watermark(Connection connection, Fixture fixture) throws SQLException {
        return scalar(connection, "SELECT record_revision FROM patient_record WHERE id = ?", Integer.class, fixture.record());
    }

    private static boolean dispatched(Connection connection, Fixture fixture) throws SQLException {
        return scalar(connection, "SELECT EXISTS (SELECT FROM public.claimable_brief_practices() WHERE practice_id = ?)",
                Boolean.class, fixture.practice());
    }

    private static void update(Connection connection, String sql, Object... args) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            bind(statement, args);
            statement.execute();
        }
    }

    private static <T> T scalar(Connection connection, String sql, Class<T> type, Object... args) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            bind(statement, args);
            try (var rows = statement.executeQuery()) {
                assertThat(rows.next()).isTrue();
                return rows.getObject(1, type);
            }
        }
    }

    private static void bind(PreparedStatement statement, Object[] args) throws SQLException {
        for (int i = 0; i < args.length; i++) {
            statement.setObject(i + 1, args[i]);
        }
    }

    private record Fixture(UUID practice, UUID record, UUID visit, UUID author, UUID grant) {}
}
