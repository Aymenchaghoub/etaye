-- A report remains immutable in its owning module. Its source revision is an independently citable projection.
LOCK TABLE public.clinical_assertion, public.measurement, public.lab_result IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.preparation_submission ADD CONSTRAINT uq_preparation_submission_record_id
    UNIQUE (practice_id, record_id, id);
ALTER TABLE public.source_revision ADD COLUMN preparation_submission_id uuid;
ALTER TABLE public.source_revision ADD CONSTRAINT fk_source_preparation_submission
    FOREIGN KEY (practice_id, record_id, preparation_submission_id)
    REFERENCES public.preparation_submission (practice_id, record_id, id);
ALTER TABLE public.source_revision ADD CONSTRAINT uq_source_preparation_submission UNIQUE (preparation_submission_id);
ALTER TABLE public.source_revision ADD CONSTRAINT ck_source_preparation_submission CHECK (
    preparation_submission_id IS NULL OR (
        kind = 'PATIENT_PREPARATION' AND source_type = 'PATIENT_REPORTED' AND revision = 1
        AND preparation_submission_id = id AND lineage_id = id));

CREATE FUNCTION public.project_preparation_submission(submission public.preparation_submission) RETURNS void
LANGUAGE sql SET search_path = pg_catalog
AS $$
    INSERT INTO public.source_revision (id, practice_id, record_id, lineage_id, revision, reference, kind,
        label, excerpt, source_type, event_precision, event_at, event_timezone, recorded_at, author_label,
        locator, preparation_submission_id)
    SELECT submission.id, submission.practice_id, submission.record_id, submission.id, 1,
        'PREP-' || submission.id, 'PATIENT_PREPARATION', 'Déclaration de préparation',
        CASE WHEN length(excerpt) > 5000 THEN left(excerpt, 4999) || '…' ELSE NULLIF(excerpt, '') END,
        'PATIENT_REPORTED', 'INSTANT', submission.submitted_at, visit.timezone, submission.submitted_at,
        left(submission.author_display_name, 200), 'version ' || submission.version, submission.id
    FROM public.appointment visit
    CROSS JOIN LATERAL (SELECT concat_ws(E'\n',
        NULLIF(btrim(submission.answers ->> 'concerns'), ''),
        NULLIF(btrim(submission.answers ->> 'questions'), ''),
        NULLIF(btrim(submission.answers ->> 'allergyDetails'), ''),
        NULLIF(btrim(submission.answers ->> 'reportedTreatments'), '')) AS excerpt) details
    WHERE visit.practice_id = submission.practice_id AND visit.record_id = submission.record_id
        AND visit.id = submission.appointment_id;
$$;

-- Historical evidence participates in the watermark, including reports created before the projection existed.
-- Forced RLS stays in effect during backfill, and these statements run before the insert triggers are installed.
DO $$
DECLARE
    scope uuid;
    previous_scope text := current_setting('etaye.practice_id', true);
BEGIN
    FOR scope IN SELECT id FROM public.practice ORDER BY id LOOP
        PERFORM set_config('etaye.practice_id', scope::text, true);
        PERFORM public.project_preparation_submission(s) FROM public.preparation_submission s
        WHERE s.practice_id = scope;

        WITH evidence AS (
            SELECT record_id FROM public.source_revision WHERE practice_id = scope
            UNION ALL SELECT record_id FROM public.clinical_assertion WHERE practice_id = scope
            UNION ALL SELECT record_id FROM public.measurement WHERE practice_id = scope
            UNION ALL SELECT record_id FROM public.lab_result WHERE practice_id = scope
            UNION ALL SELECT record_id FROM public.preparation_submission WHERE practice_id = scope
        ), counts AS (SELECT record_id, count(*)::integer AS total FROM evidence GROUP BY record_id)
        UPDATE public.patient_record record_row SET record_revision = record_row.record_revision + counts.total
        FROM counts WHERE record_row.practice_id = scope AND record_row.id = counts.record_id;
    END LOOP;
    PERFORM set_config('etaye.practice_id', COALESCE(previous_scope, ''), true);
END
$$;

CREATE FUNCTION public.append_preparation_source() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
    PERFORM public.project_preparation_submission(NEW);
    RETURN NEW;
END
$$;

CREATE FUNCTION public.advance_evidence_watermark() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
    UPDATE public.patient_record SET record_revision = record_revision + 1
    WHERE practice_id = NEW.practice_id AND id = NEW.record_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cannot advance a record watermark outside its practice scope' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER source_revision_watermark AFTER INSERT ON public.source_revision
    FOR EACH ROW EXECUTE FUNCTION public.advance_evidence_watermark();
CREATE TRIGGER clinical_assertion_watermark AFTER INSERT ON public.clinical_assertion
    FOR EACH ROW EXECUTE FUNCTION public.advance_evidence_watermark();
CREATE TRIGGER measurement_watermark AFTER INSERT ON public.measurement
    FOR EACH ROW EXECUTE FUNCTION public.advance_evidence_watermark();
