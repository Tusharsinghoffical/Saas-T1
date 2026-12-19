import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import {
  deleteProjectViewUseCase,
  listProjectViewsUseCase,
  saveProjectViewUseCase,
} from "../usecases/viewUsecases";

const viewConfigSchema = z
  .object({
    groupBy: z
      .enum(["status", "priority", "assignee", "issue_type", "sprint", "none"])
      .optional(),
    sortBy: z
      .enum(["backlog_rank", "due_date", "priority", "created_at", "story_points"])
      .optional(),
    sortDir: z.enum(["asc", "desc"]).optional(),
    visibleColumns: z.array(z.string().max(50)).max(25).optional(),
    filters: z
      .object({
        status: z.string().max(40).optional(),
        priority: z.string().max(20).optional(),
        issueType: z.string().max(20).optional(),
        assigneeId: z.string().max(64).optional(),
        sprintId: z.string().max(64).optional(),
        labelId: z.string().max(64).optional(),
        search: z.string().max(120).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const saveViewSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().min(1).max(100),
    viewType: z.enum(["board", "list", "calendar", "timeline"]),
    isShared: z.boolean().default(false),
    config: viewConfigSchema.default({}),
  })
  .strict();

export const viewController = {
  async listViews(projectId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
    return await listProjectViewsUseCase(context, projectId);
  },

  async saveView(projectId: string, body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
    const rl = await checkRateLimit(`views:${context.orgId}:${context.userId}`, 40, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many view updates. Please slow down.", rl.resetInSeconds);
    }
    const parsed = saveViewSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid view payload");
    }
    return await saveProjectViewUseCase(context, projectId, parsed.data);
  },

  async deleteView(projectId: string, viewId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
    await deleteProjectViewUseCase(context, projectId, viewId);
    return { deleted: true };
  },
};
