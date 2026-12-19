import { RequestContext } from "@/shared/types/context";
import { ForbiddenError } from "@/shared/errors/domainErrors";
import { redisGet, redisSet } from "@/infrastructure/redis/redisClient";
import {
  FeatureFlagKey,
  OrgFeatureFlagsMap,
  isFeatureEnabled,
  mergeFeatureFlags,
} from "../entities/FeatureFlag";
import {
  IFeatureFlagRepository,
  featureFlagRepository,
} from "../repository/featureFlagRepository";
import { featureFlagsCacheKey } from "./listOrgFeatureFlags";

export async function isOrgFeatureEnabledUseCase(
  orgId: string,
  flagKey: FeatureFlagKey,
  repo: IFeatureFlagRepository = featureFlagRepository
): Promise<boolean> {
  if (!orgId) return false;

  const cacheKey = featureFlagsCacheKey(orgId);
  const cached = await redisGet<OrgFeatureFlagsMap>(cacheKey);
  if (cached) {
    return isFeatureEnabled(cached, flagKey);
  }

  const rows = await repo.listFlags(orgId);
  const flags = mergeFeatureFlags(rows);
  await redisSet(cacheKey, flags, 60);
  return isFeatureEnabled(flags, flagKey);
}

export async function assertOrgFeatureEnabledUseCase(
  context: RequestContext,
  flagKey: FeatureFlagKey,
  repo: IFeatureFlagRepository = featureFlagRepository
): Promise<void> {
  const enabled = await isOrgFeatureEnabledUseCase(
    context.orgId,
    flagKey,
    repo
  );
  if (!enabled) {
    throw new ForbiddenError(
      `Feature module '${flagKey}' is not enabled for this organization.`
    );
  }
}
