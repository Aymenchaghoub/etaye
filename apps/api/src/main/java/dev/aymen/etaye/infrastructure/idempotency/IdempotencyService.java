package dev.aymen.etaye.infrastructure.idempotency;

import dev.aymen.etaye.infrastructure.error.IdempotencyConflictException;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;

@Service
public class IdempotencyService {

    private static final String IDEMPOTENCY_TTL = "24 hours";

    public record VersionedAppointmentReceipt(UUID appointmentId, long version, OffsetDateTime recordedAt) {}

    public enum TargetType { PREPARATION, DOCUMENT_VERSION, PROCESSING_TASK }

    public record GenericReceipt(TargetType targetType, UUID targetId, Long targetVersion) {
        public GenericReceipt {
            Objects.requireNonNull(targetType, "targetType must not be null");
            Objects.requireNonNull(targetId, "targetId must not be null");
        }
    }

    private record ReceiptTarget(UUID patientId, UUID appointmentId, Long attendanceVersion,
                                 OffsetDateTime attendanceRecordedAt, GenericReceipt generic) {}

    private final JdbcTemplate jdbcTemplate;

    public IdempotencyService(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public String computeSha256(String input) {
        if (input == null) {
            return "";
        }
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }

    /**
     * Computes the body hash from a canonical structured form using length-prefixed fields
     * in sorted key order:
     * (key_length:key:(NULL | VAL:val_length:val);)
     * Never uses a '|' join, and null strictly differs from empty string "".
     */
    public String computeCanonicalBodyHash(Map<String, Object> fields) {
        Objects.requireNonNull(fields, "fields must not be null");
        // Always the natural key order: a TreeMap built with another comparator must give the same hash
        Map<String, Object> sorted = new TreeMap<>(fields);
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, Object> entry : sorted.entrySet()) {
            String key = entry.getKey();
            Object val = entry.getValue();
            sb.append(key.length()).append(':').append(key).append(':');
            if (val == null) {
                sb.append("NULL;");
            } else {
                String strVal = val.toString();
                sb.append("VAL:").append(strVal.length()).append(':').append(strVal).append(';');
            }
        }
        return computeSha256(sb.toString());
    }

