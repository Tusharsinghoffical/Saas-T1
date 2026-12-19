import { RequestContext } from "@/shared/types/context";
import { Organization } from "../entities/Organization";
import { IOrgRepository, orgRepository } from "../repository/orgRepository";
import { NotFoundError } from "@/shared/errors/domainErrors";
import { redisGet, redisSet } from "@/infrastructure/redis/redisClient";

export function orgSettingsCacheKey(orgId: string): string {
  return `org:settings:${orgId}`;
}

export async function getOrgSettingsUseCase(
  context: RequestContext,
  repo: IOrgRepository = orgRepository
): Promise<Organization> {
  const cacheKey = orgSettingsCacheKey(context.orgId);
  const cached = await redisGet<Organization>(cacheKey);
  if (cached) {
    return cached;
  }

  const org = await repo.getOrgById(context.orgId);
  if (!org) {
    throw new NotFoundError("Organization not found.");
  }

  await redisSet(cacheKey, org, 60);
  return org;
}
