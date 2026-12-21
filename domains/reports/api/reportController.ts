import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import {
  createReportScheduleUseCase,
  deleteCustomReportUseCase,
  deleteReportScheduleUseCase,
  getAgileReportsUseCase,
  getFlowAndWorkloadReportsUseCase,
  listCustomReportsUseCase,
  listReportSchedulesUseCase,
  runCustomReportUseCase,
  saveCustomReportUseCase,
} from "../usecases/reportUsecases";

const customReportConfigSchema = z
  .object({
    groupBy: z.enum(["status", "priority", "issueType", "projectId"]),
    metric: z.enum(["count", "storyPoints", "timeSpentMinutes"]),
    projectId: z.string().uuid().nullable().optional(),
  })
  .strict();

const customReportActionSchema = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("run"),
      config: customReportConfigSchema,
      format: z.enum(["json", "csv"]).default("json"),
    })
    .strict(),
  z
    .object({
      mode: z.literal("save"),
      id: z.string().uuid().optional(),
      name: z.string().min(1).max(100),
      reportType: z
        .enum(["burndown", "burnup", "velocity", "cfd", "cycle_time", "workload", "custom"])
        .default("custom"),
      config: customReportConfigSchema,
      isShared: z.boolean().default(false),
    })
    .strict(),
]);

const scheduleSchema = z
  .object({
    reportId: z.string().uuid(),
    frequency: z.enum(["daily", "weekly", "monthly"]).default("weekly"),
  })
  .strict();

export const reportController = {
  async getAgileReports(searchParams: URLSearchParams) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    const rl = await checkRateLimit(`reports:${context.orgId}:${context.userId}`, 60, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many report requests.", rl.resetInSeconds);
    }
    return await getAgileReportsUseCase(context, {
      projectId: searchParams.get("projectId") || null,
      sprintId: searchParams.get("sprintId") || null,
    });
  },

  async getFlowReports(searchParams: URLSearchParams) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    return await getFlowAndWorkloadReportsUseCase(context, {
      projectId: searchParams.get("projectId") || null,
    });
  },

  async listCustomReports() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    return await listCustomReportsUseCase(context);
  },

  async handleCustomReport(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    const parsed = customReportActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid custom report payload.");
    }
    if (parsed.data.mode === "run") {
      return await runCustomReportUseCase(
        context,
        parsed.data.config,
        parsed.data.format
      );
    }
    return await saveCustomReportUseCase(context, {
      id: parsed.data.id,
      name: parsed.data.name,
      reportType: parsed.data.reportType,
      config: parsed.data.config,
      isShared: parsed.data.isShared,
    });
  },

  async deleteCustomReport(reportId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    await deleteCustomReportUseCase(context, reportId);
    return { deleted: true };
  },

  async listSchedules() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    return await listReportSchedulesUseCase(context);
  },

  async createSchedule(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    const parsed = scheduleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid schedule payload.");
    }
    return await createReportScheduleUseCase(context, parsed.data);
  },

  async deleteSchedule(scheduleId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "analytics_reports");
    await deleteReportScheduleUseCase(context, scheduleId);
    return { deleted: true };
  },
};
