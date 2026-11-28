-- The database administrator provisions btree_gist. The Flyway owner cannot install extensions.

ALTER TABLE public.membership ADD CONSTRAINT uq_membership_practice_id UNIQUE (practice_id, id);

CREATE TABLE public.practitioner (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    practice_id uuid NOT NULL,
    membership_id uuid NOT NULL,
    display_name varchar(200) NOT NULL CHECK (btrim(display_name) <> ''),
    active boolean NOT NULL DEFAULT true,
    UNIQUE (practice_id, id),
    UNIQUE (practice_id, membership_id),
    FOREIGN KEY (practice_id, membership_id) REFERENCES public.membership(practice_id, id)
);

CREATE TABLE public.schedule_slot (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    practice_id uuid NOT NULL,
    practitioner_id uuid NOT NULL,
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL,
    UNIQUE (practice_id, practitioner_id, start_at, end_at),
    FOREIGN KEY (practice_id, practitioner_id) REFERENCES public.practitioner(practice_id, id),
    CHECK (end_at > start_at)
);
CREATE INDEX schedule_slot_by_time ON public.schedule_slot (practice_id, start_at, id);

CREATE TABLE public.appointment (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    practitioner_id uuid NOT NULL,
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL,
    timezone varchar(80) NOT NULL CHECK (public.valid_time_zone(timezone)),
    scheduling_reason varchar(500),
    state text NOT NULL DEFAULT 'BOOKED'
        CHECK (state IN ('BOOKED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (practice_id, record_id) REFERENCES public.patient_record(practice_id, id),
    FOREIGN KEY (practice_id, practitioner_id) REFERENCES public.practitioner(practice_id, id),
    CHECK (end_at > start_at),
    UNIQUE (practice_id, id),
    CONSTRAINT appointment_practitioner_overlap EXCLUDE USING gist (
        practice_id WITH =, practitioner_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&
    ) WHERE (state IN ('BOOKED', 'CHECKED_IN')),
    CONSTRAINT appointment_record_overlap EXCLUDE USING gist (
        practice_id WITH =, record_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&
    ) WHERE (state IN ('BOOKED', 'CHECKED_IN'))
);
ALTER TABLE public.idempotency_receipt ADD COLUMN response_appointment uuid;
ALTER TABLE public.idempotency_receipt ADD CONSTRAINT fk_idempotency_receipt_appointment
    FOREIGN KEY (practice_id, response_appointment) REFERENCES public.appointment(practice_id, id);
ALTER TABLE public.idempotency_receipt ADD CONSTRAINT ck_idempotency_receipt_scheduling_target
    CHECK (CASE WHEN operation IN ('bookAppointment', 'bookOwnAppointment')
          THEN response_appointment IS NOT NULL AND response_resource IS NULL
          ELSE response_appointment IS NULL END);

CREATE INDEX appointment_by_time ON public.appointment (practice_id, start_at, id);
CREATE INDEX appointment_by_record_time ON public.appointment (practice_id, record_id, start_at, id);

ALTER TABLE public.practitioner ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.practitioner FORCE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_slot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.schedule_slot FORCE ROW LEVEL SECURITY;
ALTER TABLE public.appointment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment FORCE ROW LEVEL SECURITY;

CREATE POLICY practitioner_scope ON public.practitioner
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid);
CREATE POLICY slot_scope ON public.schedule_slot
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid);
CREATE POLICY appointment_scope ON public.appointment
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid);

GRANT SELECT ON public.practitioner, public.schedule_slot TO etaye_runtime;
GRANT SELECT, INSERT ON public.appointment TO etaye_runtime;

