package dev.aymen.etaye.scheduling.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.UUID;

public record AppointmentInput(
        @NotNull UUID recordId,
        @NotNull UUID practitionerId,
        @NotNull Instant startAt,
        @NotNull Instant endAt,
        @NotBlank @Size(max = 80) String timezone,
        @Size(min = 1, max = 500) String schedulingReason) {}
