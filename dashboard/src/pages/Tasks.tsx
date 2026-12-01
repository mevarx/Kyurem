import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { LIVE_REFETCH_INTERVAL_MS, useTasks } from "../api/hooks";
import type { Task, TaskStatus } from "../api/types";
import { DataTable, type DataTableColumn } from "../components/DataTable";
import { AgentAvatar, CopyButton } from "../components/CopyableId";
import { ErrorState } from "../components/ErrorState";
import { TableSkeleton } from "../components/Skeleton";
import {
  DashboardCard,
  DetailHeader,
  DetailTag,
} from "../components/watermelon/capitalio-dashboard/components/capitalio/shared";
import { StatusBadge } from "../components/StatusBadge";
import { TimeRangePicker } from "../components/TimeRangePicker";
import { formatCost, formatDateTime, formatDuration, formatNumber } from "../lib/format";
import { taskStatusTone } from "../lib/status";
import { toApiWindow, type TimeRange } from "../lib/time";
import {
  setOrDelete,
  useDebouncedValue,
  useUrlFilters,
  useUrlTimeRange,
} from "../lib/useUrlFilters";

const PAGE_SIZE = 50;

const STATUS_OPTIONS: Array<{ value: TaskStatus | ""; label: string }> = [
  { value: "", label: "All statuses" },
  { value: "succeeded", label: "succeeded" },
  { value: "failed", label: "failed" },
  { value: "unknown", label: "unknown" },
];

