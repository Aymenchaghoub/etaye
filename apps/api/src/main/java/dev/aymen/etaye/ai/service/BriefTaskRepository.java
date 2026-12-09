package dev.aymen.etaye.ai.service;

import dev.aymen.etaye.ai.dto.TaskResponses.Status;
import dev.aymen.etaye.ai.dto.TaskResponses.Task;
import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.http.ScopedPage;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class BriefTaskRepository {

    private static final String LIVE_LEASE = """
            WHERE practice_id = ? AND record_id = ? AND id = ? AND status = 'RUNNING' AND lease_token = ?
                AND least(lease_expires_at, deadline_at) > clock_timestamp()
            """;

    record TaskRow(UUID id, UUID practice, UUID record, UUID snapshot, UUID requester, String purpose, Status status,
                   long version, int attempt, UUID result, String failure, Instant queuedAt, Instant updatedAt,
                   Instant finishedAt, UUID lease, String correlation) {
        Task response(UUID actor, boolean canWrite, Boolean reused) {
            return new Task(id, version, queuedAt, updatedAt, practice, record, purpose, status, attempt, result,
                    failure, queuedAt, finishedAt, requester, status == Status.QUEUED
                    && (requester.equals(actor) || canWrite), reused);
        }
    }

    private final JdbcTemplate jdbc;

    BriefTaskRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    TaskRow create(UUID practice, UUID record, UUID snapshot, UUID requester, String purpose, Duration deadline,
                   String correlation) {
        return jdbc.query("""
                INSERT INTO processing_task (id, practice_id, record_id, source_snapshot_id, requester_id, purpose,
                    deadline_at, correlation_id)
                VALUES (?, ?, ?, ?, ?, ?, clock_timestamp() + (? * interval '1 millisecond'), ?) RETURNING *
                """, BriefTaskRepository::map, UUID.randomUUID(), practice, record, snapshot, requester, purpose,
                deadline.toMillis(), correlation).getFirst();
    }

    TaskRow find(UUID practice, UUID id, boolean lock) {
        return jdbc.query("SELECT * FROM processing_task WHERE practice_id = ? AND id = ?"
                + (lock ? " FOR UPDATE" : ""), BriefTaskRepository::map, practice, id).stream().findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("Resource not found"));
    }

    Optional<TaskRow> active(UUID practice, UUID record, String purpose) {
        return jdbc.query("""
                SELECT * FROM processing_task WHERE practice_id = ? AND record_id = ? AND purpose = ?
                    AND status IN ('QUEUED', 'RUNNING')
                """, BriefTaskRepository::map, practice, record, purpose).stream().findFirst();
    }

    List<TaskRow> list(UUID practice, UUID record, ScopedPage page) {
        TaskRow after = page.after() == null ? null : jdbc.query("""
                SELECT * FROM processing_task WHERE practice_id = ? AND id = ?
                    AND (CAST(? AS uuid) IS NULL OR record_id = ?)
                """, BriefTaskRepository::map, practice, page.after(), record, record).stream().findFirst()
                .orElseThrow(() -> new InvalidParameterException("cursor does not belong to this view"));
        return jdbc.query("""
                SELECT * FROM processing_task WHERE practice_id = ? AND (CAST(? AS uuid) IS NULL OR record_id = ?)
                    AND (CAST(? AS uuid) IS NULL OR (queued_at, id) < (?, ?))
                ORDER BY queued_at DESC, id DESC LIMIT ?
                """, BriefTaskRepository::map, practice, record, record, page.after(),
                after == null ? null : OffsetDateTime.ofInstant(after.queuedAt(), ZoneOffset.UTC), page.after(),
                page.size() + 1);
    }

    long quotaRetryAfter(UUID practice, int quota) {
        var next = jdbc.query("""
                SELECT GREATEST(1, ceil(extract(epoch FROM queued_at + interval '24 hours' - clock_timestamp())))::bigint
                FROM processing_task WHERE practice_id = ? AND queued_at > clock_timestamp() - interval '24 hours'
                ORDER BY queued_at DESC, id DESC OFFSET ? LIMIT 1
                """, (rs, row) -> rs.getLong(1), practice, quota - 1);
        return next.isEmpty() ? 0L : next.getFirst();
    }

    TaskRow cancel(TaskRow task) {
        return jdbc.query("""
                UPDATE processing_task SET status = 'CANCELLED', version = version + 1,
                    finished_at = clock_timestamp(), updated_at = clock_timestamp()
                WHERE practice_id = ? AND record_id = ? AND id = ? AND status = 'QUEUED' RETURNING *
                """, BriefTaskRepository::map, task.practice(), task.record(), task.id()).getFirst();
    }

    List<UUID> dispatchablePractices() {
        return jdbc.query("SELECT practice_id FROM public.claimable_brief_practices()",
                (rs, row) -> rs.getObject(1, UUID.class));
    }

    void expire(UUID practice) {
        jdbc.update("""
                WITH expired AS (
                    SELECT id FROM processing_task WHERE practice_id = ?
                        AND ((status = 'QUEUED' AND deadline_at <= clock_timestamp())
                            OR (status = 'RUNNING' AND least(lease_expires_at, deadline_at) <= clock_timestamp()))
                    ORDER BY queued_at, id LIMIT 32 FOR UPDATE SKIP LOCKED
                )
                UPDATE processing_task t SET status = 'FAILED', version = version + 1,
                    failure_code = CASE WHEN deadline_at <= clock_timestamp() THEN 'CALCULATION_DEADLINE'
                        ELSE 'CALCULATION_LEASE_EXPIRED' END,
                    lease_token = NULL, lease_expires_at = NULL, finished_at = clock_timestamp(),
                    updated_at = clock_timestamp()
                FROM expired WHERE t.practice_id = ? AND t.id = expired.id
                """, practice, practice);
    }

    Optional<TaskRow> claim(UUID practice, Duration lease) {
        return jdbc.query("""
                WITH queued AS (
                    SELECT id FROM processing_task WHERE practice_id = ? AND status = 'QUEUED'
                        AND deadline_at > clock_timestamp()
                    ORDER BY queued_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
                )
                UPDATE processing_task t SET status = 'RUNNING', version = version + 1, attempt = attempt + 1,
                    lease_token = ?, lease_expires_at = least(deadline_at,
                        clock_timestamp() + (? * interval '1 millisecond')), updated_at = clock_timestamp()
                FROM queued WHERE t.practice_id = ? AND t.id = queued.id RETURNING t.*
                """, BriefTaskRepository::map, practice, UUID.randomUUID(), lease.toMillis(), practice)
                .stream().findFirst();
    }

    boolean hasLease(TaskRow task, boolean lock) {
        return !jdbc.query("SELECT 1 FROM processing_task " + LIVE_LEASE + (lock ? "FOR UPDATE" : ""),
                (rs, row) -> rs.getInt(1), task.practice(), task.record(), task.id(), task.lease()).isEmpty();
    }

    boolean succeed(TaskRow task, UUID version) {
        return jdbc.update("""
                UPDATE processing_task SET status = 'SUCCEEDED', result_id = ?, version = version + 1,
                    lease_token = NULL, lease_expires_at = NULL, finished_at = clock_timestamp(),
                    updated_at = clock_timestamp()
                """ + LIVE_LEASE, version, task.practice(), task.record(), task.id(), task.lease()) == 1;
    }

    void fail(TaskRow task, String reason) {
        jdbc.update("""
                UPDATE processing_task SET status = 'FAILED', failure_code = ?, version = version + 1,
                    lease_token = NULL, lease_expires_at = NULL, finished_at = clock_timestamp(),
                    updated_at = clock_timestamp()
                """ + LIVE_LEASE, reason, task.practice(), task.record(), task.id(), task.lease());
    }

    private static TaskRow map(ResultSet rs, int number) throws SQLException {
        return new TaskRow(rs.getObject("id", UUID.class), rs.getObject("practice_id", UUID.class),
                rs.getObject("record_id", UUID.class), rs.getObject("source_snapshot_id", UUID.class),
                rs.getObject("requester_id", UUID.class), rs.getString("purpose"), Status.valueOf(rs.getString("status")),
                rs.getLong("version"), rs.getInt("attempt"), rs.getObject("result_id", UUID.class),
                rs.getString("failure_code"), instant(rs, "queued_at"), instant(rs, "updated_at"),
                instant(rs, "finished_at"), rs.getObject("lease_token", UUID.class), rs.getString("correlation_id"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
