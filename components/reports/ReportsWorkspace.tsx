"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { fetchWithSession } from "@/lib/http/authFetch";
import {
  BarChart3,
  Download,
  Clock,
  Users,
  ShieldAlert,
  Bookmark,
  Bell,
  Trash2,
  TrendingUp,
  Layers,
  RefreshCw,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";

interface ReportsWorkspaceProps {
  role: "admin" | "manager" | "employee";
}

const SELECT_CLS =
  "w-full sm:w-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/30";

export function ReportsWorkspace({ role }: ReportsWorkspaceProps) {
  const canShare = role === "admin" || role === "manager";
  const [agile, setAgile] = useState<any>(null);
  const [flowData, setFlowData] = useState<any>(null);
  const [selectedSprintId, setSelectedSprintId] = useState<string>("");
  const [progressMode, setProgressMode] = useState<"burndown" | "burnup">("burndown");

  const [savedReports, setSavedReports] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [customRows, setCustomRows] = useState<Array<{ group: string; value: number }>>([]);
  const [groupBy, setGroupBy] = useState<"status" | "priority" | "issueType" | "projectId">("status");
  const [metric, setMetric] = useState<"count" | "storyPoints" | "timeSpentMinutes">("count");
  const [reportName, setReportName] = useState("");
  const [flagDisabled, setFlagDisabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(async (sprintOverride?: string) => {
    setLoading(true);
    setError(null);
    const activeSprint = sprintOverride ?? selectedSprintId;
    const agileUrl = activeSprint
      ? `/api/v1/reports/agile?sprintId=${encodeURIComponent(activeSprint)}`
      : "/api/v1/reports/agile";

    try {
      const [agRes, flRes, cuRes, scRes] = await Promise.all([
        fetchWithSession(agileUrl, { cache: "no-store" }),
        fetchWithSession("/api/v1/reports/flow", { cache: "no-store" }),
        fetchWithSession("/api/v1/reports/custom", { cache: "no-store" }),
        fetchWithSession("/api/v1/reports/schedules", { cache: "no-store" }),
      ]);
      const parseSafe = async (res: Response) => {
        try {
          return await res.json();
        } catch {
          return null;
        }
      };
      const [agJson, flJson, cuJson, scJson] = await Promise.all([
        parseSafe(agRes),
        parseSafe(flRes),
        parseSafe(cuRes),
        parseSafe(scRes),
      ]);
      if (agRes.status === 403 && String(agJson?.error || "").includes("analytics_reports")) {
        setFlagDisabled(true);
        return;
      }
      setFlagDisabled(false);
      if (agJson?.success) setAgile(agJson.data);
      if (flJson?.success) setFlowData(flJson.data);
      if (cuJson?.success) setSavedReports(cuJson.data || []);
      if (scJson?.success) setSchedules(scJson.data || []);
      if (!agRes.ok && !flRes.ok) {
        setError(agJson?.error || flJson?.error || "Could not load reports right now.");
      }
    } catch {
      setError("Could not load reports right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [selectedSprintId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const maxBurndown = useMemo(() => {
    const pts = (agile?.burndown || []).flatMap((b: any) => [
      Number(b.actualRemaining || 0),
      Number(b.idealRemaining || 0),
    ]);
    return Math.max(1, ...pts);
  }, [agile]);

  const maxBurnup = useMemo(() => {
    const pts = (agile?.burnup || []).flatMap((b: any) => [
      Number(b.scopePoints || 0),
      Number(b.completedPoints || 0),
    ]);
    return Math.max(1, ...pts);
  }, [agile]);

  const maxVelocity = useMemo(() => {
    const pts = (agile?.velocity || []).flatMap((v: any) => [
      Number(v.committedPoints || 0),
      Number(v.completedPoints || 0),
    ]);
    return Math.max(1, ...pts);
  }, [agile]);

  const runCustomReport = async (format: "json" | "csv") => {
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/reports/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "run", config: { groupBy, metric }, format }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json?.error || "Failed to run report.");
        return;
      }
      setCustomRows(json.data?.rows || []);
      if (format === "csv" && json.data?.csv) {
        const blob = new Blob([json.data.csv], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `tasq-report-${groupBy}-${metric}.csv`;
        a.click();
        URL.revokeObjectURL(url);
        setStatusMsg("CSV report downloaded.");
      }
    } catch {
      setError("Network error running report.");
    }
  };

  const saveCustomReport = async () => {
    if (!reportName.trim()) {
      setError("Please enter a name before saving.");
      return;
    }
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/reports/custom", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "save",
          name: reportName.trim(),
          reportType: "custom",
          config: { groupBy, metric },
          isShared: canShare,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.success) {
        setReportName("");
        setStatusMsg("Report saved.");
        await loadAll();
      } else {
        setError(json?.error || "Failed to save custom report.");
      }
    } catch {
      setError("Network error saving custom report.");
    }
  };

  const scheduleReport = async (reportId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/reports/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reportId, frequency: "weekly" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json?.error || "Failed to schedule report.");
        return;
      }
      setStatusMsg("Weekly email schedule added.");
      await loadAll();
    } catch {
      setError("Network error scheduling report.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <BarChart3 className="h-6 w-6 text-indigo-600 flex-shrink-0" />
            Team Reports & Progress
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Track sprint speed, daily burndown & burnup, team workload, and download CSV summaries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(agile?.sprints || []).length > 0 && (
            <select
              value={selectedSprintId || agile?.selectedSprint?.id || ""}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedSprintId(next);
                loadAll(next);
              }}
              aria-label="Filter by sprint"
              className={SELECT_CLS}
            >
              {(agile?.sprints || []).map((sp: any) => (
                <option key={sp.id} value={sp.id}>
                  Sprint: {sp.name} ({sp.state})
                </option>
              ))}
            </select>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadAll()}
            disabled={loading}
            className="h-8 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {flagDisabled && (
        <FeatureDisabledCard
          title="Team Reports is turned off"
          flagKey="analytics_reports"
          canEnable={role === "admin"}
          onEnabled={() => loadAll()}
          icon={<ShieldAlert className="h-6 w-6 text-amber-500" />}
        />
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {statusMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} aria-label="Dismiss message">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loading && !agile && !flagDisabled && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-xs text-slate-400">
          Loading team metrics...
        </div>
      )}

      {!flagDisabled && flowData && agile && (
        <>
          {/* Flow KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: "Team Pace", value: `${agile.teamVelocityDays}d` },
              { label: "Avg Lead Time", value: `${flowData.flow.avgLeadTimeHours}h` },
              { label: "Avg Cycle Time", value: `${flowData.flow.avgCycleTimeHours}h` },
              { label: "14d Done", value: String(flowData.flow.throughputLast14Days) },
              {
                label: "Active Work",
                value: `${flowData.flow.wipCount} (${flowData.flow.agingWipCount} old)`,
              },
              { label: "Reopen Rate", value: `${flowData.flow.reopenRatePercent}%` },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm"
              >
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </div>
                <div className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white mt-1">
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>

          {/* Agile Progress & Team Workload */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Clock className="h-4 w-4 text-indigo-600" />
                  {progressMode === "burndown" ? "Sprint Burndown" : "Sprint Burnup"} (
                  {agile.selectedSprint?.name || "Current"})
                </h2>
                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setProgressMode("burndown")}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      progressMode === "burndown"
                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    Burndown
                  </button>
                  <button
                    type="button"
                    onClick={() => setProgressMode("burnup")}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      progressMode === "burnup"
                        ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    Burnup
                  </button>
                </div>
              </div>

              {progressMode === "burndown" ? (
                <div className="space-y-2 text-xs">
                  {(agile.burndown || []).slice(-7).map((b: any) => (
                    <div key={b.date} className="flex items-center gap-2 sm:gap-3">
                      <span className="w-20 sm:w-24 font-mono text-[11px] text-slate-500 flex-shrink-0">
                        {b.date}
                      </span>
                      <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-indigo-600 transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((Number(b.actualRemaining || 0) / maxBurndown) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                      <span className="w-20 sm:w-24 text-right text-[11px] text-slate-600 dark:text-slate-300 flex-shrink-0">
                        {b.actualRemaining} / {b.idealRemaining} ideal
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  {(agile.burnup || []).slice(-7).map((b: any) => (
                    <div key={b.date} className="flex items-center gap-2 sm:gap-3">
                      <span className="w-20 sm:w-24 font-mono text-[11px] text-slate-500 flex-shrink-0">
                        {b.date}
                      </span>
                      <div className="flex-1 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((Number(b.completedPoints || 0) / maxBurnup) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                      <span className="w-20 sm:w-24 text-right text-[11px] text-slate-600 dark:text-slate-300 flex-shrink-0">
                        {b.completedPoints} / {b.scopePoints} pts
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="h-4 w-4 text-emerald-600" />
                Team Workload & Utilization
              </h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {(flowData.workload || []).length === 0 ? (
                  <p className="text-slate-400 py-4 text-center">No assigned tasks yet.</p>
                ) : (
                  flowData.workload.map((w: any) => (
                    <div
                      key={w.userId}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-slate-900 dark:text-white min-w-0 truncate">
                        {w.name}
                      </span>
                      <div className="flex items-center gap-2 flex-shrink-0 text-[11px]">
                        <span className="rounded-full bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 font-medium text-amber-700 dark:text-amber-300">
                          {w.activeCount} active ({w.activePoints} pts)
                        </span>
                        <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                          {w.completedCount} done
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Velocity & Cumulative Flow */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-indigo-600" />
                Sprint Velocity (Completed vs Planned Points)
              </h2>
              {(agile.velocity || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  Create sprints inside a project to track sprint-over-sprint velocity.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {(agile.velocity || []).slice(-6).map((v: any) => (
                    <div key={v.sprintName} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {v.sprintName}
                        </span>
                        <span className="text-slate-500">
                          {v.completedPoints} done / {v.committedPoints} planned pts
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                        <div
                          className="h-full bg-emerald-500"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((Number(v.completedPoints || 0) / maxVelocity) * 100)
                            )}%`,
                          }}
                        />
                        <div
                          className="h-full bg-indigo-200 dark:bg-indigo-900/60"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(
                                0,
                                Math.round(
                                  ((Number(v.committedPoints || 0) - Number(v.completedPoints || 0)) /
                                    maxVelocity) *
                                    100
                                )
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Layers className="h-4 w-4 text-cyan-600" />
                7-Day Cumulative Flow
              </h2>
              <div className="space-y-2 text-xs">
                {(agile.cfd || []).slice(-7).map((row: any) => {
                  const total =
                    Number(row.pending || 0) +
                    Number(row.in_progress || 0) +
                    Number(row.in_review || 0) +
                    Number(row.completed || 0);
                  const safeTotal = Math.max(1, total);
                  return (
                    <div key={row.date} className="space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-slate-500">{row.date}</span>
                        <span className="text-slate-600 dark:text-slate-300">
                          Todo {row.pending} · Working {row.in_progress} · Review {row.in_review} · Done{" "}
                          {row.completed}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                        <div
                          className="bg-emerald-500"
                          style={{ width: `${(row.completed / safeTotal) * 100}%` }}
                        />
                        <div
                          className="bg-amber-500"
                          style={{ width: `${(row.in_review / safeTotal) * 100}%` }}
                        />
                        <div
                          className="bg-indigo-500"
                          style={{ width: `${(row.in_progress / safeTotal) * 100}%` }}
                        />
                        <div
                          className="bg-slate-300 dark:bg-slate-600"
                          style={{ width: `${(row.pending / safeTotal) * 100}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Custom Report Builder + Saved & Scheduled Reports */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Custom Report Builder & CSV Export
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs w-full sm:w-auto">
                <select
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as typeof groupBy)}
                  className={SELECT_CLS}
                >
                  <option value="status">Group by Status</option>
                  <option value="priority">Group by Priority</option>
                  <option value="issueType">Group by Issue Type</option>
                  <option value="projectId">Group by Project</option>
                </select>
                <select
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as typeof metric)}
                  className={SELECT_CLS}
                >
                  <option value="count">Task Count</option>
                  <option value="storyPoints">Story Points</option>
                  <option value="timeSpentMinutes">Time Spent (mins)</option>
                </select>
                <Button size="sm" onClick={() => runCustomReport("json")} className="w-full sm:w-auto">
                  Run Report
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => runCustomReport("csv")}
                  className="w-full sm:w-auto"
                >
                  <Download className="h-3.5 w-3.5 mr-1" /> Export CSV
                </Button>
              </div>
            </div>

            {customRows.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2">
                {customRows.map((r) => (
                  <div
                    key={r.group}
                    className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs flex justify-between gap-2"
                  >
                    <span className="capitalize font-medium truncate">{r.group}</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400 flex-shrink-0">
                      {r.value}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <Input
                value={reportName}
                onChange={(e) => setReportName(e.target.value)}
                placeholder="Save report name..."
                className="w-full sm:w-56"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={saveCustomReport}
                className="w-full sm:w-auto"
              >
                <Bookmark className="h-3.5 w-3.5 mr-1" /> Save Report
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 text-xs">
              <div className="space-y-1.5">
                <div className="font-bold uppercase tracking-wider text-[11px] text-slate-400">
                  Saved Reports ({savedReports.length})
                </div>
                {savedReports.length === 0 ? (
                  <p className="text-slate-400 py-2">No saved reports yet.</p>
                ) : (
                  savedReports.map((sr) => (
                    <div key={sr.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                      <span className="font-medium truncate">{sr.name}</span>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => scheduleReport(sr.id)}
                          title="Schedule weekly email"
                          className="text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                        >
                          <Bell className="h-3.5 w-3.5" /> Weekly
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetchWithSession(
                              `/api/v1/reports/custom?reportId=${encodeURIComponent(sr.id)}`,
                              { method: "DELETE" }
                            );
                            if (!res.ok) {
                              const j = await res.json().catch(() => ({}));
                              setError(j?.error || "Could not delete saved report.");
                              return;
                            }
                            setStatusMsg("Saved report deleted.");
                            await loadAll();
                          }}
                          className="text-rose-500"
                          aria-label={`Delete ${sr.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="space-y-1.5">
                <div className="font-bold uppercase tracking-wider text-[11px] text-slate-400">
                  Active Schedules ({schedules.length})
                </div>
                {schedules.length === 0 ? (
                  <p className="text-slate-400 py-2">No scheduled report emails yet.</p>
                ) : (
                  schedules.map((sc) => (
                    <div key={sc.id} className="flex items-center justify-between gap-2 py-1">
                      <span className="capitalize">{sc.frequency} report digest</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await fetchWithSession(
                            `/api/v1/reports/schedules?scheduleId=${encodeURIComponent(sc.id)}`,
                            { method: "DELETE" }
                          );
                          if (!res.ok) {
                            const j = await res.json().catch(() => ({}));
                            setError(j?.error || "Could not remove schedule.");
                            return;
                          }
                          setStatusMsg("Report schedule removed.");
                          await loadAll();
                        }}
                        className="text-rose-500"
                        aria-label="Delete report schedule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
