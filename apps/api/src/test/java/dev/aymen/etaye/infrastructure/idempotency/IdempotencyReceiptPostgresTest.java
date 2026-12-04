package dev.aymen.etaye.infrastructure.idempotency;

import dev.aymen.etaye.AbstractPostgresTest;
import dev.aymen.etaye.infrastructure.error.IdempotencyConflictException;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.GenericReceipt;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.TargetType;
import dev.aymen.etaye.infrastructure.transaction.PracticeTransaction;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest
class IdempotencyReceiptPostgresTest extends AbstractPostgresTest {

    private static final String OPERATION = "submitOwnPreparation";
    private static final String DIGEST = "synthetic-key-digest";
    private static final String BODY = "synthetic-body-hash";
    private static final String CONSUME = "SELECT public.consume_expired_idempotency_receipt(?, ?, ?, ?)";
    private static final String CONSUME_SIGNATURE = "public.consume_expired_idempotency_receipt(uuid,uuid,varchar,varchar)";

    @Autowired private JdbcTemplate jdbc;
    @Autowired private PracticeTransaction transactions;
    @Autowired private IdempotencyService receipts;

    @Test
    void boundedFunctionRespectsEffectivePrivilegesAndForcedRowSecurity() throws Exception {
        var function = jdbc.queryForMap("""
                SELECT r.rolname AS owner, r.rolsuper, r.rolbypassrls, p.prosecdef, p.proconfig::text,
                    has_function_privilege('etaye_runtime', p.oid, 'EXECUTE') AS runtime_execute,
                    has_function_privilege('etaye_identity', p.oid, 'EXECUTE') AS identity_execute,
                    EXISTS (SELECT FROM aclexplode(p.proacl) WHERE grantee = 0) AS public_grant
                FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner WHERE p.oid = ?::regprocedure
                """, CONSUME_SIGNATURE);
        assertThat(function).containsEntry("owner", OWNER_USER).containsEntry("rolsuper", false)
                .containsEntry("rolbypassrls", false).containsEntry("prosecdef", true)
                .containsEntry("runtime_execute", true).containsEntry("identity_execute", false)
                .containsEntry("public_grant", false);
        assertThat(function).containsEntry("proconfig", "{search_path=pg_catalog,row_security=on}");
        assertThat(jdbc.queryForObject("""
                SELECT relrowsecurity AND relforcerowsecurity AND pg_get_userbyid(relowner) = 'etaye_owner'
                FROM pg_class WHERE oid = 'public.idempotency_receipt'::regclass
                """, Boolean.class)).isTrue();

        UUID own = createPracticeAsOwner("Receipt cabinet A");
        UUID foreign = createPracticeAsOwner("Receipt cabinet B");
        UUID actor = UUID.randomUUID();
        UUID otherActor = UUID.randomUUID();
        record(own, actor, "active");
        record(own, actor, DIGEST);
        record(own, otherActor, DIGEST);
        record(foreign, actor, DIGEST);
        expire(own, DIGEST);
        expire(foreign, DIGEST);

        assertThat(consume(own, actor, OPERATION, DIGEST)).isFalse();
        transactions.executeVoid(own, () -> {
            receipts.acquireLock(own, actor, OPERATION, DIGEST);
            assertThat(consume(foreign, actor, OPERATION, DIGEST)).isFalse();
            assertThat(consume(own, actor, "acknowledgePreparation", DIGEST)).isFalse();
            assertThat(consume(own, actor, OPERATION, "active")).isFalse();
            assertThat(consume(own, actor, OPERATION, DIGEST)).isTrue();
            assertThat(consume(own, actor, OPERATION, DIGEST)).isFalse();
            assertThat(countReceipts()).isEqualTo(2);
        });
        assertThat(transactions.execute(foreign, this::countReceipts)).isEqualTo(1);

        assertDenied(RUNTIME_USER, RUNTIME_PASSWORD, "DELETE FROM public.idempotency_receipt");
        assertDenied(IDENTITY_USER, IDENTITY_PASSWORD, "SELECT public.consume_expired_idempotency_receipt(NULL, NULL, NULL, NULL)");
    }

