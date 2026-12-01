-- Story 4.3: a cancellation keeps the appointment row. The protected reason and the cancellation instant live
-- with the appointment, so practice RLS and the explicit demo reset already cover them. The audit event
-- carries the actor and the previous version.
ALTER TABLE public.appointment
    ADD COLUMN cancellation_reason varchar(1000),
    ADD COLUMN cancelled_at timestamptz;

ALTER TABLE public.appointment ADD CONSTRAINT ck_appointment_cancellation_state
    CHECK (state = 'CANCELLED' OR (cancellation_reason IS NULL AND cancelled_at IS NULL));
ALTER TABLE public.appointment ADD CONSTRAINT ck_appointment_cancellation_reason
    CHECK (cancellation_reason IS NULL OR btrim(cancellation_reason) <> '');

-- The runtime role can only move the lifecycle columns. Identity, interval and booking reason stay immutable.
GRANT UPDATE (state, version, updated_at, cancellation_reason, cancelled_at) ON public.appointment TO etaye_runtime;

ALTER TABLE public.idempotency_receipt DROP CONSTRAINT ck_idempotency_receipt_scheduling_target;
ALTER TABLE public.idempotency_receipt ADD CONSTRAINT ck_idempotency_receipt_scheduling_target
    CHECK (CASE WHEN operation IN ('bookAppointment', 'bookOwnAppointment', 'cancelAppointment', 'cancelOwnAppointment')
          THEN response_appointment IS NOT NULL AND response_resource IS NULL
          ELSE response_appointment IS NULL END);
