// Run against a running Vite dev or preview server. Fixtures cover the UI,
// while live modes exercise the actual management gateway.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const mode = process.argv[2] ?? 'fixtures';
const fixtureModes = ['fixtures', 'clicks', 'diagnosis', 'integrations', 'a11y'];
const liveModes = ['live', 'live-failover', 'down', 'auth'];
assert([...fixtureModes, ...liveModes].includes(mode), `Unknown verification mode: ${mode}`);

const origin = process.env.VERIFY_DASH_ORIGIN ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({
  executablePath: process.env.VERIFY_CHROMIUM_EXECUTABLE,
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  reducedMotion: 'reduce',
});
if (process.env.VERIFY_THEME) {
  await context.addInitScript(theme => {
    if (!localStorage.getItem('kyurem.theme')) localStorage.setItem('kyurem.theme', theme);
  }, process.env.VERIFY_THEME);
}
const page = await context.newPage();
const runtimeErrors = [];
page.on('pageerror', error => runtimeErrors.push(error.message));

const now = new Date().toISOString();
const agents = ['echo', 'upper', 'worker-with-a-long-route-name'].map((name, i) => ({
  name, path: `/a2a/${name}`, aliases: [], upstreams: ['http://127.0.0.1:9010'],
  card_status: 'ok', card_version: '1', skills: [], verification: 'unsigned',
  verification_mode: 'off', breaker_state: 'closed', spans: i === 2 ? 0 : 12, errors: i ? 0 : 1,
  error_rate: i ? 0 : 1 / 12, p95_ms: 22, cost_usd: null, last_seen: now,
}));
const tasks = Array.from({ length: 30 }, (_, i) => ({
  task_id: `task-${i}`, trace_id: `trace-${i}`, status: i % 2 ? 'succeeded' : 'failed',
  started_at: now, duration_ms: 620, agents: [i % 3 === 0 ? 'echo' : 'upper'],
  cost_usd: null, tokens_known: false, span_count: 1,
}));
const fixtureToken = 'fixture-management-token';
let requireToken = false;

if (fixtureModes.includes(mode)) {
  await page.route('**/api/v1/**', route => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.slice('/api/v1/'.length);
    const json = value => route.fulfill({ json: value });
    if (requireToken && route.request().headers().authorization !== `Bearer ${fixtureToken}`) {
      return route.fulfill({ status: 401, json: { error: { code: 'unauthorized', message: 'A token is required' } } });
    }
    if (endpoint === 'settings') return json({ version: 'fixture', spec_version: '1.0', service_name: 'fixture-gateway', agents: 3,
      storage: { driver: 'memory' }, telemetry: { exporting: false, spans_ended: 24, spans_exported: 0, spans_dropped: {}, sample_ratio: 1 } });
    if (endpoint === 'agents') return json({ items: agents });
    if (endpoint === 'graph') return json({ nodes: [], edges: [{ from: 'echo', to: 'upper', calls: 12, errors: 1, error_rate: .08, p95_ms: 22 }] });
    if (endpoint === 'overview') return json({
      from: new Date(Date.now() - 86_400_000).toISOString(), to: now,
      tasks_total: 30, tasks_succeeded: 15, tasks_failed: 15, p95_task_duration_ms: 620, spans_total: 30,
      tasks_over_time: Array.from({ length: 8 }, (_, i) => ({
        bucket: new Date(Date.now() - (7 - i) * 3600_000).toISOString(),
        succeeded: i + 1, failed: i % 2, unknown: 0,
      })),
    });
    if (endpoint === 'tasks') {
      const status = url.searchParams.get('status');
      const agent = url.searchParams.get('agent');
      const id = url.searchParams.get('task_id');
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 25);
      const selected = tasks.filter(task => (!status || task.status === status) &&
        (!agent || task.agents.includes(agent)) && (!id || task.task_id.startsWith(id)));
      return json({ items: selected.slice(offset, offset + limit), total: selected.length, limit, offset });
    }
    if (endpoint.startsWith('tasks/')) {
      const id = decodeURIComponent(endpoint.slice('tasks/'.length));
      const task = tasks.find(item => item.task_id === id);
      if (!task) return route.fulfill({ status: 404, json: { error: { message: 'Unknown task' } } });
      return json({
        task,
        spans: [{ trace_id: task.trace_id, span_id: 'span-0', name: 'echo.call', kind: 'agent', started_at: now,
          duration_ms: 620, caller: 'root', agent: 'echo', status_code: 'Error', error_type: 'fixture_failure', attributes: { 'span.key': 'value' } }],
        root_cause: { span_id: 'span-0', span_name: 'echo.call', agent: 'echo',
          message: 'The fixture agent returned a controlled error.', affected_span_ids: ['span-0'], confidence: 'heuristic' },
        cost: { group_by: 'agent', total_usd: null, spans: 1, unknown_spans: 1, buckets: [] },
        events: [{ span_id: 'span-0', time: now, name: 'kyurem.failover', attributes: {} }],
      });
    }
    if (endpoint === 'integrations') return json({ items: [
      { id: 'hermes', label: 'Hermes', configured: false, last_seen_at: null, last_outcome: null },
      { id: 'codex', label: 'Codex', configured: true, last_seen_at: now, last_outcome: 'ok' },
      { id: 'antigravity', label: 'Antigravity', configured: true, last_seen_at: null, last_outcome: null },
    ] });
    if (endpoint === 'costs') return json({ group_by: 'agent', total_usd: null, spans: 24, unknown_spans: 24,
      buckets: [{ key: 'echo', cost_usd: null, spans: 12, unknown_spans: 12 }] });
    if (endpoint === 'policy') return json({ mode: 'warn', default: 'allow', callers: ['root'], callees: ['echo'],
      rules: [], matrix: [{ caller: 'root', callee: 'echo', effect: 'allow', decision: 'allow', reason: 'default' }] });
    if (endpoint === 'decisions') return json({ items: [], total: 0 });
    return route.fulfill({ status: 404, json: { error: { message: 'Fixture endpoint unavailable' } } });
  });
}