CREATE TRIGGER lab_result_watermark AFTER INSERT ON public.lab_result
    FOR EACH ROW EXECUTE FUNCTION public.advance_evidence_watermark();
CREATE TRIGGER preparation_submission_watermark AFTER INSERT ON public.preparation_submission
    FOR EACH ROW EXECUTE FUNCTION public.advance_evidence_watermark();
CREATE TRIGGER preparation_submission_source AFTER INSERT ON public.preparation_submission
    FOR EACH ROW EXECUTE FUNCTION public.append_preparation_source();
CREATE TRIGGER preparation_submission_immutable BEFORE UPDATE OR DELETE ON public.preparation_submission
    FOR EACH ROW EXECUTE FUNCTION public.reject_evidence_change();

REVOKE ALL ON FUNCTION public.project_preparation_submission(public.preparation_submission),
    public.append_preparation_source(), public.advance_evidence_watermark() FROM PUBLIC;

-- Generation and completion serialize with evidence inserts without conflicting with foreign-key key-share locks.
CREATE FUNCTION public.lock_brief_record_revision(requested_record uuid) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
AS $$
    SELECT record_revision FROM public.patient_record
    WHERE practice_id = NULLIF(current_setting('etaye.practice_id', true), '')::uuid AND id = requested_record
    FOR NO KEY UPDATE;
$$;

CREATE FUNCTION public.lock_brief_clinical_grant(actor uuid, capability text) RETURNS boolean
LANGUAGE sql SET search_path = pg_catalog
AS $$
    SELECT public.lock_preparation_clinical_grant(actor, capability);
$$;

