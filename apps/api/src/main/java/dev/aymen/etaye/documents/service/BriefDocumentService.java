package dev.aymen.etaye.documents.service;

import dev.aymen.etaye.audit.service.AuditService;
import dev.aymen.etaye.documents.dto.BriefResponses.Acknowledgement;
import dev.aymen.etaye.documents.dto.BriefResponses.Citation;
import dev.aymen.etaye.documents.dto.BriefResponses.Content;
import dev.aymen.etaye.documents.dto.BriefResponses.Freshness;
import dev.aymen.etaye.documents.dto.BriefResponses.Page;
import dev.aymen.etaye.documents.dto.BriefResponses.Statement;
import dev.aymen.etaye.documents.dto.BriefResponses.Version;
import dev.aymen.etaye.identity.dto.AccountProfile;
import dev.aymen.etaye.infrastructure.error.BriefRefusalException;
import dev.aymen.etaye.infrastructure.error.InvalidParameterException;
import dev.aymen.etaye.infrastructure.error.ResourceNotFoundException;
import dev.aymen.etaye.infrastructure.error.StaleVersionException;
import dev.aymen.etaye.infrastructure.http.ScopedPage;
import dev.aymen.etaye.infrastructure.idempotency.IdempotencyService;
import dev.aymen.etaye.infrastructure.idempotency.ScopedReceipt;
import dev.aymen.etaye.infrastructure.security.ClinicalScope;
import dev.aymen.etaye.infrastructure.transaction.PracticeTransaction;
import dev.aymen.etaye.records.dto.BriefEvidence;
import dev.aymen.etaye.records.service.BriefEvidenceService;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.BRIEF_GENERATION_REQUIRED;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.BRIEF_NOT_REVIEWABLE;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.DOCUMENT_PURPOSE_UNAVAILABLE;
import static dev.aymen.etaye.infrastructure.error.BriefRefusalException.Reason.NOT_A_BRIEF;
import static dev.aymen.etaye.infrastructure.idempotency.IdempotencyService.TargetType.DOCUMENT_VERSION;

@Service
public class BriefDocumentService {

    public static final String BRIEF = "CLINICIAN_BRIEF";
    private static final List<String> PURPOSES = List.of(BRIEF, "CONSULTATION_REPORT", "PATIENT_EXPLANATION");
    private static final String VERSIONS = """
            SELECT v.*, d.purpose, s.record_revision, s.hash, s.previous_visit_at, r.record_revision AS current_revision
            FROM document_version v JOIN clinical_document d
                ON d.practice_id = v.practice_id AND d.record_id = v.record_id AND d.id = v.document_id
            JOIN source_snapshot s
                ON s.practice_id = v.practice_id AND s.record_id = v.record_id AND s.id = v.source_snapshot_id
            JOIN patient_record r ON r.practice_id = v.practice_id AND r.id = v.record_id
            """;
    private static final TypeReference<List<Statement>> STATEMENTS = new TypeReference<>() {};
    private static final TypeReference<List<Citation>> CITATIONS = new TypeReference<>() {};

    public record Snapshot(BriefEvidence evidence, Instant previousVisit) {}

    private record Row(UUID id, UUID record, UUID document, long number, Instant createdAt, String purpose,
                       int snapshotRevision, int currentRevision, String hash, Instant previousVisit,
                       String text, String statements, String citations) {}

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final PracticeTransaction transactions;
    private final ClinicalScope clinical;
    private final IdempotencyService receipts;
    private final AuditService audit;
    private final BriefEvidenceService evidence;

    public BriefDocumentService(JdbcTemplate jdbc, ObjectMapper json, PracticeTransaction transactions,
                                ClinicalScope clinical, IdempotencyService receipts, AuditService audit,
                                BriefEvidenceService evidence) {
        this.jdbc = jdbc;
        this.json = json;
        this.transactions = transactions;
        this.clinical = clinical;
        this.receipts = receipts;
        this.audit = audit;
        this.evidence = evidence;
    }

    public UUID storeSnapshot(UUID practice, UUID record, int revision, Snapshot snapshot) {
        requireScope(practice);
        UUID id = UUID.randomUUID();
        String manifest = json.writeValueAsString(snapshot.evidence());
        String hash = receipts.computeCanonicalBodyHash(Map.of("manifest", manifest, "revision", revision,
                "previousVisit", Objects.toString(snapshot.previousVisit(), "")));
        jdbc.update("""
                INSERT INTO source_snapshot (id, practice_id, record_id, record_revision, hash, manifest, previous_visit_at)
                VALUES (?, ?, ?, ?, ?, ?::jsonb, ?)
                """, id, practice, record, revision, hash, manifest, utc(snapshot.previousVisit()));
        var arguments = snapshot.evidence().sources().stream()
                .map(source -> new Object[]{practice, record, id, source.id()}).toList();
        if (!arguments.isEmpty()) {
            jdbc.batchUpdate("""
                    INSERT INTO snapshot_source (practice_id, record_id, snapshot_id, source_revision_id)
                    VALUES (?, ?, ?, ?)
                    """, arguments);
        }
        return id;
    }

