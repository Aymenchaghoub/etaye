-- Portal cancellation acquires the grant before the appointment.
ALTER TABLE public.portal_link ADD CONSTRAINT uq_portal_link_scope_author
    UNIQUE (practice_id, record_id, account_id, id);
ALTER TABLE public.appointment ADD CONSTRAINT uq_appointment_record UNIQUE (practice_id, record_id, id);

CREATE TABLE public.preparation_fence (
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    appointment_id uuid NOT NULL,
    locked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (practice_id, record_id, appointment_id),
    FOREIGN KEY (practice_id, record_id, appointment_id) REFERENCES public.appointment(practice_id, record_id, id)
);

CREATE TABLE public.preparation_draft (
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    appointment_id uuid NOT NULL,
    author_id uuid NOT NULL,
    grant_id uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    original_start_at timestamptz NOT NULL,
    saved_at timestamptz,
    answers jsonb,
    PRIMARY KEY (practice_id, record_id, appointment_id, grant_id),
    FOREIGN KEY (practice_id, record_id, appointment_id) REFERENCES public.appointment(practice_id, record_id, id),
    FOREIGN KEY (practice_id, record_id, author_id, grant_id)
        REFERENCES public.portal_link(practice_id, record_id, account_id, id),
    CHECK ((saved_at IS NULL) = (answers IS NULL)),
    CHECK (answers IS NULL OR jsonb_typeof(answers) = 'object')
);

CREATE TABLE public.preparation_submission (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    appointment_id uuid NOT NULL,
    version bigint NOT NULL CHECK (version > 0),
    author_id uuid NOT NULL,
    grant_id uuid NOT NULL,
    author_display_name varchar(255) NOT NULL,
    patient_revision bigint NOT NULL CHECK (patient_revision > 0),
    original_start_at timestamptz NOT NULL,
    submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'object'),
    UNIQUE (practice_id, record_id, appointment_id, version),
    UNIQUE (practice_id, record_id, appointment_id, id, version),
    UNIQUE (practice_id, record_id, appointment_id, grant_id, patient_revision),
    FOREIGN KEY (practice_id, record_id, appointment_id) REFERENCES public.appointment(practice_id, record_id, id),
    FOREIGN KEY (practice_id, record_id, author_id, grant_id)
        REFERENCES public.portal_link(practice_id, record_id, account_id, id)
);

CREATE TABLE public.preparation_acknowledgement (
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    appointment_id uuid NOT NULL,
    submission_id uuid NOT NULL,
    submission_version bigint NOT NULL CHECK (submission_version > 0),
    actor_id uuid NOT NULL REFERENCES public.account(id),
    actor_display_name varchar(255) NOT NULL,
    acknowledged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (practice_id, record_id, appointment_id, submission_version),
    FOREIGN KEY (practice_id, record_id, appointment_id, submission_id, submission_version)
        REFERENCES public.preparation_submission(practice_id, record_id, appointment_id, id, version)
);

ALTER TABLE public.preparation_fence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preparation_fence FORCE ROW LEVEL SECURITY;
ALTER TABLE public.preparation_draft ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preparation_draft FORCE ROW LEVEL SECURITY;
ALTER TABLE public.preparation_submission ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preparation_submission FORCE ROW LEVEL SECURITY;
ALTER TABLE public.preparation_acknowledgement ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.preparation_acknowledgement FORCE ROW LEVEL SECURITY;

CREATE POLICY preparation_fence_scope ON public.preparation_fence
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid);

CREATE POLICY preparation_draft_author ON public.preparation_draft
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid
        AND author_id = NULLIF(current_setting('etaye.account_id', true), '')::uuid
        AND grant_id = NULLIF(current_setting('etaye.preparation_grant_id', true), '')::uuid);

CREATE POLICY preparation_submission_read ON public.preparation_submission FOR SELECT
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid AND (
        current_setting('etaye.preparation_audience', true) = 'CLINICAL'
        OR (author_id = NULLIF(current_setting('etaye.account_id', true), '')::uuid
        AND grant_id = NULLIF(current_setting('etaye.preparation_grant_id', true), '')::uuid)));

