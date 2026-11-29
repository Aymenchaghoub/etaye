package dev.aymen.etaye.identity.dto;

import java.io.Serial;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record OwnPortalLinkPage(List<Link> items, String nextCursor) {
    public static final class InvalidCursor extends RuntimeException {
        @Serial
        private static final long serialVersionUID = 1L;
    }

    public record Link(UUID id, UUID practiceId, UUID recordId, String state, Instant verifiedAt) {}
}