REVOKE ALL ON FUNCTION public.lock_brief_record_revision(uuid), public.lock_brief_clinical_grant(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lock_brief_record_revision(uuid), public.lock_brief_clinical_grant(uuid, text) TO etaye_runtime;

CREATE TABLE public.source_snapshot (
    id uuid PRIMARY KEY,
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    record_revision integer NOT NULL CHECK (record_revision > 0),
    hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
    manifest jsonb NOT NULL,
    previous_visit_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (practice_id, record_id, id),
    FOREIGN KEY (practice_id, record_id) REFERENCES public.patient_record (practice_id, id)
);

CREATE TABLE public.snapshot_source (
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    snapshot_id uuid NOT NULL,
    source_revision_id uuid NOT NULL,
    PRIMARY KEY (practice_id, record_id, snapshot_id, source_revision_id),
    FOREIGN KEY (practice_id, record_id, snapshot_id) REFERENCES public.source_snapshot (practice_id, record_id, id),
    FOREIGN KEY (practice_id, record_id, source_revision_id)
        REFERENCES public.source_revision (practice_id, record_id, id)
);

CREATE TABLE public.clinical_document (
    id uuid PRIMARY KEY,
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('CLINICIAN_BRIEF', 'CONSULTATION_REPORT', 'PATIENT_EXPLANATION')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (practice_id, record_id, id),
    FOREIGN KEY (practice_id, record_id) REFERENCES public.patient_record (practice_id, id)
);

CREATE UNIQUE INDEX one_brief_per_record ON public.clinical_document (practice_id, record_id, purpose)
    WHERE purpose = 'CLINICIAN_BRIEF';

CREATE TABLE public.document_version (
    id uuid PRIMARY KEY,
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    document_id uuid NOT NULL,
    source_snapshot_id uuid NOT NULL,
    version_number bigint NOT NULL CHECK (version_number > 0),
    human_content varchar(50000) NOT NULL,
    statements jsonb NOT NULL CHECK (jsonb_typeof(statements) = 'array' AND jsonb_array_length(statements) <= 100),
    citations jsonb NOT NULL CHECK (jsonb_typeof(citations) = 'array' AND jsonb_array_length(citations) <= 100),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (practice_id, record_id, id),
    UNIQUE (practice_id, record_id, document_id, version_number),
    UNIQUE (practice_id, record_id, source_snapshot_id, id),
    FOREIGN KEY (practice_id, record_id, document_id) REFERENCES public.clinical_document (practice_id, record_id, id),
    FOREIGN KEY (practice_id, record_id, source_snapshot_id) REFERENCES public.source_snapshot (practice_id, record_id, id)
);

CREATE TABLE public.brief_acknowledgement (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    document_version_id uuid NOT NULL,
    actor_id uuid NOT NULL REFERENCES public.account (id),
    actor_label varchar(255) NOT NULL,
    record_revision integer NOT NULL CHECK (record_revision > 0),
    freshness text NOT NULL CHECK (freshness IN ('CURRENT', 'STALE')),
    acknowledged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (practice_id, record_id, document_version_id, actor_id),
    FOREIGN KEY (practice_id, record_id, document_version_id)
        REFERENCES public.document_version (practice_id, record_id, id)
);

CREATE INDEX brief_acknowledgement_version ON public.brief_acknowledgement
    (practice_id, record_id, document_version_id, acknowledged_at);

CREATE TABLE public.processing_task (
    id uuid PRIMARY KEY,
    practice_id uuid NOT NULL,
    record_id uuid NOT NULL,
    source_snapshot_id uuid NOT NULL,
    purpose text NOT NULL CHECK (purpose = 'CLINICIAN_BRIEF'),
    requester_id uuid NOT NULL REFERENCES public.account (id),
    status text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED')),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
    result_id uuid,
    failure_code text,
    queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    finished_at timestamptz,
    deadline_at timestamptz NOT NULL,
    lease_token uuid,
    lease_expires_at timestamptz,
    correlation_id varchar(64) NOT NULL,
    FOREIGN KEY (practice_id, record_id, source_snapshot_id) REFERENCES public.source_snapshot (practice_id, record_id, id),
    FOREIGN KEY (practice_id, record_id, source_snapshot_id, result_id)
        REFERENCES public.document_version (practice_id, record_id, source_snapshot_id, id),
    CHECK ((status = 'RUNNING') = (lease_token IS NOT NULL)),
    CHECK ((status = 'RUNNING') = (lease_expires_at IS NOT NULL)),
    CHECK ((status = 'SUCCEEDED') = (result_id IS NOT NULL)),
    CHECK ((status = 'FAILED') = (failure_code IS NOT NULL)),
    CHECK ((status IN ('SUCCEEDED', 'FAILED', 'CANCELLED')) = (finished_at IS NOT NULL))
);

CREATE UNIQUE INDEX processing_task_active_record ON public.processing_task (practice_id, record_id, purpose)
    WHERE status IN ('QUEUED', 'RUNNING');
CREATE INDEX processing_task_practice_queued ON public.processing_task (practice_id, queued_at DESC, id DESC);
CREATE INDEX processing_task_dispatch_queue ON public.processing_task (queued_at, practice_id) WHERE status = 'QUEUED';
CREATE INDEX processing_task_dispatch_lease ON public.processing_task ((least(lease_expires_at, deadline_at)), practice_id)
    WHERE status = 'RUNNING';

DO $$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['source_snapshot', 'snapshot_source', 'clinical_document', 'document_version',
        'brief_acknowledgement', 'processing_task'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
        EXECUTE format('CREATE POLICY practice_scope ON public.%I
            USING (practice_id = NULLIF(current_setting(''etaye.practice_id'', true), '''')::uuid)', table_name);
    END LOOP;
END
$$;

CREATE TRIGGER source_snapshot_immutable BEFORE UPDATE OR DELETE ON public.source_snapshot
    FOR EACH ROW EXECUTE FUNCTION public.reject_evidence_change();
CREATE TRIGGER snapshot_source_immutable BEFORE UPDATE OR DELETE ON public.snapshot_source
    FOR EACH ROW EXECUTE FUNCTION public.reject_evidence_change();
CREATE TRIGGER clinical_document_immutable BEFORE UPDATE OR DELETE ON public.clinical_document
    FOR EACH ROW EXECUTE FUNCTION public.reject_evidence_change();
CREATE TRIGGER document_version_immutable BEFORE UPDATE OR DELETE ON public.document_version
    FOR EACH ROW EXECUTE FUNCTION public.reject_evidence_change();
CREATE TRIGGER brief_acknowledgement_immutable BEFORE UPDATE OR DELETE ON public.brief_acknowledgement
    FOR EACH ROW EXECUTE FUNCTION public.reject_evidence_change();

GRANT SELECT, INSERT ON public.source_snapshot, public.snapshot_source, public.clinical_document,
    public.document_version, public.brief_acknowledgement, public.processing_task TO etaye_runtime;
GRANT UPDATE (status, version, attempt, result_id, failure_code, updated_at, finished_at, lease_token, lease_expires_at)
    ON public.processing_task TO etaye_runtime;

-- The dispatcher can only discover a bounded set of opaque practice keys. Payload reads stay practice-scoped.
CREATE POLICY processing_task_dispatch ON public.processing_task FOR SELECT TO etaye_owner
    USING (current_setting('etaye.brief_dispatch', true) = 'on');

CREATE FUNCTION public.claimable_brief_practices() RETURNS TABLE (practice_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
    previous_scope text := current_setting('etaye.brief_dispatch', true);
BEGIN
    PERFORM set_config('etaye.brief_dispatch', 'on', true);
    RETURN QUERY SELECT due.practice_id FROM (
        SELECT task.practice_id, task.queued_at AS at FROM public.processing_task task WHERE task.status = 'QUEUED'
        UNION ALL
        SELECT task.practice_id, least(task.lease_expires_at, task.deadline_at) AS at
        FROM public.processing_task task
        WHERE task.status = 'RUNNING' AND least(task.lease_expires_at, task.deadline_at) <= statement_timestamp()
    ) due
    GROUP BY due.practice_id ORDER BY min(due.at), due.practice_id LIMIT 32;
    PERFORM set_config('etaye.brief_dispatch', COALESCE(previous_scope, ''), true);
END
$$;

REVOKE ALL ON FUNCTION public.claimable_brief_practices() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claimable_brief_practices() TO etaye_runtime;
