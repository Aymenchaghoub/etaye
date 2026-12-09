package dev.aymen.etaye.records.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Structured evidence recorded at a locked record watermark. All referenced source revisions are immutable. */
public record BriefEvidence(List<Source> sources, List<Fact> facts, List<Section> sections, boolean truncated) {

    public record Source(UUID id, String reference, String label, String locator, EventDateResponse eventDate,
                         Instant recordedAt, UUID supersedesId) {}

    public enum Kind { ASSERTION, MEASUREMENT, LAB_RESULT, SOURCE }

    public record Fact(UUID id, Kind kind, String category, String assertionKind, String concept, String unit,
                       String text, EventDateResponse eventDate, Instant recordedAt, UUID sourceId,
                       boolean correction) {}

    public record Section(String category, String state) {}
}
