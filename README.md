# Étaye

[![Documentation](https://github.com/Aymenchaghoub/etaye/actions/workflows/documentation.yml/badge.svg)](https://github.com/Aymenchaghoub/etaye/actions/workflows/documentation.yml)
[![CodeQL](https://github.com/Aymenchaghoub/etaye/actions/workflows/codeql.yml/badge.svg)](https://github.com/Aymenchaghoub/etaye/actions/workflows/codeql.yml)
[![API](https://github.com/Aymenchaghoub/etaye/actions/workflows/api.yml/badge.svg)](https://github.com/Aymenchaghoub/etaye/actions/workflows/api.yml)
[![Web](https://github.com/Aymenchaghoub/etaye/actions/workflows/web.yml/badge.svg)](https://github.com/Aymenchaghoub/etaye/actions/workflows/web.yml)

Étaye is a portfolio project for evidence-supported consultation preparation in multi-practitioner general practices. The product design lets clinicians inspect dated sources, correct AI drafts, approve an exact version and explicitly publish selected information to a patient. All examples and test data are synthetic.

## Current scope

**24 of 54 stories are merged.** The web application serves the workflows below with synthetic accounts and records.

- **Access and isolation.** Sign-in, recovery, invitation activation, and practice selection. Current capability and record ownership govern each request, with PostgreSQL row-level security reinforcing practice isolation. [API guide](docs/contracts/README.md#runtime-coverage) · [Isolation evidence](docs/operations/cicd-deployment-strategy.md#coverage-and-dependency-checks)
- **Patient records.** Practitioners can search and register patients, correct identity details, and inspect dated sources, assertions, measurements and laboratory results. [Record evidence](docs/contracts/README.md#record-evidence-reads-story-32-ud-67)
- **Scheduling.** Staff and linked patients can book and cancel appointments. Staff can record arrival and completion. Receipt-backed writes can replay within 24 hours under current access. [Scheduling contract](docs/contracts/README.md#fixed-grid-appointment-booking-story-42) · [D-34 delivery](docs/implementation-artifacts/d34-phase0-packet.md#11-live-delivery-and-closure--2026-12-05)
- **Visit preparation.** A linked patient can save a private draft and explicitly share a version for the exact appointment. An authorized practitioner can record a reading of that version. [Story 4.5 implementation](docs/implementation-artifacts/story-4-5-implementation-record.md)
- **Staging.** GitHub Actions verifies and signs OCI digests, runs additive Flyway migrations against Neon PostgreSQL, and promotes an Azure Container Apps revision after candidate smoke passes. The smoke account enables authenticated and cross-practice isolation checks, both of which passed for D-34. [Restricted staging](https://staging.etaye.app) · [CD milestone and open reserves](docs/implementation-artifacts/milestone-cd-report.md)

`python3 tools/project_state.py` prints the delivered stories, the next one and what blocks it, from the [story registry](docs/planning-artifacts/development-gate.toml). [Delivery order](docs/planning-artifacts/story-delivery-order.md)

## Run the local demonstration

Start the Compose package with `./infra/demo/start.sh` and open `http://localhost:4179`. Follow the guided routes for account activation and recovery, two isolated practices, patient registration and identity correction, dated record evidence, and the platform checks. The record route includes measurements and laboratory results. **Prouvez l’isolation** replays the existing access checks against the running API. All people and records are fictional. [Local demonstration guide](infra/demo/README.md) · [Baseline coverage audit](docs/implementation-artifacts/local-demo-coverage.md)

## Develop locally

Use Java 25, Node 26, Corepack, Python 3 and Docker. The repository pins pnpm 12.21.0 and includes a Maven wrapper. For the full stack and its generated local database credentials, follow [Running it locally](docs/implementation-artifacts/story-10-1-implementation-record.md#9-running-it-locally). The web server at `http://localhost:5173` proxies API calls to `http://127.0.0.1:8080`.

Open `/connexion` for professional access, `/connexion/patient` for patient sign-in, or `/recuperation` to request a reset link with a synthetic account. [Try local recovery](docs/implementation-artifacts/story-1-2-implementation-record.md#try-local-recovery)

Run these from the repository root to verify the current checkout:

```sh
(cd apps/api && ./mvnw -B -ntp verify)
bash tools/install_corepack.sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter etaye-web verify
corepack pnpm --filter etaye-web build
(cd apps/web && corepack pnpm exec playwright install chromium && corepack pnpm test:smoke)
python3 tools/validate_docs.py
```

The API suite uses PostgreSQL through Testcontainers. Browser smoke tests exercise readiness and authentication against controlled responses. The separate real-stack tests exercise recovery with a disposable synthetic account and stop and pause an isolated database container. The Python validator checks the documentation package. [Test strategy](docs/test-artifacts/test-strategy.md) · [GitHub controls](docs/operations/github-security.md)

## Project references

- [Documentation index](docs/README.md) and [session handoff](docs/continuation.md)
- [Product requirements](docs/planning-artifacts/prd/prd.md), [business rules](docs/planning-artifacts/business-rules.md) and [API contract](docs/contracts/README.md)
- [Figma identity](https://www.figma.com/design/vfh4BSnbRAbaDE1q0CyssL/Etaye?node-id=0-1) and [offline design reference](design/offline-reference/README.md)
- [Agent policy](AGENTS.md), [verified tooling](docs/agent-setup.md) and [third-party notices](THIRD_PARTY_NOTICES.md)

## Architecture

The five views cover the system, module ownership, evidence and publication, access and isolation, and deployment. **Built** and **Partly** identify capabilities with code on the reviewed main revision.

[![Étaye system architecture, built and planned](docs/architecture-views/overview.svg)](https://aymenchaghoub.github.io/etaye/)

[Explore the five interactive views](https://aymenchaghoub.github.io/etaye/) · [Diagram sources and local viewing](docs/architecture-views/README.md)
