"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeft,
  Bookmark,
  Calendar,
  CalendarRange,
  Kanban,
  ListChecks,
  Plus,
  Settings,
  Table2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchWithSession } from "@/lib/http/authFetch";
import { subscribeRealtimeChannel } from "@/infrastructure/supabase/supabaseClient";
import type {
  IssueType,
  ProjectDetailBundle,
  ProjectSavedView,
  ProjectTask,
  SprintItem,
  TaskPriority,
  TaskStatus,
  UserRole,
} from "./types";

const ListTableView = dynamic(
  () => import("./ListTableView").then((m) => m.ListTableView),
  { ssr: false }
);
const CalendarView = dynamic(
  () => import("./CalendarView").then((m) => m.CalendarView),
  { ssr: false }
);
const TimelineGanttView = dynamic(
  () => import("./TimelineGanttView").then((m) => m.TimelineGanttView),
  { ssr: false }
);
const BacklogSprintsView = dynamic(
  () => import("./BacklogSprintsView").then((m) => m.BacklogSprintsView),
  { ssr: false }
);
const ProjectSettingsPanel = dynamic(
  () => import("./ProjectSettingsPanel").then((m) => m.ProjectSettingsPanel),
  { ssr: false }
);
const ImportWizardModal = dynamic(
  () => import("./ImportWizardModal").then((m) => m.ImportWizardModal),
  { ssr: false }
);
const TaskDetailDrawer = dynamic(
  () => import("./TaskDetailDrawer").then((m) => m.TaskDetailDrawer),
  { ssr: false }
);

type TabId = "board" | "list" | "calendar" | "timeline" | "backlog" | "settings";

interface ProjectWorkspaceProps {
  projectId: string;
  role: UserRole;
  backPath: string;
}

