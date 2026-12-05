package dev.aymen.etaye.infrastructure.error;

import java.io.Serial;

public final class PreparationRefusalException extends RuntimeException {

    @Serial
    private static final long serialVersionUID = 1L;

    public enum Reason {
        PREPARATION_SHARING_REQUIRED("Explicit confirmation is required to share this preparation"),
        PREPARATION_CLOSED("The visit does not allow preparation changes"),
        PREPARATION_NOT_SUBMITTED("There is no shared submission to acknowledge");

        private final String detail;

        Reason(String detail) {
            this.detail = detail;
        }
    }

    private final Reason reason;

    public PreparationRefusalException(Reason reason) {
        super(reason.detail);
        this.reason = reason;
    }

    public String code() {
        return reason.name();
    }
}
