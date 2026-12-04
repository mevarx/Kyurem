import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, CircleAlert, KeyRound, Search } from 'lucide-react';
import { read, useResource, type ResourceState } from './api/resource';
import type { Event, RootCause, Settings as GatewaySettings, Span, Task } from './api/types';
import type { DashboardContext, Outcome } from './context';
import { Badge, DataTable, MetricStrip, Panel, Resource, TaskTable, TextLink } from './components';
import { count, date, duration, money, percent } from './format';

export function Tasks({ context, initialStatus, initialAgent }: { context: DashboardContext; initialStatus: Outcome; initialAgent: string }) {
  const [status, setStatus] = useState<string>(initialStatus);
  const [agent, setAgent] = useState(initialAgent);
  const [taskID, setTaskID] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 25;
  const key = JSON.stringify([context.key, status, agent, search, offset]);
  const resource = useResource('task-list', key, signal => read('tasks', {
    from: context.range, status, agent, task_id: search, limit, offset,
  }, signal));
  return (
    <Panel title="Task history" description="Search by task ID and filter observed outcomes.">
      <form className="filters" onSubmit={event => { event.preventDefault(); setSearch(taskID.trim()); setOffset(0); }}>
        <label className="search-field"><Search size={17} /><input aria-label="Task ID or prefix" placeholder="Task ID or prefix" value={taskID}
          onChange={event => setTaskID(event.target.value)} /></label>
        <button className="button" type="submit">Search</button>
        <label className="filter-label">Outcome <select value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}>
          <option value="">All outcomes</option><option value="succeeded">Succeeded</option><option value="failed">Failed</option><option value="unknown">Unknown</option>
        </select></label>
        <label className="filter-label">Agent <select value={agent} onChange={event => { setAgent(event.target.value); setOffset(0); }}>
          <option value="">All agents</option>
          {agent && !context.agents.some(item => item.name === agent) && <option value={agent}>{agent}</option>}
          {context.agents.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
        </select></label>
        {(status || agent || search || taskID) && <button type="button" className="plain-button" onClick={() => {
          setStatus(''); setAgent(''); setTaskID(''); setSearch(''); setOffset(0);
        }}>Clear filters</button>}
      </form>
      <Resource resource={resource} retry={context.refresh}>
        {data => <>
          <TaskTable tasks={data.items} empty="No matching tasks" description="Change the filters or select a wider time range." />
          <div className="pagination">
            <span>{data.items?.length ? `${count(offset + 1)}–${count(offset + data.items.length)} of ${count(data.total)}` : '0 results'}</span>
            <button className="icon-button" aria-label="Previous page" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - limit))}><ChevronLeft size={17} /></button>
            <button className="icon-button" aria-label="Next page" disabled={offset + limit >= data.total} onClick={() => setOffset(offset + limit)}><ChevronRight size={17} /></button>
          </div>
        </>}
      </Resource>
    </Panel>
  );
}

