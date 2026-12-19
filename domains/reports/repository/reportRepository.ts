import {
  createServerDbClient,
} from "@/infrastructure/supabase/supabaseServer";
import {
  CustomReportConfig,
  ReportSchedule,
  ReportTaskRow,
  SavedReport,
  SprintReportRow,
  StatusHistoryRow,
} from "../entities/AnalyticsMetrics";

export interface IReportRepository {
  listOrgTasksForReports(orgId: string, projectId?: string | null): Promise<ReportTaskRow[]>;
  listOrgSprints(orgId: string, projectId?: string | null): Promise<SprintReportRow[]>;
  listStatusHistory(orgId: string): Promise<StatusHistoryRow[]>;
  getOrgMemberNameMap(orgId: string): Promise<Map<string, string>>;
  getManagerTeamIds(orgId: string, managerUserId: string): Promise<string[]>;
  listSavedReports(orgId: string, userId: string): Promise<SavedReport[]>;
  getSavedReportById(reportId: string, orgId: string): Promise<SavedReport | null>;
  saveReport(input: {
    id?: string;
    orgId: string;
    userId: string;
    name: string;
    reportType: SavedReport["reportType"];
    config: CustomReportConfig;
    isShared: boolean;
  }): Promise<SavedReport>;
  softDeleteReport(reportId: string, orgId: string): Promise<void>;
  listReportSchedules(orgId: string, userId: string): Promise<ReportSchedule[]>;
  createReportSchedule(input: {
    orgId: string;
    reportId: string;
    userId: string;
    frequency: "daily" | "weekly" | "monthly";
    nextRunAt: string;
  }): Promise<ReportSchedule>;
  softDeleteReportSchedule(scheduleId: string, orgId: string, userId: string): Promise<void>;
  listDueSchedules(nowIso: string): Promise<
    Array<ReportSchedule & { userEmail: string | null; reportName: string; config: CustomReportConfig }>
  >;
  markScheduleSent(scheduleId: string, orgId: string, sentAt: string, nextRunAt: string): Promise<void>;
}

