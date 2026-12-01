ALTER TABLE public.appointment
    ADD COLUMN checked_in_at timestamptz,
    ADD COLUMN attendance_completed_at timestamptz;

-- Historical states may have no recorded attendance time. The writes in this slice always supply it.
ALTER TABLE public.appointment ADD CONSTRAINT ck_appointment_attendance
    CHECK ((checked_in_at IS NULL OR state IN ('CHECKED_IN', 'COMPLETED'))
        AND (attendance_completed_at IS NULL OR (state = 'COMPLETED' AND attendance_completed_at >= start_at)));

GRANT UPDATE (state, version, updated_at, checked_in_at, attendance_completed_at)
    ON public.appointment TO etaye_runtime;

-- The command response is immutable, even when the appointment advances to another state.
ALTER TABLE public.idempotency_receipt
    ADD COLUMN response_version bigint,
    ADD COLUMN response_recorded_at timestamptz;

ALTER TABLE public.idempotency_receipt DROP CONSTRAINT ck_idempotency_receipt_scheduling_target;
ALTER TABLE public.idempotency_receipt ADD CONSTRAINT ck_idempotency_receipt_scheduling_target
    CHECK (CASE WHEN operation IN ('bookAppointment', 'bookOwnAppointment', 'cancelAppointment', 'cancelOwnAppointment',
                                   'appointmentCheckIn', 'appointmentComplete')
          THEN response_appointment IS NOT NULL AND response_resource IS NULL
          ELSE response_appointment IS NULL END);
ALTER TABLE public.idempotency_receipt ADD CONSTRAINT ck_idempotency_receipt_attendance_outcome
    CHECK (CASE WHEN operation IN ('appointmentCheckIn', 'appointmentComplete')
          THEN response_version IS NOT NULL AND response_version > 0 AND response_recorded_at IS NOT NULL
          ELSE response_version IS NULL AND response_recorded_at IS NULL END);
