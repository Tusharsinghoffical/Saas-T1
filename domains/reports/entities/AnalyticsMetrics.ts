/**
 * Pure Domain Entity: Agile, Flow, Workload & Custom Report Calculations
 * ZERO framework, database, or I/O imports.
 */

export interface ReportTaskRow {
  id: string;
  title: string;
  status: string;
  priority: string;
  issueType: string;
  projectId: string | null;
  sprintId: string | null;
  teamId: string | null;
  storyPoints: number | null;
  timeSpentMinutes: number;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  dueDate: string | null;
  assigneeIds: string[];
}

export interface StatusHistoryRow {
  taskId: string;
  fromStatus: string | null;
  toStatus: string;
  changedAt: string;
}

export interface SprintReportRow {
  id: string;
  name: string;
  state: string;
  startDate: string | null;
  endDate: string | null;
  capacityPoints: number | null;
}

export interface SavedReport {
  id: string;
  orgId: string;
  userId: string;
  name: string;
  reportType: "burndown" | "burnup" | "velocity" | "cfd" | "cycle_time" | "workload" | "custom";
  config: CustomReportConfig;
  isShared: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ReportSchedule {
  id: string;
  orgId: string;
  reportId: string;
  userId: string;
  frequency: "daily" | "weekly" | "monthly";
  isActive: boolean;
  lastSentAt: string | null;
  nextRunAt: string;
  createdAt: string;
}

export interface CustomReportConfig {
  groupBy: "status" | "priority" | "issueType" | "projectId";
  metric: "count" | "storyPoints" | "timeSpentMinutes";
  projectId?: string | null;
}

/**
 * Shared KPI calculation used by Admin and Manager dashboards:
 * Uses `completedAt` when present (fixing the legacy `updatedAt` skew),
 * falling back to `updatedAt` only for historical rows completed before Phase 1.
 */
export function computeTeamVelocityDays(
  tasks: Array<{
    status: string;
    created_at?: string;
    createdAt?: string;
    completed_at?: string | null;
    completedAt?: string | null;
    updated_at?: string;
    updatedAt?: string;
  }>
): number {
  const completed = tasks.filter(
    (t) =>
      t.status === "completed" &&
      (t.created_at || t.createdAt) &&
      (t.completed_at || t.completedAt || t.updated_at || t.updatedAt)
  );
  if (completed.length === 0) return 0;

  const totalDays = completed.reduce((acc, t) => {
    const startMs = new Date(t.created_at || t.createdAt!).getTime();
    const endMs = new Date(
      (t.completed_at || t.completedAt || t.updated_at || t.updatedAt)!
    ).getTime();
    return acc + Math.max(0, (endMs - startMs) / (1000 * 60 * 60 * 24));
  }, 0);

  return Math.round((totalDays / completed.length) * 10) / 10;
}

export function computeBurndownSeries(
  sprint: SprintReportRow,
  sprintTasks: ReportTaskRow[]
): Array<{ date: string; idealRemaining: number; actualRemaining: number }> {
  const totalPoints = sprintTasks.reduce(
    (s, t) => s + (typeof t.storyPoints === "number" ? t.storyPoints : 1),
    0
  );
  const start = sprint.startDate
    ? new Date(sprint.startDate)
    : new Date(Date.now() - 13 * 86400000);
  const end = sprint.endDate
    ? new Date(sprint.endDate)
    : new Date(start.getTime() + 13 * 86400000);

  const days = Math.max(
    2,
    Math.min(31, Math.ceil((end.getTime() - start.getTime()) / 86400000) + 1)
  );

  const series: Array<{ date: string; idealRemaining: number; actualRemaining: number }> = [];
  for (let i = 0; i < days; i++) {
    const dayDate = new Date(start.getTime() + i * 86400000);
    const dayEndMs = dayDate.getTime() + 86400000 - 1;
    const dateStr = dayDate.toISOString().slice(0, 10);

    const completedByDay = sprintTasks
      .filter((t) => {
        if (t.status !== "completed") return false;
        const doneAt = t.completedAt || t.updatedAt;
        return new Date(doneAt).getTime() <= dayEndMs;
      })
      .reduce((s, t) => s + (typeof t.storyPoints === "number" ? t.storyPoints : 1), 0);

    const ideal = Math.max(
      0,
      Math.round((totalPoints - (totalPoints * i) / (days - 1)) * 10) / 10
    );
    series.push({
      date: dateStr,
      idealRemaining: ideal,
      actualRemaining: Math.max(0, totalPoints - completedByDay),
    });
  }
  return series;
}

export function computeBurnupSeries(
  sprint: SprintReportRow,
  sprintTasks: ReportTaskRow[]
): Array<{ date: string; scopePoints: number; completedPoints: number }> {
  const burndown = computeBurndownSeries(sprint, sprintTasks);
  const totalScope = sprintTasks.reduce(
    (s, t) => s + (typeof t.storyPoints === "number" ? t.storyPoints : 1),
    0
  );
  return burndown.map((b) => ({
    date: b.date,
    scopePoints: totalScope,
    completedPoints: Math.max(0, totalScope - b.actualRemaining),
  }));
}

export function computeVelocitySeries(
  sprints: SprintReportRow[],
  tasks: ReportTaskRow[]
): Array<{ sprintName: string; committedPoints: number; completedPoints: number }> {
  return sprints.map((s) => {
    const sTasks = tasks.filter((t) => t.sprintId === s.id);
    const committedPoints = sTasks.reduce(
      (sum, t) => sum + (typeof t.storyPoints === "number" ? t.storyPoints : 1),
      0
    );
    const completedPoints = sTasks
      .filter((t) => t.status === "completed")
      .reduce(
        (sum, t) => sum + (typeof t.storyPoints === "number" ? t.storyPoints : 1),
        0
      );
    return {
      sprintName: s.name,
      committedPoints,
      completedPoints,
    };
  });
}

export function computeCfdSeries(
  tasks: ReportTaskRow[],
  days: number = 14,
  now: Date = new Date()
): Array<{
  date: string;
  pending: number;
  in_progress: number;
  in_review: number;
  completed: number;
}> {
  const result: Array<{
    date: string;
    pending: number;
    in_progress: number;
    in_review: number;
    completed: number;
  }> = [];
  const startMs = now.getTime() - (days - 1) * 86400000;

  for (let i = 0; i < days; i++) {
    const d = new Date(startMs + i * 86400000);
    const dateStr = d.toISOString().slice(0, 10);
    const cutoff = d.getTime() + 86400000;

    const existing = tasks.filter((t) => new Date(t.createdAt).getTime() <= cutoff);
    const completed = existing.filter(
      (t) =>
        t.status === "completed" &&
        new Date(t.completedAt || t.updatedAt).getTime() <= cutoff
    ).length;
    const inReview = existing.filter((t) => t.status === "in_review").length;
    const inProgress = existing.filter((t) => t.status === "in_progress").length;
    const pending = Math.max(0, existing.length - completed - inReview - inProgress);

    result.push({
      date: dateStr,
      pending,
      in_progress: inProgress,
      in_review: inReview,
      completed,
    });
  }
  return result;
}

export function computeFlowMetrics(
  tasks: ReportTaskRow[],
  history: StatusHistoryRow[],
  now: Date = new Date()
): {
  avgLeadTimeHours: number;
  avgCycleTimeHours: number;
  throughputLast14Days: number;
  wipCount: number;
  agingWipCount: number;
  reopenCount: number;
  reopenRatePercent: number;
} {
  const historyByTask = new Map<string, StatusHistoryRow[]>();
  for (const h of history) {
    const list = historyByTask.get(h.taskId) || [];
    list.push(h);
    historyByTask.set(h.taskId, list);
  }

  let leadSumHours = 0;
  let leadCount = 0;
  let cycleSumHours = 0;
  let cycleCount = 0;
  let reopenCount = 0;

  for (const h of history) {
    if (h.fromStatus === "completed" && h.toStatus !== "completed") {
      reopenCount++;
    }
  }

  const fourteenDaysAgoMs = now.getTime() - 14 * 86400000;
  let throughputLast14Days = 0;

  for (const t of tasks) {
    if (t.status === "completed") {
      const doneMs = new Date(t.completedAt || t.updatedAt).getTime();
      const createdMs = new Date(t.createdAt).getTime();
      leadSumHours += Math.max(0, (doneMs - createdMs) / 3600000);
      leadCount++;

      if (doneMs >= fourteenDaysAgoMs) {
        throughputLast14Days++;
      }

      const taskHist = (historyByTask.get(t.id) || []).sort(
        (a, b) => new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime()
      );
      const firstActive = taskHist.find((h) => h.toStatus === "in_progress");
      const startCycleMs = firstActive
        ? new Date(firstActive.changedAt).getTime()
        : createdMs;
      cycleSumHours += Math.max(0, (doneMs - startCycleMs) / 3600000);
      cycleCount++;
    }
  }

  const wipTasks = tasks.filter(
    (t) => t.status === "in_progress" || t.status === "in_review"
  );
  const agingThresholdMs = now.getTime() - 7 * 86400000;
  const agingWipCount = wipTasks.filter(
    (t) => new Date(t.updatedAt).getTime() < agingThresholdMs
  ).length;

  const completedTotal = tasks.filter((t) => t.status === "completed").length;
  const reopenRatePercent =
    completedTotal > 0 ? Math.round((reopenCount / completedTotal) * 1000) / 10 : 0;

  return {
    avgLeadTimeHours:
      leadCount > 0 ? Math.round((leadSumHours / leadCount) * 10) / 10 : 0,
    avgCycleTimeHours:
      cycleCount > 0 ? Math.round((cycleSumHours / cycleCount) * 10) / 10 : 0,
    throughputLast14Days,
    wipCount: wipTasks.length,
    agingWipCount,
    reopenCount,
    reopenRatePercent,
  };
}

export function computeWorkloadUtilization(
  tasks: ReportTaskRow[],
  memberNames: Map<string, string>
): Array<{
  userId: string;
  name: string;
  activeCount: number;
  completedCount: number;
  activePoints: number;
}> {
  const byUser = new Map<
    string,
    { activeCount: number; completedCount: number; activePoints: number }
  >();

  for (const t of tasks) {
    const pts = typeof t.storyPoints === "number" ? t.storyPoints : 1;
    for (const uid of t.assigneeIds) {
      const cur = byUser.get(uid) || {
        activeCount: 0,
        completedCount: 0,
        activePoints: 0,
      };
      if (t.status === "completed") {
        cur.completedCount++;
      } else {
        cur.activeCount++;
        cur.activePoints += pts;
      }
      byUser.set(uid, cur);
    }
  }

  return Array.from(byUser.entries()).map(([userId, stats]) => ({
    userId,
    name: memberNames.get(userId) || "Member",
    ...stats,
  }));
}

export function runCustomReportAggregation(
  tasks: ReportTaskRow[],
  config: CustomReportConfig
): Array<{ group: string; value: number }> {
  const filtered = config.projectId
    ? tasks.filter((t) => t.projectId === config.projectId)
    : tasks;
  const buckets = new Map<string, number>();

  for (const t of filtered) {
    const key =
      config.groupBy === "priority"
        ? t.priority
        : config.groupBy === "issueType"
          ? t.issueType
          : config.groupBy === "projectId"
            ? t.projectId || "Unassigned Project"
            : t.status;

    const delta =
      config.metric === "storyPoints"
        ? typeof t.storyPoints === "number"
          ? t.storyPoints
          : 0
        : config.metric === "timeSpentMinutes"
          ? t.timeSpentMinutes || 0
          : 1;

    buckets.set(key, (buckets.get(key) || 0) + delta);
  }

  return Array.from(buckets.entries()).map(([group, value]) => ({
    group,
    value,
  }));
}

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatReportCsv(
  rows: Array<{ group: string; value: number }>,
  metricLabel: string
): string {
  const header = `Group,${escapeCsvCell(metricLabel)}`;
  const body = rows.map((r) => `${escapeCsvCell(r.group)},${r.value}`).join("\n");
  return `${header}\n${body}`;
}
