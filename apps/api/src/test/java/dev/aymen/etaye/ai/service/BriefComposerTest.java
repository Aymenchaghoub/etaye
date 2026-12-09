package dev.aymen.etaye.ai.service;

import dev.aymen.etaye.documents.dto.BriefResponses.Kind;
import dev.aymen.etaye.documents.dto.BriefResponses.Statement;
import dev.aymen.etaye.records.dto.BriefEvidence;
import dev.aymen.etaye.records.dto.BriefEvidence.Fact;
import dev.aymen.etaye.records.dto.BriefEvidence.Section;
import dev.aymen.etaye.records.dto.BriefEvidence.Source;
import dev.aymen.etaye.records.dto.EventDateResponse;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

import static dev.aymen.etaye.records.dto.BriefEvidence.Kind.ASSERTION;
import static dev.aymen.etaye.records.dto.BriefEvidence.Kind.MEASUREMENT;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class BriefComposerTest {

    private static final Instant PREVIOUS = Instant.parse("2026-10-20T08:30:00Z");
    private static final Instant NOW = PREVIOUS.plusSeconds(60);
    private static final EventDateResponse UNKNOWN = new EventDateResponse("UNKNOWN", null, null, null);
    private static final EventDateResponse DATED = new EventDateResponse("DATE", null,
            LocalDate.of(2026, 10, 20), "Europe/Paris");

    private final BriefComposer composer = new BriefComposer();

    @Test
    void preservesBothAssertionSidesAndDoesNotCompareUnits() {
        Source prior = source(1, DATED);
        Source current = source(2, UNKNOWN);
        var assertions = List.of(
                new Fact(id(3), ASSERTION, "ALLERGY", "PRESENT", null, null, "Allergie déclarée",
                        UNKNOWN, NOW, current.id(), true),
                new Fact(id(4), ASSERTION, "ALLERGY", "EXPLICITLY_ABSENT", null, null, "Absence déclarée",
                        DATED, PREVIOUS.minusSeconds(1), prior.id(), false),
                new Fact(id(5), ASSERTION, "HISTORY", "UNKNOWN", null, null, "Sans précision",
                        UNKNOWN, NOW, null, false),
                new Fact(id(6), MEASUREMENT, null, null, "POIDS", "kg", "POIDS — 68.40 kg",
                        DATED, NOW, current.id(), false),
                new Fact(id(7), MEASUREMENT, null, null, "POIDS", "g", "POIDS — 68400 g",
                        DATED, PREVIOUS, prior.id(), false));
        var input = new BriefEvidence(List.of(prior, current), assertions,
                List.of(new Section("ALLERGY", "CONFLICTING"), new Section("HISTORY", "UNKNOWN"),
                        new Section("REPORTED_TREATMENT", "NOT_ASKED")), false);

        var brief = composer.compose(input, PREVIOUS);
        assertThat(brief).isEqualTo(composer.compose(input, PREVIOUS));
        var conflict = brief.statements().stream().filter(s -> s.kind() == Kind.CONTRADICTION).findFirst().orElseThrow();
        assertThat(conflict.text()).containsSubsequence("Absence déclarée", "Allergie déclarée");
        assertThat(conflict.citations()).extracting(citation -> citation.sourceRevisionId())
                .containsExactly(prior.id(), current.id());
        assertThat(brief.statements()).extracting(Statement::basis)
                .contains("INCOMPATIBLE_MEASUREMENT_UNITS", "HISTORY:UNKNOWN", "REPORTED_TREATMENT:NOT_ASKED");
        assertThat(brief.text()).contains("68.40 kg", "68400 g", "Séries non comparables", "Date de l’événement inconnue",
                "Correction enregistrée");
        assertThat(composer.compose(input, null).statements()).noneMatch(s -> s.section().name().equals("CHANGES"));
    }

    @Test
    void namesOnlyTheUnitsItCitesWhenSeveralUnitsExist() {
        Source one = source(1, DATED);
        Source two = source(2, DATED);
        Source three = source(3, DATED);
        var facts = List.of(
                new Fact(id(6), MEASUREMENT, null, null, "POIDS", "kg", "POIDS — 68.40 kg", DATED, NOW, one.id(), false),
                new Fact(id(7), MEASUREMENT, null, null, "POIDS", "g", "POIDS — 68400 g", DATED, NOW.minusSeconds(1), two.id(), false),
                new Fact(id(8), MEASUREMENT, null, null, "POIDS", "lb", "POIDS — 150.8 lb", DATED, NOW.minusSeconds(2), three.id(), false));
        var input = new BriefEvidence(List.of(one, two, three), facts, List.of(new Section("HISTORY", "PRESENT")), false);

        var statement = composer.compose(input, PREVIOUS).statements().stream()
                .filter(item -> "INCOMPATIBLE_MEASUREMENT_UNITS".equals(item.basis())).findFirst().orElseThrow();
        assertThat(statement.citations()).hasSize(2);
        assertThat(statement.text()).contains("Unités différentes (kg, g et 1 autre(s))").doesNotContain("lb");
    }

    @Test
    void boundsTextAndCitationsAndRetainsAnExplicitOmission() {
        var sources = IntStream.rangeClosed(1, 150).mapToObj(index -> source(index, DATED)).toList();
        var facts = new ArrayList<Fact>();
        for (var source : sources) {
            facts.add(new Fact(source.id(), BriefEvidence.Kind.SOURCE, "CONSULTATION_NOTE", null,
                    null, null, "Observations fictives ".repeat(225) + " fin", DATED,
                    NOW, source.id(), false));
        }
        var input = new BriefEvidence(sources, facts, List.of(new Section("HISTORY", "PRESENT")), true);
        var content = composer.compose(input, PREVIOUS);
        assertThat(content.text()).hasSizeLessThanOrEqualTo(50_000).contains("élément(s) écarté(s)", "limite de capture");
        assertThat(content.statements()).hasSizeLessThanOrEqualTo(100);
        assertThat(content.citations()).allSatisfy(citation -> assertThat(citation.excerpt()).hasSize(2000));

        var shortFacts = facts.stream().map(fact -> new Fact(fact.id(), fact.kind(), fact.category(), null,
                null, null, "Fictif", DATED, NOW, fact.sourceId(), false)).toList();
        var statementBound = composer.compose(new BriefEvidence(sources, shortFacts, List.of(), false), PREVIOUS);
        assertThat(statementBound.statements()).hasSize(100);
        assertThat(statementBound.citations()).hasSize(99);
        assertThat(statementBound.statements().getLast().basis()).isEqualTo("BRIEF_LIMIT_REACHED");

        var emptyBrief = composer.compose(new BriefEvidence(List.of(), List.of(), List.of(), false), null);
        assertThat(emptyBrief.statements()).extracting(Statement::basis)
                .containsExactly("PREVIOUS_COMPLETED_VISIT_MISSING", "RECORD_EVIDENCE_EMPTY");

        String surrogateBorder = "a".repeat(1998) + "\uD83D\uDE00tail";
        Source located = new Source(id(1), "SRC-1", "Label", "page 3", DATED, NOW, null);
        Fact oneFact = new Fact(id(10), MEASUREMENT, null, null, "POIDS", null, surrogateBorder,
                DATED, NOW, located.id(), false);
        var truncatedOnly = composer.compose(new BriefEvidence(List.of(located), List.of(oneFact),
                List.of(new Section("ALLERGY", "PRESENT")), true), PREVIOUS);
        assertThat(truncatedOnly.citations().getFirst().locator()).isEqualTo("page 3");
        assertThat(truncatedOnly.citations().getFirst().excerpt()).doesNotEndWith("\uD83D…");
        assertThat(truncatedOnly.statements().getLast().text())
                .startsWith("La limite de capture des preuves a été atteinte.");

        assertThatThrownBy(() -> composer.compose(new BriefEvidence(List.of(), List.of(),
                List.of(new Section("OTHER", "UNKNOWN")), false), PREVIOUS))
                .isInstanceOf(IllegalStateException.class);
    }

    private static Source source(int sequence, EventDateResponse date) {
        return new Source(id(sequence), "SRC-" + sequence, "Source fictive", null, date, NOW, null);
    }

    private static UUID id(int sequence) {
        return new UUID(0, sequence);
    }
}
