# Dashboard verification

Vite serves the dashboard and proxies `/api` to the management listener at `127.0.0.1:8082` by default. Set `KYUREM_API_ORIGIN` before starting Vite to use a different listener. Enter a management bearer token in dashboard Settings when required. The credential stays in memory for the open page.

From the repository root, install dependencies, check the generated API types, and build.

```sh
make dashboard-install dashboard-check dashboard-build
```

The [dashboard workflow](../.github/workflows/dashboard.yml) checks generated-file parity and runs Chromium against the production bundle.

## Browser checks

In `dashboard/`, install Chromium once with `npx playwright install chromium` and start the built dashboard.

```sh
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

In another shell from `dashboard/`, run the requested checks.

```sh
export VERIFY_DASH_ORIGIN=http://127.0.0.1:4173
node scripts/verify-dashboard.mjs fixtures
node scripts/verify-dashboard.mjs diagnosis
node scripts/verify-dashboard.mjs integrations
node scripts/verify-dashboard.mjs a11y
node scripts/verify-performance.mjs
```

- `fixtures` covers routes, the time window, task search and pagination, sidebar collapse, appearance, and responsive widths. `clicks` runs the same checks.
- `diagnosis` selects an agent and an outcome, inspects the inline failure, follows the full trace, and checks a missing task.
- `integrations` checks latest reporting status and verifies credential entry and clearing on reload.
- `a11y` runs axe with light and dark themes at 390px and 1440px.
- `verify-performance.mjs` uses controlled API responses and measures cold-load JavaScript, layout shift, and interaction latency. The desktop overview loads the route canvas. Mobile uses the route list without loading the canvas chunk.

Use `VERIFY_CHROMIUM_EXECUTABLE` to run these checks with an existing compatible Chromium binary.

## Gateway checks

From the repository root, use the failover demo to verify that the gateway records a retry and failover and the browser opens their task trace.

```sh
make python-install dashboard-install
KYUREM_DEMO_VERIFY_BROWSER=1 make demo-m6-check
```

With a gateway and Vite already running, `live` checks real read paths, `down` checks recovery with the gateway stopped, and `auth` checks an authenticated gateway. For an optional credential-entry check in `auth` mode, supply a synthetic development token as `VERIFY_API_TOKEN`. The browser scripts default to `http://127.0.0.1:5173`.

The [deployment smoke workflow](../.github/workflows/deployment-smoke.yml) separately covers the Nginx proxy, management authentication, and ClickHouse trace readback after restart. Browser fixtures exercise frontend behavior.
