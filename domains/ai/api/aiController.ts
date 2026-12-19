import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import {
  hybridSearchAndQaUseCase,
  indexWorkspaceContentUseCase,
  messageToTaskDraftUseCase,
  nlToTqlUseCase,
  summarizeWorkspaceContextUseCase,
} from "../usecases/aiUsecases";

const AiActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("index"),
      sourceType: z.string().min(2).max(40),
      sourceId: z.string().uuid(),
      text: z.string().min(1).max(4000),
    })
    .strict(),
  z
    .object({
      action: z.literal("qa"),
      query: z.string().min(1).max(500),
      topK: z.number().int().min(1).max(10).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("summarize"),
      targetType: z.enum(["task", "doc", "message", "sprint", "standup", "catchup"]),
      targetId: z.string().uuid().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("nl_to_tql"),
      query: z.string().min(1).max(300),
    })
    .strict(),
  z
    .object({
      action: z.literal("message_to_task"),
      messageBody: z.string().min(1).max(2000),
    })
    .strict(),
]);

export const aiParityController = {
  async handleAction(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "ai_parity");

    const rl = await checkRateLimit(`ai:parity:${context.userId}`, 20, 60);
    if (!rl.success) {
      throw new RateLimitError(`AI rate limit exceeded. Retry in ${rl.resetInSeconds}s.`);
    }

    const parsed = AiActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid AI parity payload.");
    }

    const p = parsed.data;
    if (p.action === "index") {
      return indexWorkspaceContentUseCase(context, p);
    }
    if (p.action === "qa") {
      return hybridSearchAndQaUseCase(context, p);
    }
    if (p.action === "summarize") {
      return summarizeWorkspaceContextUseCase(context, p);
    }
    if (p.action === "nl_to_tql") {
      return nlToTqlUseCase(context, p.query);
    }
    return messageToTaskDraftUseCase(context, p);
  },
};
