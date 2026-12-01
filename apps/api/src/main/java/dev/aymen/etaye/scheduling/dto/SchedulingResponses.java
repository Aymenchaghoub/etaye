package dev.aymen.etaye.scheduling.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class SchedulingResponses {

    private SchedulingResponses() {}

    public record Page<T>(List<T> items, String nextCursor) {}

    public record Practitioner(UUID id, String displayName) {}

    public record Slot(UUID practitionerId, Instant startAt, Instant endAt, String timezone,
                       String practitionerDisplayName) {}

    public record SlotPage(List<Slot> items, String nextCursor, String timezone) {}

    @JsonInclude(value = JsonInclude.Include.NON_NULL)
    public record Appointment(UUID id, long version, Instant createdAt, Instant updatedAt, UUID practiceId,
                              UUID recordId, UUID practitionerId, Instant startAt, Instant endAt, String timezone,
                              String state, String schedulingReason, String cancellationReason,
                              String practitionerDisplayName, String patientDisplayName,
                              Instant checkedInAt, Instant attendanceCompletedAt) {}

    public record AttendanceOutcome(UUID appointmentId, String state, long version, Instant recordedAt) {}

}
