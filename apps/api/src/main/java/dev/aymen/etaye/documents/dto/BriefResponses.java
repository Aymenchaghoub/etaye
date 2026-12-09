package dev.aymen.etaye.documents.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.aymen.etaye.records.dto.EventDateResponse;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class BriefResponses {

    private BriefResponses() {}

    public enum Freshness {
        CURRENT, STALE;

        public static Freshness at(long snapshotRevision, long currentRevision) {
            return snapshotRevision == currentRevision ? CURRENT : STALE;
        }
    }

    public enum Kind { SOURCE_FACT, CONTRADICTION, MISSING_INFORMATION }

    public enum Section { CHANGES, CONTRADICTIONS, GAPS, OBSERVATIONS }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Citation(String statementId, UUID sourceRevisionId, String locator, String excerpt,
                           String supportReview, String sourceReference, String sourceLabel,
                           EventDateResponse sourceEventDate, Instant sourceRecordedAt) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Statement(String id, Kind kind, Section section, String text, List<Citation> citations, String basis) {}

    public record Acknowledgement(UUID actorId, String actorLabel, Instant acknowledgedAt, long versionNumber,
                                  long recordRevision, Freshness freshness) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Version(UUID id, long version, Instant createdAt, Instant updatedAt, UUID practiceId, UUID recordId,
                          UUID documentId, long versionNumber, String purpose, String businessStatus,
                          Freshness freshness, String humanContent, String generatedBaseline, List<Citation> citations,
                          String sourceSnapshotHash, UUID acknowledgedBy, Instant acknowledgedAt,
                          List<Statement> statements, List<Acknowledgement> acknowledgements, long recordRevision,
                          Instant previousVisitAt, boolean canAcknowledge) {}

    public record Page(List<Version> items, String nextCursor, boolean canGenerate) {}

    public record Content(String text, List<Statement> statements, List<Citation> citations) {}
}
