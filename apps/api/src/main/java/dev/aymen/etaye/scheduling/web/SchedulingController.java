package dev.aymen.etaye.scheduling.web;

import dev.aymen.etaye.identity.dto.AccessContext;
import dev.aymen.etaye.identity.dto.AuthenticatedAccount;
import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.http.IfMatchHeader;
import dev.aymen.etaye.infrastructure.security.CorrelationIdFilter;
import dev.aymen.etaye.infrastructure.security.PracticeSecurityService;
import dev.aymen.etaye.scheduling.dto.AppointmentInput;
import dev.aymen.etaye.scheduling.dto.CancellationInput;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.Appointment;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.AttendanceOutcome;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.Page;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.Practitioner;
import dev.aymen.etaye.scheduling.dto.SchedulingResponses.SlotPage;
import dev.aymen.etaye.scheduling.service.SchedulingService;
import dev.aymen.etaye.scheduling.service.SchedulingService.AttendanceAction;
import dev.aymen.etaye.scheduling.service.SchedulingService.Filter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

import java.time.Instant;
import java.util.UUID;

@RestController
public class SchedulingController {

    private static final String PRACTICE = "/api/v1/practices/{practiceId}";
    private static final String OWN = "/api/v1/portal/practices/{practiceId}/records/{recordId}";
    private static final String SCHEDULE = "SCHEDULE_MANAGE";
    private final SchedulingService scheduling;
    private final PracticeSecurityService security;

    public SchedulingController(SchedulingService scheduling, PracticeSecurityService security) {
        this.scheduling = scheduling;
        this.security = security;
    }

    @GetMapping(PRACTICE + "/slots")
    ResponseEntity<SlotPage> slots(@PathVariable UUID practiceId, @RequestParam(required = false) Instant from,
                                   @RequestParam(required = false) Instant to,
                                   @RequestParam(required = false) UUID practitionerId,
                                   @RequestParam(required = false) String cursor,
                                   @RequestParam(required = false) Integer limit, HttpServletRequest request) {
        UUID actor = staffOrPortal(practiceId, request).account().id();
        return read(scheduling.slots(practiceId, actor, new Filter(from, to, practitionerId, null, cursor, limit)));
    }

    @GetMapping(PRACTICE + "/practitioners")
    ResponseEntity<Page<Practitioner>> practitioners(@PathVariable UUID practiceId,
            @RequestParam(required = false) String cursor, @RequestParam(required = false) Integer limit,
            HttpServletRequest request) {
        return read(scheduling.practitioners(practiceId, staffOrPortal(practiceId, request).account().id(), cursor, limit));
    }

    @GetMapping(PRACTICE + "/appointments")
    ResponseEntity<Page<Appointment>> appointments(@PathVariable UUID practiceId, @RequestParam(required = false) Instant from,
            @RequestParam(required = false) Instant to, @RequestParam(required = false) UUID practitionerId,
            @RequestParam(required = false) String state, @RequestParam(required = false) String cursor,
            @RequestParam(required = false) Integer limit, HttpServletRequest request) {
        UUID actor = security.requireCapability(request, practiceId, SCHEDULE).account().id();
        return read(scheduling.appointments(practiceId, actor, null, new Filter(from, to, practitionerId, state, cursor, limit)));
    }

    @GetMapping(PRACTICE + "/appointments/{appointmentId}")
    ResponseEntity<Appointment> detail(@PathVariable UUID practiceId, @PathVariable UUID appointmentId,
                                        HttpServletRequest request) {
        UUID actor = security.requireCapability(request, practiceId, SCHEDULE).account().id();
        return appointment(scheduling.detail(practiceId, actor, appointmentId), HttpStatus.OK);
    }

    @PostMapping(PRACTICE + "/appointments/{appointmentId}/check-in")
    ResponseEntity<AttendanceOutcome> checkIn(@PathVariable UUID practiceId, @PathVariable UUID appointmentId,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
            @RequestBody(required = false) byte[] input, HttpServletRequest request) {
        UUID actor = security.requireCapability(request, practiceId, SCHEDULE).account().id();
        if (input != null) throw new InvalidParameterException("Check-in has no request body");
        return attendance(scheduling.recordAttendance(practiceId, actor, appointmentId,
                CorrelationIdFilter.getCorrelationId(request), key, IfMatchHeader.parse(ifMatch), AttendanceAction.CHECK_IN, true));
    }

