import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import {
  createAutomationRuleUseCase,
  deleteAutomationRuleUseCase,
  listAutomationRulesUseCase,
  toggleAutomationRuleUseCase,
} from "../usecases/automationUsecases";

const createRuleSchema = z
  .object({
    projectId: z.string().uuid().nullable().optional(),
    name: z.string().min(1).max(120),
    triggerType: z.enum([
      "task.created",
      "task.updated",
      "task.status_changed",
      "task.comment_added",
    ]),
    condition: z
      .object({
        status: z.string().max(40).optional(),
        priority: z.string().max(20).optional(),
        issueType: z.string().max(20).optional(),
        titleContains: z.string().max(120).optional(),
      })
      .strict()
      .default({}),
    action: z
      .object({
        type: z.enum([
          "set_status",
          "set_priority",
          "assign_user",
          "add_comment",
          "send_webhook",
        ]),
        value: z.string().min(1).max(500),
      })
      .strict(),
  })
  .strict();

const toggleRuleSchema = z
  .object({
    ruleId: z.string().uuid(),
    isActive: z.boolean(),
  })
  .strict();

export const automationController = {
  async listRules(projectId?: string | null) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "automation_engine");
    return await listAutomationRulesUseCase(context, projectId);
  },

  async createRule(body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "automation_engine");
    const rl = await checkRateLimit(`automation:${context.orgId}:${context.userId}`, 30, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many automation rule changes.", rl.resetInSeconds);
    }
    const parsed = createRuleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid automation rule.");
    }
    return await createAutomationRuleUseCase(context, parsed.data);
  },

  async toggleRule(body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "automation_engine");
    const parsed = toggleRuleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid toggle payload.");
    }
    return await toggleAutomationRuleUseCase(
      context,
      parsed.data.ruleId,
      parsed.data.isActive
    );
  },

  async deleteRule(ruleId: string) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "automation_engine");
    await deleteAutomationRuleUseCase(context, ruleId);
    return { deleted: true };
  },
};
