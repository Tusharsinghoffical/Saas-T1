"use client";

import React, { useMemo, useState } from "react";
import { ArrowUpDown, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ProjectTask, SprintItem, TaskPriority, TaskStatus, UserRole } from "./types";

interface ListTableViewProps {
  tasks: ProjectTask[];
  sprints: SprintItem[];
  role: UserRole;
  groupBy: "status" | "priority" | "issue_type" | "sprint" | "none";
  onGroupByChange: (g: "status" | "priority" | "issue_type" | "sprint" | "none") => void;
  onSelectTask: (task: ProjectTask) => void;
  onInlineUpdate: (taskId: string, patch: Record<string, unknown>) => Promise<void>;
  onBulkComplete: () => Promise<void>;
}

const PRIORITY_ORDER: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export function ListTableView({
  tasks,
  sprints,
  role,
  groupBy,
  onGroupByChange,
  onSelectTask,
  onInlineUpdate,
  onBulkComplete,
}: ListTableViewProps) {
  const canManage = role === "admin" || role === "manager";
  const [sortBy, setSortBy] = useState<"issue_key" | "priority" | "due_date" | "story_points">("issue_key");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<TaskStatus | "">("");
  const [bulkPriority, setBulkPriority] = useState<TaskPriority | "">("");
  const [bulkBusy, setBulkBusy] = useState(false);

  const sprintNameMap = useMemo(
    () => new Map(sprints.map((s) => [s.id, s.name])),
    [sprints]
  );

  const sortedTasks = useMemo(() => {
    const copy = [...tasks];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortBy === "priority") {
        cmp = (PRIORITY_ORDER[a.priority] || 0) - (PRIORITY_ORDER[b.priority] || 0);
      } else if (sortBy === "story_points") {
        cmp = (a.storyPoints || 0) - (b.storyPoints || 0);
      } else if (sortBy === "due_date") {
        cmp = (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
      } else {
        cmp = (a.issueKey || a.title).localeCompare(b.issueKey || b.title);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [tasks, sortBy, sortDir]);

  const groups = useMemo(() => {
    if (groupBy === "none") {
      return [{ label: `All Issues (${sortedTasks.length})`, items: sortedTasks }];
    }
    const map = new Map<string, ProjectTask[]>();
    for (const t of sortedTasks) {
      let key = "Other";
      if (groupBy === "status") key = t.status.replace("_", " ");
      else if (groupBy === "priority") key = t.priority;
      else if (groupBy === "issue_type") key = t.issueType || "task";
      else if (groupBy === "sprint") key = t.sprintId ? sprintNameMap.get(t.sprintId) || "Sprint" : "Backlog";
      const list = map.get(key) || [];
      list.push(t);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([label, items]) => ({
      label: `${label} (${items.length})`,
      items,
    }));
  }, [sortedTasks, groupBy, sprintNameMap]);

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyBulkUpdate = async () => {
    if (selectedIds.size === 0) return;
    const updates: Record<string, unknown> = {};
    if (bulkStatus) updates.status = bulkStatus;
    if (bulkPriority) updates.priority = bulkPriority;
    if (Object.keys(updates).length === 0) return;

    setBulkBusy(true);
    try {
      const res = await fetch("/api/v1/tasks/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskIds: Array.from(selectedIds),
          action: "update",
          updates,
        }),
      });
      if (res.ok) {
        setSelectedIds(new Set());
        setBulkStatus("");
        setBulkPriority("");
        await onBulkComplete();
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const applyBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    setBulkBusy(true);
    try {
      const res = await fetch("/api/v1/tasks/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskIds: Array.from(selectedIds),
          action: "delete",
        }),
      });
      if (res.ok) {
        setSelectedIds(new Set());
        await onBulkComplete();
      }
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-medium mr-1">Group by:</span>
          {(["none", "status", "priority", "issue_type", "sprint"] as const).map((g) => (
            <button
              key={g}
              onClick={() => onGroupByChange(g)}
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium capitalize transition-colors ${
                groupBy === g
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
              }`}
            >
              {g.replace("_", " ")}
            </button>
          ))}
        </div>
      </div>

      {canManage && selectedIds.size > 0 && (
        <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/40 px-4 py-2.5 flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            {selectedIds.size} selected
          </span>
          <select
            value={bulkStatus}
            onChange={(e) => setBulkStatus(e.target.value as TaskStatus | "")}
            className="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
          >
            <option value="">Set status...</option>
            <option value="pending">Pending</option>
            <option value="in_progress">In Progress</option>
            <option value="in_review">In Review</option>
            <option value="completed">Completed</option>
          </select>
          <select
            value={bulkPriority}
            onChange={(e) => setBulkPriority(e.target.value as TaskPriority | "")}
            className="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
          >
            <option value="">Set priority...</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <Button size="sm" onClick={applyBulkUpdate} disabled={bulkBusy}>
            Apply Bulk Update
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={applyBulkDelete}
            disabled={bulkBusy}
            className="text-rose-600 border-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5 mr-1" />
            Delete Selected
          </Button>
        </div>
      )}

      {groups.map((grp) => (
        <div
          key={grp.label}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
        >
          <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            {grp.label}
          </div>

          {/* Mobile Card List (clean touch cards on narrow phones) */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 sm:hidden">
            {grp.items.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-400">No issues in this group.</p>
            ) : (
              grp.items.map((t) => (
                <div key={t.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      onClick={() => onSelectTask(t)}
                      className="text-left flex-1 min-w-0 font-semibold text-xs text-slate-900 dark:text-white hover:text-indigo-600"
                    >
                      {t.issueKey && (
                        <span className="mr-1.5 font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {t.issueKey}
                        </span>
                      )}
                      <span className="break-words">{t.title}</span>
                    </button>
                    {canManage && (
                      <input
                        type="checkbox"
                        checked={selectedIds.has(t.id)}
                        onChange={() => toggleSelect(t.id)}
                        aria-label={`Select ${t.issueKey || t.title}`}
                        className="mt-0.5 shrink-0"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <select
                      value={t.status}
                      onChange={(e) => onInlineUpdate(t.id, { status: e.target.value })}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In Progress</option>
                      <option value="in_review">In Review</option>
                      <option value="completed">Completed</option>
                    </select>
                    <select
                      disabled={!canManage}
                      value={t.priority}
                      onChange={(e) => onInlineUpdate(t.id, { priority: e.target.value })}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs disabled:opacity-70"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                    <span className="text-slate-500 capitalize">
                      {t.issueType || "task"} · {t.storyPoints ?? 0} pts
                    </span>
                    {t.dueDate && (
                      <span className="text-slate-400">
                        Due {new Date(t.dueDate).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Tablet & Laptop Table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  {canManage && <th className="py-2.5 px-3 w-8" />}
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort("issue_key")}>
                    <span className="inline-flex items-center gap-1">
                      Key & Issue <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort("priority")}>
                    <span className="inline-flex items-center gap-1">
                      Priority <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort("story_points")}>
                    <span className="inline-flex items-center gap-1">
                      Pts <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </th>
                  <th className="py-2.5 px-3 cursor-pointer" onClick={() => toggleSort("due_date")}>
                    <span className="inline-flex items-center gap-1">
                      Due Date <ArrowUpDown className="h-3 w-3" />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {grp.items.map((t) => (
                  <tr
                    key={t.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    {canManage && (
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(t.id)}
                          onChange={() => toggleSelect(t.id)}
                          aria-label={`Select ${t.issueKey || t.title}`}
                        />
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      <button
                        onClick={() => onSelectTask(t)}
                        className="text-left flex items-center gap-2 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium"
                      >
                        {t.issueKey && (
                          <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {t.issueKey}
                          </span>
                        )}
                        <span className="text-slate-900 dark:text-white">{t.title}</span>
                      </button>
                    </td>
                    <td className="py-2.5 px-3 capitalize text-slate-500">
                      {t.issueType || "task"}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        value={t.status}
                        onChange={(e) => onInlineUpdate(t.id, { status: e.target.value })}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                      >
                        <option value="pending">Pending</option>
                        <option value="in_progress">In Progress</option>
                        <option value="in_review">In Review</option>
                        <option value="completed">Completed</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={!canManage}
                        value={t.priority}
                        onChange={(e) => onInlineUpdate(t.id, { priority: e.target.value })}
                        className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs disabled:opacity-70"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="number"
                        disabled={!canManage}
                        min={0}
                        max={1000}
                        defaultValue={t.storyPoints ?? ""}
                        onBlur={(e) => {
                          const v = e.target.value === "" ? null : Number(e.target.value);
                          if (v !== (t.storyPoints ?? null)) {
                            onInlineUpdate(t.id, { storyPoints: v });
                          }
                        }}
                        className="w-16 rounded border border-slate-200 dark:border-slate-700 bg-transparent px-1.5 py-1 text-xs"
                      />
                    </td>
                    <td className="py-2.5 px-3 text-slate-500">
                      {t.dueDate ? new Date(t.dueDate).toLocaleDateString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
