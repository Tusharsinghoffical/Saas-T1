import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { redisDel } from "@/infrastructure/redis/redisClient";
import { recordActivityLogUseCase } from "@/domains/activity";
import {
  FeatureFlagKey,
  OrgFeatureFlag,
  isValidFeatureFlagKey,
} from "../entities/FeatureFlag";
import {
  IFeatureFlagRepository,
  featureFlagRepository,
} from "../repository/featureFlagRepository";
import { featureFlagsCacheKey } from "./listOrgFeatureFlags";

export interface UpdateOrgFeatureFlagInput {
  flagKey: FeatureFlagKey | string;
  enabled: boolean;
  targetOrgId?: string;
}

export async function updateOrgFeatureFlagUseCase(
  context: RequestContext,
  input: UpdateOrgFeatureFlagInput,
  repo: IFeatureFlagRepository = featureFlagRepository
): Promise<{ flag: OrgFeatureFlag; changed: boolean }> {
  if (context.role !== "admin") {
    throw new ForbiddenError(
      "Only organization admins can modify feature flags."
    );
  }

  if (input.targetOrgId && input.targetOrgId !== context.orgId) {
    throw new ForbiddenError(
      "Cannot modify feature flags of an organization you do not belong to."
    );
  }

  if (!isValidFeatureFlagKey(input.flagKey)) {
    throw new ValidationError(
      `Unknown feature flag key: '${String(input.flagKey)}'.`
    );
  }

  const existing = await repo.getFlag(context.orgId, input.flagKey);
  const currentEnabled = existing?.enabled ?? false;

  // Idempotency (G4): No-op updates write no log, no cache churn, and no DB mutation
  if (currentEnabled === input.enabled && existing) {
    return { flag: existing, changed: false };
  }

  if (currentEnabled === input.enabled && !existing && !input.enabled) {
    return {
      flag: {
        id: `default-${input.flagKey}`,
        orgId: context.orgId,
        flagKey: input.flagKey,
        enabled: false,
        updatedBy: null,
      },
      changed: false,
    };
  }

  const updated = await repo.upsertFlag(
    context.orgId,
    input.flagKey,
    input.enabled,
    context.userId
  );

  await redisDel(featureFlagsCacheKey(context.orgId));

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "feature_flag.updated",
    entity: "org_feature_flags",
    entityId: updated.id,
    diff: {
      flagKey: input.flagKey,
      previous: currentEnabled,
      enabled: input.enabled,
    },
  });

  return { flag: updated, changed: true };
}
