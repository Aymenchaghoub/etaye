package dev.aymen.etaye.records.service;

import dev.aymen.etaye.audit.service.AuditService;
import dev.aymen.etaye.communications.service.OutboxService;
import dev.aymen.etaye.identity.dto.AccountProfile;
import dev.aymen.etaye.infrastructure.error.InvalidIdempotencyKeyException;
import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.error.PreparationRefusalException;
import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.error.StaleVersionException;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.GenericReceipt;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.TargetType;
import dev.aymen.etaye.infrastructure.transaction.PracticeTransaction;
import dev.aymen.etaye.records.domain.PreparationRepository;
import dev.aymen.etaye.records.domain.PreparationRepository.Author;
import dev.aymen.etaye.records.domain.PreparationRepository.DraftRow;
import dev.aymen.etaye.records.domain.PreparationRepository.ReadHead;
import dev.aymen.etaye.records.domain.PreparationRepository.Scope;
import dev.aymen.etaye.records.dto.PreparationResponses.Acknowledgement;
import dev.aymen.etaye.records.dto.PreparationResponses.Answers;
import dev.aymen.etaye.records.dto.PreparationResponses.CabinetPreparation;
import dev.aymen.etaye.records.dto.PreparationResponses.Draft;
import dev.aymen.etaye.records.dto.PreparationResponses.PatientPreparation;
import dev.aymen.etaye.records.dto.PreparationResponses.SubmissionOutcome;
import dev.aymen.etaye.records.dto.PreparationResponses.SubmitInput;
import dev.aymen.etaye.records.dto.PreparationResponses.Visit;
import dev.aymen.etaye.records.dto.PreparationResponses.Window;
import dev.aymen.etaye.scheduling.service.SchedulingService;
import dev.aymen.etaye.scheduling.service.SchedulingService.PreparationAppointment;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import static dev.aymen.etaye.infrastructure.error.PreparationRefusalException.Reason.PREPARATION_CLOSED;
import static dev.aymen.etaye.infrastructure.error.PreparationRefusalException.Reason.PREPARATION_NOT_SUBMITTED;
import static dev.aymen.etaye.infrastructure.error.PreparationRefusalException.Reason.PREPARATION_SHARING_REQUIRED;

@Service
public class PreparationService {

    public record PatientRevision(UUID grantId, long number) {
        public String tag() { return grantId + ":" + number; }
    }

    public record PatientResult<T>(PatientRevision revision, T body) {}

    private static final String SUBMIT = "submitOwnPreparation";
    private static final String ACKNOWLEDGE = "acknowledgePreparation";
    private static final Pattern UNSUPPORTED_CHARACTERS = Pattern.compile("[\\p{Cc}\\p{Cs}&&[^\\r\\n\\t]]");

    private final PracticeTransaction transactions;
    private final JdbcTemplate jdbc;
    private final SchedulingService scheduling;
    private final PreparationRepository preparations;
    private final IdempotencyService receipts;
    private final AuditService audit;
    private final OutboxService outbox;

    public PreparationService(PracticeTransaction transactions, JdbcTemplate jdbc, SchedulingService scheduling,
                              PreparationRepository preparations, IdempotencyService receipts, AuditService audit,
                              OutboxService outbox) {
        this.transactions = transactions;
        this.jdbc = jdbc;
        this.scheduling = scheduling;
        this.preparations = preparations;
        this.receipts = receipts;
        this.audit = audit;
        this.outbox = outbox;
    }

    public PatientResult<PatientPreparation> readOwn(Scope scope, AccountProfile actor) {
        return scoped(scope.practiceId(), actor.id(), () -> {
            Author author = portalGrant(scope, actor);
            Visit visit = visit(scope, scheduling.preparationAppointment(
                    scope.practiceId(), scope.recordId(), scope.appointmentId(), false));
            return patientResult(author, patientView(scope, author, visit));
        });
    }

    public CabinetPreparation readCabinet(UUID practice, UUID appointment, UUID actor, boolean canWrite) {
        return scoped(practice, actor, () -> {
            clinicalGrant(actor, "CLINICAL_READ");
            var target = scheduling.preparationAppointment(practice, null, appointment, false);
            var scope = new Scope(practice, target.recordId(), appointment);
            var submissions = preparations.submissions(scope);
            Long version = submissions.isEmpty() ? null : ReadHead.cabinetVersion(
                    submissions.getFirst().version(), submissions.getFirst().acknowledgement() != null);
            Visit visit = visit(scope, target);
            boolean canAcknowledge = canWrite && visit.window() == Window.OPEN && !submissions.isEmpty()
                    && submissions.getFirst().acknowledgement() == null;
            return new CabinetPreparation(visit, version, canAcknowledge, submissions);
        });
    }

