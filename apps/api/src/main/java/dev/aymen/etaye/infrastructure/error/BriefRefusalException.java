package dev.aymen.etaye.infrastructure.error;

import org.springframework.http.HttpStatus;

import java.io.Serial;

public final class BriefRefusalException extends RuntimeException {

    @Serial
    private static final long serialVersionUID = 1L;

    public enum Reason {
        BRIEF_SOURCE_SELECTION_FORBIDDEN(HttpStatus.BAD_REQUEST, "The server selects the clinician brief sources"),
        STALE_RECORD_REVISION(HttpStatus.CONFLICT, "The record watermark is no longer current"),
        TASK_QUOTA_EXCEEDED(HttpStatus.TOO_MANY_REQUESTS, "The processing quota is exhausted"),
        TASK_NOT_CANCELLABLE(HttpStatus.UNPROCESSABLE_CONTENT, "Only queued tasks can be cancelled"),
        BRIEF_NOT_REVIEWABLE(HttpStatus.UNPROCESSABLE_CONTENT, "A clinician brief cannot enter review"),
        NOT_A_BRIEF(HttpStatus.UNPROCESSABLE_CONTENT, "Only a clinician brief can be acknowledged"),
        BRIEF_GENERATION_REQUIRED(HttpStatus.UNPROCESSABLE_CONTENT, "A clinician brief must be generated"),
        DOCUMENT_PURPOSE_UNAVAILABLE(HttpStatus.UNPROCESSABLE_CONTENT, "This document operation is unavailable");

        private final HttpStatus status;
        private final String detail;

        Reason(HttpStatus status, String detail) {
            this.status = status;
            this.detail = detail;
        }

        public HttpStatus status() {
            return status;
        }
    }

    private final Reason reason;
    private final long retryAfter;

    public BriefRefusalException(Reason reason) {
        this(reason, 0);
    }

    public BriefRefusalException(Reason reason, long retryAfter) {
        super(reason.detail);
        this.reason = reason;
        this.retryAfter = retryAfter;
    }

    public Reason reason() {
        return reason;
    }

    public long retryAfter() {
        return retryAfter;
    }
}
