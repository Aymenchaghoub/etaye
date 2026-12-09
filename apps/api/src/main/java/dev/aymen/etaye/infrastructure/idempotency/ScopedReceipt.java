package dev.aymen.etaye.infrastructure.idempotency;

import dev.aymen.etaye.infrastructure.error.InvalidIdempotencyKeyException;
import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.GenericReceipt;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.TargetType;

import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public record ScopedReceipt(IdempotencyService service, UUID practice, UUID actor, String operation, String digest,
                            String hash, TargetType type) {

    public static ScopedReceipt lock(IdempotencyService service, UUID practice, UUID actor, String operation,
                                     String key, Map<String, Object> input, TargetType type) {
        if (key == null || key.isBlank() || key.length() < 16 || key.length() > 128) {
            throw new InvalidIdempotencyKeyException("Idempotency-Key must be between 16 and 128 characters");
        }
        String digest = service.computeSha256(key);
        String hash = service.computeCanonicalBodyHash(input);
        service.acquireLock(practice, actor, operation, digest);
        return new ScopedReceipt(service, practice, actor, operation, digest, hash, type);
    }

    public Optional<GenericReceipt> previous() {
        return service.checkGenericReceipt(practice, actor, operation, digest, hash).map(receipt -> {
            if (receipt.targetType() != type) throw new ResourceNotFoundException("Resource not found");
            return receipt;
        });
    }

    public void save(UUID id, long version) {
        service.recordGenericReceipt(practice, actor, operation, digest, hash, new GenericReceipt(type, id, version));
    }
}
