package dev.aymen.etaye.infrastructure.http;

import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

public record ScopedPage(int size, UUID after, String scope) {

    public static ScopedPage parse(IdempotencyService receipts, Integer limit, String cursor, String binding) {
        int size = limit == null ? 25 : limit;
        if (size < 1 || size > 100) throw new InvalidParameterException("limit out of range");
        String scope = receipts.computeSha256(binding);
        if (cursor == null) return new ScopedPage(size, null, scope);
        if (cursor.length() > 1024) throw new InvalidParameterException("cursor too long");
        try {
            var value = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
            String[] parts = value.split("\n", -1);
            if (parts.length == 2 && scope.equals(parts[0])) {
                return new ScopedPage(size, UUID.fromString(parts[1]), scope);
            }
        } catch (IllegalArgumentException ex) {
            throw new InvalidParameterException("malformed cursor", ex);
        }
        throw new InvalidParameterException("cursor does not belong to this view");
    }

    public <T> List<T> items(List<T> rows) {
        return rows.subList(0, Math.min(size, rows.size()));
    }

    public String next(List<UUID> ids) {
        if (ids.size() <= size) return null;
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString((scope + "\n" + ids.get(size - 1)).getBytes(StandardCharsets.UTF_8));
    }
}