    public Snapshot readSnapshot(UUID practice, UUID record, UUID id) {
        requireScope(practice);
        return jdbc.query("""
                SELECT manifest::text, previous_visit_at FROM source_snapshot
                WHERE practice_id = ? AND record_id = ? AND id = ?
                """, (rs, row) -> new Snapshot(json.readValue(rs.getString(1), BriefEvidence.class),
                instant(rs, "previous_visit_at")), practice, record, id).stream().findFirst()
                .orElseThrow(BriefDocumentService::hidden);
    }

    /** The caller holds the record lock and the current task lease. */
    public UUID addVersion(UUID practice, UUID record, UUID snapshot, Content content) {
        requireScope(practice);
        UUID document = jdbc.query("""
                SELECT id FROM clinical_document WHERE practice_id = ? AND record_id = ? AND purpose = ?
                """, (rs, row) -> rs.getObject(1, UUID.class), practice, record, BRIEF).stream().findFirst()
                .orElseGet(() -> newDocument(practice, record));
        UUID version = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO document_version (id, practice_id, record_id, document_id, source_snapshot_id,
                    version_number, human_content, statements, citations)
                SELECT ?, ?, ?, ?, ?, coalesce(max(version_number), 0) + 1, ?, ?::jsonb, ?::jsonb
                FROM document_version WHERE practice_id = ? AND record_id = ? AND document_id = ?
                """, version, practice, record, document, snapshot, content.text(),
                json.writeValueAsString(content.statements()), json.writeValueAsString(content.citations()),
                practice, record, document);
        return version;
    }

    private UUID newDocument(UUID practice, UUID record) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO clinical_document (id, practice_id, record_id, purpose) VALUES (?, ?, ?, ?)",
                id, practice, record, BRIEF);
        return id;
    }

    public Page list(UUID practice, UUID actor, UUID record, String purpose, String cursor, Integer limit) {
        return clinical.execute(practice, actor, ClinicalScope.READ, () -> {
            evidence.currentRevision(practice, record, false);
            if (purpose != null && !PURPOSES.contains(purpose)) throw new InvalidParameterException("Invalid purpose");
            ScopedPage page = ScopedPage.parse(receipts, limit, cursor, "brief-versions:" + practice + ":" + actor
                    + ":" + record + ":" + purpose);
            Row after = page.after() == null ? null : find(practice, page.after());
            if (after != null && (!record.equals(after.record()) || purpose != null && !purpose.equals(after.purpose()))) {
                throw new InvalidParameterException("cursor does not belong to this view");
            }
            List<Row> rows = jdbc.query(VERSIONS + """
                    WHERE v.practice_id = ? AND v.record_id = ?
                        AND (CAST(? AS text) IS NULL OR d.purpose = ?)
                        AND (CAST(? AS uuid) IS NULL OR (v.created_at, v.id) < (?, ?))
                    ORDER BY v.created_at DESC, v.id DESC LIMIT ?
                    """, BriefDocumentService::map, practice, record, purpose, purpose, page.after(),
                    after == null ? null : utc(after.createdAt()), page.after(), page.size() + 1);
            boolean canWrite = clinical.holdsGrant(actor, ClinicalScope.WRITE);
            return new Page(page.items(rows).stream().map(row -> response(practice, actor, row, canWrite)).toList(),
                    page.next(rows.stream().map(Row::id).toList()), canWrite);
        });
    }

    public Version read(UUID practice, UUID actor, UUID id) {
        return clinical.execute(practice, actor, ClinicalScope.READ,
                () -> response(practice, actor, find(practice, id), clinical.holdsGrant(actor, ClinicalScope.WRITE)));
    }

    public Version acknowledge(UUID practice, AccountProfile actor, UUID id, long expected, String key,
                               String correlation) {
        return clinical.execute(practice, actor.id(), ClinicalScope.WRITE, () -> {
            Row row = find(practice, id);
            if (!BRIEF.equals(row.purpose())) throw new BriefRefusalException(NOT_A_BRIEF);
            if (row.number() != expected) throw new StaleVersionException("The brief version is no longer current");
            var receipt = ScopedReceipt.lock(receipts, practice, actor.id(), "acknowledgeBrief", key,
                    Map.of("versionId", id, "version", expected), DOCUMENT_VERSION);
            var prior = receipt.previous();
            int current = evidence.currentRevision(practice, row.record(), true);
            if (prior.isEmpty()) {
                int inserted = jdbc.update("""
                        INSERT INTO brief_acknowledgement (practice_id, record_id, document_version_id,
                            actor_id, actor_label, record_revision, freshness)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        ON CONFLICT (practice_id, record_id, document_version_id, actor_id) DO NOTHING
                        """, practice, row.record(), id, actor.id(), actor.displayName(), current,
                        Freshness.at(row.snapshotRevision(), current).name());
                if (inserted > 0) {
                    audit.recordEvent(practice, actor.id(), "BRIEF_ACKNOWLEDGED", "DOCUMENT_VERSION", id,
                            row.number(), "SUCCESS", correlation, "{}");
                }
                receipt.save(id, expected);
            } else if (!id.equals(prior.get().targetId())) {
                throw hidden();
            }
            return response(practice, actor.id(), find(practice, id), true);
        });
    }

    public void refuseReview(UUID practice, UUID actor, UUID id, String capability) {
        clinical.execute(practice, actor, capability, () -> {
            Row row = find(practice, id);
            throw new BriefRefusalException(BRIEF.equals(row.purpose()) ? BRIEF_NOT_REVIEWABLE
                    : DOCUMENT_PURPOSE_UNAVAILABLE);
        });
    }

    public void refuseManualDraft(UUID practice, UUID actor, UUID record, String purpose) {
        clinical.execute(practice, actor, ClinicalScope.WRITE, () -> {
            evidence.currentRevision(practice, record, false);
            throw new BriefRefusalException(BRIEF.equals(purpose) ? BRIEF_GENERATION_REQUIRED
                    : DOCUMENT_PURPOSE_UNAVAILABLE);
        });
    }

    private Row find(UUID practice, UUID id) {
        return jdbc.query(VERSIONS + "WHERE v.practice_id = ? AND v.id = ?", BriefDocumentService::map, practice, id)
                .stream().findFirst().orElseThrow(BriefDocumentService::hidden);
    }

    private Version response(UUID practice, UUID actor, Row row, boolean canWrite) {
        var marks = jdbc.query("""
                SELECT actor_id, actor_label, acknowledged_at, record_revision, freshness FROM brief_acknowledgement
                WHERE practice_id = ? AND record_id = ? AND document_version_id = ? ORDER BY acknowledged_at, id
                """, (rs, number) -> new Acknowledgement(rs.getObject("actor_id", UUID.class),
                rs.getString("actor_label"), instant(rs, "acknowledged_at"), row.number(), rs.getLong("record_revision"),
                Freshness.valueOf(rs.getString("freshness"))), practice, row.record(), row.id());
        Acknowledgement last = marks.isEmpty() ? null : marks.getLast();
        // The watermark only grows. Reading it after the marks guarantees that a mark recorded as STALE is never shown
        // beside a version reported as current, even when another request commits between the statements.
        int current = Math.max(row.currentRevision(), evidence.currentRevision(practice, row.record(), false));
        return new Version(row.id(), row.number(), row.createdAt(), row.createdAt(), practice, row.record(),
                row.document(), row.number(), row.purpose(), "DRAFT",
                Freshness.at(row.snapshotRevision(), current), row.text(), row.text(),
                json.readValue(row.citations(), CITATIONS), row.hash(), last == null ? null : last.actorId(),
                last == null ? null : last.acknowledgedAt(), json.readValue(row.statements(), STATEMENTS),
                marks, row.snapshotRevision(), row.previousVisit(),
                canWrite && BRIEF.equals(row.purpose()) && marks.stream().noneMatch(mark -> actor.equals(mark.actorId())));
    }

    private static Row map(ResultSet rs, int number) throws SQLException {
        return new Row(rs.getObject("id", UUID.class), rs.getObject("record_id", UUID.class),
                rs.getObject("document_id", UUID.class), rs.getLong("version_number"), instant(rs, "created_at"),
                rs.getString("purpose"), rs.getInt("record_revision"), rs.getInt("current_revision"),
                rs.getString("hash"), instant(rs, "previous_visit_at"), rs.getString("human_content"),
                rs.getString("statements"), rs.getString("citations"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant == null ? null : OffsetDateTime.ofInstant(instant, ZoneOffset.UTC);
    }

    private void requireScope(UUID practice) {
        if (!practice.equals(transactions.getActivePracticeId())) {
            throw new IllegalStateException("Brief persistence requires the matching practice transaction");
        }
    }

    private static ResourceNotFoundException hidden() {
        return new ResourceNotFoundException("Resource not found");
    }
}