async function goto(path) {
  await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
  await page.locator('h1').waitFor();
}

async function fits() {
  const { width, scroll } = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert.ok(scroll <= width + 1, `Page overflow: ${scroll}px in a ${width}px viewport`);
}

const requestFilter = () => page.getByRole('radiogroup', { name: 'Filter requests by outcome' });
const expectedPages = [
  ['/', 'Agent traffic'],
  ['/tasks', 'Task history'],
  ['/tasks/task-0', 'Handoff timeline'],
  ['/graph', 'Observed handoffs'],
  ['/costs', 'Usage breakdown'],
  ['/policy', 'Caller access'],
  ['/agents', 'Registered routes'],
  ['/integrations', 'Status reports'],
  ['/settings', 'Gateway runtime'],
];

try {
  if (mode === 'fixtures' || mode === 'clicks') {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [url, title] of expectedPages) {
        await goto(url);
        await page.getByRole('heading', { name: title, exact: true }).waitFor();
        await fits();
      }
    }
    await goto('/tasks');
    await page.getByRole('button', { name: 'Next page' }).click();
    await page.getByText('26–30 of 30', { exact: true }).waitFor();
    await page.getByLabel('Task ID or prefix').fill('task-29');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('link', { name: 'task-29', exact: true }).waitFor();
    assert.equal(await page.locator('tbody tr').count(), 1);
    await goto('/');
    await page.getByRole('radio', { name: 'Last hour' }).click();
    assert.equal(await page.getByRole('radio', { name: 'Last hour' }).getAttribute('aria-checked'), 'true');
    await page.getByRole('button', { name: 'Collapse sidebar' }).click();
    await page.getByRole('button', { name: 'Expand sidebar' }).click();
    const html = page.locator('html');
    const theme = await html.getAttribute('data-theme');
    const toggled = theme === 'dark' ? 'light' : 'dark';
    await page.getByRole('button', { name: `Switch to ${toggled} mode` }).click();
    await page.reload();
    await page.waitForFunction(value => document.documentElement.dataset.theme === value, toggled);
    console.log('PASS dashboard routes, time, pagination, search, appearance and responsive widths');
  }
  if (mode === 'diagnosis') {
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await goto('/');
      const route = page.getByRole('button', { name: /^echo\b/ });
      await route.click();
      await page.getByText('Filtered to').waitFor();
      assert.equal(await route.getAttribute('aria-pressed'), 'true');
      await requestFilter().getByRole('radio', { name: 'Failed' }).click();
      await page.getByRole('button', { name: 'task-0', exact: true }).click();
      await page.getByRole('heading', { name: 'Likely failure point' }).waitFor();
      await page.getByText('The fixture agent returned a controlled error.').waitFor();
      await fits();
      await page.getByRole('link', { name: 'Open full trace' }).click();
      assert.equal(new URL(page.url()).pathname, '/tasks/task-0');
      await page.getByRole('button', { name: 'Open span' }).click();
      assert.equal(await page.locator('details.span-details[open]').count(), 1);
      await page.getByText('kyurem.failover', { exact: true }).waitFor();
      await fits();
    }
    await goto('/tasks/unknown-task');
    await page.getByText('This task is no longer available in the gateway’s trace store.').waitFor();
    console.log('PASS route and outcome filters, inline diagnosis, direct trace, and missing task');
  }
  if (mode === 'integrations') {
    await goto('/integrations');
    await page.getByRole('row').filter({ hasText: 'Hermes' }).getByText('Setup required').waitFor();
    await page.getByRole('row').filter({ hasText: 'Codex' }).getByText('Reported OK').waitFor();
    await page.getByRole('row').filter({ hasText: 'Antigravity' }).getByText('Waiting for first report').waitFor();
    requireToken = true;
    await page.reload();
    await page.getByText('Enter a valid management token in Settings.').waitFor();
    await page.getByRole('alert').getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('Management token').fill(fixtureToken);
    await page.getByRole('button', { name: 'Apply token' }).click();
    await page.getByRole('heading', { name: 'Gateway runtime' }).waitFor();
    await page.reload();
    await page.getByText('Enter a valid management token in Settings.').waitFor();
    assert.ok(!(await page.evaluate(() => JSON.stringify(localStorage))).includes(fixtureToken));
    console.log('PASS integrations report state, authentication error recovery, page-local token');
  }
  if (mode === 'a11y') {
    const require = createRequire(import.meta.url);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ['light', 'dark']) {
        await goto('/');
        await page.evaluate(value => localStorage.setItem('kyurem.theme', value), theme);
        for (const [url, title] of expectedPages) {
          await goto(url);
          await page.getByRole('heading', { name: title, exact: true }).waitFor();
          await page.evaluate(() => document.fonts.ready);
          await page.addScriptTag({ path: require.resolve('axe-core') });
          const findings = await page.evaluate(async () => {
            const result = await window.axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
            return result.violations.filter(rule => ['serious', 'critical'].includes(rule.impact))
              .map(rule => ({ id: rule.id, nodes: rule.nodes.map(node => ({ target: node.target, detail: node.failureSummary })) }));
          });
          assert.deepEqual(findings, [], `${theme} ${url} at ${width}px: ${JSON.stringify(findings)}`);
          await fits();
        }
      }
    }
    console.log('PASS WCAG 2.1 AA axe checks across dashboard routes, themes, and widths');
  }
  if (mode === 'live-failover') {
    assert(process.env.VERIFY_TASK_ID, 'live-failover requires VERIFY_TASK_ID');
    await goto(`/tasks/${encodeURIComponent(process.env.VERIFY_TASK_ID)}`);
    const events = page.getByRole('region', { name: 'Trace events' });
    for (const name of ['kyurem.retry', 'kyurem.failover']) await events.getByText(name, { exact: true }).waitFor();
    await fits();
    if (process.env.VERIFY_SCREENSHOTS) {
      await mkdir(process.env.VERIFY_SCREENSHOTS, { recursive: true });
      await events.screenshot({ path: join(process.env.VERIFY_SCREENSHOTS, 'live-failover.png') });
    }
    console.log('PASS live failover: the gateway task shows recorded retry and failover events');
  }
  if (mode === 'live') {
    await goto('/');
    await page.getByRole('heading', { name: 'Traffic overview' }).waitFor();
    for (const [path, heading] of expectedPages.filter(([path]) => !path.startsWith('/tasks/'))) {
      await goto(path);
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
      await fits();
    }
    console.log('PASS live dashboard routes');
  }
  if (mode === 'auth') {
    await goto('/settings');
    await page.getByText('Enter a valid management token in Settings.').waitFor();
    if (process.env.VERIFY_API_TOKEN) {
      await page.getByLabel('Management token').fill(process.env.VERIFY_API_TOKEN);
      await page.getByRole('button', { name: 'Apply token' }).click();
      await page.getByRole('heading', { name: 'Gateway runtime' }).waitFor();
    }
    console.log('PASS live management authentication');
  }
  if (mode === 'down') {
    await goto('/');
    await page.getByRole('alert').getByRole('button', { name: 'Retry' }).first().waitFor();
    console.log('PASS management outage shows a retry action');
  }
  assert.deepEqual(runtimeErrors, [], 'Uncaught JavaScript errors');
} finally {
  await browser.close();
}
