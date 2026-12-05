package dev.aymen.etaye.records.domain;

import dev.aymen.etaye.records.dto.PreparationResponses.Acknowledgement;
import dev.aymen.etaye.records.dto.PreparationResponses.Answers;
import dev.aymen.etaye.records.dto.PreparationResponses.Submission;
import dev.aymen.etaye.records.dto.PreparationResponses.SubmissionOutcome;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public class PreparationRepository {

    private static final String SUBMISSIONS = """
            SELECT s.*, a.actor_id, a.actor_display_name, a.acknowledged_at
            FROM preparation_submission s
            LEFT JOIN preparation_acknowledgement a ON a.practice_id = s.practice_id AND a.record_id = s.record_id
                AND a.appointment_id = s.appointment_id AND a.submission_id = s.id
            WHERE s.practice_id = ? AND s.record_id = ? AND s.appointment_id = ?
            """;

    public record Scope(UUID practiceId, UUID recordId, UUID appointmentId) {}
    public record Author(UUID accountId, UUID grantId, String displayName) {}
    public record DraftRow(long revision, Instant originalStartAt, Instant savedAt, Answers answers) {}

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    public PreparationRepository(JdbcTemplate jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public Optional<DraftRow> draft(Scope scope, Author author, boolean write) {
        return jdbc.query("""
                SELECT revision, original_start_at, saved_at, answers
                FROM preparation_draft
                WHERE practice_id = ? AND record_id = ? AND appointment_id = ? AND author_id = ? AND grant_id = ?
                """ + (write ? "FOR UPDATE" : ""),
                (rs, _) -> new DraftRow(rs.getLong("revision"), instant(rs, "original_start_at"),
                        instant(rs, "saved_at"), answers(rs)),
                scope.practiceId(), scope.recordId(), scope.appointmentId(), author.accountId(), author.grantId())
                .stream().findFirst();
    }

    /** The appointment lock also serializes insertion of the first draft, when there is no draft row to lock. */
    public void writeDraft(Scope scope, Author author, long revision, Instant originalStart, Answers answers) {
        jdbc.update("""
                INSERT INTO preparation_draft
                    (practice_id, record_id, appointment_id, author_id, grant_id, revision, original_start_at,
                     saved_at, answers)
                VALUES (?, ?, ?, ?, ?, ?, ?, CASE WHEN CAST(? AS jsonb) IS NOT NULL THEN clock_timestamp() END,
                    CAST(? AS jsonb))
                ON CONFLICT (practice_id, record_id, appointment_id, grant_id)
                DO UPDATE SET revision = EXCLUDED.revision, saved_at = EXCLUDED.saved_at, answers = EXCLUDED.answers
                """, scope.practiceId(), scope.recordId(), scope.appointmentId(), author.accountId(), author.grantId(),
                revision, originalStart.atOffset(ZoneOffset.UTC), encode(answers), encode(answers));
    }

    public boolean encounterLocked(Scope scope) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT FROM preparation_fence
                    WHERE practice_id = ? AND record_id = ? AND appointment_id = ?)
                """, Boolean.class, scope.practiceId(), scope.recordId(), scope.appointmentId()));
    }

    public List<Submission> submissions(Scope scope) {
        return jdbc.query(SUBMISSIONS + "ORDER BY s.version DESC", submissionMapper(true),
                scope.practiceId(), scope.recordId(), scope.appointmentId());
    }

    public Optional<SubmissionOutcome> submittedOutcome(Scope scope, UUID id, long version) {
        return jdbc.query("""
                SELECT s.* FROM preparation_submission s
                WHERE s.practice_id = ? AND s.record_id = ? AND s.appointment_id = ? AND s.id = ? AND s.version = ?
                """,
                (rs, n) -> new SubmissionOutcome(rs.getLong("patient_revision"), submissionMapper(false).mapRow(rs, n)),
                scope.practiceId(), scope.recordId(), scope.appointmentId(), id, version).stream().findFirst();
    }

    public SubmissionOutcome submit(Scope scope, Author author, long revision, Instant originalStart, Answers content) {
        long version = jdbc.queryForObject("SELECT public.next_preparation_submission_version(?, ?, ?)", Long.class,
                author.accountId(), scope.recordId(), scope.appointmentId());
        Submission submission = jdbc.queryForObject("""
                INSERT INTO preparation_submission
                    (practice_id, record_id, appointment_id, version, author_id, grant_id, author_display_name,
                     patient_revision, original_start_at, answers)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb))
                RETURNING *
                """, submissionMapper(false), scope.practiceId(), scope.recordId(), scope.appointmentId(), version,
                author.accountId(), author.grantId(), author.displayName(), revision,
                originalStart.atOffset(ZoneOffset.UTC), encode(content));
        return new SubmissionOutcome(revision, submission);
    }

    public Optional<Acknowledgement> acknowledgedOutcome(Scope scope, UUID submissionId, long version) {
        return jdbc.query("""
                SELECT * FROM preparation_acknowledgement
                WHERE practice_id = ? AND record_id = ? AND appointment_id = ?
                  AND submission_id = ? AND submission_version = ?
                """, (rs, _) -> acknowledgement(rs, "submission_id", "submission_version"),
                scope.practiceId(), scope.recordId(), scope.appointmentId(), submissionId, version)
                .stream().findFirst();
    }

    public Acknowledgement acknowledge(Scope scope, UUID submissionId, long version, UUID actor, String displayName) {
        return jdbc.queryForObject("""
                INSERT INTO preparation_acknowledgement
                    (practice_id, record_id, appointment_id, submission_id, submission_version, actor_id, actor_display_name)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                RETURNING *
                """, (rs, _) -> acknowledgement(rs, "submission_id", "submission_version"),
                scope.practiceId(), scope.recordId(), scope.appointmentId(), submissionId, version, actor, displayName);
    }

    public Optional<ReadHead> readHead(Scope scope) {
        return jdbc.query("""
                SELECT s.id, s.version, EXISTS (SELECT FROM preparation_acknowledgement a
                    WHERE a.practice_id = s.practice_id AND a.record_id = s.record_id
                      AND a.appointment_id = s.appointment_id AND a.submission_id = s.id) AS acknowledged
                FROM preparation_submission s
                WHERE s.practice_id = ? AND s.record_id = ? AND s.appointment_id = ?
                ORDER BY s.version DESC LIMIT 1
                """, (rs, _) -> new ReadHead(uuid(rs, "id"), rs.getLong("version"), rs.getBoolean("acknowledged")),
                scope.practiceId(), scope.recordId(), scope.appointmentId()).stream().findFirst();
    }

    public record ReadHead(UUID id, long version, boolean acknowledged) {
        public long cabinetVersion() {
            return cabinetVersion(version, acknowledged);
        }

        public static long cabinetVersion(long version, boolean acknowledged) {
            return 2 * version - (acknowledged ? 0 : 1);
        }
    }

    public String encode(Answers content) {
        return content == null ? null : json.writeValueAsString(content);
    }

    private Answers answers(ResultSet rs) throws SQLException {
        String value = rs.getString("answers");
        return value == null ? null : json.readValue(value, Answers.class);
    }

    private RowMapper<Submission> submissionMapper(boolean withAcknowledgement) {
        return (rs, _) -> {
            Answers content = answers(rs);
            var acknowledgement = withAcknowledgement && rs.getObject("actor_id") != null
                    ? acknowledgement(rs, "id", "version") : null;
            return new Submission(uuid(rs, "id"), rs.getLong("version"), uuid(rs, "author_id"),
                    rs.getString("author_display_name"), instant(rs, "submitted_at"), instant(rs, "original_start_at"),
                    content, content.hasInformation(), "PATIENT_REPORTED", acknowledgement);
        };
    }

    private static Acknowledgement acknowledgement(ResultSet rs, String idColumn, String versionColumn)
            throws SQLException {
        return new Acknowledgement(uuid(rs, idColumn), rs.getLong(versionColumn), uuid(rs, "actor_id"),
                rs.getString("actor_display_name"), instant(rs, "acknowledged_at"));
    }

    private static UUID uuid(ResultSet rs, String column) throws SQLException {
        return rs.getObject(column, UUID.class);
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
