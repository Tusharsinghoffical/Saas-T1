import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import {
  FilterSubscription,
  RecentSearch,
  SEARCH_LIMITS,
  SavedFilter,
  SearchHit,
  SearchScope,
  SearchUserScope,
} from "../entities/SearchTypes";
import { TqlMatchableTask } from "../entities/TqlParser";

export interface ISearchRepository {
  searchFts(
    orgId: string,
    queryText: string,
    scope: SearchScope,
    limit: number,
    userScope?: SearchUserScope
  ): Promise<SearchHit[]>;
  listOrgTasksForTql(
    orgId: string,
    limit?: number,
    userScope?: SearchUserScope
  ): Promise<TqlMatchableTask[]>;
  listSavedFilters(orgId: string, userId: string): Promise<SavedFilter[]>;
  getSavedFilterById(filterId: string, orgId: string): Promise<SavedFilter | null>;
  saveFilter(input: {
    id?: string;
    orgId: string;
    userId: string;
    name: string;
    tqlQuery: string;
    filterJson: Record<string, unknown>;
    isShared: boolean;
    isQuickFilter: boolean;
  }): Promise<SavedFilter>;
  softDeleteSavedFilter(filterId: string, orgId: string): Promise<void>;
  listFilterSubscriptions(orgId: string, userId: string): Promise<FilterSubscription[]>;
  countUserSubscriptions(orgId: string, userId: string): Promise<number>;
  createFilterSubscription(input: {
    orgId: string;
    filterId: string;
    userId: string;
    frequency: "daily" | "weekly";
    nextRunAt: string;
  }): Promise<FilterSubscription>;
  softDeleteFilterSubscription(subId: string, orgId: string, userId: string): Promise<void>;
  listDueSubscriptions(nowIso: string): Promise<Array<FilterSubscription & { userEmail: string | null; filterName: string; tqlQuery: string }>>;
  markSubscriptionSent(subId: string, orgId: string, sentAt: string, nextRunAt: string): Promise<void>;
  listRecentSearches(orgId: string, userId: string): Promise<RecentSearch[]>;
  recordRecentSearch(orgId: string, userId: string, queryText: string, scope: SearchScope): Promise<void>;
}

