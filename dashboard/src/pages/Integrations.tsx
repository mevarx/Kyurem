import { useEffect, useRef, useState } from "react";
import { Check, Clipboard } from "lucide-react";
import { LIVE_REFETCH_INTERVAL_MS, useIntegrations } from "../api/hooks";
import type { Integration } from "../api/types";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { TableSkeleton } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { DashboardCard } from "../components/watermelon/capitalio-dashboard/components/capitalio/shared";
import { formatDateTime } from "../lib/format";
import "./integrations.css";

/** Latest metadata reports from operator-configured connectors. */
export function Integrations() {
  const [search, setSearch] = useState("");
  const query = useIntegrations({ refetchInterval: LIVE_REFETCH_INTERVAL_MS });
  const text = search.trim().toLowerCase();
  const rows = query.data?.items.filter(({ label, id }) =>
    label.toLowerCase().includes(text) || id.includes(text),
  ) ?? [];

  return (
    <div className="page integrations-page">
      <header className="page-header">
        <div className="page-title-pair">
          <span className="page-kicker">Manage</span>
          <h1>Integrations</h1>
          <p className="page-subtitle">See the last activity reported by your coding tools.</p>
        </div>
      </header>
      {query.isPending ? <TableSkeleton /> : null}
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data ? (
        <DashboardCard aria-label="Agent activity" className="integrations-card">
          <div className="integrations-toolbar">
            <div>
              <h2>Agent activity</h2>
              <p className="muted">Reports are opt-in. Activity resets when the gateway restarts.</p>
            </div>
            <label className="integrations-search">
              <span>Search integrations</span>
              <input type="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)} />
            </label>
          </div>
          {rows.length ? (
            <ul className="integration-list">
              {rows.map((item) => <IntegrationRow key={item.id} item={item} />)}
            </ul>
          ) : (
            <EmptyState title={text ? "No integrations match your search" : "No integration presets returned"} icon="search" />
          )}
        </DashboardCard>
      ) : null}
    </div>
  );
}

function IntegrationRow({ item }: { item: Integration }) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const scheduleReset = () => {
    if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      setCopyStatus("idle");
      resetTimerRef.current = null;
    }, 2000);
  };
  const badge = !item.configured ? <StatusBadge label="Not configured" tone="neutral" />
    : item.last_outcome === "ok" ? <StatusBadge label="Last sync succeeded" tone="good" />
    : item.last_outcome === "error" ? <StatusBadge label="Last run reported an error" tone="bad" />
    : <StatusBadge label="Waiting for first sync" tone="info" />;
  // Only literal, shell-safe IDs may be interpolated into the copyable example.
  const command = /^[a-z][a-z0-9-]*$/.test(item.id)
    ? `kyurem sync --source ${item.id} --url http://127.0.0.1:8082 --outcome ok`
    : null;

  return (
    <li className="integration-row">
      <div className="integration-row-head">
        <div>
          <h3>{item.label}</h3>
          {item.last_seen_at ? (
            <time className="muted" dateTime={item.last_seen_at}>{formatDateTime(item.last_seen_at)}</time>
          ) : null}
        </div>
        {badge}
      </div>
      {command ? (
        <details className="integration-setup">
          <summary>Manual setup<span className="sr-only"> for {item.label}</span></summary>
          <p className="muted">Configure this source on the gateway and set <code>KYUREM_SYNC_TOKEN</code> in your shell. Change the URL if your management listener differs.</p>
          <code className="integration-command">{command}</code>
          <button type="button" className="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(command);
              setCopyStatus("copied");
              scheduleReset();
            } catch {
              setCopyStatus("failed");
              scheduleReset();
            }
          }}>
            {copyStatus === "copied" ? <Check size={14} aria-hidden="true" /> : <Clipboard size={14} aria-hidden="true" />}
            Copy command<span className="sr-only"> for {item.label}</span>
          </button>
          <span role="status" className="muted">
            {copyStatus === "copied" ? "Command copied." : copyStatus === "failed" ? "Clipboard unavailable. Select and copy the command above." : ""}
          </span>
        </details>
      ) : null}
    </li>
  );
}
