package dev.aymen.etaye.ai.web;

import dev.aymen.etaye.ai.dto.TaskResponses.Page;
import dev.aymen.etaye.ai.dto.TaskResponses.Task;
import dev.aymen.etaye.ai.service.BriefTaskService;
import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.http.IfMatchHeader;
import dev.aymen.etaye.infrastructure.security.ClinicalScope;
import dev.aymen.etaye.infrastructure.security.CorrelationIdFilter;
import dev.aymen.etaye.infrastructure.security.PracticeSecurityService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/practices/{practiceId}/tasks")
class BriefTaskController {

    private static final String KEY = "Idempotency-Key";
    private static final Set<String> FIELDS = Set.of("recordId", "recordRevision", "purpose", "sourceRevisionIds",
            "consultationId", "targetVersionId");

    private final PracticeSecurityService security;
    private final BriefTaskService tasks;

    BriefTaskController(PracticeSecurityService security, BriefTaskService tasks) {
        this.security = security;
        this.tasks = tasks;
    }

    record Reason(@NotBlank @Size(max = 1000) String reason) {}

    @PostMapping
    ResponseEntity<Task> request(@PathVariable UUID practiceId, @RequestHeader(name = KEY, required = false) String key,
                                 @RequestBody JsonNode body, HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.WRITE);
        if (!body.isObject() || !FIELDS.containsAll(body.propertyNames())
                || !body.path("recordId").isString() || !body.path("purpose").isString()
                || !body.path("recordRevision").isIntegralNumber() || !body.path("recordRevision").canConvertToLong()
                || body.path("recordRevision").asLong() < 0 || body.has("targetVersionId") || body.has("consultationId")) {
            throw new InvalidParameterException("Invalid generation input");
        }
        UUID record;
        try {
            record = UUID.fromString(body.path("recordId").asString());
        } catch (IllegalArgumentException ex) {
            throw new InvalidParameterException("Invalid record identifier", ex);
        }
        Task task = tasks.request(practiceId, actor, record, body.path("recordRevision").asLong(),
                body.path("purpose").asString(), body.has("sourceRevisionIds"), key,
                CorrelationIdFilter.getCorrelationId(request));
        return response(HttpStatus.ACCEPTED, task);
    }

    @GetMapping
    ResponseEntity<Page> list(@PathVariable UUID practiceId, @RequestParam(required = false) UUID recordId,
                              @RequestParam(required = false) String cursor, @RequestParam(required = false) Integer limit,
                              HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.READ);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(tasks.list(practiceId, actor, recordId,
                cursor, limit));
    }

    @GetMapping("/{taskId}")
    ResponseEntity<Task> read(@PathVariable UUID practiceId, @PathVariable UUID taskId, HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.READ);
        return response(HttpStatus.OK, tasks.read(practiceId, actor, taskId));
    }

    @PostMapping("/{taskId}/cancel")
    ResponseEntity<Task> cancel(@PathVariable UUID practiceId, @PathVariable UUID taskId,
                                @RequestHeader(name = KEY, required = false) String key,
                                @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) String precondition,
                                @Valid @RequestBody Reason body, HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.READ);
        return response(HttpStatus.OK, tasks.cancel(practiceId, actor, taskId, IfMatchHeader.parse(precondition),
                body.reason(), key));
    }

    private UUID actor(HttpServletRequest request, UUID practice, String capability) {
        return security.requireCapability(request, practice, capability).account().id();
    }

    private static ResponseEntity<Task> response(HttpStatus status, Task task) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).eTag("\"" + task.version() + "\"")
                .body(task);
    }
}