    @PostMapping(PRACTICE + "/appointments/{appointmentId}/complete")
    ResponseEntity<AttendanceOutcome> complete(@PathVariable UUID practiceId, @PathVariable UUID appointmentId,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String ifMatch,
            @RequestBody JsonNode input, HttpServletRequest request) {
        UUID actor = security.requireCapability(request, practiceId, SCHEDULE).account().id();
        JsonNode confirmation = input.path("attendanceConfirmed");
        if (input.size() != 1 || !confirmation.isBoolean()) {
            throw new InvalidParameterException("Completion requires one attendanceConfirmed boolean");
        }
        return attendance(scheduling.recordAttendance(practiceId, actor, appointmentId,
                CorrelationIdFilter.getCorrelationId(request), key, IfMatchHeader.parse(ifMatch), AttendanceAction.COMPLETE,
                confirmation.asBoolean()));
    }

    @GetMapping(OWN + "/appointments")
    ResponseEntity<Page<Appointment>> ownAppointments(@PathVariable UUID practiceId, @PathVariable UUID recordId,
            @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to,
            @RequestParam(required = false) String cursor, @RequestParam(required = false) Integer limit,
            HttpServletRequest request) {
        UUID actor = security.getAuthenticatedAccount(request).account().id();
        return read(scheduling.appointments(practiceId, actor, recordId, new Filter(from, to, null, null, cursor, limit)));
    }

    @PostMapping(PRACTICE + "/appointments")
    ResponseEntity<Appointment> book(@PathVariable UUID practiceId,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @Valid @RequestBody AppointmentInput input, HttpServletRequest request) {
        UUID actor = security.requireCapability(request, practiceId, SCHEDULE).account().id();
        return appointment(scheduling.book(practiceId, actor, null, CorrelationIdFilter.getCorrelationId(request), key, input),
                HttpStatus.CREATED);
    }

    @PostMapping(OWN + "/appointments")
    ResponseEntity<Appointment> bookOwn(@PathVariable UUID practiceId, @PathVariable UUID recordId,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @Valid @RequestBody AppointmentInput input, HttpServletRequest request) {
        UUID actor = security.getAuthenticatedAccount(request).account().id();
        return appointment(scheduling.book(practiceId, actor, recordId, CorrelationIdFilter.getCorrelationId(request), key, input),
                HttpStatus.CREATED);
    }

    @PostMapping(PRACTICE + "/appointments/{appointmentId}/cancel")
    ResponseEntity<Appointment> cancel(@PathVariable UUID practiceId, @PathVariable UUID appointmentId,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @Valid @RequestBody CancellationInput input, HttpServletRequest request) {
        UUID actor = security.requireCapability(request, practiceId, SCHEDULE).account().id();
        return appointment(scheduling.cancel(practiceId, actor, null, appointmentId,
                CorrelationIdFilter.getCorrelationId(request), key, IfMatchHeader.parse(ifMatch), input), HttpStatus.OK);
    }

    @PostMapping(OWN + "/appointments/{appointmentId}/cancel")
    ResponseEntity<Appointment> cancelOwn(@PathVariable UUID practiceId, @PathVariable UUID recordId,
            @PathVariable UUID appointmentId,
            @RequestHeader(value = "Idempotency-Key", required = false) String key,
            @RequestHeader(value = "If-Match", required = false) String ifMatch,
            @Valid @RequestBody CancellationInput input, HttpServletRequest request) {
        UUID actor = security.getAuthenticatedAccount(request).account().id();
        return appointment(scheduling.cancel(practiceId, actor, recordId, appointmentId,
                CorrelationIdFilter.getCorrelationId(request), key, IfMatchHeader.parse(ifMatch), input), HttpStatus.OK);
    }

    private AuthenticatedAccount staffOrPortal(UUID practiceId, HttpServletRequest request) {
        AuthenticatedAccount actor = security.getAuthenticatedAccount(request);
        if (actor.contexts().stream().anyMatch(context ->
                context.kind() == AccessContext.Kind.PORTAL && practiceId.equals(context.practiceId()))) {
            return actor;
        }
        return security.requireCapability(request, practiceId, SCHEDULE);
    }

    private static <T> ResponseEntity<T> read(T response) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(response);
    }

    private static ResponseEntity<Appointment> appointment(Appointment response, HttpStatus status) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore())
                .eTag(Long.toString(response.version())).body(response);
    }

    private static ResponseEntity<AttendanceOutcome> attendance(AttendanceOutcome response) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .eTag(Long.toString(response.version())).body(response);
    }
}
