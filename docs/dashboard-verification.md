# Dashboard verification

Use the production bundle for release checks and Vite development for iteration. The dashboard speaks the management API through a same-origin `/api` proxy; the default gateway management listener is `127.0.0.1:8082`. If that listener differs, set `KYUREM_API_ORIGIN` before starting Vite. Never put bearer tokens in build-time variables.

## Build and test

From the repository root:

```sh
make dashboard-install dashboard-check dashboard-build
```

`dashboard-check` regenerates the OpenAPI types, typechecks, lints, and runs Vitest. Do not edit the generated schema by hand. The [dashboard workflow](../.github/workflows/dashboard.yml) also checks generated-file parity and runs Chromium against the production build.

## Browser checks with fixture data

In `dashboard/`, run `npx playwright install chromium` once. Build with `npm run build`, then start `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort`. In another Bash shell from `dashboard/`:

```sh
export VERIFY_DASH_ORIGIN=http://127.0.0.1:4173
node scripts/verify-dashboard.mjs fixtures
node scripts/verify-dashboard.mjs clicks
node scripts/verify-dashboard.mjs diagnosis
node scripts/verify-dashboard.mjs integrations
node scripts/verify-dashboard.mjs a11y
node scripts/verify-performance.mjs
```

- `fixtures` and `clicks` cover navigation, time range, pagination, local table scrolling, graph failures and recovery, and common controls. `VERIFY_THEME=light` runs the fixture check in light mode.
- `diagnosis` follows Overview → failed task → failing span with keyboard focus and reduced motion at 320, 390 and 1440 px in both themes. `integrations` checks search, copying a token-free example command, narrow layouts, and a 401 recovery entry point.
- `a11y` fails on serious or critical axe findings across five key routes at 390 px in both themes. It is not a manual accessibility audit or a physical-phone test.
- `verify-performance.mjs` starts its own loopback preview for five cold Overview loads with CPU throttling and controlled API delay. It checks compressed JavaScript, graph chunk isolation, LCP, click timing, and layout shift. It does not measure a deployed network or service.

## Browser checks with a real gateway

For the failover walkthrough from the repository root:

```sh
make python-install dashboard-install
KYUREM_DEMO_VERIFY_BROWSER=1 make demo-m6-check
```

This creates a task, checks its successful fallback in the management API, and verifies retry and failover events in Chromium. If port 5173 is occupied, set `KYUREM_DEMO_DASH_PORT` to an unused port. The [Docker smoke workflow](../.github/workflows/deployment-smoke.yml) separately verifies authenticated Nginx proxying and ClickHouse trace readback after restart. Neither check validates an operator's production TLS or backup configuration.

For a gateway and Vite already running, `live` exercises the real read paths; `down` expects the gateway to be stopped; `auth` expects authentication enabled. For the optional credential entry assertion in `auth`, set `VERIFY_API_TOKEN` to a synthetic development credential in the test environment. `VERIFY_DASH_ORIGIN` defaults to `http://127.0.0.1:5173` if not set. Do not use fixture mode as evidence that Docker, auth, or a vendor connector was exercised.