    /**
     * Acquires a transaction-scoped advisory lock in PostgreSQL on a hash of
     * (actor, practice, operation, key_digest).
     * Serializes concurrent requests with the same idempotency key before reading the receipt.
     */
    public void acquireLock(UUID practiceId, UUID actorId, String operation, String keyDigest) {
        Objects.requireNonNull(practiceId, "practiceId must not be null");
        Objects.requireNonNull(actorId, "actorId must not be null");
        Objects.requireNonNull(operation, "operation must not be null");
        Objects.requireNonNull(keyDigest, "keyDigest must not be null");

        long lockKey = computeLockKey(practiceId, actorId, operation, keyDigest);
        jdbcTemplate.execute((Connection conn) -> {
            try (PreparedStatement ps = conn.prepareStatement("SELECT pg_advisory_xact_lock(?)")) {
                ps.setLong(1, lockKey);
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {}
                }
            }
            return null;
        });
    }

    public long computeLockKey(UUID practiceId, UUID actorId, String operation, String keyDigest) {
        String input = actorId + ":" + practiceId + ":" + operation + ":" + keyDigest;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
            return ByteBuffer.wrap(hash).getLong();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 not available", e);
        }
    }

    /**
     * Looks up a receipt under the key lock held by the caller's practice transaction.
     * The caller must recheck access to any returned resource.
     */
    public Optional<UUID> checkReceipt(UUID practiceId, UUID actorId, String operation,
                                       String keyDigest, String bodyHash) {
        return readReceipt(practiceId, actorId, operation, keyDigest, bodyHash,
                (rs, _) -> rs.getObject("response_resource", UUID.class));
    }

    public Optional<VersionedAppointmentReceipt> checkVersionedAppointmentReceipt(UUID practiceId, UUID actorId,
            String operation, String keyDigest, String bodyHash) {
        return readReceipt(practiceId, actorId, operation, keyDigest, bodyHash,
                (rs, _) -> new VersionedAppointmentReceipt(rs.getObject("response_resource", UUID.class),
                        rs.getLong("response_version"), rs.getObject("response_recorded_at", OffsetDateTime.class)));
    }

    /** Returns the stored target. The caller must authorize and resolve it within the owning record. */
    public Optional<GenericReceipt> checkGenericReceipt(UUID practiceId, UUID actorId, String operation,
            String keyDigest, String bodyHash) {
        return readReceipt(practiceId, actorId, operation, keyDigest, bodyHash,
                (rs, _) -> new GenericReceipt(TargetType.valueOf(rs.getString("response_target_type")),
                        rs.getObject("response_target_id", UUID.class), rs.getObject("target_version", Long.class)));
    }

    private <T> Optional<T> readReceipt(UUID practiceId, UUID actorId, String operation, String keyDigest,
                                        String bodyHash, RowMapper<T> mapper) {
        Objects.requireNonNull(practiceId, "practiceId must not be null");
        Objects.requireNonNull(actorId, "actorId must not be null");
        Objects.requireNonNull(operation, "operation must not be null");
        Objects.requireNonNull(keyDigest, "keyDigest must not be null");
        Objects.requireNonNull(bodyHash, "bodyHash must not be null");

        try {
            return jdbcTemplate.queryForObject("""
                SELECT body_hash, COALESCE(response_appointment, response_resource) AS response_resource,
                    response_version, response_recorded_at, response_target_type, response_target_id,
                    (response_metadata ->> 'version')::bigint AS target_version,
                    CASE WHEN expires_at <= clock_timestamp()
                        THEN public.consume_expired_idempotency_receipt(practice_id, actor_id, operation, key_digest)
                        ELSE false END AS consumed
                FROM public.idempotency_receipt
                WHERE practice_id = ? AND actor_id = ? AND operation = ? AND key_digest = ?
                """,
                (rs, rowNum) -> {
                    if (rs.getBoolean("consumed")) {
                        return Optional.empty();
                    }
                    String existingBodyHash = rs.getString("body_hash");
                    if (!Objects.equals(existingBodyHash, bodyHash)) {
                        throw new IdempotencyConflictException("Idempotency key replayed with different request body");
                    }
                    return Optional.ofNullable(mapper.mapRow(rs, rowNum));
                },
                practiceId, actorId, operation, keyDigest
            );
        } catch (EmptyResultDataAccessException e) {
            return Optional.empty();
        }
    }

    public void recordReceipt(UUID practiceId, UUID actorId, String operation,
                              String keyDigest, String bodyHash, UUID responseResource) {
        persistReceipt(practiceId, actorId, operation, keyDigest, bodyHash,
                new ReceiptTarget(Objects.requireNonNull(responseResource, "responseResource must not be null"),
                        null, null, null, null));
    }

    public void recordAppointmentReceipt(UUID practiceId, UUID actorId, String operation,
                                         String keyDigest, String bodyHash, UUID appointmentId) {
        persistReceipt(practiceId, actorId, operation, keyDigest, bodyHash,
                new ReceiptTarget(null, Objects.requireNonNull(appointmentId, "appointmentId must not be null"),
                        null, null, null));
    }

    public void recordVersionedAppointmentReceipt(UUID practiceId, UUID actorId, String operation, String keyDigest,
                                                  String bodyHash, VersionedAppointmentReceipt receipt) {
        persistReceipt(practiceId, actorId, operation, keyDigest, bodyHash,
                new ReceiptTarget(null, receipt.appointmentId(), receipt.version(), receipt.recordedAt(), null));
    }

    public void recordGenericReceipt(UUID practiceId, UUID actorId, String operation, String keyDigest,
                                     String bodyHash, GenericReceipt receipt) {
        persistReceipt(practiceId, actorId, operation, keyDigest, bodyHash,
                new ReceiptTarget(null, null, null, null, Objects.requireNonNull(receipt, "receipt must not be null")));
    }

    private void persistReceipt(UUID practiceId, UUID actorId, String operation, String keyDigest,
                                String bodyHash, ReceiptTarget target) {
        Objects.requireNonNull(practiceId, "practiceId must not be null");
        Objects.requireNonNull(actorId, "actorId must not be null");
        Objects.requireNonNull(operation, "operation must not be null");
        Objects.requireNonNull(keyDigest, "keyDigest must not be null");
        Objects.requireNonNull(bodyHash, "bodyHash must not be null");
        GenericReceipt generic = target.generic();

        jdbcTemplate.update("""
            INSERT INTO public.idempotency_receipt (
                practice_id, actor_id, operation, key_digest, body_hash, response_resource, response_appointment,
                response_version, response_recorded_at, outcome, response_target_type, response_target_id,
                response_metadata, created_at, expires_at
            )
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                NULLIF(jsonb_build_object('version', CAST(? AS bigint)), '{"version": null}'::jsonb),
                created_at, created_at + CAST(? AS interval)
            FROM (SELECT clock_timestamp() AS created_at) AS receipt_time
            """,
            practiceId,
            actorId,
            operation,
            keyDigest,
            bodyHash,
            target.patientId(),
            target.appointmentId(),
            target.attendanceVersion(),
            target.attendanceRecordedAt(),
            target.attendanceVersion() == null && generic == null ? "CREATED" : "COMMITTED",
            generic == null ? null : generic.targetType().name(),
            generic == null ? null : generic.targetId(),
            generic == null ? null : generic.targetVersion(),
            IDEMPOTENCY_TTL
        );
    }
}