export function ProjectWorkspace({
  projectId,
  role,
  backPath,
}: ProjectWorkspaceProps) {
  const canManage = role === "admin" || role === "manager";

  const [detail, setDetail] = useState<ProjectDetailBundle | null>(null);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [sprints, setSprints] = useState<SprintItem[]>([]);
  const [views, setViews] = useState<ProjectSavedView[]>([]);
  const [activeTab, setActiveTab] = useState<TabId>("board");
  const [groupBy, setGroupBy] = useState<"status" | "priority" | "issue_type" | "sprint" | "none">("none");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedTask, setSelectedTask] = useState<ProjectTask | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showNewIssue, setShowNewIssue] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<IssueType>("task");
  const [newPriority, setNewPriority] = useState<TaskPriority>("medium");
  const [newParentId, setNewParentId] = useState("");
  const [newSprintId, setNewSprintId] = useState("");
  const [newPoints, setNewPoints] = useState("");
  const [newDueDate, setNewDueDate] = useState("");
  const [newViewName, setNewViewName] = useState("");

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [projRes, tasksRes, sprintsRes, viewsRes] = await Promise.all([
        fetchWithSession(`/api/v1/projects/${projectId}`),
        fetchWithSession(`/api/v1/tasks?projectId=${projectId}&limit=500`),
        fetchWithSession(`/api/v1/projects/${projectId}/sprints`),
        fetchWithSession(`/api/v1/projects/${projectId}/views`),
      ]);
      const [projJson, tasksJson, sprintsJson, viewsJson] = await Promise.all([
        projRes.json(),
        tasksRes.json(),
        sprintsRes.json(),
        viewsRes.json(),
      ]);

      if (!projRes.ok || !projJson.success) {
        setError(projJson.error || "Failed to load project workspace.");
        return;
      }
      setDetail(projJson.data);
      if (tasksJson?.success) {
        const taskList = Array.isArray(tasksJson.data)
          ? tasksJson.data
          : tasksJson.data?.tasks || [];
        setTasks(taskList);
      }
      if (sprintsJson?.success) setSprints(sprintsJson.data || []);
      if (viewsJson?.success) setViews(viewsJson.data || []);
    } catch {
      setError("Network error loading project workspace.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    return subscribeRealtimeChannel((supabase) =>
      supabase
        .channel(`project-sync-${projectId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "tasks" },
          () => loadAll()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "sprints" },
          () => loadAll()
        )
        .subscribe()
    );
  }, [projectId, loadAll]);

  const handleInlineUpdate = async (taskId: string, patch: Record<string, unknown>) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Update failed.");
        return;
      }
      await loadAll();
    } catch {
      setError("Network error updating task.");
    }
  };

  const handleCreateIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setError(null);
    try {
      const res = await fetch("/api/v1/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          projectId,
          issueType: newType,
          priority: newPriority,
          parentTaskId: newParentId || null,
          sprintId: newSprintId || null,
          storyPoints: newPoints ? Number(newPoints) : null,
          dueDate: newDueDate ? new Date(newDueDate).toISOString() : null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to create issue.");
        return;
      }
      setNewTitle("");
      setNewParentId("");
      setNewPoints("");
      setShowNewIssue(false);
      await loadAll();
    } catch {
      setError("Network error creating issue.");
    }
  };

  const handleSaveCurrentView = async () => {
    if (!newViewName.trim() || activeTab === "backlog" || activeTab === "settings") return;
    setError(null);
    try {
      const res = await fetch(`/api/v1/projects/${projectId}/views`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newViewName.trim(),
          viewType: activeTab,
          isShared: canManage,
          config: { groupBy },
        }),
      });
      if (res.ok) {
        setNewViewName("");
        await loadAll();
      } else {
        const json = await res.json().catch(() => ({}));
        setError(json?.error || "Failed to save view.");
      }
    } catch {
      setError("Network error saving view.");
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-12 w-64 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 p-6 text-sm text-rose-700 dark:text-rose-300">
        {error || "Project could not be loaded."}
      </div>
    );
  }

  const statuses: TaskStatus[] = ["pending", "in_progress", "in_review", "completed"];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href={backPath}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 text-xs font-bold">
                {detail.project.key}
              </span>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                {detail.project.name}
              </h1>
            </div>
            {detail.project.description && (
              <p className="text-xs text-slate-500 mt-0.5">{detail.project.description}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {views.length > 0 && (
            <select
              onChange={(e) => {
                const v = views.find((vw) => vw.id === e.target.value);
                if (v) {
                  setActiveTab(v.viewType);
                  if (v.config?.groupBy && v.config.groupBy !== "assignee") {
                    setGroupBy(v.config.groupBy);
                  }
                }
              }}
              defaultValue=""
              className="text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2"
            >
              <option value="">Saved Views ({views.length})</option>
              {views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.viewType})
                </option>
              ))}
            </select>
          )}
          {canManage && (
            <Button onClick={() => setShowNewIssue(true)}>
              <Plus className="h-4 w-4 mr-1.5" />
              New Issue
            </Button>
          )}
        </div>
      </div>

      {/* Role-based simple guide */}
      <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
        <span className="font-semibold">How this project works ({role}): </span>
        {role === "admin"
          ? "Create tasks and sprints, manage project settings, and track team progress across Board, List, Calendar, and Timeline views."
          : role === "manager"
            ? "Plan sprints, add tasks or bugs, assign teammates, and review progress across views."
            : "Click any task to view details, update your progress (To Do → In Progress → In Review → Done), log hours, or check sprint dates."}
      </div>

      {/* Tabs + Save View control */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: "board", label: "Board", icon: Kanban },
            { id: "list", label: "List / Table", icon: Table2 },
            { id: "calendar", label: "Calendar", icon: Calendar },
            { id: "timeline", label: "Timeline", icon: CalendarRange },
            { id: "backlog", label: "Sprints & Backlog", icon: ListChecks },
            ...(canManage ? [{ id: "settings", label: "Settings & Import", icon: Settings }] : []),
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabId)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  activeTab === tab.id
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab !== "backlog" && activeTab !== "settings" && (
          <div className="flex w-full sm:w-auto items-center gap-1.5">
            <Input
              placeholder="Save view as..."
              value={newViewName}
              onChange={(e) => setNewViewName(e.target.value)}
              className="h-8 flex-1 sm:w-40 text-xs"
            />
            <Button size="sm" variant="outline" onClick={handleSaveCurrentView} className="shrink-0">
              <Bookmark className="h-3.5 w-3.5 mr-1" />
              Save
            </Button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Board View */}
      {activeTab === "board" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {statuses.map((st) => {
            const colTasks = tasks.filter((t) => t.status === st);
            return (
              <div
                key={st}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 px-1">
                  <span>{st.replace("_", " ")}</span>
                  <span>{colTasks.length}</span>
                </div>
                <div className="space-y-2">
                  {colTasks.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => setSelectedTask(t)}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 cursor-pointer hover:border-indigo-400 transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {t.issueKey || "TASK"}
                        </span>
                        <span className="capitalize text-slate-400">
                          {t.issueType || "task"} · {t.priority}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        {t.title}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>{t.storyPoints !== null && t.storyPoints !== undefined ? `${t.storyPoints} pts` : ""}</span>
                        <span>{t.dueDate ? new Date(t.dueDate).toLocaleDateString() : ""}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeTab === "list" && (
        <ListTableView
          tasks={tasks}
          sprints={sprints}
          role={role}
          groupBy={groupBy}
          onGroupByChange={setGroupBy}
          onSelectTask={setSelectedTask}
          onInlineUpdate={handleInlineUpdate}
          onBulkComplete={loadAll}
        />
      )}

      {activeTab === "calendar" && (
        <CalendarView tasks={tasks} onSelectTask={setSelectedTask} />
      )}

      {activeTab === "timeline" && (
        <TimelineGanttView
          tasks={tasks}
          role={role}
          onSelectTask={setSelectedTask}
          onReschedule={(taskId, startDate, dueDate) =>
            handleInlineUpdate(taskId, { startDate, dueDate })
          }
        />
      )}

      {activeTab === "backlog" && (
        <BacklogSprintsView
          projectId={projectId}
          tasks={tasks}
          sprints={sprints}
          role={role}
          onRefresh={loadAll}
          onSelectTask={setSelectedTask}
        />
      )}

      {activeTab === "settings" && (
        <ProjectSettingsPanel
          projectId={projectId}
          detail={detail}
          role={role}
          onRefresh={loadAll}
          onOpenImport={() => setShowImport(true)}
        />
      )}

      {/* New Issue Modal */}
      {showNewIssue && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateIssue}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Create Issue in {detail.project.key}
              </h2>
              <button
                type="button"
                onClick={() => setShowNewIssue(false)}
                className="text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <Input
              placeholder="Issue summary title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">Issue Type</label>
                <select
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as IssueType)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-2"
                >
                  <option value="epic">Epic</option>
                  <option value="story">Story</option>
                  <option value="task">Task</option>
                  <option value="bug">Bug</option>
                  <option value="subtask">Subtask</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Priority</label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-2"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Parent Issue</label>
                <select
                  value={newParentId}
                  onChange={(e) => setNewParentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-2"
                >
                  <option value="">None</option>
                  {tasks
                    .filter((t) => t.issueType !== "subtask")
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.issueKey ? `${t.issueKey} — ` : ""}
                        {t.title}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Sprint</label>
                <select
                  value={newSprintId}
                  onChange={(e) => setNewSprintId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2.5 py-2"
                >
                  <option value="">Backlog</option>
                  {sprints
                    .filter((s) => s.state !== "completed")
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Story Points</label>
                <Input
                  type="number"
                  min={0}
                  value={newPoints}
                  onChange={(e) => setNewPoints(e.target.value)}
                  placeholder="3"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Due Date</label>
                <Input
                  type="date"
                  value={newDueDate}
                  onChange={(e) => setNewDueDate(e.target.value)}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowNewIssue(false)}>
                Cancel
              </Button>
              <Button type="submit">Create Issue</Button>
            </div>
          </form>
        </div>
      )}

      {showImport && (
        <ImportWizardModal
          projectId={projectId}
          onClose={() => setShowImport(false)}
          onImported={loadAll}
        />
      )}

      {selectedTask && (
        <TaskDetailDrawer
          projectId={projectId}
          task={selectedTask}
          allTasks={tasks}
          customFields={detail.customFields}
          role={role}
          onClose={() => setSelectedTask(null)}
          onUpdated={loadAll}
        />
      )}
    </div>
  );
}
