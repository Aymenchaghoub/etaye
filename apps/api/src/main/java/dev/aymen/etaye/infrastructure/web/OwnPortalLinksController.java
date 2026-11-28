package dev.aymen.etaye.infrastructure.web;

import dev.aymen.etaye.identity.dto.OwnPortalLinkPage;
import dev.aymen.etaye.identity.service.IdentityLookupService;
import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.security.PracticeSecurityService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

@RestController
public class OwnPortalLinksController {

    private final IdentityLookupService identity;
    private final PracticeSecurityService security;

    public OwnPortalLinksController(IdentityLookupService identity, PracticeSecurityService security) {
        this.identity = identity;
        this.security = security;
    }

    @GetMapping("/api/v1/account/portal-links")
    ResponseEntity<OwnPortalLinkPage> list(@RequestParam(required = false) UUID cursor,
            @RequestParam(defaultValue = "25") int limit, HttpServletRequest request) {
        if (limit < 1 || limit > 100) throw new InvalidParameterException("Limit must be between 1 and 100");
        UUID actor = security.getAuthenticatedAccount(request).account().id();
        try {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(identity.listOwnPortalLinks(actor, cursor, limit));
        } catch (OwnPortalLinkPage.InvalidCursor ex) {
            throw new InvalidParameterException("Cursor does not belong to this result");
        }
    }
}
