import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { isOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { sendEmail } from "@/infrastructure/email/resendClient";
import {
  CustomReportConfig,
  ReportTaskRow,
  computeBurndownSeries,
  computeBurnupSeries,
  computeCfdSeries,
  computeFlowMetrics,
  computeTeamVelocityDays,
  computeVelocitySeries,
  computeWorkloadUtilization,
  formatReportCsv,
  runCustomReportAggregation,
} from "../entities/AnalyticsMetrics";
import { IReportRepository, reportRepository } from "../repository/reportRepository";

async function scopeTasksForRole(
  context: RequestContext,
  tasks: ReportTaskRow[],
  repo: IReportRepository
): Promise<ReportTaskRow[]> {
  if (context.role === "admin") return tasks;
  if (context.role === "manager") {
    const teamIds = new Set(await repo.getManagerTeamIds(context.orgId, context.userId));
    if (teamIds.size === 0) return tasks;
    return tasks.filter(
      (t) => !t.teamId || teamIds.has(t.teamId) || t.assigneeIds.includes(context.userId)
    );
  }
  if (context.role === "employee") {
    return tasks.filter((t) => t.assigneeIds.includes(context.userId));
  }
  throw new ForbiddenError("Guests cannot access analytics reports.");
}

export async function getAgileReportsUseCase(
  context: RequestContext,
  input: { projectId?: string | null; sprintId?: string | null },
  repo: IReportRepository = reportRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot view agile reports.");
  }

  const [allTasks, sprints] = await Promise.all([
    repo.listOrgTasksForReports(context.orgId, input.projectId),
    repo.listOrgSprints(context.orgId, input.projectId),
  ]);
  const tasks = await scopeTasksForRole(context, allTasks, repo);

  const selectedSprint =
    (input.sprintId ? sprints.find((s) => s.id === input.sprintId) : null) ||
    sprints.find((s) => s.state === "active") ||
    sprints[sprints.length - 1] || {
      id: "default",
      name: "Current Window",
      state: "active",
      startDate: new Date(Date.now() - 13 * 86400000).toISOString(),
      endDate: new Date().toISOString(),
      capacityPoints: null,
    };

  const sprintTasks =
    selectedSprint.id === "default"
      ? tasks
      : tasks.filter((t) => t.sprintId === selectedSprint.id);

  return {
    selectedSprint,
    sprints,
    burndown: computeBurndownSeries(selectedSprint, sprintTasks),
    burnup: computeBurnupSeries(selectedSprint, sprintTasks),
    velocity: computeVelocitySeries(sprints, tasks),
    cfd: computeCfdSeries(tasks, 14),
    teamVelocityDays: computeTeamVelocityDays(tasks),
  };
}

export async function getFlowAndWorkloadReportsUseCase(
  context: RequestContext,
  input: { projectId?: string | null },
  repo: IReportRepository = reportRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot view flow or workload reports.");
  }

  const [allTasks, history, memberNames] = await Promise.all([
    repo.listOrgTasksForReports(context.orgId, input.projectId),
    repo.listStatusHistory(context.orgId),
    repo.getOrgMemberNameMap(context.orgId),
  ]);
  const tasks = await scopeTasksForRole(context, allTasks, repo);
  const taskIdSet = new Set(tasks.map((t) => t.id));
  const scopedHistory = history.filter((h) => taskIdSet.has(h.taskId));

  return {
    flow: computeFlowMetrics(tasks, scopedHistory),
    workload: computeWorkloadUtilization(tasks, memberNames),
  };
}

export async function listCustomReportsUseCase(
  context: RequestContext,
  repo: IReportRepository = reportRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot access custom reports.");
  }
  return await repo.listSavedReports(context.orgId, context.userId);
}

export async function runCustomReportUseCase(
  context: RequestContext,
  config: CustomReportConfig,
  format: "json" | "csv" = "json",
  repo: IReportRepository = reportRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot run custom reports.");
  }
  const allTasks = await repo.listOrgTasksForReports(context.orgId, config.projectId);
  const tasks = await scopeTasksForRole(context, allTasks, repo);
  const rows = runCustomReportAggregation(tasks, config);
  if (format === "csv") {
    return {
      rows,
      csv: formatReportCsv(rows, config.metric),
    };
  }
  return { rows };
}

