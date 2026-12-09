package dev.aymen.etaye.ai.service;

import dev.aymen.etaye.documents.dto.BriefResponses.Citation;
import dev.aymen.etaye.documents.dto.BriefResponses.Content;
import dev.aymen.etaye.documents.dto.BriefResponses.Kind;
import dev.aymen.etaye.documents.dto.BriefResponses.Section;
import dev.aymen.etaye.documents.dto.BriefResponses.Statement;
import dev.aymen.etaye.records.dto.BriefEvidence;
import dev.aymen.etaye.records.dto.BriefEvidence.Fact;
import dev.aymen.etaye.records.dto.BriefEvidence.Source;
import dev.aymen.etaye.records.dto.EventDateResponse;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Component
class BriefComposer {

    private static final int MAX_STATEMENTS = 100;
    private static final int MAX_CITATIONS = 100;
    private static final int MAX_TEXT = 50_000;
    private static final int OMISSION_RESERVE = 250;
    private static final Comparator<Fact> FACT_ORDER = Comparator.comparing(Fact::correction).reversed()
            .thenComparing((Fact fact) -> eventInstant(fact.eventDate()), Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(Fact::recordedAt, Comparator.reverseOrder())
            .thenComparing(Fact::id).thenComparing(Fact::text);

    private record Candidate(Kind kind, Section section, String text, List<Fact> support, String basis) {}
    private record Series(String concept, BriefEvidence.Kind kind) {}

    Content compose(BriefEvidence input, Instant previousVisit) {
        Map<UUID, Source> sources = input.sources().stream().collect(Collectors.toMap(Source::id, Function.identity()));
        List<Candidate> candidates = new ArrayList<>();
        addHistoryState(input, candidates);
        addMixedUnits(input, candidates);
        if (previousVisit == null) {
            candidates.add(gap("Aucun rendez-vous terminé précédent avec une date de fin renseignée.",
                    "PREVIOUS_COMPLETED_VISIT_MISSING"));
        }
        if (input.facts().stream().noneMatch(fact -> fact.sourceId() != null)) {
            candidates.add(gap("Aucune observation exploitable dans les sources du dossier.", "RECORD_EVIDENCE_EMPTY"));
        }
        input.facts().stream().filter(fact -> fact.sourceId() != null).sorted(FACT_ORDER).forEach(fact -> {
            boolean change = previousVisit != null && fact.recordedAt().isAfter(previousVisit);
            candidates.add(new Candidate(Kind.SOURCE_FACT, change ? Section.CHANGES : Section.OBSERVATIONS,
                    displayFact(fact), List.of(fact), null));
        });
        return bound(candidates, sources, input.truncated());
    }

    private static void addHistoryState(BriefEvidence input, List<Candidate> candidates) {
        for (var section : input.sections()) {
            String label = switch (section.category()) {
                case "ALLERGY" -> "Allergies";
                case "HISTORY" -> "Antécédents";
                case "REPORTED_TREATMENT" -> "Traitements déclarés";
                default -> throw new IllegalStateException("Unknown evidence section");
            };
            switch (section.state()) {
                case "CONFLICTING" -> addConflict(input, section.category(), label, candidates);
                case "NOT_RECORDED" -> candidates.add(gap(label + " · Aucune donnée consignée.",
                        section.category() + ":NOT_RECORDED"));
                case "UNKNOWN" -> candidates.add(gap(label + " · Information inconnue.",
                        section.category() + ":UNKNOWN"));
                case "NOT_ASKED" -> candidates.add(gap(label + " · La question n’a pas été posée.",
                        section.category() + ":NOT_ASKED"));
                default -> {
                    // Present and explicitly absent states are represented by their dated assertions.
                }
            }
        }
    }

    private static void addConflict(BriefEvidence input, String category, String label, List<Candidate> candidates) {
        Comparator<Fact> chronology = Comparator
                .comparing((Fact fact) -> eventInstant(fact.eventDate()), Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(Fact::recordedAt).thenComparing(Fact::id);
        List<Fact> sides = List.of("PRESENT", "EXPLICITLY_ABSENT").stream()
                .flatMap(kind -> input.facts().stream().filter(fact -> category.equals(fact.category())
                        && kind.equals(fact.assertionKind())).min(chronology).stream())
                .sorted(chronology).toList();
        String assertions = sides.stream().map(fact -> clip(displayFact(fact), 2500))
                .collect(Collectors.joining(" / "));
        candidates.add(new Candidate(Kind.CONTRADICTION, Section.CONTRADICTIONS,
                label + " · Déclarations contradictoires. " + assertions, sides, category + ":CONFLICTING"));
    }

    private static void addMixedUnits(BriefEvidence input, List<Candidate> candidates) {
        var series = new LinkedHashMap<Series, Map<String, Fact>>();
        input.facts().stream().filter(fact -> fact.concept() != null && fact.unit() != null)
                .sorted(FACT_ORDER).forEach(fact -> series
                        .computeIfAbsent(new Series(fact.concept(), fact.kind()), key -> new LinkedHashMap<>())
                        .putIfAbsent(fact.unit(), fact));
        series.forEach((key, units) -> {
            if (units.size() > 1) {
                // Name only the units whose facts support the statement; the others are counted, never named without a citation.
                var support = units.values().stream().limit(2).toList();
                int uncited = units.size() - support.size();
                String named = support.stream().map(Fact::unit).collect(Collectors.joining(", "))
                        + (uncited > 0 ? " et %d autre(s)".formatted(uncited) : "");
                candidates.add(new Candidate(Kind.MISSING_INFORMATION, Section.GAPS,
                        key.concept() + " · Unités différentes (" + clip(named, 450) + "). Séries non comparables.",
                        support, "INCOMPATIBLE_MEASUREMENT_UNITS"));
            }
        });
    }

    private static Candidate gap(String text, String basis) {
        return new Candidate(Kind.MISSING_INFORMATION, Section.GAPS, text, List.of(), basis);
    }

    private static Content bound(List<Candidate> candidates, Map<UUID, Source> sources, boolean inputTruncated) {
        var statements = new ArrayList<Statement>();
        var citations = new ArrayList<Citation>();
        var body = new StringBuilder();
        int omitted = 0;
        for (Candidate candidate : candidates) {
            if (statements.size() == MAX_STATEMENTS - 1
                    || citations.size() + candidate.support().size() > MAX_CITATIONS
                    || body.length() + candidate.text().length() + 2 > MAX_TEXT - OMISSION_RESERVE) {
                omitted++;
            } else {
                append(candidate, sources, statements, citations, body);
            }
        }
        if (omitted > 0 || inputTruncated) {
            String text = omitted == 0 ? "La limite de capture des preuves a été atteinte."
                    : "%d élément(s) écarté(s) par la limite du brief.".formatted(omitted);
            if (omitted > 0 && inputTruncated) text += " La limite de capture des preuves a aussi été atteinte.";
            append(gap(text + " Consulter les sources dans le dossier.", "BRIEF_LIMIT_REACHED"),
                    sources, statements, citations, body);
        }
        return new Content(body.toString(), List.copyOf(statements), List.copyOf(citations));
    }

    private static void append(Candidate candidate, Map<UUID, Source> sources, List<Statement> statements,
                               List<Citation> citations, StringBuilder body) {
        String id = "s" + (statements.size() + 1);
        var links = candidate.support().stream().map(fact -> {
            Source source = Objects.requireNonNull(sources.get(fact.sourceId()), "Statement lacks its source");
            String locator = source.locator() == null || source.locator().isBlank()
                    ? source.reference() : source.locator();
            return new Citation(id, source.id(), locator, clip(fact.text(), 2000), "TO_REVIEW",
                    source.reference(), source.label(), source.eventDate(), source.recordedAt());
        }).toList();
        statements.add(new Statement(id, candidate.kind(), candidate.section(), candidate.text(), links, candidate.basis()));
        citations.addAll(links);
        if (!body.isEmpty()) body.append("\n\n");
        body.append(candidate.text());
    }

    private static String displayFact(Fact fact) {
        EventDateResponse date = fact.eventDate();
        String label = switch (date.precision()) {
            case "INSTANT" -> date.instant().toString();
            case "DATE" -> date.date().toString();
            default -> "Date de l’événement inconnue";
        };
        return clip(fact.text(), 5700) + " · " + label + (fact.correction() ? " · Correction enregistrée" : "");
    }

    private static Instant eventInstant(EventDateResponse date) {
        if (date.instant() != null) return date.instant();
        if (date.date() == null) return null;
        return date.date().atStartOfDay(java.time.ZoneId.of(date.timezone())).toInstant();
    }

    private static String clip(String value, int maximum) {
        if (value.length() <= maximum) return value;
        int end = maximum - 1;
        if (Character.isHighSurrogate(value.charAt(end - 1))) end--;
        return value.substring(0, end) + "…";
    }
}