    @ParameterizedTest
    @EnumSource(TargetType.class)
    void genericReceiptRoundTripsAndExpiresUsingTheInsertionClock(TargetType type) {
        UUID practice = createPracticeAsOwner("Generic receipt cabinet");
        UUID actor = UUID.randomUUID();
        GenericReceipt original = new GenericReceipt(type, UUID.randomUUID(), Long.MAX_VALUE);
        transactions.executeVoid(practice, () -> {
            receipts.acquireLock(practice, actor, OPERATION, DIGEST);
            assertThat(receipts.checkGenericReceipt(practice, actor, OPERATION, DIGEST, BODY)).isEmpty();
            receipts.recordGenericReceipt(practice, actor, OPERATION, DIGEST, BODY, original);
            assertThat(jdbc.queryForObject("""
                    SELECT expires_at - created_at = interval '24 hours' AND created_at > transaction_timestamp()
                        AND response_resource IS NULL AND response_appointment IS NULL AND response_version IS NULL
                    FROM public.idempotency_receipt
                    """, Boolean.class)).isTrue();
            assertThat(receipts.checkGenericReceipt(practice, actor, OPERATION, DIGEST, BODY)).contains(original);
            assertThatThrownBy(() -> receipts.checkGenericReceipt(practice, actor, OPERATION, DIGEST, "different"))
                    .isInstanceOf(IdempotencyConflictException.class);
        });
        expire(practice, DIGEST);
        var replacement = new GenericReceipt(type, UUID.randomUUID(), null);
        transactions.executeVoid(practice, () -> {
            receipts.acquireLock(practice, actor, OPERATION, DIGEST);
            assertThat(receipts.checkGenericReceipt(practice, actor, OPERATION, DIGEST, "different")).isEmpty();
            receipts.recordGenericReceipt(practice, actor, OPERATION, DIGEST, "different", replacement);
            assertThat(receipts.checkGenericReceipt(practice, actor, OPERATION, DIGEST, "different")).contains(replacement);
        });
        assertThat(transactions.execute(practice, this::countReceipts)).isEqualTo(1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "null", "[]", "{\"version\":\"1\"}", "{\"version\":-1}", "{\"version\":1.5}",
            "{\"version\":9223372036854775808}", "{\"version\":1,\"text\":\"synthetic\"}"})
    void genericMetadataRejectsEverythingOutsideTheBoundedVersion(String metadata) {
        UUID practice = createPracticeAsOwner("Metadata constraint cabinet");
        assertThatThrownBy(() -> transactions.executeVoid(practice, () -> jdbc.update("""
                INSERT INTO public.idempotency_receipt (practice_id, actor_id, operation, key_digest, body_hash,
                    outcome, expires_at, response_target_type, response_target_id, response_metadata)
                VALUES (?, ?, ?, ?, ?, 'COMMITTED', clock_timestamp(), 'PREPARATION', ?, ?::jsonb)
                """, practice, UUID.randomUUID(), OPERATION, DIGEST, BODY, UUID.randomUUID(), metadata)))
                .isInstanceOf(DataIntegrityViolationException.class).hasMessageContaining("ck_idempotency_receipt_generic_target");
    }

    private void record(UUID practice, UUID actor, String digest) {
        transactions.executeVoid(practice, () -> {
            receipts.acquireLock(practice, actor, OPERATION, digest);
            receipts.recordGenericReceipt(practice, actor, OPERATION, digest,
                    BODY, new GenericReceipt(TargetType.PREPARATION, UUID.randomUUID(), 0L));
        });
    }

    private void expire(UUID practice, String digest) {
        executeAsOwner("BEGIN; SELECT pg_catalog.set_config('etaye.practice_id','" + practice + "',true); "
                + "UPDATE public.idempotency_receipt SET expires_at = clock_timestamp() WHERE key_digest='" + digest + "'; COMMIT;");
    }

    private Boolean consume(UUID practice, UUID actor, String operation, String digest) {
        return jdbc.queryForObject(CONSUME, Boolean.class, practice, actor, operation, digest);
    }

    private Integer countReceipts() {
        return jdbc.queryForObject("SELECT count(*) FROM public.idempotency_receipt", Integer.class);
    }

    private static void assertDenied(String role, String password, String statement) throws SQLException {
        try (var db = DriverManager.getConnection(POSTGRES_CONTAINER.getJdbcUrl(), role, password);
             var sql = db.createStatement()) {
            assertThatThrownBy(() -> sql.execute(statement)).isInstanceOfSatisfying(SQLException.class,
                    exception -> assertThat(exception.getSQLState()).isEqualTo("42501"));
        }
    }
}