-- Domain transactions can inspect only this practice and the current actor's scheduling grants.
CREATE FUNCTION public.scheduling_access(actor uuid, requested_record uuid)
RETURNS TABLE (timezone text, staff boolean, portal boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT p.timezone::text,
        EXISTS (SELECT FROM public.membership m WHERE m.account_id = actor
            AND m.practice_id = p.id AND m.state = 'ACTIVE' AND 'SCHEDULE_MANAGE' = ANY(m.capabilities)),
        EXISTS (SELECT FROM public.portal_link l WHERE l.account_id = actor
            AND l.practice_id = p.id AND l.state = 'ACTIVE'
            AND (requested_record IS NULL OR l.record_id = requested_record))
    FROM public.practice p
    JOIN public.account a ON a.id = actor AND a.state = 'ACTIVE'
    WHERE p.id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid AND p.state = 'ACTIVE'
      AND actor = NULLIF(current_setting('etaye.account_id', true), '')::uuid
$$;

CREATE FUNCTION public.lock_booking_grant(actor uuid, requested_record uuid, own boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
    scope uuid := NULLIF(current_setting('etaye.practice_id', true), '')::uuid;
BEGIN
    IF actor IS DISTINCT FROM NULLIF(current_setting('etaye.account_id', true), '')::uuid THEN
        RETURN false;
    END IF;
    PERFORM 1 FROM public.account a WHERE a.id = actor AND a.state = 'ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM public.practice p WHERE p.id = scope AND p.state = 'ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF own THEN
        PERFORM 1 FROM public.portal_link l WHERE l.account_id = actor AND l.practice_id = scope
            AND l.record_id = requested_record AND l.state = 'ACTIVE' FOR SHARE;
    ELSE
        PERFORM 1 FROM public.membership m WHERE m.account_id = actor AND m.practice_id = scope
            AND m.state = 'ACTIVE' AND 'SCHEDULE_MANAGE' = ANY(m.capabilities) FOR SHARE;
    END IF;
    RETURN FOUND;
END
$$;

CREATE FUNCTION public.current_own_portal_links(actor uuid)
RETURNS TABLE (id uuid, practice_id uuid, record_id uuid, verified_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT l.id, l.practice_id, l.record_id, l.verified_at
    FROM public.portal_link l
    JOIN public.practice p ON p.id = l.practice_id AND p.state = 'ACTIVE'
    JOIN public.account a ON a.id = actor AND a.state = 'ACTIVE'
    WHERE l.account_id = actor AND l.state = 'ACTIVE'
      AND actor = NULLIF(current_setting('etaye.account_id', true), '')::uuid
$$;
REVOKE ALL ON FUNCTION public.scheduling_access(uuid, uuid), public.lock_booking_grant(uuid, uuid, boolean),
    public.current_own_portal_links(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.scheduling_access(uuid, uuid), public.lock_booking_grant(uuid, uuid, boolean)
    TO etaye_runtime;
GRANT EXECUTE ON FUNCTION public.current_own_portal_links(uuid) TO etaye_identity;

CREATE FUNCTION public.schedulable_practitioner(profile_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT EXISTS (
        SELECT FROM public.practitioner p
        JOIN public.membership m ON m.practice_id = p.practice_id AND m.id = p.membership_id
        JOIN public.account a ON a.id = m.account_id AND a.state = 'ACTIVE'
        WHERE p.practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid
          AND p.id = profile_id AND p.active AND m.state = 'ACTIVE'
          AND 'SCHEDULE_MANAGE' = ANY(m.capabilities)
    )
$$;

CREATE FUNCTION public.lock_scheduling_offer(profile_id uuid, offered_start timestamptz, offered_end timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
    PERFORM 1 FROM public.schedule_slot s
    JOIN public.practitioner p ON p.practice_id = s.practice_id AND p.id = s.practitioner_id
    JOIN public.membership m ON m.practice_id = p.practice_id AND m.id = p.membership_id
    JOIN public.account a ON a.id = m.account_id
    WHERE s.practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid
      AND s.practitioner_id = profile_id AND s.start_at = offered_start AND s.end_at = offered_end
      AND p.active AND m.state = 'ACTIVE' AND a.state = 'ACTIVE' AND 'SCHEDULE_MANAGE' = ANY(m.capabilities)
    FOR SHARE OF s, p, m, a;
    RETURN FOUND AND offered_start > clock_timestamp();
END
$$;
REVOKE ALL ON FUNCTION public.schedulable_practitioner(uuid),
    public.lock_scheduling_offer(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.schedulable_practitioner(uuid),
    public.lock_scheduling_offer(uuid, timestamptz, timestamptz) TO etaye_runtime;