function mapSavedReport(r: any): SavedReport {
  return {
    id: r.id,
    orgId: r.org_id,
    userId: r.user_id,
    name: r.name,
    reportType: r.report_type,
    config: (r.config || { groupBy: "status", metric: "count" }) as CustomReportConfig,
    isShared: Boolean(r.is_shared),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapSchedule(r: any): ReportSchedule {
  return {
    id: r.id,
    orgId: r.org_id,
    reportId: r.report_id,
    userId: r.user_id,
    frequency: r.frequency,
    isActive: Boolean(r.is_active),
    lastSentAt: r.last_sent_at ?? null,
    nextRunAt: r.next_run_at,
    createdAt: r.created_at,
  };
}

export class SupabaseReportRepository implements IReportRepository {
  async listOrgTasksForReports(
    orgId: string,
    projectId?: string | null
  ): Promise<ReportTaskRow[]> {
    const admin = createServerDbClient();
    let q = (admin as any)
      .from("tasks")
      .select(
        `
        id, title, status, priority, issue_type, project_id, sprint_id, team_id,
        story_points, time_spent_minutes, created_at, updated_at, completed_at, due_date,
        task_assignees (user_id)
      `
      )
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .limit(2000);

    if (projectId) q = q.eq("project_id", projectId);
    const { data, error } = await q;
    if (!error) {
      return (data || []).map((t: any) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        issueType: t.issue_type || "task",
        projectId: t.project_id ?? null,
        sprintId: t.sprint_id ?? null,
        teamId: t.team_id ?? null,
        storyPoints: t.story_points !== null && t.story_points !== undefined ? Number(t.story_points) : null,
        timeSpentMinutes: Number(t.time_spent_minutes || 0),
        createdAt: t.created_at,
        updatedAt: t.updated_at,
        completedAt: t.completed_at ?? null,
        dueDate: t.due_date ?? null,
        assigneeIds: (t.task_assignees || []).map((a: any) => a.user_id),
      }));
    }

    // Fallback to core task columns if extended columns are not yet migrated
    const { data: coreData, error: coreError } = await (admin as any)
      .from("tasks")
      .select("id, title, status, priority, team_id, created_at, updated_at, due_date, task_assignees (user_id)")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .limit(2000);

    if (coreError) {
      console.warn("[reportRepository.listOrgTasksForReports] fallback failed:", coreError.message);
      return [];
    }

    return (coreData || []).map((t: any) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      issueType: "task",
      projectId: null,
      sprintId: null,
      teamId: t.team_id ?? null,
      storyPoints: null,
      timeSpentMinutes: 0,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      completedAt: null,
      dueDate: t.due_date ?? null,
      assigneeIds: (t.task_assignees || []).map((a: any) => a.user_id),
    }));
  }

  async listOrgSprints(orgId: string, projectId?: string | null): Promise<SprintReportRow[]> {
    const admin = createServerDbClient();
    let q = (admin as any)
      .from("sprints")
      .select("id, name, state, start_date, end_date, capacity_points")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true });
    if (projectId) q = q.eq("project_id", projectId);
    const { data, error } = await q;
    if (error) {
      console.warn("[reportRepository.listOrgSprints] query failed:", error.message);
      return [];
    }
    return (data || []).map((s: any) => ({
      id: s.id,
      name: s.name,
      state: s.state,
      startDate: s.start_date ?? null,
      endDate: s.end_date ?? null,
      capacityPoints: s.capacity_points ?? null,
    }));
  }

  async listStatusHistory(orgId: string): Promise<StatusHistoryRow[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("task_status_history")
      .select("task_id, from_status, to_status, changed_at")
      .eq("org_id", orgId)
      .order("changed_at", { ascending: true })
      .limit(5000);
    if (error) return [];
    return (data || []).map((r: any) => ({
      taskId: r.task_id,
      fromStatus: r.from_status ?? null,
      toStatus: r.to_status,
      changedAt: r.changed_at,
    }));
  }

  async getOrgMemberNameMap(orgId: string): Promise<Map<string, string>> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("profiles")
      .select("id, full_name")
      .eq("org_id", orgId)
      .is("deleted_at", null);
    const map = new Map<string, string>();
    for (const r of data || []) {
      map.set(r.id, r.full_name || "Member");
    }
    return map;
  }

  async getManagerTeamIds(orgId: string, managerUserId: string): Promise<string[]> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("teams")
      .select("id")
      .eq("org_id", orgId)
      .eq("manager_id", managerUserId);
    return (data || []).map((t: any) => t.id);
  }

  async listSavedReports(orgId: string, userId: string): Promise<SavedReport[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("analytics_reports")
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .or(`is_shared.eq.true,user_id.eq.${userId}`)
      .order("created_at", { ascending: false });
    if (error) {
      console.warn("[reportRepository.listSavedReports] query failed:", error.message);
      return [];
    }
    return (data || []).map(mapSavedReport);
  }

  async getSavedReportById(reportId: string, orgId: string): Promise<SavedReport | null> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("analytics_reports")
      .select("*")
      .eq("id", reportId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? mapSavedReport(data) : null;
  }

  async saveReport(input: {
    id?: string;
    orgId: string;
    userId: string;
    name: string;
    reportType: SavedReport["reportType"];
    config: CustomReportConfig;
    isShared: boolean;
  }): Promise<SavedReport> {
    const admin = createServerDbClient();
    if (input.id) {
      const { data, error } = await (admin as any)
        .from("analytics_reports")
        .update({
          name: input.name,
          report_type: input.reportType,
          config: input.config,
          is_shared: input.isShared,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.id)
        .eq("org_id", input.orgId)
        .select()
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to update report");
      return mapSavedReport(data);
    }
    const { data, error } = await (admin as any)
      .from("analytics_reports")
      .insert({
        org_id: input.orgId,
        user_id: input.userId,
        name: input.name,
        report_type: input.reportType,
        config: input.config,
        is_shared: input.isShared,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to save report");
    return mapSavedReport(data);
  }

  async softDeleteReport(reportId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("analytics_reports")
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", reportId)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
  }

  async listReportSchedules(orgId: string, userId: string): Promise<ReportSchedule[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("report_schedules")
      .select("*")
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) {
      console.warn("[reportRepository.listReportSchedules] query failed:", error.message);
      return [];
    }
    return (data || []).map(mapSchedule);
  }

  async createReportSchedule(input: {
    orgId: string;
    reportId: string;
    userId: string;
    frequency: "daily" | "weekly" | "monthly";
    nextRunAt: string;
  }): Promise<ReportSchedule> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("report_schedules")
      .insert({
        org_id: input.orgId,
        report_id: input.reportId,
        user_id: input.userId,
        frequency: input.frequency,
        next_run_at: input.nextRunAt,
        is_active: true,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create schedule");
    return mapSchedule(data);
  }

  async softDeleteReportSchedule(scheduleId: string, orgId: string, userId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("report_schedules")
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq("id", scheduleId)
      .eq("org_id", orgId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  }

  async listDueSchedules(nowIso: string) {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("report_schedules")
      .select(
        `
        *,
        analytics_reports!inner(name, config, deleted_at),
        profiles:user_id(email)
      `
      )
      .eq("is_active", true)
      .is("deleted_at", null)
      .is("analytics_reports.deleted_at", null)
      .lte("next_run_at", nowIso)
      .limit(100);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      ...mapSchedule(r),
      userEmail: r.profiles?.email ?? null,
      reportName: r.analytics_reports?.name || "Scheduled Report",
      config: (r.analytics_reports?.config || { groupBy: "status", metric: "count" }) as CustomReportConfig,
    }));
  }

  async markScheduleSent(
    scheduleId: string,
    orgId: string,
    sentAt: string,
    nextRunAt: string
  ): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("report_schedules")
      .update({ last_sent_at: sentAt, next_run_at: nextRunAt })
      .eq("id", scheduleId)
      .eq("org_id", orgId);
  }
}

export const reportRepository = new SupabaseReportRepository();
