package dev.aymen.etaye.ai.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class TaskResponses {

    private TaskResponses() {}

    public enum Status { QUEUED, RUNNING, SUCCEEDED, FAILED, CANCELLED }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Task(UUID id, long version, Instant createdAt, Instant updatedAt, UUID practiceId, UUID recordId,
                       String purpose, Status status, int attempt, UUID resultId, String failureCode, Instant queuedAt,
                       Instant finishedAt, UUID requestedBy, boolean canCancel, Boolean reused) {}

    public record Page(List<Task> items, String nextCursor) {}
}
