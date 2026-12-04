ALTER TABLE public.idempotency_receipt
    ADD COLUMN response_target_type varchar(100),
    ADD COLUMN response_target_id uuid,
    ADD COLUMN response_metadata jsonb;

-- Preserve the shape and foreign keys of every historical receipt. Generic receipts carry only
-- an opaque target and an optional aggregate version. The owning service authorizes that target.
ALTER TABLE public.idempotency_receipt ADD CONSTRAINT ck_idempotency_receipt_generic_target
    CHECK (CASE WHEN response_target_type IS NULL
        THEN response_target_id IS NULL AND response_metadata IS NULL
        ELSE response_target_type IN ('PREPARATION', 'DOCUMENT_VERSION', 'PROCESSING_TASK')
            AND response_target_id IS NOT NULL AND response_resource IS NULL AND response_appointment IS NULL
            AND operation NOT IN ('createPatient', 'registerSchedulingPatient', 'bookAppointment', 'bookOwnAppointment',
                                  'cancelAppointment', 'cancelOwnAppointment', 'appointmentCheckIn', 'appointmentComplete')
            AND (CASE
                WHEN response_metadata IS NULL THEN true
                WHEN pg_catalog.jsonb_typeof(response_metadata) = 'object' THEN (
                    pg_catalog.jsonb_typeof(response_metadata -> 'version') = 'number'
                    AND (response_metadata - 'version') = '{}'::jsonb
                    AND (response_metadata ->> 'version') ~ '^(0|[1-9][0-9]*)$'
                    AND (response_metadata -> 'version') <= '9223372036854775807'::jsonb
                ) IS TRUE
                ELSE false
            END)
        END);

CREATE INDEX idx_idempotency_receipt_expires_at ON public.idempotency_receipt (expires_at);
CREATE INDEX idx_idempotency_receipt_patient ON public.idempotency_receipt (practice_id, response_resource)
    WHERE response_resource IS NOT NULL;
CREATE INDEX idx_idempotency_receipt_appointment ON public.idempotency_receipt (practice_id, response_appointment)
    WHERE response_appointment IS NOT NULL;

-- Flyway runs as etaye_owner, which owns the table and remains subject to FORCE RLS.
-- The application calls this under the transaction-scoped advisory lock for the exact key.
CREATE FUNCTION public.consume_expired_idempotency_receipt(
    requested_practice uuid, requested_actor uuid, requested_operation varchar, requested_digest varchar
) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog SET row_security = on
AS $consume$
    WITH consumed AS (
        DELETE FROM public.idempotency_receipt AS receipt
        WHERE receipt.practice_id = requested_practice
            AND receipt.practice_id = NULLIF(pg_catalog.current_setting('etaye.practice_id', true), '')::uuid
            AND receipt.actor_id = requested_actor
            AND receipt.operation = requested_operation
            AND receipt.key_digest = requested_digest
            AND receipt.expires_at <= pg_catalog.clock_timestamp()
        RETURNING 1
    )
    SELECT EXISTS (SELECT FROM consumed);
$consume$;

REVOKE ALL ON FUNCTION public.consume_expired_idempotency_receipt(uuid, uuid, varchar, varchar) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_expired_idempotency_receipt(uuid, uuid, varchar, varchar) TO etaye_runtime;