CREATE POLICY preparation_submission_append ON public.preparation_submission FOR INSERT
    WITH CHECK (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid
        AND author_id = NULLIF(current_setting('etaye.account_id', true), '')::uuid
        AND grant_id = NULLIF(current_setting('etaye.preparation_grant_id', true), '')::uuid);

CREATE POLICY preparation_acknowledgement_read ON public.preparation_acknowledgement FOR SELECT
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid AND (
        current_setting('etaye.preparation_audience', true) = 'CLINICAL' OR EXISTS (
            SELECT FROM public.preparation_submission s
            WHERE s.practice_id = preparation_acknowledgement.practice_id
              AND s.record_id = preparation_acknowledgement.record_id
              AND s.appointment_id = preparation_acknowledgement.appointment_id
              AND s.id = preparation_acknowledgement.submission_id
        )));

CREATE POLICY preparation_acknowledgement_append ON public.preparation_acknowledgement FOR INSERT
    WITH CHECK (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid
        AND current_setting('etaye.preparation_audience', true) = 'CLINICAL'
        AND actor_id = NULLIF(current_setting('etaye.account_id', true), '')::uuid);

GRANT SELECT ON public.preparation_fence TO etaye_runtime;
GRANT SELECT, INSERT ON public.preparation_draft TO etaye_runtime;
GRANT UPDATE (revision, saved_at, answers) ON public.preparation_draft TO etaye_runtime;
GRANT SELECT, INSERT ON public.preparation_submission, public.preparation_acknowledgement TO etaye_runtime;

-- Match the account, practice and grant lock order of scheduling before any appointment is locked.
CREATE FUNCTION public.lock_preparation_clinical_grant(actor uuid, capability text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
    scope uuid := NULLIF(current_setting('etaye.practice_id', true), '')::uuid;
    member_id uuid;
BEGIN
    IF actor IS DISTINCT FROM NULLIF(current_setting('etaye.account_id', true), '')::uuid
        OR capability NOT IN ('CLINICAL_READ', 'CLINICAL_WRITE') THEN
        RETURN false;
    END IF;
    PERFORM 1 FROM public.account a WHERE a.id = actor AND a.state = 'ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM public.practice p WHERE p.id = scope AND p.state = 'ACTIVE' FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT m.id INTO member_id FROM public.membership m WHERE m.account_id = actor AND m.practice_id = scope
        AND m.state = 'ACTIVE' AND capability = ANY(m.capabilities) FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM public.practitioner p WHERE p.practice_id = scope AND p.membership_id = member_id
        AND p.active FOR SHARE;
    RETURN FOUND;
END
$$;

CREATE FUNCTION public.lock_preparation_portal_grant(actor uuid, requested_record uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
    IF NOT public.lock_booking_grant(actor, requested_record, true) THEN RETURN NULL; END IF;
    RETURN (SELECT l.id FROM public.portal_link l WHERE l.account_id = actor
        AND l.practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid
        AND l.record_id = requested_record AND l.state = 'ACTIVE');
END
$$;

-- The patient projection cannot see any previous author's rows. Allocate across the appointment
-- through this scoped function, after the caller has taken the appointment lock.
CREATE FUNCTION public.next_preparation_submission_version(actor uuid, requested_record uuid, visit uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
    IF public.lock_preparation_portal_grant(actor, requested_record) IS NULL THEN RETURN NULL; END IF;
    RETURN (SELECT COALESCE(max(s.version), 0) + 1 FROM public.preparation_submission s
        WHERE s.practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid
          AND s.record_id = requested_record AND s.appointment_id = visit);
END
$$;

CREATE POLICY preparation_submission_allocate ON public.preparation_submission FOR SELECT TO etaye_owner
    USING (practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid);

REVOKE ALL ON FUNCTION public.lock_preparation_clinical_grant(uuid, text),
    public.lock_preparation_portal_grant(uuid, uuid),
    public.next_preparation_submission_version(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_preparation_clinical_grant(uuid, text),
    public.lock_preparation_portal_grant(uuid, uuid),
    public.next_preparation_submission_version(uuid, uuid, uuid) TO etaye_runtime;
