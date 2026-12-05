package dev.aymen.etaye.records.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class PreparationResponses {

    private PreparationResponses() {}

    public enum Choice { YES, NO, UNKNOWN, DECLINED }
    public enum Window { OPEN, CANCELLED, COMPLETED, NO_SHOW, ENCOUNTER_LOCKED }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Answers(@Size(max = 5000) String concerns, @Size(max = 5000) String questions,
                          Choice allergy, @Size(max = 5000) String allergyDetails,
                          Choice treatmentChange, @Size(max = 5000) String reportedTreatments) {

        public boolean hasInformation() {
            return concerns != null || questions != null || allergy != null || allergyDetails != null
                    || treatmentChange != null || reportedTreatments != null;
        }
    }

    public record SubmitInput(@NotNull @Valid Answers answers, Boolean sharingConfirmed) {}

    public record Visit(UUID practiceId, UUID recordId, UUID appointmentId, Instant startAt, String timezone,
                        String practitionerDisplayName, Window window) {}

    public record Draft(Instant originalStartAt, Instant savedAt, Answers answers) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Submission(UUID id, long version, UUID authorId, String authorDisplayName, Instant submittedAt,
                             Instant originalStartAt, Answers answers, boolean hasInformation,
                             String sourceType, Acknowledgement acknowledgement) {}

    public record Acknowledgement(UUID submissionId, long submissionVersion,
                                  UUID actorId, String actorDisplayName, Instant acknowledgedAt) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record PatientPreparation(Visit visit, long version, Draft draft, List<Submission> submissions) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record CabinetPreparation(Visit visit, Long version, boolean canAcknowledge, List<Submission> submissions) {}

    public record SubmissionOutcome(long version, Submission submission) {}
}
