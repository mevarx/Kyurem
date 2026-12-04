import { Fragment, Suspense, lazy, memo, useCallback, useState, useSyncExternalStore } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { MobileAgentList, type AgentMapProps } from './MobileAgentList';
import type { AgentsResponse, TaskDetail, TaskPage } from './api/types';
import type { ResourceState } from './api/resource';
import type { DashboardContext, Outcome } from './context';
import { SegmentedControl } from './SegmentedControl';
import { read, useResource } from './api/resource';
import { Badge, Panel, Resource, State } from './components';
import { count, date, duration, taskHref } from './format';

const AgentFlow = lazy(() => import('./AgentFlow').then(module => ({ default: module.AgentFlow })));
const TrafficChart = memo(lazy(() => import('./TrafficChart').then(module => ({ default: module.TrafficChart }))));
const outcomes: ReadonlyArray<readonly [Outcome, string]> = [
  ['', 'All requests'],
  ['failed', 'Failed'],
  ['succeeded', 'Succeeded'],
];

const emptyRoutes: AgentMapProps['routes'] = [];
const phoneQuery = '(max-width: 600px)';
function subscribeToPhoneSize(listener: () => void) {
  const media = matchMedia(phoneQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}
const isPhone = () => matchMedia(phoneQuery).matches;

const RouteMap = memo(function RouteMap({ routes, resource, selected, onSelect, refresh, theme }: AgentMapProps & {
  resource: ResourceState<AgentsResponse>;
  refresh: () => void;
  theme: 'light' | 'dark';
}) {
  const phone = useSyncExternalStore(subscribeToPhoneSize, isPhone);
  return (
    <Panel title="Agent traffic" description="Select a route to filter its requests." className="route-map"
      action={<Link to="/agents" className="text-link map-link">Agent routes <ArrowUpRight size={15} /></Link>}>
      <Resource resource={resource} retry={refresh}>{() => routes.length ? (
        phone ? <MobileAgentList routes={routes} selected={selected} onSelect={onSelect} />
          : <Suspense fallback={<div className="flow-canvas placeholder" role="status">Loading map…</div>}>
            <AgentFlow routes={routes} selected={selected} onSelect={onSelect} theme={theme} />
          </Suspense>
      ) : <State title="No agent routes registered" message="Configure an upstream agent in Kyurem to see it here." />}</Resource>
      {!resource.pending && <div className="map-footer">
        <span><i /> Observed traffic</span>
        <span><i className="idle-wire" /> No traffic in window</span>
        {selected && <button className="text-button" onClick={() => onSelect('')}>Clear agent filter</button>}
      </div>}
    </Panel>
  );
});

function TraceSummary({ value }: { value: TaskDetail }) {
  const { task, spans = [], events = [], root_cause: cause } = value;
  const started = Date.parse(task.started_at);
  const handoffs = [...spans].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  const visible = handoffs.slice(0, 4);
  const routingEvents = events.filter(event => event.name === 'kyurem.retry' || event.name === 'kyurem.failover');
  return (
    <motion.div className="inline-trace" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .18 }}>
      <div className="trace-timeline">
        <div className="trace-head"><h3>Handoff timeline</h3><span>Elapsed</span></div>
        {visible.length ? (
          <ol className="flight-path">
            <li><span>Gateway request</span><span className="elapsed">+0 ms</span></li>
            {visible.map(span => {
              const offset = Date.parse(span.started_at) - started;
              const end = Number.isFinite(offset) ? Math.max(0, offset + (span.duration_ms || 0)) : null;
              return <li className={span.error_type ? 'failed-step' : ''} key={span.span_id}>
                <span>{span.agent || span.name || 'Recorded handoff'}</span><span className="elapsed">{end == null ? '—' : `+${duration(end)}`}</span>
              </li>;
            })}
          </ol>
        ) : <p className="muted">No recorded handoffs.</p>}
        {handoffs.length > visible.length && <p className="muted">{count(handoffs.length - visible.length)} more in the full trace</p>}
      </div>
      <div className="trace-notes">
        {cause ? (
          <div className="trace-callout failure-note">
            <h3>Likely failure point</h3>
            <p>{cause.message || task.error_message || 'Open the full trace to inspect the failed span.'}</p>
          </div>
        ) : task.status === 'failed' && task.error_message ? (
          <div className="trace-callout failure-note"><h3>Task failed</h3><p>{task.error_message}</p></div>
        ) : null}
        {routingEvents.length > 0 && (
          <div className="trace-callout">
            <h3>Routing events</h3>
            <ul aria-label="Routing events">
              {routingEvents.slice(0, 4).map((event, i) => <li key={`${event.span_id}/${event.time}/${i}`}><code>{event.name}</code></li>)}
            </ul>
          </div>
        )}
        <Link to={taskHref(task.task_id)} className="text-link">Open full trace <ArrowUpRight size={15} /></Link>
      </div>
    </motion.div>
  );
}

