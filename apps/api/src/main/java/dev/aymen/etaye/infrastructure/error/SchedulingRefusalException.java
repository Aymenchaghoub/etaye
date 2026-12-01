package dev.aymen.etaye.infrastructure.error;

import org.springframework.http.HttpStatus;

import java.io.Serial;

public final class SchedulingRefusalException extends RuntimeException {

    @Serial
    private static final long serialVersionUID = 1L;

    public enum Reason {
        SLOT_CONFLICT(HttpStatus.CONFLICT, "The practitioner already has an overlapping appointment"),
        PATIENT_OVERLAP(HttpStatus.CONFLICT, "The patient record already has an overlapping appointment"),
        INVALID_OFFER(HttpStatus.UNPROCESSABLE_CONTENT, "The requested interval is not an eligible offer"),
        APPOINTMENT_NOT_CANCELLABLE(HttpStatus.UNPROCESSABLE_CONTENT, "Only a booked appointment can be cancelled"),
        CANCELLATION_CUTOFF(HttpStatus.UNPROCESSABLE_CONTENT, "The appointment has already started or elapsed"),
        ATTENDANCE_NOT_CONFIRMED(HttpStatus.UNPROCESSABLE_CONTENT, "Explicit attendance confirmation is required"),
        ATTENDANCE_NOT_ALLOWED(HttpStatus.UNPROCESSABLE_CONTENT, "The appointment state does not allow this attendance command"),
        ATTENDANCE_TOO_EARLY(HttpStatus.UNPROCESSABLE_CONTENT, "Attendance cannot be completed before the scheduled start");

        private final HttpStatus status;
        private final String detail;

        Reason(HttpStatus status, String detail) {
            this.status = status;
            this.detail = detail;
        }

        public HttpStatus status() { return status; }
        public String detail() { return detail; }
    }

    private final Reason reason;

    public SchedulingRefusalException(Reason reason) {
        super(reason.detail());
        this.reason = reason;
    }

    public Reason reason() { return reason; }
}
