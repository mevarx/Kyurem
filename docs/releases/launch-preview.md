# Launch preview verification

**Historical record: local preview, before v0.3.0 was published.** For current behavior and Docker smoke coverage, see the [v0.3.1 release notes](v0.3.1.md). The Windows gateway archive was built from `3745b0c`. The dashboard and application changes below are included there. The Nginx headers were tested separately at `2e2b6ab64876c6810854309654378732226f189f`. Checks ran on Windows amd64 on 2026-11-30 with Go `1.26.11`; the browser checks use the locked Playwright Chromium.

## What passed

| Check | Evidence / reproduction |
| --- | --- |
| Go gateway and demo | `go vet ./gateway/... ./demo/...` and `go test -race ./gateway/... ./demo/...`. Includes the gateway load smoke and listener drain regressions. |
| Config validation | `make validate`. The extracted preview binary accepted the production example with both fixture token variables and failed separately when either was missing. |
| Python demo | `make test-python` passed all four tests after the dependency refresh. |
| Manual agent activity | `make sync-check` exercised all ten sources through a built CLI and real local gateway, verified readback and per-source credentials, and checked reset on restart. A separate real-browser run showed one CLI report in the authenticated dashboard and nine unconfigured presets. None of this establishes native vendor automation. |
| Dashboard | `npm --prefix dashboard test -- --maxWorkers=2` passed 98 tests. The production build passed `diagnosis`, `integrations`, `a11y`, and `clicks` modes in [the browser harness](../../dashboard/scripts/verify-dashboard.mjs). Keyboard navigation and overflow checks passed from 320 to 1440 px; axe found no serious or critical violations in five fixture-backed routes at 390 px in both themes. This is automated coverage, not a full accessibility audit. |
| Browser performance | From `dashboard`, `npm run build && node scripts/verify-performance.mjs` ran five cold Overview loads with 4× Chromium CPU throttling and a controlled 150 ms API fixture delay. Initial JS fell from 425,627 to 241,340 gzip bytes (43.3%); graph code was not requested. Candidate median LCP: 1,272 ms; p75 first click latency: 56 ms; worst CLS: 0.002. These are local browser measurements, not an SLA. |
| Real failover demo | `KYUREM_DEMO_VERIFY_BROWSER=1 make demo-m6-check` passed: a real failed upstream, a healthy fallback, and `kyurem.retry` plus `kyurem.failover` visible on the same task in Chromium. A non-default `KYUREM_DEMO_DASH_PORT` avoids conflicting with a running dashboard. |
| Scoped A2A conformance | The [pinned TCK](../../.github/workflows/a2a-conformance.yml) ran against the loopback gateway using the same JSON-RPC MUST profile as the workflow: 59 MUST pass, 0 fail, 33 skipped, 22 not tested. The upstream runner reported 72.8% MUST compatibility. This is **not** full A2A conformance. |
| Dependency advisories | `govulncheck ./...` in both Go modules, `npm audit` after the TypeScript ESLint update, and `pip-audit --no-deps --disable-pip` against the frozen Python export reported no findings. Container advisories were not checked. |
| Proxy response headers | Native Nginx 1.27.5 served the production dashboard files and a local 401 upstream fixture. HTML, the proxied 401 and the text health endpoint all had `nosniff`, `DENY` and `no-referrer`. This does not cover the container image or an operator's ingress. |

## Before publishing

- Run pinned ACTS on Linux. The Windows runner failed during import because the upstream ITK uses `fcntl`. Run remote CI on the actual release SHA; the workflow edits were linted and their local browser commands ran, but no remote CI or publication was triggered.
- Build and exercise the container deployment on a Docker-capable host. Scan the actual image digests. Verify restricted ingress/TLS, telemetry persistence, backup restore, and upgrade/rollback; do not substitute the Compose configuration check for those runtime checks.
- Verify package generation and native runtime on non-Windows platforms before claiming support for them. The local ZIP is a Windows gateway-only preview, not a dashboard bundle or the official release package.
- For each desired automatic integration, verify a real vendor action that sends the expected activity, then update the [support matrix](../integrations.md). Keep manual and native labels separate.
- Confirm a private security-reporting destination. GitHub private vulnerability reporting was disabled when checked; no unverified contact is published. Confirm any active sponsor destination, review the [Product Hunt draft](../launch.md), and approve publication separately.
