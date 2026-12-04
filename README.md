# Kyurem

Kyurem is a self-hosted gateway for [A2A 1.0](https://a2a-protocol.org). It routes calls between agents, traces each handoff, enforces caller policy, and retries eligible failures. Its dashboard shows where a task failed and what the gateway did next.

[Download Kyurem](https://github.com/mevarx/Kyurem/releases/latest) · [Configuration](docs/configuration.md) · [Deployment](docs/deployment.md) · [Release notes](docs/releases/v0.3.1.md)

![Kyurem dashboard with the agent route map, traffic chart and request log](docs/images/dashboard.png)

## Run the demo

From a source checkout, install Go 1.26.11+, Node.js 22+, Python 3.11+, [`uv`](https://docs.astral.sh/uv/), Bash, curl, and Make. The failover demo doesn't require Docker.

```sh
make python-install dashboard-install
make demo-m6
```

Open the task URL printed by the script. One upstream fails, the fallback completes the task, and **Span events** shows `kyurem.retry` and `kyurem.failover` on the same trace. Press Ctrl+C to stop the stack, or use `make demo-m6-check` for automatic cleanup. For a tracing demo backed by the OpenTelemetry Collector and ClickHouse, run `make demo-m2` on a Docker Compose host. The Compose dashboard listens at <http://127.0.0.1:3001> and uses the demo bearer `kyurem-demo`. Do not expose this stack publicly.

## Run the gateway

Download the archive for your OS from [GitHub Releases](https://github.com/mevarx/Kyurem/releases/latest) and verify it against `SHA256SUMS`. The archives contain the gateway binary, not the dashboard. Rename the extracted binary to `kyurem` (Windows: `kyurem.exe`), put it on `PATH`, and copy [`kyurem.example.yaml`](config/kyurem.example.yaml) to `kyurem.yaml`. Set the upstream URLs to agents you control.

```sh
kyurem version
kyurem validate --config kyurem.yaml
kyurem serve --config kyurem.yaml
```

The default loopback ports are `8080` for A2A, `8081` for operations, and `8082` for management. The local example allows unauthenticated loopback management; use the [authenticated single-host example](config/kyurem.production.example.yaml) and [deployment guide](docs/deployment.md) for anything beyond a local demo. When management auth is enabled, enter the bearer in dashboard **Settings**. The dashboard holds it until the page reloads or closes.

## What it does

| Area | Behavior |
| --- | --- |
| Routing | JSON-RPC and HTTP+JSON bindings, SSE streaming, lookup by registered name or alias, and agent card rewrite/cache. |
| Diagnosis | Overview links to the latest failed task. Jump to its failing span, inspect trace events, and see costs only when upstream telemetry supplies the model and usage needed for pricing. |
| Resilience | Bounded retries for eligible requests, same-binding failover, per-upstream circuit breakers, and graceful drain. |
| Trust and access | Bearer or mTLS caller identity, configured card-signing keys, and deny-overrides policy. Review rules and decisions in the dashboard; edit policy in YAML. |
| Storage | Bounded in-process trace storage by default, or an OpenTelemetry Collector writing to ClickHouse. The [v0.3.1 notes](docs/releases/v0.3.1.md) cover the ClickHouse 26.3 query fix. |
| Agent activity | Ten opt-in presets for reporting the last `ok` or `error`; they don't read prompts or transcripts. [Claude Code hooks](docs/integrations/claude-code.md) can send reports automatically. Other presets use the [manual sender](docs/integrations.md). |

The gateway keeps A2A, operations, and management on separate listeners. Trace export is asynchronous and bounded; under backpressure it drops spans rather than blocking agent calls. Traces in the memory store and the latest connector activity reset when the process restarts. Connector activity is not an audit log or proof of task correctness.

## Documentation and checks

- [Configuration reference](docs/configuration.md), [OpenAPI](api/openapi.yaml), [telemetry conventions](docs/telemetry-conventions.md), and [security boundaries](docs/security.md)
- [Deployment and rollback](docs/deployment.md), [integration setup and support matrix](docs/integrations.md)
- [Dashboard verification](docs/dashboard-verification.md), [benchmark conditions](docs/benchmarks.md), and the [scoped A2A conformance workflow](.github/workflows/a2a-conformance.yml)

Contributors: see [AGENTS.md](AGENTS.md) for the repository map and checks. Start with `make test test-demo vet validate sync-check` for gateway changes and `make dashboard-check dashboard-build` for the UI. The conformance workflow tests the pinned JSON-RPC MUST profile and four selected ACTS cases; it does not claim full A2A conformance.

GitHub Releases provides gateway binaries for Linux and macOS (amd64/arm64) and Windows (amd64). Versioned Linux images for the gateway, dashboard, and demos are published to GHCR for amd64 and arm64. See [v0.3.1 release notes](docs/releases/v0.3.1.md) for the current scope.

[Apache License 2.0](LICENSE)
