"use client";

import React, { useMemo, useState } from "react";
import { Play, CheckCircle2, Plus, ArrowUp, ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ProjectTask, SprintItem, UserRole } from "./types";

interface BacklogSprintsViewProps {
  projectId: string;
  tasks: ProjectTask[];
  sprints: SprintItem[];
  role: UserRole;
  onRefresh: () => Promise<void>;
  onSelectTask: (task: ProjectTask) => void;
}

export function BacklogSprintsView({
  projectId,
  tasks,
  sprints,
  role,
  onRefresh,
  onSelectTask,
}: BacklogSprintsViewProps) {
  const canManage = role === "admin" || role === "manager";
  const [newSprintName, setNewSprintName] = useState("");
  const [newSprintGoal, setNewSprintGoal] = useState("");
  const [newSprintCap, setNewSprintCap] = useState("");
  const [carryOverTarget, setCarryOverTarget] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const backlogTasks = useMemo(
    () =>
      tasks
        .filter((t) => !t.sprintId)
        .sort((a, b) => (a.backlogRank || 0) - (b.backlogRank || 0)),
    [tasks]
  );

  const tasksBySprint = useMemo(() => {
    const map = new Map<string, ProjectTask[]>();
    for (const s of sprints) map.set(s.id, []);
    for (const t of tasks) {
      if (t.sprintId && map.has(t.sprintId)) {
        map.get(t.sprintId)!.push(t);
      }
    }
    return map;
  }, [tasks, sprints]);

  const handleCreateSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSprintName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/sprints`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newSprintName.trim(),
          goal: newSprintGoal.trim() || null,
          capacityPoints: newSprintCap ? Number(newSprintCap) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to create sprint.");
        return;
      }
      setNewSprintName("");
      setNewSprintGoal("");
      setNewSprintCap("");
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleSprintAction = async (
    action: "start" | "complete",
    sprintId: string
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/sprints`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "complete"
            ? { action, sprintId, targetSprintId: carryOverTarget || null }
            : { action, sprintId }
        ),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || `Failed to ${action} sprint.`);
        return;
      }
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const moveTask = async (
    taskId: string,
    targetSprintId: string | null,
    prevTaskId?: string | null,
    nextTaskId?: string | null
  ) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/backlog/reorder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, targetSprintId, prevTaskId, nextTaskId }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to update sprint/backlog assignment.");
        return;
      }
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const plannedSprints = sprints.filter((s) => s.state === "planned");

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {canManage && (
        <form
          onSubmit={handleCreateSprint}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[180px]">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Sprint Name
            </label>
            <Input
              value={newSprintName}
              onChange={(e) => setNewSprintName(e.target.value)}
              placeholder="Sprint 14 - Checkout Reliability"
              required
            />
          </div>
          <div className="flex-1 min-w-[180px]">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Sprint Goal
            </label>
            <Input
              value={newSprintGoal}
              onChange={(e) => setNewSprintGoal(e.target.value)}
              placeholder="Zero P1 incidents in payment path"
            />
          </div>
          <div className="w-28">
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Capacity (pts)
            </label>
            <Input
              type="number"
              min={0}
              value={newSprintCap}
              onChange={(e) => setNewSprintCap(e.target.value)}
              placeholder="40"
            />
          </div>
          <Button type="submit" disabled={busy}>
            <Plus className="h-4 w-4 mr-1" />
            Create Sprint
          </Button>
        </form>
      )}

      {/* Sprints list */}
      {sprints.map((s) => {
        const sTasks = tasksBySprint.get(s.id) || [];
        const totalPts = sTasks.reduce((sum, t) => sum + (t.storyPoints || 0), 0);
        const donePts = sTasks
          .filter((t) => t.status === "completed")
          .reduce((sum, t) => sum + (t.storyPoints || 0), 0);

        return (
          <div
            key={s.id}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
                    {s.name}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                      s.state === "active"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : s.state === "completed"
                          ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          : "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                    }`}
                  >
                    {s.state}
                  </span>
                  <span className="text-xs text-slate-500">
                    {donePts}/{totalPts} pts {s.capacityPoints ? `(cap ${s.capacityPoints})` : ""}
                  </span>
                </div>
                {s.goal && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Goal: {s.goal}
                  </p>
                )}
              </div>

              {canManage && s.state === "planned" && (
                <Button
                  size="sm"
                  onClick={() => handleSprintAction("start", s.id)}
                  disabled={busy}
                >
                  <Play className="h-3.5 w-3.5 mr-1" />
                  Start Sprint
                </Button>
              )}

              {canManage && s.state === "active" && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={carryOverTarget}
                    onChange={(e) => setCarryOverTarget(e.target.value)}
                    className="text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1"
                  >
                    <option value="">Move unfinished to Backlog</option>
                    {plannedSprints.map((ps) => (
                      <option key={ps.id} value={ps.id}>
                        Carry over to {ps.name}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    onClick={() => handleSprintAction("complete", s.id)}
                    disabled={busy}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                    Complete Sprint
                  </Button>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800">
              {sTasks.length === 0 ? (
                <p className="py-3 text-xs text-slate-400">No issues in this sprint.</p>
              ) : (
                sTasks.map((t) => (
                  <div
                    key={t.id}
                    className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <button
                      onClick={() => onSelectTask(t)}
                      className="text-left font-medium text-slate-800 dark:text-slate-200 hover:text-indigo-600 flex items-center gap-2"
                    >
                      {t.issueKey && (
                        <span className="font-mono text-[11px] text-slate-500">
                          {t.issueKey}
                        </span>
                      )}
                      <span>{t.title}</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px]">
                        {t.storyPoints ?? 0} pts
                      </span>
                      {canManage && s.state !== "completed" && (
                        <button
                          onClick={() => moveTask(t.id, null)}
                          className="text-[11px] text-slate-500 hover:text-rose-600"
                        >
                          Backlog
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        );
      })}

      {/* Backlog section */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
            Product Backlog ({backlogTasks.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {backlogTasks.map((t, idx) => (
            <div
              key={t.id}
              className="py-2.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs"
            >
              <button
                onClick={() => onSelectTask(t)}
                className="text-left font-medium text-slate-800 dark:text-slate-200 hover:text-indigo-600 flex items-center gap-2 min-w-0"
              >
                {t.issueKey && (
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    {t.issueKey}
                  </span>
                )}
                <span className="break-words">{t.title}</span>
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {canManage && (
                  <>
                    <button
                      disabled={idx === 0 || busy}
                      onClick={() =>
                        moveTask(
                          t.id,
                          null,
                          idx >= 2 ? backlogTasks[idx - 2].id : null,
                          backlogTasks[idx - 1].id
                        )
                      }
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                      title="Move up"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      disabled={idx === backlogTasks.length - 1 || busy}
                      onClick={() =>
                        moveTask(
                          t.id,
                          null,
                          backlogTasks[idx + 1].id,
                          idx + 2 < backlogTasks.length ? backlogTasks[idx + 2].id : null
                        )
                      }
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                      title="Move down"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    {sprints
                      .filter((s) => s.state !== "completed")
                      .map((s) => (
                        <button
                          key={s.id}
                          disabled={busy}
                          onClick={() => moveTask(t.id, s.id)}
                          className="px-2 py-1 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-medium"
                        >
                          + {s.name}
                        </button>
                      ))}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