export async function saveCustomReportUseCase(
  context: RequestContext,
  input: {
    id?: string;
    name: string;
    reportType?: "burndown" | "burnup" | "velocity" | "cfd" | "cycle_time" | "workload" | "custom";
    config: CustomReportConfig;
    isShared: boolean;
  },
  repo: IReportRepository = reportRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot save reports.");
  }
  if (input.isShared && context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can share analytics reports.");
  }
  const name = input.name.trim();
  if (!name) throw new ValidationError("Report name is required.");

  if (input.id) {
    const existing = await repo.getSavedReportById(input.id, context.orgId);
    if (!existing) throw new NotFoundError("Report not found.");
    if (existing.userId !== context.userId && context.role !== "admin") {
      throw new ForbiddenError("You can only edit your own saved reports.");
    }
  }

  const saved = await repo.saveReport({
    id: input.id,
    orgId: context.orgId,
    userId: context.userId,
    name,
    reportType: input.reportType || "custom",
    config: input.config,
    isShared: input.isShared,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: input.id ? "analytics_report.updated" : "analytics_report.created",
    entity: "analytics_reports",
    entityId: saved.id,
    diff: { name: saved.name, isShared: saved.isShared, config: saved.config },
  });

  return saved;
}

export async function deleteCustomReportUseCase(
  context: RequestContext,
  reportId: string,
  repo: IReportRepository = reportRepository
): Promise<void> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot delete reports.");
  }
  const existing = await repo.getSavedReportById(reportId, context.orgId);
  if (!existing) throw new NotFoundError("Report not found.");
  if (existing.userId !== context.userId && context.role !== "admin") {
    throw new ForbiddenError("You can only delete your own saved reports.");
  }
  await repo.softDeleteReport(reportId, context.orgId);

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "analytics_report.deleted",
    entity: "analytics_reports",
    entityId: reportId,
    diff: { name: existing.name },
  });
}

export async function listReportSchedulesUseCase(
  context: RequestContext,
  repo: IReportRepository = reportRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot manage report schedules.");
  }
  return await repo.listReportSchedules(context.orgId, context.userId);
}

export async function createReportScheduleUseCase(
  context: RequestContext,
  input: { reportId: string; frequency: "daily" | "weekly" | "monthly" },
  repo: IReportRepository = reportRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot schedule reports.");
  }
  const report = await repo.getSavedReportById(input.reportId, context.orgId);
  if (!report) throw new NotFoundError("Saved report not found.");
  if (!report.isShared && report.userId !== context.userId) {
    throw new ForbiddenError("Cannot schedule another user's private report.");
  }

  const next = new Date();
  if (input.frequency === "daily") next.setUTCDate(next.getUTCDate() + 1);
  else if (input.frequency === "weekly") next.setUTCDate(next.getUTCDate() + 7);
  else next.setUTCMonth(next.getUTCMonth() + 1);

  const schedule = await repo.createReportSchedule({
    orgId: context.orgId,
    reportId: input.reportId,
    userId: context.userId,
    frequency: input.frequency,
    nextRunAt: next.toISOString(),
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "report_schedule.created",
    entity: "report_schedules",
    entityId: schedule.id,
    diff: { reportId: input.reportId, frequency: input.frequency },
  });

  return schedule;
}

export async function deleteReportScheduleUseCase(
  context: RequestContext,
  scheduleId: string,
  repo: IReportRepository = reportRepository
): Promise<void> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot delete report schedules.");
  }
  await repo.softDeleteReportSchedule(scheduleId, context.orgId, context.userId);
}

export async function runDueReportSchedulesUseCase(
  now: Date = new Date(),
  repo: IReportRepository = reportRepository
): Promise<{ processed: number; sentEmails: number }> {
  const nowIso = now.toISOString();
  const due = await repo.listDueSchedules(nowIso);
  let sentEmails = 0;

  for (const sched of due) {
    const enabled = await isOrgFeatureEnabledUseCase(sched.orgId, "analytics_reports");
    if (!enabled || !sched.userEmail) continue;

    const tasks = await repo.listOrgTasksForReports(sched.orgId, sched.config.projectId);
    const rows = runCustomReportAggregation(tasks, sched.config);
    const htmlRows = rows
      .map((r) => `<li><strong>${r.group}</strong>: ${r.value}</li>`)
      .join("");

    const res = await sendEmail({
      to: sched.userEmail,
      subject: `TASQ-ONE Scheduled Report: ${sched.reportName}`,
      html: `<h3>${sched.reportName}</h3><ul>${htmlRows || "<li>No data</li>"}</ul>`,
    });
    if (res.success) sentEmails++;

    const next = new Date(now.getTime());
    if (sched.frequency === "daily") next.setUTCDate(next.getUTCDate() + 1);
    else if (sched.frequency === "weekly") next.setUTCDate(next.getUTCDate() + 7);
    else next.setUTCMonth(next.getUTCMonth() + 1);

    await repo.markScheduleSent(sched.id, sched.orgId, nowIso, next.toISOString());
  }

  return { processed: due.length, sentEmails };
}