function SpanTimeline({ spans, task, root, events }: { spans: Span[]; task: Task; root?: RootCause | null; events: Event[] }) {
  const start = Math.min(...spans.map(span => Date.parse(span.started_at)));
  const end = Math.max(...spans.map(span => Date.parse(span.started_at) + span.duration_ms));
  const total = Math.max(end - start, 1);
  const spansByID = new Map(spans.map(span => [span.span_id, span]));
  const depth = (span: Span) => {
    const parents = new Set([span.span_id]);
    let id = span.parent_span_id;
    while (id && spansByID.has(id) && !parents.has(id)) {
      parents.add(id);
      id = spansByID.get(id)?.parent_span_id;
    }
    return Math.min(parents.size - 1, 4);
  };
  const columns: Array<{ label: string; render: (span: Span) => React.ReactNode }> = [
    { label: 'Handoff', render: span => <details className="span-details" id={`span-${span.span_id}`}
      style={{ marginInlineStart: `${depth(span) * 12}px` }}>
      <summary><strong>{span.agent || span.name}</strong>{span.caller && <small>{span.caller} → {span.agent || span.name}</small>}</summary>
      <dl className="attribute-list">{Object.entries(span.attributes || {}).map(([key, value]) =>
        <Fragment key={key}><dt>{key}</dt><dd>{String(value)}</dd></Fragment>)}</dl>
    </details> },
    { label: 'Duration', render: span => <span className="mono">{duration(span.duration_ms)}</span> },
    { label: 'Relative timing', render: span => <div className="span-track" role="img" aria-label={`Started ${duration(Date.parse(span.started_at) - start)} into trace`}>
      <i className={span.error_type ? 'failed' : 'succeeded'} style={{
        left: `${Math.max(0, (Date.parse(span.started_at) - start) / total) * 100}%`,
        width: `${Math.max(1, span.duration_ms / total * 100)}%`,
      }} /></div> },
    { label: 'Status', render: span => <Badge value={span.error_type ? 'failed' : null} label={span.error_type || span.status_code || '—'} /> },
  ];
  return <>
    {root && <div className="root-cause"><CircleAlert size={20} /><div><strong>Likely failure point</strong><p>{root.message}</p></div>
      {root.span_id && <button className="text-button" onClick={() => {
        const details = document.getElementById(`span-${root.span_id}`);
        if (details instanceof HTMLDetailsElement) { details.open = true; details.querySelector('summary')?.focus(); }
      }}>Open span</button>}</div>}
    <Panel title="Handoff timeline" description={`Trace ${task.trace_id || 'unavailable'}`}>
      <DataTable columns={columns} rows={spans} rowKey={span => span.span_id} empty="No spans available" />
    </Panel>
    <Panel title="Trace events">
      <DataTable rows={events} empty="No trace events" description="Retries, failovers, and other recorded span events appear here."
        columns={[
          { label: 'Event', render: event => <strong className="mono">{event.name}</strong> },
          { label: 'Span', render: event => <span className="mono">{event.span_id}</span> },
          { label: 'Time', render: event => date(event.time) },
          { label: 'Attributes', render: event => <span className="mono wrap">{Object.entries(event.attributes || {}).map(([key, val]) => `${key}=${val}`).join(', ') || '—'}</span> },
        ]} />
    </Panel>
  </>;
}

export function TaskDetail({ context, id }: { context: DashboardContext; id: string }) {
  const resource = useResource('task-detail', JSON.stringify([context.key, id]), signal => read(`tasks/${encodeURIComponent(id)}`, undefined, signal));
  return (
    <div className="page-stack">
      <Link className="text-link back-link" to="/tasks"><ArrowLeft size={16} /> Back to tasks</Link>
      <Resource resource={resource} retry={context.refresh}>
        {({ task, spans, events, cost, root_cause }) => <>
          <div className="task-identity"><Badge value={task.status} /><code className="wrap">{task.task_id}</code></div>
          <MetricStrip items={[
            ['Duration', duration(task.duration_ms), date(task.started_at)],
            ['Handoffs', count(task.span_count), (task.agents || []).join(' → ')],
            ['Cost', money(cost?.total_usd ?? task.cost_usd), (cost?.total_usd ?? task.cost_usd) == null ? 'Usage pricing unavailable' : 'Reported cost'],
            ['Tokens', task.tokens_known && task.input_tokens != null && task.output_tokens != null ? count(task.input_tokens + task.output_tokens) : '—',
              task.tokens_known ? `${count(task.input_tokens)} in · ${count(task.output_tokens)} out` : 'Usage unreported'],
          ]} />
          <SpanTimeline task={task} spans={spans || []} root={root_cause} events={events || []} />
        </>}
      </Resource>
    </div>
  );
}

export function RoutesPage({ context }: { context: DashboardContext }) {
  const resource = useResource('agent-routes', context.key, signal => Promise.all([
    read('agents', { from: context.range }, signal),
    read('graph', { from: context.range }, signal),
  ]));
  return <Resource resource={resource} retry={context.refresh}>{([agents, graph]) => (
    <div className="page-stack">
      <Panel title="Registered routes" description="Expand an agent to see its configured upstreams and discovery card.">
        <DataTable rows={agents.items} rowKey={row => row.name} empty="No agents registered" columns={[
          { label: 'Agent', render: row => <details className="route-details"><summary><strong>{row.name}</strong></summary>
            <dl className="attribute-list">
              <dt>Upstreams</dt><dd>{row.upstreams?.join(', ') || '—'}</dd>
              <dt>Aliases</dt><dd>{row.aliases?.join(', ') || '—'}</dd>
              <dt>Card version</dt><dd>{row.card_version || '—'}</dd>
              <dt>Skills</dt><dd>{row.skills?.join(', ') || '—'}</dd>
              <dt>Card verification</dt><dd>{row.verification || '—'}</dd>
              <dt>Last seen</dt><dd>{date(row.last_seen)}</dd>
            </dl>
          </details> },
          { label: 'Route', render: row => <code>{row.path || '—'}</code> },
          { label: 'Agent card', render: row => <Badge value={row.card_status} /> },
          { label: 'Circuit breaker', render: row => <Badge value={row.breaker_state} /> },
          { label: 'Handoffs', render: row => count(row.spans) },
          { label: 'Error rate', render: row => row.spans ? percent(row.error_rate) : '—' },
        ]} />
      </Panel>
      <Panel title="Observed handoffs" description="Caller-to-agent connections observed in the selected window.">
        <DataTable rows={graph.edges} rowKey={row => JSON.stringify([row.from, row.to])} empty="No handoffs in this window" columns={[
          { label: 'Connection', render: row => <span className="edge"><strong>{row.from}</strong><ArrowRight size={15} /><strong>{row.to}</strong></span> },
          { label: 'Calls', render: row => count(row.calls) },
          { label: 'Errors', render: row => count(row.errors) },
          { label: 'P95 latency', render: row => duration(row.p95_ms) },
          { label: 'Cost', render: row => money(row.cost_usd) },
        ]} />
      </Panel>
    </div>
  )}</Resource>;
}

