import { RequestContext } from "@/shared/types/context";
import { ForbiddenError } from "@/shared/errors/domainErrors";
import { redisGet, redisSet } from "@/infrastructure/redis/redisClient";
import {
  OrgFeatureFlagsMap,
  PARITY_FEATURE_FLAGS,
  mergeFeatureFlags,
} from "../entities/FeatureFlag";
import {
  IFeatureFlagRepository,
  featureFlagRepository,
} from "../repository/featureFlagRepository";

export function featureFlagsCacheKey(orgId: string): string {
  return `feature_flags:${orgId}`;
}

export async function listOrgFeatureFlagsUseCase(
  context: RequestContext,
  targetOrgId?: string,
  repo: IFeatureFlagRepository = featureFlagRepository
): Promise<{
  orgId: string;
  flags: OrgFeatureFlagsMap;
  catalog: typeof PARITY_FEATURE_FLAGS;
}> {
  if (context.role === "guest") {
    throw new ForbiddenError(
      "Guests are not permitted to inspect organization feature configuration."
    );
  }

  if (targetOrgId && targetOrgId !== context.orgId) {
    throw new ForbiddenError(
      "Cannot inspect feature flags of an organization you do not belong to."
    );
  }

  const cacheKey = featureFlagsCacheKey(context.orgId);
  const cached = await redisGet<OrgFeatureFlagsMap>(cacheKey);
  if (cached) {
    return {
      orgId: context.orgId,
      flags: mergeFeatureFlags(
        Object.entries(cached).map(([flagKey, enabled]) => ({
          flagKey: flagKey as any,
          enabled: Boolean(enabled),
        }))
      ),
      catalog: PARITY_FEATURE_FLAGS,
    };
  }

  const rows = await repo.listFlags(context.orgId);
  const flags = mergeFeatureFlags(rows);
  await redisSet(cacheKey, flags, 60);

  return {
    orgId: context.orgId,
    flags,
    catalog: PARITY_FEATURE_FLAGS,
  };
}