    public PatientResult<PatientPreparation> save(Scope scope, AccountProfile actor, PatientRevision expected, Answers input) {
        Answers answers = normalize(input);
        return scoped(scope.practiceId(), actor.id(), () -> {
            Author author = portalGrant(scope, actor);
            requireGrant(expected, author);
            Visit visit = visit(scope, scheduling.preparationAppointment(
                    scope.practiceId(), scope.recordId(), scope.appointmentId(), true));
            var current = preparations.draft(scope, author, true);
            requireVersion(expected.number(), revision(current));
            requireOpen(visit);
            preparations.writeDraft(scope, author, expected.number() + 1, originalStart(visit, current), answers);
            return patientResult(author, patientView(scope, author, visit));
        });
    }

    public PatientResult<SubmissionOutcome> submit(Scope scope, AccountProfile actor, PatientRevision expected, SubmitInput input,
                                    String key, String correlation) {
        String digest = keyDigest(key);
        Answers answers = normalize(input.answers());
        String hash = receipts.computeCanonicalBodyHash(Map.of("appointment", scope.appointmentId(),
                "record", scope.recordId(), "revision", expected.tag(), "answers", preparations.encode(input.answers()),
                "sharingConfirmed", String.valueOf(input.sharingConfirmed())));
        return scoped(scope.practiceId(), actor.id(), () -> {
            receipts.acquireLock(scope.practiceId(), actor.id(), SUBMIT, digest);
            Author author = portalGrant(scope, actor);
            requireGrant(expected, author);
            var appointment = scheduling.preparationAppointment(scope.practiceId(), scope.recordId(), scope.appointmentId(), true);
            var prior = receipts.checkGenericReceipt(scope.practiceId(), actor.id(), SUBMIT, digest, hash);
            if (prior.isPresent()) {
                GenericReceipt receipt = preparationReceipt(prior.get());
                var previous = preparations.submittedOutcome(scope, receipt.targetId(), receipt.targetVersion())
                        .orElseThrow(PreparationService::hidden);
                return new PatientResult<>(new PatientRevision(author.grantId(), previous.version()), previous);
            }
            Visit visit = visit(scope, appointment);
            var current = preparations.draft(scope, author, true);
            requireVersion(expected.number(), revision(current));
            requireOpen(visit);
            if (!Boolean.TRUE.equals(input.sharingConfirmed())) {
                throw new PreparationRefusalException(PREPARATION_SHARING_REQUIRED);
            }
            Instant originalStart = originalStart(visit, current);
            long next = expected.number() + 1;
            SubmissionOutcome outcome = preparations.submit(scope, author, next, originalStart, answers);
            preparations.writeDraft(scope, author, next, originalStart, null);
            persistEffects(scope, actor.id(), SUBMIT, digest, hash, "PREPARATION_SUBMITTED",
                    outcome.submission().id(), outcome.submission().version(), correlation);
            return new PatientResult<>(new PatientRevision(author.grantId(), outcome.version()), outcome);
        });
    }

    public Acknowledgement acknowledge(UUID practice, UUID appointment, AccountProfile actor, long expected,
                                       String key, String correlation) {
        String digest = keyDigest(key);
        String hash = receipts.computeCanonicalBodyHash(Map.of("appointment", appointment, "revision", expected));
        return scoped(practice, actor.id(), () -> {
            receipts.acquireLock(practice, actor.id(), ACKNOWLEDGE, digest);
            clinicalGrant(actor.id(), "CLINICAL_WRITE");
            var target = scheduling.preparationAppointment(practice, null, appointment, true);
            Scope scope = new Scope(practice, target.recordId(), appointment);
            var prior = receipts.checkGenericReceipt(practice, actor.id(), ACKNOWLEDGE, digest, hash);
            if (prior.isPresent()) {
                GenericReceipt receipt = preparationReceipt(prior.get());
                return preparations.acknowledgedOutcome(scope, receipt.targetId(), receipt.targetVersion())
                        .orElseThrow(PreparationService::hidden);
            }
            ReadHead head = preparations.readHead(scope)
                    .orElseThrow(() -> new PreparationRefusalException(PREPARATION_NOT_SUBMITTED));
            requireVersion(expected, head.cabinetVersion());
            requireOpen(visit(scope, target));
            if (head.acknowledged()) {
                var existing = preparations.acknowledgedOutcome(scope, head.id(), head.version())
                        .orElseThrow(PreparationService::hidden);
                recordReceipt(scope, actor.id(), ACKNOWLEDGE, digest, hash, head.id(), head.version());
                return existing;
            }
            Acknowledgement outcome = preparations.acknowledge(scope, head.id(), head.version(),
                    actor.id(), actor.displayName());
            persistEffects(scope, actor.id(), ACKNOWLEDGE, digest, hash, "PREPARATION_ACKNOWLEDGED",
                    head.id(), head.version(), correlation);
            return outcome;
        });
    }