export function Usage({ context }: { context: DashboardContext }) {
  const [group, setGroup] = useState<'agent' | 'model' | 'task' | 'window'>('agent');
  const resource = useResource('usage', JSON.stringify([context.key, group]), signal => read('costs', { from: context.range, group_by: group }, signal));
  return <div className="page-stack">
    <div className="section-controls"><label className="filter-label">Group by <select value={group} onChange={event => { const value = event.target.value; if (value === 'agent' || value === 'model' || value === 'task' || value === 'window') setGroup(value); }}>
      <option value="agent">Agent</option><option value="model">Model</option><option value="task">Task</option><option value="window">Time window</option>
    </select></label></div>
    <Resource resource={resource} retry={context.refresh}>{data => <>
      <MetricStrip items={[
        ['Reported cost', money(data.total_usd)], ['Input tokens', count(data.input_tokens)],
        ['Output tokens', count(data.output_tokens)], ['Unreported spans', `${count(data.unknown_spans)} / ${count(data.spans)}`],
      ]} />
      <Panel title="Usage breakdown" description="A dash indicates missing usage or pricing.">
        <DataTable rows={data.buckets} rowKey={row => row.key} empty="No usage in this window" columns={[
          { label: { agent: 'Agent', model: 'Model', task: 'Task', window: 'Time window' }[group], render: row => <code>{group === 'window' && Number.isFinite(Date.parse(row.key)) ? date(row.key) : row.key}</code> },
          { label: 'Cost', render: row => money(row.cost_usd) },
          { label: 'Input', render: row => count(row.input_tokens) },
          { label: 'Output', render: row => count(row.output_tokens) },
          { label: 'Handoffs', render: row => count(row.spans) },
          { label: 'Unreported', render: row => count(row.unknown_spans) },
        ]} />
      </Panel>
    </>}</Resource>
  </div>;
}

export function Policy({ context }: { context: DashboardContext }) {
  const [kind, setKind] = useState('');
  const resource = useResource('policy', JSON.stringify([context.key, kind]), signal => Promise.all([
    read('policy', undefined, signal), read('decisions', { kind, limit: 50 }, signal),
  ]));
  return <div className="page-stack">
    <div className="section-controls"><label className="filter-label">Decision type <select value={kind} onChange={event => setKind(event.target.value)}>
      <option value="">All decisions</option><option value="policy">Policy</option><option value="trust">Trust</option><option value="auth">Authentication</option>
    </select></label></div>
    <Resource resource={resource} retry={context.refresh}>{([policy, decisions]) => <>
      <Panel title="Caller access" description={`Mode: ${policy.mode} · Default: ${policy.default}. The matrix evaluates calls without a specified skill.`}>
        <DataTable rows={policy.matrix} empty="No caller-agent pairs" columns={[
          { label: 'Caller', render: row => row.caller }, { label: 'Agent', render: row => row.callee },
          { label: 'Decision', render: row => <Badge value={row.decision} /> },
          { label: 'Rule', render: row => row.rule || '—' }, { label: 'Reason', render: row => row.reason || '—' },
        ]} />
        <details className="policy-rules"><summary>Configured rules ({count(policy.rules?.length || 0)})</summary>
          <DataTable rows={policy.rules} empty="No rules configured" columns={[
            { label: 'Rule', render: row => row.name }, { label: 'Caller', render: row => row.caller },
            { label: 'Agent', render: row => row.callee }, { label: 'Effect', render: row => <Badge value={row.effect} /> },
            { label: 'Skills', render: row => row.skills?.join(', ') || '—' },
          ]} />
        </details>
      </Panel>
      <Panel title="Recent decisions" description={`Showing ${count(decisions.items?.length || 0)} of ${count(decisions.total)} recorded decisions. The log resets on restart.`}>
        <DataTable rows={decisions.items} empty="No recent decisions" columns={[
          { label: 'When', render: row => date(row.timestamp) }, { label: 'Kind', render: row => row.kind },
          { label: 'Caller', render: row => row.caller || '—' }, { label: 'Agent', render: row => row.callee || '—' },
          { label: 'Decision', render: row => <Badge value={row.decision} /> },
          { label: 'Reason', render: row => row.reason || '—' },
        ]} />
      </Panel>
    </>}</Resource>
  </div>;
}

