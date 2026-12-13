"use client";

import React, { useCallback, useEffect, useState } from "react";
import { X, Clock, Link2, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  CustomFieldDef,
  ProjectTask,
  UserRole,
} from "./types";

interface TaskDetailDrawerProps {
  projectId: string;
  task: ProjectTask;
  allTasks: ProjectTask[];
  customFields: CustomFieldDef[];
  role: UserRole;
  onClose: () => void;
  onUpdated: () => Promise<void>;
}

export function TaskDetailDrawer({
  projectId,
  task,
  allTasks,
  customFields,
  role,
  onClose,
  onUpdated,
}: TaskDetailDrawerProps) {
  const canManage = role === "admin" || role === "manager";
  const [links, setLinks] = useState<any[]>([]);
  const [workLogs, setWorkLogs] = useState<any[]>([]);
  const [watchers, setWatchers] = useState<any[]>([]);
  const [minutesSpent, setMinutesSpent] = useState("30");
  const [workNote, setWorkNote] = useState("");
  const [targetLinkId, setTargetLinkId] = useState("");
  const [linkType, setLinkType] = useState<"blocks" | "relates_to" | "duplicates">("blocks");
  const [cfValues, setCfValues] = useState<Record<string, string>>({});
  const [formulaOutputs, setFormulaOutputs] = useState<Record<string, number | null>>({});
  const [error, setError] = useState<string | null>(null);

  const childTasks = allTasks.filter((t) => t.parentTaskId === task.id);
  const doneChildren = childTasks.filter((c) => c.status === "completed").length;
  const childPct = childTasks.length > 0 ? Math.round((doneChildren / childTasks.length) * 100) : 0;

  const loadMeta = useCallback(async () => {
    const [linksRes, logsRes, watchRes] = await Promise.all([
      fetch(`/api/v1/tasks/${task.id}/links`).then((r) => r.json()).catch(() => null),
      fetch(`/api/v1/tasks/${task.id}/worklogs`).then((r) => r.json()).catch(() => null),
      fetch(`/api/v1/tasks/${task.id}/watchers`).then((r) => r.json()).catch(() => null),
    ]);
    if (linksRes?.success) setLinks(linksRes.data || []);
    if (logsRes?.success) setWorkLogs(logsRes.data || []);
    if (watchRes?.success) setWatchers(watchRes.data || []);
  }, [task.id]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  const handleLogWork = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch(`/api/v1/tasks/${task.id}/worklogs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        minutesSpent: Number(minutesSpent),
        note: workNote.trim() || null,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setError(json.error || "Failed to log work.");
      return;
    }
    setWorkNote("");
    await Promise.all([loadMeta(), onUpdated()]);
  };

  const handleAddLink = async () => {
    if (!targetLinkId) return;
    setError(null);
    const res = await fetch(`/api/v1/tasks/${task.id}/links`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetTaskId: targetLinkId, linkType }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setError(json.error || "Failed to add link.");
      return;
    }
    setTargetLinkId("");
    await loadMeta();
  };

  const handleSaveCustomFields = async () => {
    setError(null);
    const payload: Record<string, unknown> = {};
    for (const def of customFields) {
      if (def.fieldType === "formula") continue;
      const raw = cfValues[def.id];
      if (raw === undefined || raw === "") continue;
      if (def.fieldType === "number" || def.fieldType === "currency") {
        payload[def.id] = Number(raw);
      } else if (def.fieldType === "checkbox") {
        payload[def.id] = raw === "true";
      } else if (def.fieldType === "multi_select") {
        payload[def.id] = raw.split(",").map((s) => s.trim()).filter(Boolean);
      } else {
        payload[def.id] = raw;
      }
    }
    if (Object.keys(payload).length === 0) return;

    const res = await fetch(`/api/v1/projects/${projectId}/custom-fields`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId: task.id, values: payload }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setError(json.error || "Failed to save custom fields.");
      return;
    }
    if (json.data?.computedFormulas) {
      setFormulaOutputs(json.data.computedFormulas);
    }
  };

  const handleToggleWatch = async (watch: boolean) => {
    await fetch(`/api/v1/tasks/${task.id}/watchers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ watch }),
    });
    await loadMeta();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 h-full overflow-y-auto p-4 sm:p-6 shadow-2xl border-l border-slate-200 dark:border-slate-800 space-y-5 sm:space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs">
              {task.issueKey && (
                <span className="font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  {task.issueKey}
                </span>
              )}
              <span className="uppercase text-slate-500 font-semibold">
                {task.issueType || "task"}
              </span>
              <span className="text-slate-400">· {task.status.replace("_", " ")}</span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-1.5">
              {task.title}
            </h2>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {task.description && (
          <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap">
            {task.description}
          </p>
        )}

        {/* Watchers & Estimation summary */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3 text-xs">
          <div className="flex items-center gap-4">
            <span>
              Story Points: <strong>{task.storyPoints ?? "—"}</strong>
            </span>
            <span>
              Logged: <strong>{task.timeSpentMinutes || 0}m</strong>
            </span>
            <span>
              Watchers: <strong>{watchers.length}</strong>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => handleToggleWatch(true)}>
              <Eye className="h-3.5 w-3.5 mr-1" /> Watch
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleToggleWatch(false)}>
              <EyeOff className="h-3.5 w-3.5 mr-1" /> Unwatch
            </Button>
          </div>
        </div>

        {/* Child Issues Progress Rollup */}
        {childTasks.length > 0 && (
          <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Child Issues ({doneChildren}/{childTasks.length} completed)</span>
              <span>{childPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${childPct}%` }}
              />
            </div>
            <ul className="text-xs space-y-1 pt-1">
              {childTasks.map((c) => (
                <li key={c.id} className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>
                    {c.issueKey ? `${c.issueKey} ` : ""}
                    {c.title}
                  </span>
                  <span className="capitalize text-slate-400">{c.status.replace("_", " ")}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Custom Fields */}
        {customFields.length > 0 && (
          <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
            <h3 className="text-xs font-bold uppercase text-slate-500">Custom Fields</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {customFields.map((def) => (
                <div key={def.id} className="text-xs">
                  <label className="block font-medium text-slate-600 dark:text-slate-400 mb-1">
                    {def.name}
                  </label>
                  {def.fieldType === "formula" ? (
                    <div className="px-2.5 py-1.5 rounded bg-emerald-50 dark:bg-emerald-950/40 font-mono text-emerald-700 dark:text-emerald-300">
                      {formulaOutputs[def.fieldKey] !== undefined
                        ? String(formulaOutputs[def.fieldKey])
                        : `Formula: ${def.formulaExpr}`}
                    </div>
                  ) : def.fieldType === "dropdown" ? (
                    <select
                      value={cfValues[def.id] || ""}
                      onChange={(e) =>
                        setCfValues((p) => ({ ...p, [def.id]: e.target.value }))
                      }
                      className="w-full rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1.5"
                    >
                      <option value="">Select...</option>
                      {(def.options || []).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      type={
                        def.fieldType === "number" || def.fieldType === "currency"
                          ? "number"
                          : def.fieldType === "date"
                            ? "date"
                            : "text"
                      }
                      value={cfValues[def.id] || ""}
                      onChange={(e) =>
                        setCfValues((p) => ({ ...p, [def.id]: e.target.value }))
                      }
                    />
                  )}
                </div>
              ))}
            </div>
            <Button size="sm" onClick={handleSaveCustomFields}>
              Save Custom Fields & Evaluate Formulas
            </Button>
          </div>
        )}

        {/* Issue Links (DFS cycle checked) */}
        <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <h3 className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <Link2 className="h-3.5 w-3.5" /> Issue Links
          </h3>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              <select
                value={linkType}
                onChange={(e) => setLinkType(e.target.value as typeof linkType)}
                className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
              >
                <option value="blocks">blocks</option>
                <option value="relates_to">relates to</option>
                <option value="duplicates">duplicates</option>
              </select>
              <select
                value={targetLinkId}
                onChange={(e) => setTargetLinkId(e.target.value)}
                className="flex-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
              >
                <option value="">Choose target issue...</option>
                {allTasks
                  .filter((t) => t.id !== task.id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.issueKey ? `${t.issueKey} — ` : ""}
                      {t.title}
                    </option>
                  ))}
              </select>
              <Button size="sm" onClick={handleAddLink}>
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
          )}
          <div className="space-y-1 text-xs">
            {links.map((l) => (
              <div key={l.id} className="flex items-center justify-between py-1">
                <span>
                  <strong className="uppercase text-amber-600">{l.linkType.replace("_", " ")}</strong>{" "}
                  {l.targetIssueKey ? `${l.targetIssueKey} ` : ""}
                  {l.targetTitle || l.targetTaskId}
                </span>
                {canManage && (
                  <button
                    onClick={async () => {
                      await fetch(`/api/v1/tasks/${task.id}/links?linkId=${l.id}`, {
                        method: "DELETE",
                      });
                      await loadMeta();
                    }}
                    className="text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Work Logs */}
        <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
          <h3 className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" /> Time Tracking & Work Logs
          </h3>
          <form onSubmit={handleLogWork} className="flex flex-wrap gap-2">
            <Input
              type="number"
              min={1}
              value={minutesSpent}
              onChange={(e) => setMinutesSpent(e.target.value)}
              className="w-24"
              placeholder="Mins"
              required
            />
            <Input
              value={workNote}
              onChange={(e) => setWorkNote(e.target.value)}
              className="flex-1"
              placeholder="Work summary note..."
            />
            <Button size="sm" type="submit">
              Log Time
            </Button>
          </form>
          <div className="space-y-1 text-xs">
            {workLogs.map((w) => (
              <div key={w.id} className="flex items-center justify-between py-1">
                <span>
                  <strong>{w.minutesSpent}m</strong> by {w.userName || "Member"}
                  {w.note ? ` — ${w.note}` : ""}
                </span>
                {canManage && (
                  <button
                    onClick={async () => {
                      await fetch(`/api/v1/tasks/${task.id}/worklogs?logId=${w.id}`, {
                        method: "DELETE",
                      });
                      await Promise.all([loadMeta(), onUpdated()]);
                    }}
                    className="text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
