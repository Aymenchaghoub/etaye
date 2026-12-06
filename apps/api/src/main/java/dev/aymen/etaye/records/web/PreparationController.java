package dev.aymen.etaye.records.web;

import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.error.PreconditionRequiredException;
import dev.aymen.etaye.infrastructure.http.IfMatchHeader;
import dev.aymen.etaye.infrastructure.security.CorrelationIdFilter;
import dev.aymen.etaye.infrastructure.security.PracticeSecurityService;
import dev.aymen.etaye.records.domain.PreparationRepository.Scope;
import dev.aymen.etaye.records.dto.PreparationResponses.Acknowledgement;
import dev.aymen.etaye.records.dto.PreparationResponses.Answers;
import dev.aymen.etaye.records.dto.PreparationResponses.CabinetPreparation;
import dev.aymen.etaye.records.dto.PreparationResponses.PatientPreparation;
import dev.aymen.etaye.records.dto.PreparationResponses.SubmissionOutcome;
import dev.aymen.etaye.records.dto.PreparationResponses.SubmitInput;
import dev.aymen.etaye.records.service.PreparationService;
import dev.aymen.etaye.records.service.PreparationService.PatientResult;
import dev.aymen.etaye.records.service.PreparationService.PatientRevision;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;
import java.util.regex.Pattern;

@RestController
public class PreparationController {

    private static final String APPOINTMENT = "/appointments/{appointmentId}/preparation";
    private static final String STAFF = "/api/v1/practices/{practiceId}" + APPOINTMENT;
    private static final String OWN = "/api/v1/portal/practices/{practiceId}/records/{recordId}" + APPOINTMENT;
    private static final Pattern PATIENT_TAG = Pattern.compile(
            "\"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\\d+)\"");
    private final PreparationService preparations;
    private final PracticeSecurityService security;

    public PreparationController(PreparationService preparations, PracticeSecurityService security) {
        this.preparations = preparations;
        this.security = security;
    }

    @GetMapping(STAFF)
    ResponseEntity<CabinetPreparation> readCabinet(@PathVariable UUID practiceId, @PathVariable UUID appointmentId,
                                                    HttpServletRequest request) {
        var actor = security.requireCapability(request, practiceId, "CLINICAL_READ");
        var body = preparations.readCabinet(practiceId, appointmentId, actor.account().id(),
                actor.hasCapabilityInPractice(practiceId, "CLINICAL_WRITE"));
        return versioned(HttpStatus.OK, body.version() == null ? 0L : body.version(), body);
    }

    @PostMapping(STAFF + "/acknowledge")
    ResponseEntity<Acknowledgement> acknowledge(@PathVariable UUID practiceId, @PathVariable UUID appointmentId,
            @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) String precondition,
            @RequestHeader(name = "Idempotency-Key", required = false) String key,
            @RequestBody(required = false) byte[] input, HttpServletRequest request) {
        var actor = security.requireCapability(request, practiceId, "CLINICAL_WRITE");
        if (input != null) throw new InvalidParameterException("Acknowledgement has no request body");
        var result = preparations.acknowledge(practiceId, appointmentId, actor.account(),
                IfMatchHeader.parse(precondition), key, CorrelationIdFilter.getCorrelationId(request));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }

    @GetMapping(OWN)
    ResponseEntity<PatientPreparation> readOwn(@PathVariable UUID practiceId, @PathVariable UUID recordId,
                                               @PathVariable UUID appointmentId, HttpServletRequest request) {
        var actor = security.getAuthenticatedAccount(request).account();
        return patientResponse(HttpStatus.OK, preparations.readOwn(new Scope(practiceId, recordId, appointmentId), actor));
    }

    @PatchMapping(OWN)
    ResponseEntity<PatientPreparation> save(@PathVariable UUID practiceId, @PathVariable UUID recordId,
            @PathVariable UUID appointmentId,
            @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) String precondition,
            @Valid @RequestBody Answers input, HttpServletRequest request) {
        var actor = security.getAuthenticatedAccount(request).account();
        var body = preparations.save(new Scope(practiceId, recordId, appointmentId), actor,
                patientRevision(precondition), input);
        return patientResponse(HttpStatus.OK, body);
    }

    @PostMapping(OWN)
    ResponseEntity<SubmissionOutcome> submit(@PathVariable UUID practiceId, @PathVariable UUID recordId,
            @PathVariable UUID appointmentId,
            @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) String precondition,
            @RequestHeader(name = "Idempotency-Key", required = false) String key,
            @Valid @RequestBody SubmitInput input, HttpServletRequest request) {
        var actor = security.getAuthenticatedAccount(request).account();
        var body = preparations.submit(new Scope(practiceId, recordId, appointmentId), actor,
                patientRevision(precondition), input, key, CorrelationIdFilter.getCorrelationId(request));
        return patientResponse(HttpStatus.CREATED, body);
    }

    private static PatientRevision patientRevision(String header) {
        if (header == null || header.isBlank()) {
            throw new PreconditionRequiredException("If-Match header is required");
        }
        var matcher = PATIENT_TAG.matcher(header.strip());
        if (!matcher.matches()) {
            throw new InvalidParameterException("If-Match must hold one quoted portal preparation version");
        }
        return new PatientRevision(UUID.fromString(matcher.group(1)), IfMatchHeader.parse("\"" + matcher.group(2) + "\""));
    }

    private static <T> ResponseEntity<T> patientResponse(HttpStatus status, PatientResult<T> result) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).eTag(result.revision().tag()).body(result.body());
    }

    private static <T> ResponseEntity<T> versioned(HttpStatus status, long version, T response) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).eTag(Long.toString(version)).body(response);
    }
}
