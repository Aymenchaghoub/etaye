package dev.aymen.etaye.infrastructure.security;

import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.transaction.PracticeTransaction;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.UUID;
import java.util.function.Supplier;

@Service
public class ClinicalScope {

    public static final String READ = "CLINICAL_READ";
    public static final String WRITE = "CLINICAL_WRITE";

    private final PracticeTransaction transactions;
    private final JdbcTemplate jdbc;

    public ClinicalScope(PracticeTransaction transactions, JdbcTemplate jdbc) {
        this.transactions = transactions;
        this.jdbc = jdbc;
    }

    public <T> T execute(UUID practice, UUID actor, String capability, Supplier<T> action) {
        return transactions.execute(practice, () -> {
            if (!holdsGrant(actor, capability)) throw new ResourceNotFoundException("Resource not found");
            return action.get();
        });
    }

    /** Locks the current account, practice, membership and practitioner rows through commit. */
    public boolean holdsGrant(UUID actor, String capability) {
        if (transactions.getActivePracticeId() == null) {
            throw new IllegalStateException("Clinical grant requires a practice transaction");
        }
        jdbc.queryForObject("SELECT set_config('etaye.account_id', ?, true)", String.class, actor.toString());
        boolean granted = Boolean.TRUE.equals(jdbc.queryForObject("SELECT public.lock_brief_clinical_grant(?, ?)",
                Boolean.class, actor, capability));
        if (granted) {
            jdbc.queryForObject("SELECT set_config('etaye.preparation_audience', 'CLINICAL', true)", String.class);
        }
        return granted;
    }
}
