# AGENTS.md

These instructions apply throughout the Kyurem repository. Start with [README.md](README.md) for the product overview and [docs/configuration.md](docs/configuration.md) for runtime configuration.

## Repository map

| Path | Responsibility |
| --- | --- |
| `gateway/cmd/kyurem/` | CLI entrypoints (`serve`, `validate`, `sync`, `version`) and process-level sync smoke test. |
| `gateway/internal/server/`, `gateway/internal/proxy/` | Listener lifecycle, A2A routing, trust/policy enforcement, retry, failover, and streaming. |
| `gateway/internal/mgmtapi/`, `gateway/internal/storage/` | Management HTTP endpoints, read-model queries, memory ring, and ClickHouse adapter. |
| `gateway/internal/integrations/` | Built-in source catalog and bounded latest-activity state. |
| `api/openapi.yaml`, `dashboard/` | Management API contract and React dashboard. Generate `dashboard/src/api/schema.d.ts`; never hand-edit it. |
| `demo/`, `config/`, `deploy/` | Go/Python demo agents, runnable configurations, Dockerfiles, and deployment smoke tests. |

## Development checks

Use Go 1.26.11+, Node.js 22+, and Python 3.11+ with `uv` where needed. Run Make targets from the repository root. Keep changes narrow; write a test with a reproducible failure before fixing behavior, and run the affected suite before committing.

```sh
make test test-demo vet validate sync-check
make python-install test-python
make dashboard-install dashboard-check dashboard-build
```

- Format changed Go files with `gofmt`. Check formatting and generated schemas without committing unrelated churn. If Vitest workers contend on a local machine, rerun with `npm --prefix dashboard test -- --maxWorkers=2` and report the actual invocation.
- For dashboard UX or API changes, exercise the relevant Playwright modes in [docs/dashboard-verification.md](docs/dashboard-verification.md). Fixture responses are not live backend evidence. For collector, ClickHouse, or proxy changes, run the [Docker smoke workflow](.github/workflows/deployment-smoke.yml); a fake HTTP response cannot establish database parser compatibility or persistence.
- The [A2A conformance workflow](.github/workflows/a2a-conformance.yml) pins upstream suites. Run it on Linux when changing protocol behavior; report its scoped coverage, not a full conformance claim.

## Invariants

- Keep the A2A, management, and operations listeners separate. Keep management and producer credentials distinct; do not add credentials to source, public build variables, fixture artifacts, or logs. Use synthetic values in tests.
- Preserve streaming, graceful drain, bounded queues and retry eligibility. Do not replay a non-replayable response or treat unknown token usage as zero.
- Preserve UTC precision and half-open time bounds in storage. Keep trace, connector activity, and policy/audit records separate. Connector events must not contain prompts, transcripts, or arbitrary metadata.
- Treat demo Compose credentials, volumes and listener exposure as local-only. Never point cleanup or backup tests at shared or production state.
- Document manual versus automated integrations and exactly what was tested. Update the config reference and API schema alongside changes to those contracts. Historical reports stay dated rather than being rewritten as current evidence.

## Releases

Only push, tag, or publish when requested. Bump the gateway build default and dashboard package/lock versions together, add `docs/releases/vX.Y.Z.md`, and wait for successful checks on the exact commit. The [release workflow](.github/workflows/release.yml) publishes binaries, checksums, and versioned images when an annotated tag is pushed. Do not move a published tag. Verify the live release, its notes and its assets before reporting publication.
