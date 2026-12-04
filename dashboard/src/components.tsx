import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import type { ResourceState } from './api/resource';
import type { Task } from './api/types';
import { ArrowRight, ArrowUpRight, CircleAlert, Layers3, Radio, RefreshCw } from 'lucide-react';
import { date, duration, short, taskHref } from './format';

const tones: Record<string, string> = {
  succeeded: 'good', ok: 'good', closed: 'good', verified: 'good', allow: 'good',
  failed: 'bad', error: 'bad', open: 'bad', deny: 'bad',
  warn: 'warn', stale: 'warn', half_open: 'warn',
};

function statusLabel(value: string | null | undefined) {
  if (!value) return 'Unknown';
  const name = String(value).replaceAll('_', ' ');
  return name[0].toUpperCase() + name.slice(1);
}

export const Badge = ({ value, label }: { value?: string | null; label?: string }) => (
  <span className={`badge ${tones[value ?? ''] || 'neutral'}`}>
    {label || statusLabel(value)}
  </span>
);

export function Panel({ title, description, action, children, className = '' }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const titleID = useId();
  return (
    <section className={`panel ${className}`} aria-labelledby={titleID}>
      <header className="panel-heading">
        <div><h2 id={titleID}>{title}</h2>{description && <p>{description}</p>}</div>
        {action}
      </header>
      {children}
    </section>
  );
}

export function MetricStrip({ items }: { items: ReadonlyArray<readonly [string, ReactNode, ReactNode?]> }) {
  return (
    <dl className="metric-strip panel">
      {items.map(([label, value, note]) => (
        <div className="metric" key={label}>
          <dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function State({ title, message, action, icon: Icon = Radio, className = '' }: { title: string; message?: string; action?: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <div className={`state ${className}`}>
      <span className="state-icon"><Icon size={20} /></span>
      <strong>{title}</strong>
      {message && <p>{message}</p>}
      {action}
    </div>
  );
}

export function Resource<Data>({ resource, retry, children }: { resource: ResourceState<Data>; retry: () => void; children: (data: Data) => ReactNode }) {
  if (resource.pending) return <div className="panel placeholder" role="status"><RefreshCw size={17} /> Loading gateway data…</div>;
  if (resource.error) {
    return (
      <div className="panel" role="alert">
        <State icon={CircleAlert} title="Gateway data unavailable" message={resource.error.message}
          action={<div className="button-group"><button className="button" onClick={retry}>Retry</button><Link className="text-link" to="/settings">Settings <ArrowUpRight size={14} /></Link></div>} />
      </div>
    );
  }
  return resource.data === undefined ? null : children(resource.data);
}

export function TextLink({ to, children, arrow = true }: { to: string; children: ReactNode; arrow?: boolean }) {
  const content = <>{children}{arrow && <ArrowRight size={15} />}</>;
  return to.startsWith('/') ? <Link to={to} className="text-link">{content}</Link>
    : <a href={to} className="text-link">{content}</a>;
}

type Column<Row> = { label: string; render: (row: Row) => ReactNode };

export function DataTable<Row>({ columns, rows, rowKey, empty = 'No records in this view', description, className = '' }: {
  columns: Column<Row>[];
  rows: Row[] | undefined;
  rowKey?: (row: Row, index: number) => string | number;
  empty?: string;
  description?: string;
  className?: string;
}) {
  if (!rows?.length) return <State icon={Layers3} title={empty} message={description} />;
  return (
    <div className={`table-wrap ${className}`} role="region" aria-label="Scrollable results" tabIndex={0}>
      <table>
        <thead><tr>{columns.map(column => <th key={column.label} scope="col">{column.label}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => (
          <tr key={rowKey?.(row, i) ?? i}>
            {columns.map(column => <td key={column.label}>{column.render(row)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

const taskColumns: Column<Task>[] = [
  { label: 'Task ID', render: task => <Link title={task.task_id} className="mono task-link" to={taskHref(task.task_id)}>{short(task.task_id, 32)}</Link> },
  { label: 'Agent', render: task => <span title={(task.agents || []).join(' → ')}>{short((task.agents || []).join(' → '), 44)}</span> },
  { label: 'Outcome', render: task => <Badge value={task.status} /> },
  { label: 'Duration', render: task => <span className="mono">{duration(task.duration_ms)}</span> },
  { label: 'Started', render: task => <span className="date">{date(task.started_at)}</span> },
];

export function TaskTable({ tasks, empty, description }: { tasks: Task[]; empty?: string; description?: string }) {
  return <DataTable className="task-table" columns={taskColumns} rows={tasks} rowKey={task => task.task_id} empty={empty} description={description} />;
}