export function Integrations({ context }: { context: DashboardContext }) {
  const resource = useResource('integrations', context.key, signal => read('integrations', undefined, signal));
  return <Resource resource={resource} retry={context.refresh}>{data => (
    <Panel title="Status reports" description="Opt-in tools report their latest outcome. Reports reset when the gateway restarts.">
      <DataTable rows={data.items} rowKey={row => row.id} empty="No integration sources available" columns={[
        { label: 'Source', render: row => <strong>{row.label}</strong> },
        { label: 'Reporting method', render: row => row.id === 'claude-code' ? 'Manual or opt-in hook' : 'Manual sync' },
        { label: 'Latest report', render: row => <Badge value={row.last_outcome}
          label={!row.configured ? 'Setup required' : row.last_outcome === 'ok' ? 'Reported OK' : row.last_outcome === 'error' ? 'Reported error' : 'Waiting for first report'} /> },
        { label: 'Reported at', render: row => date(row.last_seen_at) },
      ]} />
      <div className="panel-foot"><TextLink to="https://github.com/mevarx/Kyurem/blob/main/docs/integrations.md">Reporting setup</TextLink></div>
    </Panel>
  )}</Resource>;
}

export function Settings({ context, gateway, setToken }: {
  context: DashboardContext;
  gateway: ResourceState<GatewaySettings>;
  setToken: (token: string) => void;
}) {
  const [draft, setDraft] = useState('');
  return <div className="page-stack">
    <Panel title="Management connection" description="Supply the management bearer token if your gateway requires one. The token lasts for this open page.">
      <form className="settings-form" onSubmit={event => { event.preventDefault(); setToken(draft.trim()); setDraft(''); }}>
        <label className="filter-label" htmlFor="gateway-token">Management token</label>
        <div className="button-group">
          <label className="search-field"><KeyRound size={17} /><input id="gateway-token" name="gateway-token" value={draft} type="password"
            autoComplete="off" placeholder={context.token ? 'Token set for this page' : 'Enter bearer token'} onChange={event => setDraft(event.target.value)} /></label>
          <button className="button primary" disabled={!draft.trim()}>Apply token</button>
          {context.token && <button className="button" type="button" onClick={() => { setToken(''); setDraft(''); }}>Clear token</button>}
        </div>
      </form>
    </Panel>
    <Resource resource={gateway} retry={context.refresh}>{data => {
      const telemetry = data.telemetry || {};
      const dropped = Object.values(telemetry.spans_dropped || {}).reduce((total, number) => total + number, 0);
      return <>
        <Panel title="Gateway runtime">
          <dl className="facts">
            <dt>Gateway version</dt><dd>{data.version}</dd>
            <dt>A2A version</dt><dd>{data.spec_version}</dd>
            <dt>Service</dt><dd>{data.service_name}</dd>
            <dt>Registered agents</dt><dd>{count(data.agents)}</dd>
            <dt>Trace storage</dt><dd>{data.storage?.driver || '—'}</dd>
            <dt>Uptime</dt><dd>{data.uptime_seconds == null ? '—' : `${count(Math.floor(data.uptime_seconds / 60))} min`}</dd>
          </dl>
        </Panel>
        <Panel title="Telemetry export">
          <dl className="facts">
            <dt>External export</dt><dd>{telemetry.exporting ? 'Enabled' : 'Off'}</dd>
            <dt>Sampling rate</dt><dd>{percent(telemetry.sample_ratio)}</dd>
            <dt>Spans ended</dt><dd>{count(telemetry.spans_ended)}</dd>
            <dt>Spans exported</dt><dd>{count(telemetry.spans_exported)}</dd>
            <dt>Spans dropped</dt><dd>{count(dropped)}</dd>
            <dt>Export retries</dt><dd>{count(telemetry.export_retries)}</dd>
          </dl>
        </Panel>
      </>;
    }}</Resource>
  </div>;
}
