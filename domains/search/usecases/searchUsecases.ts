import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { isOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { sendEmail } from "@/infrastructure/email/resendClient";
import {
  SEARCH_LIMITS,
  SearchHit,
  SearchScope,
} from "../entities/SearchTypes";
import { evaluateTqlMatch, parseTql } from "../entities/TqlParser";
import { ISearchRepository, searchRepository } from "../repository/searchRepository";

export async function executeGlobalSearchUseCase(
  context: RequestContext,
  input: {
    q?: string;
    tql?: string;
    scope?: SearchScope;
    limit?: number;
  },
  repo: ISearchRepository = searchRepository
): Promise<{
  hits: SearchHit[];
  recentSearches: Awaited<ReturnType<ISearchRepository["listRecentSearches"]>>;
}> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot perform organization-wide search.");
  }

  const scope = input.scope || "all";
  const limit = Math.min(Math.max(input.limit || 25, 1), 100);
  const userScope = { userId: context.userId, role: context.role };
  let hits: SearchHit[] = [];

  if (input.tql && input.tql.trim()) {
    let ast;
    try {
      ast = parseTql(input.tql);
    } catch (err: any) {
      throw new ValidationError(err?.message || "Invalid TQL query syntax.");
    }
    const orgTasks = await repo.listOrgTasksForTql(context.orgId, 500, userScope);
    const matched = orgTasks.filter((t) =>
      evaluateTqlMatch(ast, t, context.userId)
    );
    hits = matched.slice(0, limit).map((t) => ({
      id: t.id,
      entityType: "task",
      title: t.title,
      issueKey: t.issueKey ?? null,
      status: t.status,
      priority: t.priority,
      projectId: t.projectId ?? null,
      taskId: t.id,
      updatedAt: t.createdAt,
    }));

    await repo
      .recordRecentSearch(context.orgId, context.userId, input.tql.trim(), scope)
      .catch(() => {});
  } else {
    const cleanQ = (input.q || "").trim();
    hits = await repo.searchFts(context.orgId, cleanQ, scope, limit, userScope);
    if (cleanQ) {
      await repo
        .recordRecentSearch(context.orgId, context.userId, cleanQ, scope)
        .catch(() => {});
    }
  }

  const recentSearches = await repo.listRecentSearches(
    context.orgId,
    context.userId
  );
  return { hits, recentSearches };
}

export async function listSavedFiltersUseCase(
  context: RequestContext,
  repo: ISearchRepository = searchRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot access saved filters.");
  }
  return await repo.listSavedFilters(context.orgId, context.userId);
}

export async function saveFilterUseCase(
  context: RequestContext,
  input: {
    id?: string;
    name: string;
    tqlQuery: string;
    filterJson?: Record<string, unknown>;
    isShared: boolean;
    isQuickFilter: boolean;
  },
  repo: ISearchRepository = searchRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot save filters.");
  }
  if (input.isShared && context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can share filters with the organization.");
  }

  const name = input.name.trim();
  if (!name) throw new ValidationError("Filter name is required.");

  if (input.tqlQuery.trim()) {
    try {
      parseTql(input.tqlQuery);
    } catch (err: any) {
      throw new ValidationError(err?.message || "Invalid TQL syntax.");
    }
  }

  if (input.id) {
    const existing = await repo.getSavedFilterById(input.id, context.orgId);
    if (!existing) throw new NotFoundError("Saved filter not found.");
    if (existing.userId !== context.userId && context.role !== "admin") {
      throw new ForbiddenError("You can only edit your own saved filters.");
    }
  }

  const saved = await repo.saveFilter({
    id: input.id,
    orgId: context.orgId,
    userId: context.userId,
    name,
    tqlQuery: input.tqlQuery.trim(),
    filterJson: input.filterJson || {},
    isShared: input.isShared,
    isQuickFilter: input.isQuickFilter,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: input.id ? "saved_filter.updated" : "saved_filter.created",
    entity: "saved_filters",
    entityId: saved.id,
    diff: { name: saved.name, isShared: saved.isShared, isQuickFilter: saved.isQuickFilter },
  });

  return saved;
}

