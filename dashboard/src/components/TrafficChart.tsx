import { useId, useState } from "react";
import { formatNumber } from "../lib/format";

export interface TrafficBucket {
  label: string;
  total: number;
  succeeded: number;
}

const WIDTH = 1000;
const HEIGHT = 160;
const BASE = HEIGHT - 8;

/** Small first-route chart with both an SVG plot and a native keyboard control. */
export function TrafficChart({ buckets }: { buckets: TrafficBucket[] }) {
  const inputId = useId();
  const [selected, setSelected] = useState<number | null>(null);
  const last = buckets.length - 1;
  if (last < 0) return null;

  const index = Math.min(selected ?? last, last);
  const active = buckets[index];
  const max = Math.max(1, ...buckets.map(({ total }) => total));
  const x = (i: number) => last === 0 ? WIDTH / 2 : 8 + i / last * (WIDTH - 16);
  const y = (value: number) => BASE - (value / max) * (BASE - 8);
  const points = (key: "total" | "succeeded") => buckets.map((bucket, i) => `${x(i)},${y(bucket[key])}`).join(" ");
  const values = `${active.label}: ${formatNumber(active.total)} tasks, ${formatNumber(active.succeeded)} succeeded`;

  return (
    <div className="traffic-chart">
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse" || last === 0) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width > 0) setSelected(Math.max(0, Math.min(last, Math.round((event.clientX - rect.left) * last / rect.width))));
        }}
      >
        {[8, HEIGHT / 2, BASE].map((line) => (
          <line key={line} x2={WIDTH} y1={line} y2={line} stroke="var(--border)" strokeDasharray="3 3" />
        ))}
        <polygon points={`${x(0)},${BASE} ${points("total")} ${x(last)},${BASE}`} fill="var(--chart-1)" fillOpacity=".12" />
        <polyline points={points("total")} fill="none" stroke="var(--chart-1)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <polyline points={points("succeeded")} fill="none" stroke="var(--chart-2)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <line x1={x(index)} x2={x(index)} y1="8" y2={BASE} stroke="var(--muted-foreground)" />
        <line x1={x(index) - 5} x2={x(index) + 5} y1={y(active.total)} y2={y(active.total)} stroke="var(--chart-1)" strokeWidth="3" />
        <line x1={x(index) - 5} x2={x(index) + 5} y1={y(active.succeeded)} y2={y(active.succeeded)} stroke="var(--chart-2)" strokeWidth="3" />
      </svg>
      <label htmlFor={inputId} className="sr-only">Traffic time bucket</label>
      <input id={inputId} type="range" min="0" max={last} value={index} aria-valuetext={values}
        onChange={(event) => setSelected(event.currentTarget.valueAsNumber)} />
      <output htmlFor={inputId} aria-label="Selected traffic bucket" aria-live="off" className="muted">{values}</output>
    </div>
  );
}