function mapSavedFilter(r: any): SavedFilter {
  return {
    id: r.id,
    orgId: r.org_id,
    userId: r.user_id,
    name: r.name,
    tqlQuery: r.tql_query || "",
    filterJson: (r.filter_json || {}) as Record<string, unknown>,
    isShared: Boolean(r.is_shared),
    isQuickFilter: Boolean(r.is_quick_filter),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapSub(r: any): FilterSubscription {
  return {
    id: r.id,
    orgId: r.org_id,
    filterId: r.filter_id,
    userId: r.user_id,
    frequency: r.frequency,
    isActive: Boolean(r.is_active),
    lastSentAt: r.last_sent_at ?? null,
    nextRunAt: r.next_run_at,
    createdAt: r.created_at,
  };
}

interface ResolvedVisibility {
  isAdmin: boolean;
  isManager: boolean;
  userId: string;
  assignedTaskIds: Set<string>;
  managedTeamIds: Set<string>;
  visibleProjectIds: Set<string> | null;
  publicSpaceIds: Set<string>;
  visibleChannelIds: Set<string>;
  isTaskVisible: (t: {
    id: string;
    created_by?: string | null;
    team_id?: string | null;
    project_id?: string | null;
  }) => boolean;
}

async function resolveUserVisibility(
  db: any,
  orgId: string,
  userScope?: SearchUserScope
): Promise<ResolvedVisibility | null> {
  if (!userScope?.userId) return null;
  const { userId, role } = userScope;
  const isAdmin = role === "admin";
  const isManager = role === "manager";

  const [
    assigneesRes,
    projMembersRes,
    chanMembersRes,
    profileRes,
    teamsRes,
    projectsRes,
    spacesRes,
    channelsRes,
  ] = await Promise.all([
    db.from("task_assignees").select("task_id").eq("user_id", userId),
    db.from("project_members").select("project_id").eq("org_id", orgId).eq("user_id", userId),
    db.from("channel_members").select("channel_id").eq("org_id", orgId).eq("user_id", userId),
    db.from("profiles").select("team_id").eq("id", userId).maybeSingle(),
    db.from("teams").select("id").eq("org_id", orgId).eq("manager_id", userId),
    db.from("projects").select("id, lead_user_id, created_by, team_id").eq("org_id", orgId).is("deleted_at", null),
    db.from("doc_spaces").select("id, is_private").eq("org_id", orgId).is("deleted_at", null),
    db.from("chat_channels").select("id, channel_type").eq("org_id", orgId).is("deleted_at", null),
  ]);

  const assignedTaskIds = new Set<string>(
    (assigneesRes.data || []).map((r: any) => r.task_id).filter(Boolean)
  );
  const projectMemberIds = new Set<string>(
    (projMembersRes.data || []).map((r: any) => r.project_id).filter(Boolean)
  );
  const visibleChannelIds = new Set<string>(
    (chanMembersRes.data || []).map((r: any) => r.channel_id).filter(Boolean)
  );
  for (const ch of channelsRes.data || []) {
    if (ch.channel_type === "public" || (isAdmin && ch.channel_type !== "dm" && ch.channel_type !== "group_dm")) {
      visibleChannelIds.add(ch.id);
    }
  }

  const publicSpaceIds = new Set<string>(
    (spacesRes.data || []).filter((s: any) => !s.is_private).map((s: any) => s.id)
  );

  const managedTeamIds = new Set<string>();
  if (profileRes.data?.team_id) managedTeamIds.add(profileRes.data.team_id);
  for (const tm of teamsRes.data || []) {
    if (tm.id) managedTeamIds.add(tm.id);
  }

  // Also include projects where employee has an assigned task
  if (!isAdmin && assignedTaskIds.size > 0) {
    const { data: assignedTaskRows } = await db
      .from("tasks")
      .select("project_id")
      .eq("org_id", orgId)
      .in("id", Array.from(assignedTaskIds))
      .is("deleted_at", null);
    for (const tr of assignedTaskRows || []) {
      if (tr.project_id) projectMemberIds.add(tr.project_id);
    }
  }

  let visibleProjectIds: Set<string> | null = null;
  if (!isAdmin) {
    visibleProjectIds = new Set<string>(projectMemberIds);
    for (const p of projectsRes.data || []) {
      if (
        p.lead_user_id === userId ||
        p.created_by === userId ||
        (isManager && p.team_id && managedTeamIds.has(p.team_id))
      ) {
        visibleProjectIds.add(p.id);
      }
    }
  }

  const isTaskVisible = (t: {
    id: string;
    created_by?: string | null;
    team_id?: string | null;
    project_id?: string | null;
  }) => {
    if (isAdmin) return true;
    if (assignedTaskIds.has(t.id) || t.created_by === userId) return true;
    if (isManager) {
      if (t.team_id && managedTeamIds.has(t.team_id)) return true;
      if (t.project_id && visibleProjectIds?.has(t.project_id)) return true;
    }
    return false;
  };

  return {
    isAdmin,
    isManager,
    userId,
    assignedTaskIds,
    managedTeamIds,
    visibleProjectIds,
    publicSpaceIds,
    visibleChannelIds,
    isTaskVisible,
  };
}

export class SupabaseSearchRepository implements ISearchRepository {
  async searchFts(
    orgId: string,
    queryText: string,
    scope: SearchScope,
    limit: number,
    userScope?: SearchUserScope
  ): Promise<SearchHit[]> {
    const db = createServerDbClient() as any;
    const vis = await resolveUserVisibility(db, orgId, userScope);
    const hits: SearchHit[] = [];
    const perSourceLimit = Math.max(8, Math.min(limit * 2, 50));
    const q = queryText.trim();

    if (scope === "all" || scope === "tasks") {
      let taskRows: any[] = [];
      if (q) {
        const { data: ftsRows } = await db
          .from("tasks")
          .select("id, title, issue_key, status, priority, project_id, team_id, created_by, updated_at")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .textSearch("search_vector", q, { type: "websearch", config: "english" })
          .limit(perSourceLimit);
        taskRows = ftsRows || [];

        if (taskRows.length === 0) {
          const { data: ilikeRows } = await db
            .from("tasks")
            .select("id, title, issue_key, status, priority, project_id, team_id, created_by, updated_at")
            .eq("org_id", orgId)
            .is("deleted_at", null)
            .or(`title.ilike.%${q}%,issue_key.ilike.%${q}%,description.ilike.%${q}%`)
            .order("updated_at", { ascending: false })
            .limit(perSourceLimit);
          taskRows = ilikeRows || [];
        }
      } else {
        const { data: recentTasks } = await db
          .from("tasks")
          .select("id, title, issue_key, status, priority, project_id, team_id, created_by, updated_at")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .limit(perSourceLimit);
        taskRows = recentTasks || [];
      }

      for (const r of taskRows) {
        if (vis && !vis.isTaskVisible(r)) continue;
        hits.push({
          id: r.id,
          entityType: "task",
          title: r.title,
          issueKey: r.issue_key ?? null,
          status: r.status,
          priority: r.priority,
          projectId: r.project_id ?? null,
          taskId: r.id,
          updatedAt: r.updated_at,
        });
      }
    }

    if (scope === "all" || scope === "projects") {
      let projQuery = db
        .from("projects")
        .select("id, key, name, description, updated_at")
        .eq("org_id", orgId)
        .is("deleted_at", null);
      if (q) projQuery = projQuery.or(`name.ilike.%${q}%,key.ilike.%${q}%`);
      const { data: projRows } = await projQuery.order("updated_at", { ascending: false }).limit(perSourceLimit);

      for (const p of projRows || []) {
        if (vis && !vis.isAdmin && !vis.visibleProjectIds?.has(p.id)) continue;
        hits.push({
          id: p.id,
          entityType: "project",
          title: `${p.key} — ${p.name}`,
          subtitle: p.description ?? null,
          projectId: p.id,
          updatedAt: p.updated_at,
        });
      }
    }

    if (scope === "all" || scope === "comments") {
      let cmtQuery = db
        .from("task_comments")
        .select("id, task_id, body, created_at, tasks!inner(id, org_id, title, issue_key, project_id, team_id, created_by, deleted_at)")
        .eq("tasks.org_id", orgId)
        .is("tasks.deleted_at", null);
      if (q) cmtQuery = cmtQuery.ilike("body", `%${q}%`);
      const { data: commentRows } = await cmtQuery.order("created_at", { ascending: false }).limit(perSourceLimit);

      for (const c of commentRows || []) {
        if (vis && !vis.isTaskVisible({
          id: c.task_id,
          created_by: c.tasks?.created_by,
          team_id: c.tasks?.team_id,
          project_id: c.tasks?.project_id,
        })) continue;
        hits.push({
          id: c.id,
          entityType: "comment",
          title: c.body.slice(0, 120),
          subtitle: `Comment on ${c.tasks?.issue_key || c.tasks?.title || "Task"}`,
          taskId: c.task_id,
          issueKey: c.tasks?.issue_key ?? null,
          updatedAt: c.created_at,
        });
      }
    }

    if (scope === "all" || scope === "files") {
      let fileQuery = db
        .from("task_attachments")
        .select("id, task_id, file_name, created_at, tasks!inner(id, org_id, title, issue_key, project_id, team_id, created_by, deleted_at)")
        .eq("tasks.org_id", orgId)
        .is("tasks.deleted_at", null);
      if (q) fileQuery = fileQuery.ilike("file_name", `%${q}%`);
      const { data: fileRows } = await fileQuery.order("created_at", { ascending: false }).limit(perSourceLimit);

      for (const f of fileRows || []) {
        if (vis && !vis.isTaskVisible({
          id: f.task_id,
          created_by: f.tasks?.created_by,
          team_id: f.tasks?.team_id,
          project_id: f.tasks?.project_id,
        })) continue;
        hits.push({
          id: f.id,
          entityType: "file",
          title: f.file_name || "Attachment",
          subtitle: `Attached to ${f.tasks?.issue_key || f.tasks?.title || "Task"}`,
          taskId: f.task_id,
          issueKey: f.tasks?.issue_key ?? null,
          updatedAt: f.created_at,
        });
      }
    }

    if (scope === "all" || scope === "docs") {
      let docQuery = db
        .from("doc_pages")
        .select("id, space_id, title, content_markdown, created_by, updated_at")
        .eq("org_id", orgId)
        .is("deleted_at", null);
      if (q) docQuery = docQuery.or(`title.ilike.%${q}%,content_markdown.ilike.%${q}%`);
      const { data: docRows } = await docQuery.order("updated_at", { ascending: false }).limit(perSourceLimit);

      for (const d of docRows || []) {
        if (vis && !vis.isAdmin && !vis.publicSpaceIds.has(d.space_id) && d.created_by !== vis.userId) continue;
        hits.push({
          id: d.id,
          entityType: "doc",
          title: d.title || "Untitled Note",
          subtitle: (d.content_markdown || "").slice(0, 100) || "Team Doc",
          spaceId: d.space_id,
          pageId: d.id,
          updatedAt: d.updated_at,
        });
      }
    }

    if (scope === "all" || scope === "messages") {
      let msgQuery = db
        .from("messages")
        .select("id, channel_id, body, created_at")
        .eq("org_id", orgId)
        .is("deleted_at", null);
      if (q) msgQuery = msgQuery.ilike("body", `%${q}%`);
      const { data: msgRows } = await msgQuery.order("created_at", { ascending: false }).limit(perSourceLimit);

      for (const m of msgRows || []) {
        if (vis && !vis.visibleChannelIds.has(m.channel_id)) continue;
        hits.push({
          id: m.id,
          entityType: "message",
          title: (m.body || "").slice(0, 120),
          subtitle: "Team Chat message",
          channelId: m.channel_id,
          messageId: m.id,
          updatedAt: m.created_at,
        });
      }
    }

    return hits.slice(0, limit);
  }

  async listOrgTasksForTql(
    orgId: string,
    limit: number = 500,
    userScope?: SearchUserScope
  ): Promise<TqlMatchableTask[]> {
    const admin = createServerDbClient() as any;
    const vis = await resolveUserVisibility(admin, orgId, userScope);
    const { data, error } = await admin
      .from("tasks")
      .select(
        `
        id, title, description, status, priority, issue_type, issue_key, project_id, team_id, created_by, sprint_id, story_points, due_date, created_at,
        projects (key),
        task_assignees (user_id),
        task_labels (labels (name))
      `
      )
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) throw new Error(error.message);
    return (data || [])
      .filter((r: any) => !vis || vis.isTaskVisible(r))
      .map((r: any) => ({
        id: r.id,
        title: r.title,
        description: r.description ?? null,
        status: r.status,
        priority: r.priority,
        issueType: r.issue_type || "task",
        issueKey: r.issue_key ?? null,
        projectKey: r.projects?.key ?? null,
        projectId: r.project_id ?? null,
        sprintId: r.sprint_id ?? null,
        teamId: r.team_id ?? null,
        createdBy: r.created_by ?? null,
        assigneeIds: (r.task_assignees || []).map((a: any) => a.user_id),
        labelNames: (r.task_labels || [])
          .map((tl: any) => tl.labels?.name)
          .filter(Boolean),
        storyPoints: r.story_points ?? null,
        dueDate: r.due_date ?? null,
        createdAt: r.created_at,
      }));
  }

  async listSavedFilters(orgId: string, userId: string): Promise<SavedFilter[]> {
    const db = createServerDbClient();
    const { data, error } = await (db as any)
      .from("saved_filters")
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .or(`is_shared.eq.true,user_id.eq.${userId}`)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapSavedFilter);
  }

  async getSavedFilterById(filterId: string, orgId: string): Promise<SavedFilter | null> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("saved_filters")
      .select("*")
      .eq("id", filterId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? mapSavedFilter(data) : null;
  }

  async saveFilter(input: {
    id?: string;
    orgId: string;
    userId: string;
    name: string;
    tqlQuery: string;
    filterJson: Record<string, unknown>;
    isShared: boolean;
    isQuickFilter: boolean;
  }): Promise<SavedFilter> {
    const admin = createServerDbClient();
    if (input.id) {
      const { data, error } = await (admin as any)
        .from("saved_filters")
        .update({
          name: input.name,
          tql_query: input.tqlQuery,
          filter_json: input.filterJson,
          is_shared: input.isShared,
          is_quick_filter: input.isQuickFilter,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.id)
        .eq("org_id", input.orgId)
        .select()
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to update saved filter");
      return mapSavedFilter(data);
    }

    const { data, error } = await (admin as any)
      .from("saved_filters")
      .insert({
        org_id: input.orgId,
        user_id: input.userId,
        name: input.name,
        tql_query: input.tqlQuery,
        filter_json: input.filterJson,
        is_shared: input.isShared,
        is_quick_filter: input.isQuickFilter,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to save filter");
    return mapSavedFilter(data);
  }

  async softDeleteSavedFilter(filterId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("saved_filters")
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", filterId)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
  }

  async listFilterSubscriptions(orgId: string, userId: string): Promise<FilterSubscription[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("filter_subscriptions")
      .select("*")
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapSub);
  }

  async countUserSubscriptions(orgId: string, userId: string): Promise<number> {
    const admin = createServerDbClient();
    const { count } = await (admin as any)
      .from("filter_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .is("deleted_at", null);
    return count || 0;
  }

  async createFilterSubscription(input: {
    orgId: string;
    filterId: string;
    userId: string;
    frequency: "daily" | "weekly";
    nextRunAt: string;
  }): Promise<FilterSubscription> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("filter_subscriptions")
      .insert({
        org_id: input.orgId,
        filter_id: input.filterId,
        user_id: input.userId,
        frequency: input.frequency,
        next_run_at: input.nextRunAt,
        is_active: true,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create filter subscription");
    return mapSub(data);
  }

  async softDeleteFilterSubscription(subId: string, orgId: string, userId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("filter_subscriptions")
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq("id", subId)
      .eq("org_id", orgId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  }

  async listDueSubscriptions(nowIso: string) {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("filter_subscriptions")
      .select(
        `
        *,
        saved_filters!inner(name, tql_query, deleted_at),
        profiles:user_id(email)
      `
      )
      .eq("is_active", true)
      .is("deleted_at", null)
      .is("saved_filters.deleted_at", null)
      .lte("next_run_at", nowIso)
      .limit(100);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      ...mapSub(r),
      userEmail: r.profiles?.email ?? null,
      filterName: r.saved_filters?.name || "Saved Filter",
      tqlQuery: r.saved_filters?.tql_query || "",
    }));
  }

  async markSubscriptionSent(
    subId: string,
    orgId: string,
    sentAt: string,
    nextRunAt: string
  ): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("filter_subscriptions")
      .update({ last_sent_at: sentAt, next_run_at: nextRunAt })
      .eq("id", subId)
      .eq("org_id", orgId);
  }

  async listRecentSearches(orgId: string, userId: string): Promise<RecentSearch[]> {
    const db = createServerDbClient();
    const { data, error } = await (db as any)
      .from("recent_searches")
      .select("*")
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(SEARCH_LIMITS.MAX_RECENT_SEARCHES);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      userId: r.user_id,
      queryText: r.query_text,
      scope: r.scope as SearchScope,
      createdAt: r.created_at,
    }));
  }

  async recordRecentSearch(
    orgId: string,
    userId: string,
    queryText: string,
    scope: SearchScope
  ): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any).from("recent_searches").insert({
      org_id: orgId,
      user_id: userId,
      query_text: queryText.slice(0, 300),
      scope,
    });
  }
}

export const searchRepository = new SupabaseSearchRepository();