function RequestTrace({ id, context }: { id: string; context: DashboardContext }) {
  const detail = useResource('inline-task', JSON.stringify([context.key, id]), signal =>
    read(`tasks/${encodeURIComponent(id)}`, undefined, signal));
  return <Resource resource={detail} retry={context.refresh}>{value => <TraceSummary value={value} />}</Resource>;
}

interface RequestLedgerProps {
  list: ResourceState<TaskPage>;
  selected: string | null;
  agent: string;
  filter: Outcome;
  onFilter: (value: Outcome) => void;
  onSelect: (id: string) => void;
  context: DashboardContext;
}

function RequestLedger({ list, selected, agent, filter, onFilter, onSelect, context }: RequestLedgerProps) {
  const query = new URLSearchParams();
  if (filter) query.set('status', filter);
  if (agent) query.set('agent', agent);
  const tasksLink = `/tasks${query.size ? '?' + query : ''}`;
  return (
    <section className="ledger" aria-labelledby="ledger-title">
      <div className="ledger-heading">
        <div><h2 id="ledger-title">Requests</h2>{agent && <p>Filtered to <strong>{agent}</strong></p>}</div>
        <Link className="text-link" to={tasksLink}>Task history <ArrowUpRight size={15} /></Link>
      </div>
      <div className="ledger-filters">
        <SegmentedControl label="Filter requests by outcome" value={filter} options={outcomes} onChange={onFilter} />
      </div>
      <Resource resource={list} retry={context.refresh}>{({ items }) => items?.length ? (
        <table className="request-table">
          <thead><tr><th scope="col">Task</th><th scope="col">Agent</th><th scope="col">Outcome</th><th scope="col">Duration</th><th scope="col">Started</th></tr></thead>
          <tbody>{items.map(task => {
            const id = task.task_id;
            const open = selected === id;
            const paneID = `request-trace-${encodeURIComponent(id)}`;
            return <Fragment key={id}>
              <tr className={open ? 'request-open' : undefined}>
                <td><button className="request-id" aria-expanded={open} aria-controls={open ? paneID : undefined}
                  onClick={() => onSelect(id)}><ChevronDown size={16} aria-hidden="true" />{id}</button></td>
                <td><span className="request-agent">{(task.agents || []).join(' → ') || '—'}</span></td>
                <td><Badge value={task.status} /></td>
                <td className="numeric">{duration(task.duration_ms)}</td>
                <td>{date(task.started_at)}</td>
              </tr>
              {open && <tr className="trace-row" id={paneID}><td colSpan={5}><RequestTrace id={id} context={context} /></td></tr>}
            </Fragment>;
          })}</tbody>
        </table>
      ) : <State title="No matching requests" message="Choose another outcome, route, or time range." />}</Resource>
    </section>
  );
}

export function Overview({ context, theme }: { context: DashboardContext; theme: 'light' | 'dark' }) {
  const [filter, setFilter] = useState<Outcome>('');
  const [agent, setAgent] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const selectAgent = useCallback((name: string) => {
    setAgent(current => name === current ? '' : name);
    setSelected(null);
  }, []);
  const routeData = useResource('overview-agents', context.key, signal => read('agents', { from: context.range }, signal));
  const summary = useResource('overview-traffic', context.key, signal => read('overview', { from: context.range }, signal));
  const list = useResource('overview-tasks', JSON.stringify([context.key, filter, agent]), signal => read('tasks', {
    from: context.range, limit: 8, status: filter, agent,
  }, signal));
  return (
    <div className="page-stack overview" data-routes-pending={routeData.pending} data-requests-pending={list.pending}>
      <RouteMap routes={routeData.data?.items ?? emptyRoutes} resource={routeData} selected={agent} refresh={context.refresh} theme={theme}
        onSelect={selectAgent} />
      <RequestLedger list={list} selected={selected} agent={agent} filter={filter} context={context}
        onFilter={value => { setFilter(value); setSelected(null); }}
        onSelect={id => setSelected(current => current === id ? null : id)} />
      <div className="overview-traffic">
        <Resource resource={summary} retry={context.refresh}>{data => (
          <Panel title="Traffic overview" description="Outcomes from the selected window" className="traffic-panel">
            <div className="traffic-total">
              <strong>{count(data.tasks_total)}</strong><span>tasks observed</span>
              {data.tasks_total > 0 && <div className="traffic-legend">
                <span><i className="legend-dot succeeded" />Succeeded</span>
                <span><i className="legend-dot failed" />Failed</span>
                {(data.tasks_over_time || []).some(bucket => bucket.unknown > 0) &&
                  <span><i className="legend-dot unknown" />Unknown</span>}
              </div>}
            </div>
            <Suspense fallback={<div className="traffic-chart placeholder" role="status">Loading chart…</div>}>
              <TrafficChart data={data} />
            </Suspense>
            <div className="chart-summary">
              <div><span>Failed tasks</span><strong>{count(data.tasks_failed)}</strong></div>
              <div><span>P95 latency</span><strong>{data.tasks_total ? duration(data.p95_task_duration_ms) : '—'}</strong></div>
            </div>
          </Panel>
        )}</Resource>
      </div>
    </div>
  );
}
