"use client";

import React, { useMemo, useState } from "react";
import { CalendarRange, ArrowRight } from "lucide-react";
import type { ProjectTask, UserRole } from "./types";

interface TimelineGanttViewProps {
  tasks: ProjectTask[];
  role: UserRole;
  onSelectTask: (task: ProjectTask) => void;
  onReschedule: (taskId: string, startDate: string, dueDate: string) => Promise<void>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function TimelineGanttView({
  tasks,
  role,
  onSelectTask,
  onReschedule,
}: TimelineGanttViewProps) {
  const canManage = role === "admin" || role === "manager";
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const timelineRange = useMemo(() => {
    const now = new Date();
    let minMs = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    let maxMs = minMs + 30 * DAY_MS;

    for (const t of tasks) {
      const s = t.startDate ? new Date(t.startDate).getTime() : null;
      const e = t.dueDate ? new Date(t.dueDate).getTime() : null;
      if (s && s < minMs) minMs = s - 2 * DAY_MS;
      if (e && e > maxMs) maxMs = e + 2 * DAY_MS;
      if (s && s > maxMs) maxMs = s + 7 * DAY_MS;
    }
    const totalDays = Math.max(14, Math.ceil((maxMs - minMs) / DAY_MS));
    return { minMs, totalDays };
  }, [tasks]);

  const rows = useMemo(() => {
    return tasks.map((t, index) => {
      const startMs = t.startDate
        ? new Date(t.startDate).getTime()
        : t.dueDate
          ? new Date(t.dueDate).getTime() - 3 * DAY_MS
          : timelineRange.minMs + index * DAY_MS;
      const endMs = t.dueDate
        ? Math.max(startMs + DAY_MS, new Date(t.dueDate).getTime())
        : startMs + 3 * DAY_MS;
      const leftPct = Math.max(
        0,
        Math.min(92, ((startMs - timelineRange.minMs) / (timelineRange.totalDays * DAY_MS)) * 100)
      );
      const widthPct = Math.max(
        4,
        Math.min(100 - leftPct, ((endMs - startMs) / (timelineRange.totalDays * DAY_MS)) * 100)
      );
      return { task: t, index, startMs, endMs, leftPct, widthPct };
    });
  }, [tasks, timelineRange]);

  const rowMap = useMemo(() => new Map(rows.map((r) => [r.task.id, r])), [rows]);

  const shiftDays = async (t: ProjectTask, deltaDays: number) => {
    if (!canManage) return;
    const baseStart = t.startDate
      ? new Date(t.startDate)
      : t.dueDate
        ? new Date(new Date(t.dueDate).getTime() - 3 * DAY_MS)
        : new Date();
    const baseEnd = t.dueDate
      ? new Date(t.dueDate)
      : new Date(baseStart.getTime() + 3 * DAY_MS);

    const nextStart = new Date(baseStart.getTime() + deltaDays * DAY_MS).toISOString();
    const nextEnd = new Date(baseEnd.getTime() + deltaDays * DAY_MS).toISOString();
    await onReschedule(t.id, nextStart, nextEnd);
  };

  const svgHeight = Math.max(120, rows.length * 44);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 sm:p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <CalendarRange className="h-4 w-4 text-indigo-600 shrink-0" />
          Project Timeline / Gantt ({timelineRange.totalDays} days)
        </div>
        {canManage && (
          <span className="text-[11px] sm:text-xs text-slate-500">
            Drag bar to target day bucket or use +/- 2d shift buttons to reschedule
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500">
          No issues to render on timeline yet.
        </div>
      ) : (
        <div className="relative overflow-x-auto pb-1">
          <div className="min-w-[560px] sm:min-w-[720px] grid grid-cols-[155px_1fr] sm:grid-cols-[240px_1fr] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {/* Left column labels */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
              {rows.map((r) => (
                <div
                  key={r.task.id}
                  className="h-[44px] px-3 flex items-center justify-between gap-2 text-xs"
                >
                  <button
                    onClick={() => onSelectTask(r.task)}
                    className="truncate text-left font-medium text-slate-800 dark:text-slate-200 hover:text-indigo-600"
                  >
                    {r.task.issueKey ? `${r.task.issueKey} ` : ""}
                    {r.task.title}
                  </button>
                  {canManage && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => shiftDays(r.task, -2)}
                        className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px]"
                        title="Shift earlier 2 days"
                      >
                        -2d
                      </button>
                      <button
                        type="button"
                        onClick={() => shiftDays(r.task, 2)}
                        className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px]"
                        title="Shift later 2 days"
                      >
                        +2d
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Right Gantt canvas with SVG dependency arrows */}
            <div
              className="relative bg-white dark:bg-slate-900"
              style={{ height: svgHeight }}
              onDragOver={(e) => {
                if (canManage) e.preventDefault();
              }}
              onDrop={async (e) => {
                if (!canManage || !draggingId) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const dropMs = timelineRange.minMs + ratio * timelineRange.totalDays * DAY_MS;
                const found = rowMap.get(draggingId);
                if (found) {
                  const duration = Math.max(DAY_MS, found.endMs - found.startMs);
                  await onReschedule(
                    found.task.id,
                    new Date(dropMs).toISOString(),
                    new Date(dropMs + duration).toISOString()
                  );
                }
                setDraggingId(null);
              }}
            >
              {/* Dependency connector lines */}
              <svg
                className="absolute inset-0 w-full h-full pointer-events-none"
                viewBox={`0 0 1000 ${svgHeight}`}
                preserveAspectRatio="none"
              >
                {rows.flatMap((r) =>
                  (r.task.dependencyTaskIds || []).map((depId) => {
                    const prereq = rowMap.get(depId);
                    if (!prereq) return null;
                    const x1 = ((prereq.leftPct + prereq.widthPct) / 100) * 1000;
                    const y1 = prereq.index * 44 + 22;
                    const x2 = (r.leftPct / 100) * 1000;
                    const y2 = r.index * 44 + 22;
                    return (
                      <path
                        key={`${depId}->${r.task.id}`}
                        d={`M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="2"
                        strokeDasharray="4 3"
                      />
                    );
                  })
                )}
              </svg>

              {/* Task bars */}
              {rows.map((r) => (
                <div
                  key={r.task.id}
                  className="h-[44px] border-b border-slate-100 dark:border-slate-800/70 relative flex items-center"
                >
                  <div
                    draggable={canManage}
                    onDragStart={() => setDraggingId(r.task.id)}
                    onClick={() => onSelectTask(r.task)}
                    style={{ left: `${r.leftPct}%`, width: `${r.widthPct}%` }}
                    className={`absolute h-7 rounded-lg px-2 flex items-center justify-between text-[11px] font-medium cursor-pointer shadow-xs transition-all ${
                      r.task.status === "completed"
                        ? "bg-emerald-500 text-white"
                        : r.task.status === "in_progress"
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-600 text-white"
                    }`}
                    title={`${r.task.title} (${new Date(r.startMs).toLocaleDateString()} - ${new Date(r.endMs).toLocaleDateString()})`}
                  >
                    <span className="truncate">{r.task.issueKey || r.task.title}</span>
                    <ArrowRight className="h-3 w-3 shrink-0 opacity-75" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
