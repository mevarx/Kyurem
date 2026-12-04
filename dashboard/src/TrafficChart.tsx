import { useId } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useReducedMotion } from 'motion/react';
import { State } from './components';
import { count } from './format';
import type { Overview } from './api/types';

const chartDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const chartClock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function TrafficChart({ data }: { data: Overview }) {
  const reducedMotion = useReducedMotion();
  const fillId = `traffic-${useId().replaceAll(/[^a-zA-Z0-9]/g, '')}`;
  const series = data.tasks_over_time || [];
  const max = Math.max(0, ...series.map(item => item.succeeded + item.failed + item.unknown));
  if (!max) return data.tasks_total
    ? <State title="No chart buckets available" message="Task details are available in the task list." />
    : <State title="No task traffic yet" message="Outcomes appear when A2A requests pass through Kyurem." />;
  const format = Date.parse(data.to ?? '') - Date.parse(data.from ?? '') > 86400000 ? chartDate : chartClock;
  return (
    <div className="traffic-chart" role="group" aria-label="Gateway task outcomes by time bucket">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={series} margin={{ top: 9, left: 0, right: 10, bottom: 0 }} accessibilityLayer>
          <defs>
            <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={.27} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={.025} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--line-light)" strokeDasharray="4 4" />
          <XAxis dataKey="bucket" tickFormatter={value => format.format(new Date(value))}
            tick={{ fill: 'var(--muted)', fontSize: 11 }} minTickGap={20} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} width={28} tick={{ fill: 'var(--muted)', fontSize: 11 }}
            tickLine={false} axisLine={false} />
          <Tooltip labelFormatter={value => chartDate.format(new Date(value))}
            contentStyle={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line)', borderRadius: '10px', color: 'var(--ink)' }}
            itemStyle={{ color: 'var(--ink)' }} formatter={(value, name) => [typeof value === 'number' ? count(value) : value, name]} />
          <Area type="monotone" name="Succeeded" dataKey="succeeded" stackId="tasks" stroke="var(--accent)" strokeWidth={2}
            fill={`url(#${fillId})`} animationDuration={360} isAnimationActive={!reducedMotion} />
          <Area type="monotone" name="Failed" dataKey="failed" stackId="tasks" stroke="var(--fail)" strokeWidth={1.5}
            fill="var(--fail-soft)" animationDuration={360} isAnimationActive={!reducedMotion} />
          {series.some(item => item.unknown > 0) && <Area type="monotone" name="Unknown" dataKey="unknown" stackId="tasks"
            stroke="var(--muted)" fill="var(--soft)" animationDuration={360} isAnimationActive={!reducedMotion} />}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