export async function deleteSavedFilterUseCase(
  context: RequestContext,
  filterId: string,
  repo: ISearchRepository = searchRepository
): Promise<void> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot delete saved filters.");
  }
  const existing = await repo.getSavedFilterById(filterId, context.orgId);
  if (!existing) throw new NotFoundError("Saved filter not found.");
  if (existing.userId !== context.userId && context.role !== "admin") {
    throw new ForbiddenError("You can only delete your own saved filters.");
  }
  await repo.softDeleteSavedFilter(filterId, context.orgId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "saved_filter.deleted",
    entity: "saved_filters",
    entityId: filterId,
    diff: { name: existing.name },
  });
}

export async function listFilterSubscriptionsUseCase(
  context: RequestContext,
  repo: ISearchRepository = searchRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot manage filter subscriptions.");
  }
  return await repo.listFilterSubscriptions(context.orgId, context.userId);
}

export async function createFilterSubscriptionUseCase(
  context: RequestContext,
  input: { filterId: string; frequency: "daily" | "weekly" },
  repo: ISearchRepository = searchRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot subscribe to filters.");
  }
  const filter = await repo.getSavedFilterById(input.filterId, context.orgId);
  if (!filter) {
    throw new NotFoundError("Saved filter not found in your organization.");
  }
  if (!filter.isShared && filter.userId !== context.userId) {
    throw new ForbiddenError("You cannot subscribe to another user's private filter.");
  }

  const count = await repo.countUserSubscriptions(context.orgId, context.userId);
  if (count >= SEARCH_LIMITS.MAX_SUBSCRIPTIONS_PER_USER) {
    throw new ValidationError(
      `Subscription limit reached (${SEARCH_LIMITS.MAX_SUBSCRIPTIONS_PER_USER} per user).`
    );
  }

  const next = new Date();
  next.setUTCDate(next.getUTCDate() + (input.frequency === "weekly" ? 7 : 1));

  const sub = await repo.createFilterSubscription({
    orgId: context.orgId,
    filterId: input.filterId,
    userId: context.userId,
    frequency: input.frequency,
    nextRunAt: next.toISOString(),
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "filter_subscription.created",
    entity: "filter_subscriptions",
    entityId: sub.id,
    diff: { filterId: input.filterId, frequency: input.frequency },
  });

  return sub;
}

export async function deleteFilterSubscriptionUseCase(
  context: RequestContext,
  subId: string,
  repo: ISearchRepository = searchRepository
): Promise<void> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot delete filter subscriptions.");
  }
  await repo.softDeleteFilterSubscription(subId, context.orgId, context.userId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "filter_subscription.deleted",
    entity: "filter_subscriptions",
    entityId: subId,
    diff: {},
  });
}

export async function runDueFilterSubscriptionsUseCase(
  now: Date = new Date(),
  repo: ISearchRepository = searchRepository
): Promise<{ processed: number; sentEmails: number }> {
  const nowIso = now.toISOString();
  const due = await repo.listDueSubscriptions(nowIso);
  let sentEmails = 0;

  for (const sub of due) {
    const enabled = await isOrgFeatureEnabledUseCase(sub.orgId, "advanced_search");
    if (!enabled || !sub.userEmail || !sub.tqlQuery.trim()) continue;

    let matchedCount = 0;
    let itemsHtml = "";
    try {
      const ast = parseTql(sub.tqlQuery);
      const tasks = await repo.listOrgTasksForTql(sub.orgId, 300);
      const matched = tasks
        .filter((t) => evaluateTqlMatch(ast, t, sub.userId, now))
        .slice(0, SEARCH_LIMITS.MAX_DIGEST_ITEMS);
      matchedCount = matched.length;
      itemsHtml = matched
        .map(
          (t) =>
            `<li><strong>${t.issueKey ? `${t.issueKey} ` : ""}${t.title}</strong> (${t.status} · ${t.priority})</li>`
        )
        .join("");
    } catch {
      continue;
    }

    if (matchedCount > 0) {
      const res = await sendEmail({
        to: sub.userEmail,
        subject: `TASQ-ONE Filter Digest: ${sub.filterName} (${matchedCount} matches)`,
        html: `<h3>${sub.filterName}</h3><p>Query: <code>${sub.tqlQuery}</code></p><ul>${itemsHtml}</ul>`,
      });
      if (res.success) sentEmails++;
    }

    const next = new Date(now.getTime());
    next.setUTCDate(next.getUTCDate() + (sub.frequency === "weekly" ? 7 : 1));
    await repo.markSubscriptionSent(sub.id, sub.orgId, nowIso, next.toISOString());
  }

  return { processed: due.length, sentEmails };
}