/** Searchable, filterable and paginated list of tasks. */
export function Tasks() {
  const navigate = useNavigate();
  const { params, update } = useUrlFilters();
  const [range, setUrlRange] = useUrlTimeRange();
  const statusParam = params.get("status");
  const status: TaskStatus | "" = STATUS_OPTIONS.some((option) => option.value === statusParam)
    ? ((statusParam ?? "") as TaskStatus | "")
    : "";
  const pageParam = Number(params.get("page") ?? "1");
  const page = Number.isInteger(pageParam) && pageParam >= 1 ? pageParam - 1 : 0;
  // Free-text filters live in local state so typing stays responsive; the
  // debounced values drive the query and are mirrored into the URL.
  const [taskIdInput, setTaskIdInput] = useState(params.get("task_id") ?? "");
  const [agentInput, setAgentInput] = useState(params.get("agent") ?? "");
  const taskId = useDebouncedValue(taskIdInput);
  const agent = useDebouncedValue(agentInput);
  const [drawerTask, setDrawerTask] = useState<Task | null>(null);
  // When a debounced text filter just changed, reset to page 0 immediately on
  // this render so we don't issue a stale query for the old page before the
  // URL sync effect clears `?page=`.
  const pendingUrlReset =
    taskId.trim() !== (params.get("task_id") ?? "") ||
    agent.trim() !== (params.get("agent") ?? "");
  const effectivePage = pendingUrlReset ? 0 : page;

  useEffect(() => {
    update((next) => {
      const taskIdChanged = (next.get("task_id") ?? "") !== taskId.trim();
      const agentChanged = (next.get("agent") ?? "") !== agent.trim();
      if (!taskIdChanged && !agentChanged) return;
      setOrDelete(next, "task_id", taskId.trim());
      setOrDelete(next, "agent", agent.trim());
      next.delete("page");
    });
  }, [taskId, agent, update]);

  const setPage = useCallback(
    (nextPage: number) => update((next) => setOrDelete(next, "page", nextPage > 0 ? String(nextPage + 1) : "")),
    [update],
  );
  const setStatus = (value: TaskStatus | "") =>
    update((next) => {
      setOrDelete(next, "status", value);
      next.delete("page");
    });
  const setRange = (value: TimeRange) => {
    setUrlRange(value);
    update((next) => next.delete("page"));
  };

  const apiWindow = toApiWindow(range);
  const query = useTasks(
    {
      from: apiWindow.from,
      to: apiWindow.to,
      status: status === "" ? undefined : status,
      agent: agent.trim() === "" ? undefined : agent.trim(),
      task_id: taskId.trim() === "" ? undefined : taskId.trim(),
      limit: PAGE_SIZE,
      offset: effectivePage * PAGE_SIZE,
    },
    { refetchInterval: LIVE_REFETCH_INTERVAL_MS },
  );

  const rows = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const lastPage = pageCount - 1;
  // A live refresh can remove the last page. Re-query the last valid page
  // instead of rendering an empty table or an impossible page count.
  const pageOutOfRange = Boolean(query.data) && !query.isPending && !query.isError && effectivePage > lastPage;
  useEffect(() => {
    if (pageOutOfRange) setPage(lastPage);
  }, [pageOutOfRange, lastPage, setPage]);
  const shownPage = Math.min(effectivePage, lastPage);
  const maxDuration = useMemo(
    () => rows.reduce((m, t) => Math.max(m, t.duration_ms ?? 0), 0),
    [rows],
  );

  const clearTaskId = () => {
    setTaskIdInput("");
    update((next) => {
      next.delete("task_id");
      next.delete("page");
    });
  };
  const clearAgent = () => {
    setAgentInput("");
    update((next) => {
      next.delete("agent");
      next.delete("page");
    });
  };
  const activeChips: Array<{ key: string; label: React.ReactNode; clear: () => void }> = [];
  if (taskIdInput.trim() !== "") {
    activeChips.push({
      key: "task",
      label: (
        <>
          Task <strong>{taskIdInput.trim()}</strong>
        </>
      ),
      clear: clearTaskId,
    });
  }
  if (status !== "") {
    activeChips.push({
      key: "status",
      label: (
        <>
          Status <strong>{status}</strong>
        </>
      ),
      clear: () => setStatus(""),
    });
  }
  if (agentInput.trim() !== "") {
    activeChips.push({
      key: "agent",
      label: (
        <>
          Agent <strong>{agentInput.trim()}</strong>
        </>
      ),
      clear: clearAgent,
    });
  }

  const columns: DataTableColumn<Task>[] = [
    {
      key: "task_id",
      header: "Task",
      render: (task) => (
        <span className="task-id-cell">
          <Link
            className="task-link mono"
            to={`/tasks/${encodeURIComponent(task.task_id)}`}
            onClick={(event) => event.stopPropagation()}
          >
            {task.task_id}
          </Link>
          <CopyButton value={task.task_id} />
        </span>
      ),
    },
    {
      key: "root_caller",
      header: "Root caller",
      hideOnMobile: true,
      render: (task) => (
        <span className="agent-cell">
          <AgentAvatar name={task.root_caller ?? "unknown"} />
          {task.root_caller ?? "unknown"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (task) => <StatusBadge label={task.status} tone={taskStatusTone(task.status)} />,
    },
    {
      key: "duration",
      header: "Duration",
      align: "right",
      render: (task) => (
        <span className="duration-cell mono">
          <span className="duration-bar" aria-hidden="true">
            <span
              style={{
                width: `${maxDuration > 0 ? Math.max(4, ((task.duration_ms ?? 0) / maxDuration) * 100) : 4}%`,
              }}
            />
          </span>
          {formatDuration(task.duration_ms)}
        </span>
      ),
    },
    {
      key: "agents",
      header: "Agents",
      align: "right",
      hideOnMobile: true,
      render: (task) => <span className="mono">{formatNumber(task.agents.length)}</span>,
    },
    {
      key: "cost",
      header: "Cost",
      align: "right",
      hideOnMobile: true,
      render: (task) => <span className="mono">{formatCost(task.cost_usd)}</span>,
    },
    {
      key: "started_at",
      header: "Started",
      hideOnMobile: true,
      render: (task) => formatDateTime(task.started_at),
    },
  ];

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-title-pair">
          <span className="page-kicker">Task operations</span>
          <h1>Tasks</h1>
          <p className="page-subtitle">Follow every request from first call to final outcome.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DetailTag>
            <span className="mono">
              {query.isPending ? "…" : `${formatNumber(total)} task${total === 1 ? "" : "s"}`}
            </span>
          </DetailTag>
          <TimeRangePicker value={range} onChange={setRange} idPrefix="tasks-range" />
        </div>
      </header>

      <section className="filter-toolbar px-5! py-4! max-sm:flex-col! max-sm:items-stretch!" aria-label="Task filters">
        <div className="field">
          <label htmlFor="task-search">Task id</label>
          <div className="relative flex min-w-0">
          <Search className="pointer-events-none absolute left-3 top-3 size-3.5 text-muted-foreground" aria-hidden="true" />
          <input
            className="w-full min-w-0 pl-9!"
            id="task-search"
            type="search"
            placeholder="Search task ID…"
            value={taskIdInput}
            onChange={(event) => setTaskIdInput(event.target.value)}
          />
          </div>
        </div>
        <div className="field" style={{ flexGrow: 0, minWidth: 150 }}>
          <label htmlFor="task-status">Status</label>
          <select
            id="task-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as TaskStatus | "")}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="task-agent">Agent</label>
          <input
            id="task-agent"
            type="search"
            placeholder="Agent name"
            value={agentInput}
            onChange={(event) => setAgentInput(event.target.value)}
          />
        </div>
        {activeChips.length > 0 ? (
          <div className="chip-row" aria-label="Active filters">
            {activeChips.map((chip) => (
              <span key={chip.key} className="chip">
                {chip.label}
                <button
                  type="button"
                  onClick={chip.clear}
                  aria-label={`Clear ${chip.key} filter`}
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              className="button-link button"
              onClick={() => {
                setTaskIdInput("");
                setAgentInput("");
                update((next) => {
                  next.delete("task_id");
                  next.delete("agent");
                  next.delete("status");
                  next.delete("page");
                });
              }}
            >
              Clear all
            </button>
          </div>
        ) : null}
      </section>

      {query.isPending ? (
        <DashboardCard aria-label="Tasks loading">
          <TableSkeleton rows={8} />
        </DashboardCard>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <DashboardCard aria-label="Tasks" className="overflow-hidden p-0!">
          <div className="p-5">
            <DetailHeader title="Task activity" subtitle="Select a task to inspect its trace and outcome">
              <DetailTag>
                {formatNumber(total)} task{total === 1 ? "" : "s"} · page {shownPage + 1} of {pageCount}
              </DetailTag>
            </DetailHeader>
          </div>
          <div>
            <DataTable
              className="rounded-none! border-x-0! border-b-0!"
              caption="Tasks seen by the Kyurem gateway"
              columns={columns}
              rows={rows}
              rowKey={(task) => task.task_id}
              onRowClick={(task) => setDrawerTask(task)}
              emptyTitle="No tasks match these filters"
              emptyDescription="Try a wider time range or clear the filters."
            />
            <div className="pagination flex-wrap border-t border-border px-5 py-4">
              <span className="mono" aria-live="polite">
                Page {shownPage + 1} of {pageCount}
              </span>
              <button
                type="button"
                className="button"
                disabled={shownPage === 0}
                onClick={() => setPage(Math.max(0, shownPage - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="button"
                disabled={shownPage + 1 >= pageCount}
                onClick={() => setPage(shownPage + 1)}
              >
                Next
              </button>
            </div>
          </div>
        </DashboardCard>
      )}

      {drawerTask ? (
        <TaskDrawer
          task={drawerTask}
          onClose={() => setDrawerTask(null)}
          onOpenFull={() => navigate(`/tasks/${encodeURIComponent(drawerTask.task_id)}`)}
        />
      ) : null}
    </div>
  );
}

function TaskDrawer({
  task,
  onClose,
  onOpenFull,
}: {
  task: Task;
  onClose: () => void;
  onOpenFull: () => void;
}) {
  return (
    <>
      <div className="drawer-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Task ${task.task_id}`}>
        <div className="drawer-head">
          <div className="tab-pair">
            <strong className="mono">{task.task_id}</strong>
            <small>Trace {task.trace_id}</small>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close task details">
            ✕
          </button>
        </div>
        <div className="badge-row">
          <StatusBadge label={task.status} tone={taskStatusTone(task.status)} />
        </div>
        <dl className="detail-grid">
          <div>
            <dt>Root caller</dt>
            <dd>{task.root_caller ?? "unknown"}</dd>
          </div>
          <div>
            <dt>Duration</dt>
            <dd className="mono">{formatDuration(task.duration_ms)}</dd>
          </div>
          <div>
            <dt>Cost</dt>
            <dd className="mono">{formatCost(task.cost_usd)}</dd>
          </div>
          <div>
            <dt>Agents</dt>
            <dd className="mono">{formatNumber(task.agents.length)}</dd>
          </div>
          <div>
            <dt>Started</dt>
            <dd>{formatDateTime(task.started_at)}</dd>
          </div>
        </dl>
        {task.error_message ? <p className="state-mono">{task.error_message}</p> : null}
        <div className="button-row">
          <button type="button" className="button button-primary" onClick={onOpenFull}>
            Open full trace
          </button>
          <Link className="button" to={`/tasks/${encodeURIComponent(task.task_id)}`}>
            Details page
          </Link>
        </div>
      </aside>
    </>
  );
}
