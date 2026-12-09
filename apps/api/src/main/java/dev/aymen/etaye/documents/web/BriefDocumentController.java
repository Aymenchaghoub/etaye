package dev.aymen.etaye.documents.web;

import dev.aymen.etaye.documents.dto.BriefResponses.Page;
import dev.aymen.etaye.documents.dto.BriefResponses.Version;
import dev.aymen.etaye.documents.service.BriefDocumentService;
import dev.aymen.etaye.identity.dto.AccountProfile;
import dev.aymen.etaye.infrastructure.http.IfMatchHeader;
import dev.aymen.etaye.infrastructure.security.ClinicalScope;
import dev.aymen.etaye.infrastructure.security.CorrelationIdFilter;
import dev.aymen.etaye.infrastructure.security.PracticeSecurityService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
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

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/practices/{practiceId}")
class BriefDocumentController {

    private static final String BY_VERSION = "/document-versions/{documentVersionId}";

    private final PracticeSecurityService security;
    private final BriefDocumentService documents;

    BriefDocumentController(PracticeSecurityService security, BriefDocumentService documents) {
        this.security = security;
        this.documents = documents;
    }

    record Draft(@NotNull UUID recordId, UUID consultationId, @NotBlank String purpose,
                 @NotBlank String humanContent, @NotNull List<JsonNode> citations) {}

    @GetMapping("/records/{recordId}/document-versions")
    ResponseEntity<Page> list(@PathVariable UUID practiceId, @PathVariable UUID recordId,
                              @RequestParam(required = false) String purpose, @RequestParam(required = false) String cursor,
                              @RequestParam(required = false) Integer limit, HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.READ).id();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(documents.list(practiceId, actor, recordId, purpose, cursor, limit));
    }

    @GetMapping(BY_VERSION)
    ResponseEntity<Version> read(@PathVariable UUID practiceId, @PathVariable UUID documentVersionId,
                                 HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.READ).id();
        return response(documents.read(practiceId, actor, documentVersionId));
    }

    @PostMapping(BY_VERSION + "/acknowledge")
    ResponseEntity<Version> acknowledge(@PathVariable UUID practiceId, @PathVariable UUID documentVersionId,
                                        @RequestHeader(name = "Idempotency-Key", required = false) String key,
                                        @RequestHeader(name = HttpHeaders.IF_MATCH, required = false) String precondition,
                                        HttpServletRequest request) {
        var actor = actor(request, practiceId, ClinicalScope.WRITE);
        return response(documents.acknowledge(practiceId, actor, documentVersionId, IfMatchHeader.parse(precondition),
                key, CorrelationIdFilter.getCorrelationId(request)));
    }

    @PostMapping({BY_VERSION + "/submit-review", BY_VERSION + "/request-changes"})
    void review(@PathVariable UUID practiceId, @PathVariable UUID documentVersionId, HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.WRITE).id();
        documents.refuseReview(practiceId, actor, documentVersionId, ClinicalScope.WRITE);
    }

    @PostMapping(BY_VERSION + "/validate")
    void validate(@PathVariable UUID practiceId, @PathVariable UUID documentVersionId, HttpServletRequest request) {
        UUID actor = actor(request, practiceId, "CLINICAL_VALIDATE").id();
        documents.refuseReview(practiceId, actor, documentVersionId, ClinicalScope.READ);
    }

    @PostMapping("/document-versions")
    void create(@PathVariable UUID practiceId, @Valid @RequestBody Draft input, HttpServletRequest request) {
        UUID actor = actor(request, practiceId, ClinicalScope.WRITE).id();
        documents.refuseManualDraft(practiceId, actor, input.recordId(), input.purpose());
    }

    private AccountProfile actor(HttpServletRequest request, UUID practice, String capability) {
        return security.requireCapability(request, practice, capability).account();
    }

    private static ResponseEntity<Version> response(Version version) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).eTag("\"" + version.version() + "\"")
                .body(version);
    }
}
