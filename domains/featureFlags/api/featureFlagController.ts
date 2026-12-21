import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { PARITY_FEATURE_FLAGS } from "../entities/FeatureFlag";
import { listOrgFeatureFlagsUseCase } from "../usecases/listOrgFeatureFlags";
import { updateOrgFeatureFlagUseCase } from "../usecases/updateOrgFeatureFlag";

const flagKeysTuple = PARITY_FEATURE_FLAGS.map((f) => f.key) as [
  (typeof PARITY_FEATURE_FLAGS)[number]["key"],
  ...(typeof PARITY_FEATURE_FLAGS)[number]["key"][],
];

export const updateFeatureFlagSchema = z
  .object({
    flagKey: z.enum(flagKeysTuple),
    enabled: z.boolean(),
    orgId: z.string().uuid().optional(),
  })
  .strict();

export class FeatureFlagController {
  async listFlags(targetOrgId?: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);

    const rl = await checkRateLimit(
      `ratelimit:org-features:read:${auth.orgId}:${auth.userId}`,
      120,
      60
    );
    if (!rl.success) {
      throw new RateLimitError(
        `Rate limit exceeded. Retry in ${rl.resetInSeconds}s.`,
        rl.resetInSeconds
      );
    }

    return await listOrgFeatureFlagsUseCase(auth, targetOrgId);
  }

  async updateFlag(body: unknown) {
    const auth = await requireRole(["admin"]);

    const rl = await checkRateLimit(
      `ratelimit:org-features:write:${auth.orgId}:${auth.userId}`,
      60,
      60
    );
    if (!rl.success) {
      throw new RateLimitError(
        `Rate limit exceeded. Retry in ${rl.resetInSeconds}s.`,
        rl.resetInSeconds
      );
    }

    const parsed = updateFeatureFlagSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message || "Invalid feature flag payload.",
        parsed.error.issues
      );
    }

    return await updateOrgFeatureFlagUseCase(auth, {
      flagKey: parsed.data.flagKey,
      enabled: parsed.data.enabled,
      targetOrgId: parsed.data.orgId,
    });
  }
}

export const featureFlagController = new FeatureFlagController();
