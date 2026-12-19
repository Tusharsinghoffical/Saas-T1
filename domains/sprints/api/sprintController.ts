import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import {
  completeSprintUseCase,
  createSprintUseCase,
  deleteSprintUseCase,
  listSprintsUseCase,
  reorderBacklogTaskUseCase,
  startSprintUseCase,
} from "../usecases/sprintUsecases";

const createSprintSchema = z
  .object({
    name: z.string().min(1).max(120),
    goal: z.string().max(1000).nullable().optional(),
    capacityPoints: z.number().int().min(0).max(10000).nullable().optional(),
    startDate: z.string().nullable().optional(),
    endDate: z.string().nullable().optional(),
  })
  .strict();

const sprintActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("start"),
      sprintId: z.string().uuid(),
      startDate: z.string().nullable().optional(),
      endDate: z.string().nullable().optional(),
      goal: z.string().max(1000).nullable().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("complete"),
      sprintId: z.string().uuid(),
      targetSprintId: z.string().uuid().nullable().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("delete"),
      sprintId: z.string().uuid(),
    })
    .strict(),
]);

const reorderBacklogSchema = z
  .object({
    taskId: z.string().uuid(),
    prevTaskId: z.string().uuid().nullable().optional(),
    nextTaskId: z.string().uuid().nullable().optional(),
    targetSprintId: z.string().uuid().nullable().optional(),
  })
  .strict();

async function enforceWriteLimit(orgId: string, userId: string): Promise<void> {
  const rl = await checkRateLimit(`sprints:${orgId}:${userId}`, 60, 60);
  if (!rl.success) {
    throw new RateLimitError("Too many sprint requests. Please slow down.", rl.resetInSeconds);
  }
}

export const sprintController = {
  async listSprints(projectId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
    return await listSprintsUseCase(context, projectId);
  },

  async createSprint(projectId: string, body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
    await enforceWriteLimit(context.orgId, context.userId);
    const parsed = createSprintSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid sprint payload");
    }
    return await createSprintUseCase(context, projectId, parsed.data);
  },

  async handleSprintAction(projectId: string, body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
    await enforceWriteLimit(context.orgId, context.userId);
    const parsed = sprintActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid sprint action payload");
    }
    const data = parsed.data;
    if (data.action === "start") {
      return await startSprintUseCase(context, projectId, data.sprintId, {
        startDate: data.startDate,
        endDate: data.endDate,
        goal: data.goal,
      });
    }
    if (data.action === "complete") {
      return await completeSprintUseCase(context, projectId, data.sprintId, {
        targetSprintId: data.targetSprintId,
      });
    }
    await deleteSprintUseCase(context, projectId, data.sprintId);
    return { deleted: true };
  },

  async reorderBacklog(projectId: string, body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
    await enforceWriteLimit(context.orgId, context.userId);
    const parsed = reorderBacklogSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid backlog reorder payload");
    }
    return await reorderBacklogTaskUseCase(context, projectId, parsed.data);
  },
};
