package dev.aymen.etaye.ai.service;

import dev.aymen.etaye.ai.service.BriefTaskRepository.TaskRow;
import dev.aymen.etaye.documents.dto.BriefResponses.Content;
import dev.aymen.etaye.documents.service.BriefDocumentService;
import dev.aymen.etaye.documents.service.BriefDocumentService.Snapshot;
import dev.aymen.etaye.infrastructure.security.ClinicalScope;
import dev.aymen.etaye.infrastructure.transaction.PracticeTransaction;
import dev.aymen.etaye.records.service.BriefEvidenceService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

@Component
class BriefDispatcher {

    private static final Logger LOG = LoggerFactory.getLogger(BriefDispatcher.class);

    private final BriefTaskRepository tasks;
    private final BriefDocumentService documents;
    private final BriefEvidenceService evidence;
    private final BriefComposer composer;
    private final PracticeTransaction transactions;
    private final ClinicalScope clinical;
    private final Duration lease;

    BriefDispatcher(BriefTaskRepository tasks, BriefDocumentService documents, BriefEvidenceService evidence,
                    BriefComposer composer, PracticeTransaction transactions, ClinicalScope clinical,
                    @Value("${etaye.brief.lease:PT10S}") Duration lease) {
        if (lease.toMillis() < 1) throw new IllegalArgumentException("Invalid brief task lease");
        this.tasks = tasks;
        this.documents = documents;
        this.evidence = evidence;
        this.composer = composer;
        this.transactions = transactions;
        this.clinical = clinical;
        this.lease = lease;
    }

    @Configuration(proxyBeanMethods = false)
    @EnableScheduling
    @ConditionalOnProperty(name = "etaye.brief.dispatch-enabled", havingValue = "true", matchIfMissing = true)
    static class Scheduling {}

    @Scheduled(fixedDelayString = "${etaye.brief.dispatch-delay-ms:500}")
    void poll() {
        for (UUID practice : tasks.dispatchablePractices()) {
            claim(practice).ifPresent(this::process);
        }
    }

    Optional<TaskRow> claim(UUID practice) {
        return transactions.execute(practice, () -> {
            tasks.expire(practice);
            return tasks.claim(practice, lease);
        });
    }

    void process(TaskRow task) {
        try {
            Snapshot snapshot = read(task);
            if (snapshot == null) return;
            Content content = composer.compose(snapshot.evidence(), snapshot.previousVisit());
            complete(task, content);
        } catch (RuntimeException failure) {
            LOG.warn("Brief calculation failed: class={}, correlationId={}", failure.getClass().getName(), task.correlation());
            transactions.executeVoid(task.practice(), () -> tasks.fail(task, "CALCULATION_FAILED"));
        }
    }

    Snapshot read(TaskRow task) {
        return transactions.execute(task.practice(), () -> {
            if (!clinical.holdsGrant(task.requester(), ClinicalScope.WRITE)) {
                tasks.fail(task, "CALCULATION_ACCESS_REVOKED");
                return null;
            }
            if (!tasks.hasLease(task, false)) return null;
            evidence.currentRevision(task.practice(), task.record(), false);
            return documents.readSnapshot(task.practice(), task.record(), task.snapshot());
        });
    }

    void complete(TaskRow task, Content content) {
        transactions.executeVoid(task.practice(), () -> {
            if (!clinical.holdsGrant(task.requester(), ClinicalScope.WRITE)) {
                tasks.fail(task, "CALCULATION_ACCESS_REVOKED");
                return;
            }
            evidence.currentRevision(task.practice(), task.record(), true);
            if (!tasks.hasLease(task, true)) return;
            UUID version = documents.addVersion(task.practice(), task.record(), task.snapshot(), content);
            if (!tasks.succeed(task, version)) {
                // Insertion and final lease check share the transaction, so an expired worker commits no version.
                throw new IllegalStateException("The brief task lease expired before commit");
            }
        });
    }
}