    private static void requireGrant(PatientRevision expected, Author author) {
        if (!expected.grantId().equals(author.grantId())) {
            throw new StaleVersionException("The preparation version is no longer current");
        }
    }

    private static PatientResult<PatientPreparation> patientResult(Author author, PatientPreparation body) {
        return new PatientResult<>(new PatientRevision(author.grantId(), body.version()), body);
    }

    private PatientPreparation patientView(Scope scope, Author author, Visit visit) {
        var current = preparations.draft(scope, author, false);
        Draft draft = current.filter(row -> row.savedAt() != null)
                .map(row -> new Draft(row.originalStartAt(), row.savedAt(), row.answers())).orElse(null);
        return new PatientPreparation(visit, revision(current), draft, preparations.submissions(scope));
    }

    private Visit visit(Scope scope, PreparationAppointment appointment) {
        Window window = switch (appointment.state()) {
            case "BOOKED", "CHECKED_IN" -> preparations.encounterLocked(scope) ? Window.ENCOUNTER_LOCKED : Window.OPEN;
            default -> Window.valueOf(appointment.state());
        };
        return new Visit(scope.practiceId(), scope.recordId(), scope.appointmentId(), appointment.startAt(),
                appointment.timezone(), appointment.practitionerDisplayName(), window);
    }

    private static long revision(Optional<DraftRow> row) {
        return row.map(DraftRow::revision).orElse(0L);
    }

    private static Instant originalStart(Visit visit, Optional<DraftRow> row) {
        return row.map(DraftRow::originalStartAt).orElse(visit.startAt());
    }

    private static void requireVersion(long expected, long current) {
        if (expected != current) throw new StaleVersionException("The preparation version is no longer current");
    }

    private static void requireOpen(Visit visit) {
        if (visit.window() != Window.OPEN) throw new PreparationRefusalException(PREPARATION_CLOSED);
    }

    private <T> T scoped(UUID practice, UUID actor, Supplier<T> action) {
        return transactions.execute(practice, () -> {
            jdbc.queryForObject("SELECT set_config('etaye.account_id', ?, true)", String.class, actor.toString());
            return action.get();
        });
    }

    private Author portalGrant(Scope scope, AccountProfile actor) {
        UUID grant = jdbc.queryForObject("SELECT public.lock_preparation_portal_grant(?, ?)", UUID.class,
                actor.id(), scope.recordId());
        if (grant == null) throw hidden();
        jdbc.queryForObject("SELECT set_config('etaye.preparation_grant_id', ?, true)", String.class, grant.toString());
        return new Author(actor.id(), grant, actor.displayName());
    }

    private void clinicalGrant(UUID actor, String capability) {
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT public.lock_preparation_clinical_grant(?, ?)",
                Boolean.class, actor, capability))) throw hidden();
        jdbc.queryForObject("SELECT set_config('etaye.preparation_audience', 'CLINICAL', true)", String.class);
    }

    private static GenericReceipt preparationReceipt(GenericReceipt receipt) {
        if (receipt.targetType() != TargetType.PREPARATION || receipt.targetVersion() == null) throw hidden();
        return receipt;
    }

    private void persistEffects(Scope scope, UUID actor, String operation, String digest, String hash, String event,
                                UUID target, long version, String correlation) {
        audit.recordEvent(scope.practiceId(), actor, event, "PREPARATION", target, version, "SUCCESS", correlation, "{}");
        outbox.publish(scope.practiceId(), event, target, version, event + ":" + target, "{}");
        recordReceipt(scope, actor, operation, digest, hash, target, version);
    }

    private void recordReceipt(Scope scope, UUID actor, String operation, String digest, String hash,
                               UUID target, long version) {
        receipts.recordGenericReceipt(scope.practiceId(), actor, operation, digest, hash,
                new GenericReceipt(TargetType.PREPARATION, target, version));
    }

    private String keyDigest(String key) {
        if (key == null || key.isBlank() || key.length() < 16 || key.length() > 128) {
            throw new InvalidIdempotencyKeyException("Idempotency-Key must be between 16 and 128 characters");
        }
        return receipts.computeSha256(key);
    }

    private static Answers normalize(Answers input) {
        return new Answers(text(input.concerns()), text(input.questions()), input.allergy(),
                text(input.allergyDetails()), input.treatmentChange(), text(input.reportedTreatments()));
    }

    private static String text(String value) {
        if (value == null || value.isBlank()) return null;
        if (UNSUPPORTED_CHARACTERS.matcher(value).find()) {
            throw new InvalidParameterException("Preparation text contains unsupported characters");
        }
        return value;
    }

    private static ResourceNotFoundException hidden() {
        return new ResourceNotFoundException("Resource not found");
    }
}
