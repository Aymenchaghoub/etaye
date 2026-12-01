package dev.aymen.etaye.scheduling.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record CancellationInput(
        @NotBlank @Size(max = 1000)
        // Control characters other than tab and line breaks are refused with the field error of the reason.
        @Pattern(regexp = "(?s)(?!.*[\\p{Cc}&&[^\\r\\n\\t]]).*") String reason) {}
