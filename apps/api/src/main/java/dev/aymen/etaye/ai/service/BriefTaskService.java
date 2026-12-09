package dev.aymen.etaye.ai.service;

import dev.aymen.etaye.ai.dto.TaskResponses.Page;
import dev.aymen.etaye.ai.dto.TaskResponses.Status;
import dev.aymen.etaye.ai.dto.TaskResponses.Task;
import dev.aymen.etaye.audit.service.AuditService;
import dev.aymen.etaye.documents.service.BriefDocumentService;
import dev.aymen.etaye.documents.service.BriefDocumentService.Snapshot;
import dev.aymen.etaye.infrastructure.error.BriefRefusalException;
import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.error.StaleVersionException;
import dev.aymen.etaye.infrastructure.http.ScopedPage;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService;
import dev.aymen.etaye.infrastructure.idempotency.ScopedReceipt;
import dev.aymen.etaye.infrastructure.security.ClinicalScope;
import dev.aymen.etaye.records.service.BriefEvidenceService;
import dev.aymen.etaye.scheduling.service.SchedulingService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import static dev.aymen.etaye.documents.service.BriefDocumentService.BRIEF;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.BRIEF_SOURCE_SELECTION_FORBIDDEN;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.DOCUMENT_PURPOSE_UNAVAILABLE;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.STALE_RECORD_REVISION;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.TASK_NOT_CANCELLABLE;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.TASK_QUOTA_EXCEEDED;
import static dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.TargetType.PROCESSING_TASK;

@Service
public class BriefTaskService {

    private final BriefTaskRepository tasks;
    private final BriefDocumentService documents;
    private final BriefEvidenceService evidence;
    private final SchedulingService scheduling;
    private final ClinicalScope clinical;
    private final IdempotencyService receipts;
    private final AuditService audit;
    private final Duration deadline;
    private final int quota;

    BriefTaskService(BriefTaskRepository tasks, BriefDocumentService documents, BriefEvidenceService evidence,
                     SchedulingService scheduling, ClinicalScope clinical, IdempotencyService receipts, AuditService audit,
                     @Value("${etaye.brief.deadline:PT30S}") Duration deadline,
                     @Value("${etaye.brief.daily-quota:20}") int quota) {
        if (deadline.toMillis() < 1 || quota < 1) throw new IllegalArgumentException("Invalid brief task bounds");
        this.tasks = tasks;
        this.documents = documents;
        this.evidence = evidence;
        this.scheduling = scheduling;
        this.clinical = clinical;
        this.receipts = receipts;
        this.audit = audit;
        this.deadline = deadline;
        this.quota = quota;
    }

    public Task request(UUID practice, UUID actor, UUID record, long revision, String purpose,
                        boolean customSources, String key, String correlation) {
        return clinical.execute(practice, actor, ClinicalScope.WRITE, () -> {
            evidence.currentRevision(practice, record, false);
            if (!BRIEF.equals(purpose)) throw new BriefRefusalException(DOCUMENT_PURPOSE_UNAVAILABLE);
            if (customSources) throw new BriefRefusalException(BRIEF_SOURCE_SELECTION_FORBIDDEN);
            var receipt = ScopedReceipt.lock(receipts, practice, actor, "requestGeneration", key,
                    Map.of("record", record, "purpose", purpose, "revision", revision), PROCESSING_TASK);
            var previous = receipt.previous();
            if (previous.isPresent()) {
                var task = tasks.find(practice, previous.get().targetId(), false);
                if (!record.equals(task.record())) throw hidden();
                return task.response(actor, true, true);
            }

            // Serialize admission per practice so parallel record requests cannot overspend its quota.
            receipts.acquireLock(practice, practice, "brief-admission", BRIEF);
            int current = evidence.currentRevision(practice, record, true);
            if (current != revision) throw new BriefRefusalException(STALE_RECORD_REVISION);
            var active = tasks.active(practice, record, purpose);
            if (active.isPresent()) {
                var task = active.get();
                receipt.save(task.id(), task.version());
                return task.response(actor, true, true);
            }
            long retryAfter = tasks.quotaRetryAfter(practice, quota);
            if (retryAfter != 0) throw new BriefRefusalException(TASK_QUOTA_EXCEEDED, retryAfter);

            var visit = scheduling.briefVisitContext(practice, record, actor);
            UUID snapshot = documents.storeSnapshot(practice, record, current,
                    new Snapshot(evidence.capture(practice, record, visit.timezone()), visit.completion()));
            var task = tasks.create(practice, record, snapshot, actor, purpose, deadline, correlation);
            audit.recordEvent(practice, actor, "BRIEF_GENERATION_REQUESTED", "PROCESSING_TASK", task.id(),
                    task.version(), "SUCCESS", correlation, "{}");
            receipt.save(task.id(), task.version());
            return task.response(actor, true, false);
        });
    }

    public Task read(UUID practice, UUID actor, UUID id) {
        return clinical.execute(practice, actor, ClinicalScope.READ, () -> {
            var task = tasks.find(practice, id, false);
            return task.response(actor, clinical.holdsGrant(actor, ClinicalScope.WRITE), null);
        });
    }

    public Page list(UUID practice, UUID actor, UUID record, String cursor, Integer limit) {
        return clinical.execute(practice, actor, ClinicalScope.READ, () -> {
            if (record != null) evidence.currentRevision(practice, record, false);
            var page = ScopedPage.parse(receipts, limit, cursor, "brief-tasks:" + practice + ":" + actor + ":" + record);
            var rows = tasks.list(practice, record, page);
            boolean canWrite = clinical.holdsGrant(actor, ClinicalScope.WRITE);
            return new Page(page.items(rows).stream().map(row -> row.response(actor, canWrite, null)).toList(),
                    page.next(rows.stream().map(BriefTaskRepository.TaskRow::id).toList()));
        });
    }

    public Task cancel(UUID practice, UUID actor, UUID id, long expected, String reason, String key) {
        return clinical.execute(practice, actor, ClinicalScope.READ, () -> {
            var receipt = ScopedReceipt.lock(receipts, practice, actor, "cancelProcessingTask", key,
                    Map.of("task", id, "version", expected, "reason", reason), PROCESSING_TASK);
            var task = tasks.find(practice, id, true);
            boolean canWrite = clinical.holdsGrant(actor, ClinicalScope.WRITE);
            if (!canWrite && !task.requester().equals(actor)) throw hidden();
            var prior = receipt.previous();
            if (prior.isPresent()) {
                if (!prior.get().targetId().equals(id)) throw hidden();
                return task.response(actor, canWrite, null);
            }
            if (task.version() != expected) throw new StaleVersionException("The task version is no longer current");
            if (task.status() != Status.QUEUED) throw new BriefRefusalException(TASK_NOT_CANCELLABLE);
            var cancelled = tasks.cancel(task);
            receipt.save(id, cancelled.version());
            return cancelled.response(actor, canWrite, null);
        });
    }

    private static ResourceNotFoundException hidden() {
        return new ResourceNotFoundException("Resource not found");
    }
}
