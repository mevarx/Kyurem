// Run from dashboard/ after npm run build. Measures the first Overview load
// in the production bundle with controlled API fixtures, not a live backend.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
try {
  const address = server.httpServer.address();
  assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const browser = await chromium.launch({ executablePath: process.env.VERIFY_CHROMIUM_EXECUTABLE });
  try {
    const runs = [];
    for (const width of [390, 1366]) for (let i = 0; i < 3; i++) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      try {
        const page = await ctx.newPage();
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        const scripts = new Set();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
        page.on('request', request => {
          const url = new URL(request.url());
          if (url.origin === origin && url.pathname.endsWith('.js')) scripts.add(basename(url.pathname));
        });
        await page.addInitScript(() => {
          window.__perf = { lcp: 0, cls: 0, clickMs: null };
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) window.__perf.lcp = entry.startTime;
          }).observe({ type: 'largest-contentful-paint', buffered: true });
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__perf.cls += entry.value;
          }).observe({ type: 'layout-shift', buffered: true });
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) if (entry.name === 'click' && entry.interactionId) window.__perf.clickMs = entry.duration;
          }).observe({ type: 'event', durationThreshold: 16, buffered: true });
          window.addEventListener('click', () => {
            const start = performance.now();
            requestAnimationFrame(() => requestAnimationFrame(now => {
              if (window.__perf.clickMs === null) window.__perf.clickMs = Math.max(0, now - start);
            }));
          }, { once: true, capture: true });
        });
        await page.route('**/api/**', async route => {
          await new Promise(resolve => setTimeout(resolve, 150));
          const endpoint = new URL(route.request().url()).pathname.split('/').pop();
          const now = new Date().toISOString();
          const task = { task_id: 'perf-fixture', status: 'failed', started_at: now, duration_ms: 620, agents: ['echo'] };
          const overview = { tasks_total: 1, tasks_succeeded: 0, tasks_failed: 1, error_rate: 1, p50_task_duration_ms: 620,
            p95_task_duration_ms: 620, total_cost_usd: null, active_agents: 1, spans_total: 1,
            recent_failed_tasks: [task], tasks_over_time: [{ bucket: now, succeeded: 0, failed: 1, unknown: 0, spans: 1 }],
            cost_over_time: [], top_agents_by_cost: [], top_failing_agents: [] };
          if (endpoint === 'agents') return route.fulfill({ json: { items: [{ name: 'echo', spans: 1, errors: 1 }] } });
          if (endpoint === 'settings') return route.fulfill({ json: { storage: { driver: 'memory' }, telemetry: {}, agents: 1 } });
          if (endpoint === task.task_id) return route.fulfill({ json: { task, spans: [], events: [] } });
          await route.fulfill({ json: endpoint === 'overview' ? overview : endpoint === 'tasks' ? { items: [task], total: 1 } : { items: [] } });
        });
        await page.goto(origin, { waitUntil: 'networkidle' });
        await page.getByRole('button', { name: 'perf-fixture' }).waitFor({ timeout: 10_000 }).catch(async error => {
          console.error({ errors, page: (await page.locator('body').innerText()).slice(0, 800) });
          throw error;
        });
        const initialScripts = [...scripts];
        let gzipBytes = 0;
        let graphCode = false;
        for (const name of initialScripts) {
          const asset = join('dist', 'assets', name);
          gzipBytes += gzipSync(await readFile(asset)).length;
          const map = JSON.parse(await readFile(`${asset}.map`, 'utf8'));
          if (map.sources.some(source => /\/(?:@xyflow|dagre|graphlib)\//.test(source))) graphCode = true;
        }
        await page.getByRole('button', { name: 'perf-fixture' }).click();
        await page.waitForFunction(() => window.__perf.clickMs !== null);
        runs.push({ ...await page.evaluate(() => window.__perf), width, gzipBytes, graphCode });
      } finally { await ctx.close(); }
    }
    const percentile = (key, fraction) => runs.map(run => run[key]).sort((a, b) => a - b)[Math.ceil(runs.length * fraction) - 1];
    const summary = { medianLcpMs: Math.round(percentile('lcp', .5)), p75ClickMs: Math.round(percentile('clickMs', .75)),
      maxCLS: Math.round(percentile('cls', 1) * 1000) / 1000, maxGzipJSBytes: percentile('gzipBytes', 1),
      graphOnOverview: runs.some(run => run.graphCode) };
    console.log(JSON.stringify({ summary, runs }, null, 2));
    assert(runs.every(run => run.lcp > 0), 'browser did not measure LCP');
    assert(runs.filter(run => run.width === 390).every(run => !run.graphCode), 'desktop graph JS was loaded on mobile');
    assert(runs.filter(run => run.width === 1366).every(run => run.graphCode), 'desktop graph JS was missing');
    assert(runs.every(run => run.gzipBytes <= (run.width === 390 ? 300 : 400) * 1024), 'initial JS exceeded its compressed budget');
    assert(summary.medianLcpMs <= 2500, 'median LCP exceeded 2500 ms');
    assert(summary.p75ClickMs <= 200, 'p75 click-to-paint exceeded 200 ms');
    assert(summary.maxCLS <= .1, 'CLS exceeded 0.1');
  } finally { await browser.close(); }
} finally { await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve())); }
