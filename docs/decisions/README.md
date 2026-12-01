# Architecture decision records

Date: 2026-11-02. Status: Draft / internally reviewed when recorded in the review report. **ADR-001 to ADR-007 are not approved by Aymen; ADR-008 and ADR-009 were accepted by him on 2026-11-17 (UD-29) and ADR-010 on 2026-11-19 (UD-38, UD-39); ADR-011 on the same day (UD-40), ADR-012 on 2026-11-20 (UD-42) and ADR-013 and ADR-014 on 2026-11-20 (UD-43).** The user selected the product boundaries and three core technologies; the concrete choices here are proposals for design continuity.

| ADR | Decision |
|---|---|
| [001](ADR-001-modular-monolith.md) | Domain ownership and asynchronous work |
| [002](ADR-002-stack-and-tooling.md) | Supported stack and tooling |
| [003](ADR-003-practice-isolation.md) | Shared schema with server authorization and RLS |
| [004](ADR-004-authentication-sessions.md) | Opaque browser sessions and CSRF |
| [005](ADR-005-document-lineage-publication.md) | Immutable versions, evidence and explicit publication |
| [006](ADR-006-files-pdf-storage.md) | Guarded files and reproducible PDF export |
| [007](ADR-007-delivery-and-hosting.md) | Immutable delivery with a benchmarked hosting choice (environment model: [ADR-016](ADR-016-environments-and-continuous-delivery.md)) |
| [008](ADR-008-multi-client-access.md) | Multi-client access: web, installed web app and native client (amended by ADR-010) |
| [009](ADR-009-api-compatibility.md) | API compatibility and client versioning |
| [010](ADR-010-native-client-react-native-expo.md) | Native client: React Native with Expo, distributed as a demo |
| [011](ADR-011-delivery-order-and-milestones.md) | Delivery order and increment 1 milestones, without calendar dates |
| [012](ADR-012-functional-motion.md) | Functional motion for state feedback |
| [013](ADR-013-web-component-behaviour-layer.md) | Web component behaviour layer: React Aria Components |
| [014](ADR-014-design-system-closure.md) | Design-system closure: type roles, web theme, tokens and CSS corrections |
| [015](ADR-015-idempotency-receipt-lifecycle.md) | Idempotency receipt lifecycle: expiry, replay and purge |
| [016](ADR-016-environments-and-continuous-delivery.md) | Environments and continuous delivery: dev, staging and a prod skeleton |
| [017](ADR-017-secrets-identities-and-migrations.md) | Secrets, identities and migration execution for staging |
| [018](ADR-018-access-and-domain.md) | Access and domain for staging and the prod skeleton |

The [architecture spine](../planning-artifacts/architecture/ARCHITECTURE-SPINE.md) owns cross-domain constraints; ADRs explain the tradeoffs. Update both when an invariant changes, preserving IDs and supersession history.
