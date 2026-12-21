import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import {
  createFilterSubscriptionUseCase,
  deleteFilterSubscriptionUseCase,
  deleteSavedFilterUseCase,
  executeGlobalSearchUseCase,
  listFilterSubscriptionsUseCase,
  listSavedFiltersUseCase,
  saveFilterUseCase,
} from "../usecases/searchUsecases";
import { SearchScope } from "../entities/SearchTypes";

const searchQuerySchema = z
  .object({
    q: z.string().max(300).optional(),
    tql: z.string().max(1000).optional(),
    scope: z
      .enum(["all", "tasks", "comments", "files", "projects", "docs", "messages"])
      .default("all"),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

const saveFilterSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().min(1).max(100),
    tqlQuery: z.string().max(1000).default(""),
    filterJson: z.record(z.unknown()).default({}),
    isShared: z.boolean().default(false),
    isQuickFilter: z.boolean().default(false),
  })
  .strict();

const subscriptionSchema = z
  .object({
    filterId: z.string().uuid(),
    frequency: z.enum(["daily", "weekly"]).default("daily"),
  })
  .strict();

export const searchController = {
  async search(searchParams: URLSearchParams) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "advanced_search");

    const rl = await checkRateLimit(`search:${context.orgId}:${context.userId}`, 60, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many search requests. Please slow down.", rl.resetInSeconds);
    }

    const parsed = searchQuerySchema.safeParse({
      q: searchParams.get("q") || undefined,
      tql: searchParams.get("tql") || undefined,
      scope: (searchParams.get("scope") || "all") as SearchScope,
      limit: searchParams.get("limit") || 25,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid search parameters.");
    }

    return await executeGlobalSearchUseCase(context, parsed.data);
  },

  async listFilters() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "advanced_search");
    return await listSavedFiltersUseCase(context);
  },

  async saveFilter(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "advanced_search");
    const rl = await checkRateLimit(`search:filters:${context.orgId}:${context.userId}`, 30, 60);
    if (!rl.success) {
      throw new RateLimitError("Too many filter updates.", rl.resetInSeconds);
    }
    const parsed = saveFilterSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid saved filter payload.");
    }
    return await saveFilterUseCase(context, parsed.data);
  },

  async deleteFilter(filterId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "advanced_search");
    await deleteSavedFilterUseCase(context, filterId);
    return { deleted: true };
  },

  async listSubscriptions() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "advanced_search");
    return await listFilterSubscriptionsUseCase(context);
  },

  async createSubscription(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "advanced_search");
    const parsed = subscriptionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid subscription payload.");
    }
    return await createFilterSubscriptionUseCase(context, parsed.data);
  },

  async deleteSubscription(subId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "advanced_search");
    await deleteFilterSubscriptionUseCase(context, subId);
    return { deleted: true };
  },
};
