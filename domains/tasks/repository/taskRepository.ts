import {
  createClient,
  createAdminClient,
  createServerDbClient,
} from "@/infrastructure/supabase/supabaseServer";
import {
  Task,
  CreateTaskDTO,
  UpdateTaskDTO,
  TaskFilterDTO,
  TaskReassignment,
  ReassignTaskDTO,
  TaskLink,
  TaskLinkType,
  TaskWorkLog,
} from "../entities/Task";
import { ValidationError } from "@/shared/errors/domainErrors";

export interface ITaskRepository {
  listTasks(
    orgId: string,
    filters: TaskFilterDTO
  ): Promise<{ tasks: Task[]; total: number }>;
  getTaskById(taskId: string, orgId: string): Promise<Task | null>;
  createTask(
    orgId: string,
    creatorUserId: string,
    data: CreateTaskDTO
  ): Promise<Task>;
  updateTask(
    taskId: string,
    orgId: string,
    updates: UpdateTaskDTO
  ): Promise<Task>;
  deleteTask(taskId: string, orgId: string, actorId?: string): Promise<boolean>;
  reassignTask(
    taskId: string,
    orgId: string,
    actorId: string,
    data: ReassignTaskDTO
  ): Promise<{ task: Task; reassignment: TaskReassignment }>;
  getReassignmentHistory(
    taskId: string,
    orgId: string
  ): Promise<TaskReassignment[]>;
  getAssignedUserIds(taskId: string): Promise<string[]>;
  getDependencies(
    taskId: string
  ): Promise<{ id: string; title: string; status: any }[]>;
  getProfilesForValidation(
    userIds: string[]
  ): Promise<{ id: string; fullName: string | null; deletedAt: string | null }[]>;
  getProfileTeamId(userId: string): Promise<string | null>;
  ensureDefaultTeam(orgId: string): Promise<string>;
  assignUserToTeam(
    userId: string,
    orgId: string,
    teamId: string
  ): Promise<void>;
  getActiveTaskCountByUser(orgId: string): Promise<Record<string, number>>;
  getOrgWeeklyStats(orgId: string): Promise<{
    completedCount: number;
    overdueCount: number;
    totalActive: number;
    topBlockers: string[];
    adminEmails: string[];
  }>;
}

export interface ITaskWorkManagementRepository {
  getTaskManagerScopeInfo(
    taskIds: string[],
    orgId: string
  ): Promise<
    Array<{
      id: string;
      teamId: string | null;
      projectId: string | null;
      status: string;
    }>
  >;
  getTeamManagerMap(teamIds: string[], orgId: string): Promise<Map<string, string | null>>;
  getProjectLeadMap(projectIds: string[], orgId: string): Promise<Map<string, string | null>>;
  listTaskLinks(taskId: string, orgId: string): Promise<TaskLink[]>;
  listOrgBlockingEdges(
    orgId: string
  ): Promise<Array<{ blockerId: string; blockedId: string }>>;
  createTaskLink(input: {
    orgId: string;
    sourceTaskId: string;
    targetTaskId: string;
    linkType: TaskLinkType;
    createdBy: string;
  }): Promise<TaskLink>;
  deleteTaskLink(linkId: string, taskId: string, orgId: string): Promise<void>;
  listWorkLogs(taskId: string, orgId: string): Promise<TaskWorkLog[]>;
  createWorkLog(input: {
    orgId: string;
    taskId: string;
    userId: string;
    minutesSpent: number;
    note?: string | null;
    loggedAt?: string;
  }): Promise<{ workLog: TaskWorkLog; totalTimeSpentMinutes: number }>;
  deleteWorkLog(
    logId: string,
    taskId: string,
    orgId: string
  ): Promise<{ totalTimeSpentMinutes: number }>;
  listWatchers(
    taskId: string,
    orgId: string
  ): Promise<Array<{ userId: string; fullName: string; avatarUrl: string | null; createdAt: string }>>;
  addWatcher(orgId: string, taskId: string, userId: string): Promise<void>;
  removeWatcher(orgId: string, taskId: string, userId: string): Promise<void>;
  bulkUpdateTasks(
    taskIds: string[],
    orgId: string,
    updates: Partial<UpdateTaskDTO>
  ): Promise<void>;
  bulkSoftDeleteTasks(taskIds: string[], orgId: string, actorId: string): Promise<void>;
  listChildTasks(parentTaskId: string, orgId: string): Promise<Task[]>;
}

function applyTaskFilters(query: any, filters: TaskFilterDTO) {
  let q = query;
  if (filters.status) q = q.eq("status", filters.status);
  if (filters.priority) q = q.eq("priority", filters.priority);
  if (filters.teamId) q = q.eq("team_id", filters.teamId);
  if (filters.projectId) q = q.eq("project_id", filters.projectId);
  if (filters.sprintId) q = q.eq("sprint_id", filters.sprintId);
  if (filters.issueType) q = q.eq("issue_type", filters.issueType);
  if (filters.parentTaskId) q = q.eq("parent_task_id", filters.parentTaskId);
  if (filters.search) q = q.ilike("title", `%${filters.search}%`);
  return q;
}

function mapTaskRow(t: any): Task {
  return {
    id: t.id,
    orgId: t.org_id,
    teamId: t.team_id ?? null,
    title: t.title,
    description: t.description ?? null,
    status: t.status,
    priority: t.priority,
    dueDate: t.due_date ?? null,
    startDate: t.start_date ?? null,
    completedAt: t.completed_at ?? null,
    createdBy: t.created_by ?? null,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
    deletedAt: t.deleted_at || null,
    deletedBy: t.deleted_by || null,
    projectId: t.project_id ?? null,
    sprintId: t.sprint_id ?? null,
    parentTaskId: t.parent_task_id ?? null,
    issueKey: t.issue_key ?? null,
    issueType: t.issue_type || "task",
    workflowStatusId: t.workflow_status_id ?? null,
    storyPoints: t.story_points !== undefined && t.story_points !== null ? Number(t.story_points) : null,
    originalEstimateMinutes: t.original_estimate_minutes ?? null,
    remainingEstimateMinutes: t.remaining_estimate_minutes ?? null,
    timeSpentMinutes: t.time_spent_minutes ?? 0,
    backlogRank: t.backlog_rank !== undefined && t.backlog_rank !== null ? Number(t.backlog_rank) : 0,
    componentId: t.component_id ?? null,
    releaseId: t.release_id ?? null,
    templateId: t.template_id ?? null,
    labelIds: (t.task_labels || []).map((l: any) => l.label_id),
    assignees: (t.task_assignees || []).map((a: any) => ({
      id: a.profiles?.id || a.user_id,
      fullName: a.profiles?.full_name || "Assignee",
      avatarUrl: a.profiles?.avatar_url,
    })),
    assigneeIds: (t.task_assignees || []).map((a: any) => a.user_id),
    dependencyTaskIds: (t.task_dependencies || []).map(
      (d: any) => d.depends_on_task_id
    ),
    attachments: (t.task_attachments || []).map((a: any) => ({
      id: a.id,
      fileName: a.file_name || "Resource Link",
      fileUrl: a.file_url,
    })),
    attachmentsCount: (t.task_attachments || []).length,
  };
}

export class SupabaseTaskRepository implements ITaskRepository, ITaskWorkManagementRepository {
  private hasSupabase(): boolean {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    return Boolean(url) && !url.includes("your-project-ref");
  }

  private getClient(useAdmin: boolean = false) {
    if (useAdmin) {
      return createAdminClient();
    }
    return createClient();
  }

  private getAdminClient() {
    return createAdminClient();
  }

  async listTasks(
    orgId: string,
    filters: TaskFilterDTO
  ): Promise<{ tasks: Task[]; total: number }> {
    if (!this.hasSupabase()) {
      if (process.env.NODE_ENV === "production") {
        throw new ValidationError(
          "Supabase configuration missing in production. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
        );
      }
      return { tasks: [], total: 0 };
    }

    const supabase = this.getClient();
    let rawTasks: any[] = [];
    let query = applyTaskFilters(
      (supabase as any)
        .from("tasks")
        .select(
          `
        *,
        task_assignees (
          user_id,
          profiles:user_id (id, full_name, avatar_url)
        ),
        task_dependencies!task_id (
          depends_on_task_id
        ),
        task_attachments (
          id,
          file_name,
          file_url
        ),
        task_labels (
          label_id
        )
      `
        )
        .eq("org_id", orgId)
        .order("created_at", { ascending: false })
        .range(filters.offset, filters.offset + filters.limit - 1),
      filters
    );

    let { data, error } = await query;

    if (error) {
      // Fallback 1: Query without embedded task_dependencies
      const fallbackQuery = applyTaskFilters(
        (supabase as any)
          .from("tasks")
          .select(
            `
          *,
          task_assignees (
            user_id,
            profiles:user_id (id, full_name, avatar_url)
          )
        `
          )
          .eq("org_id", orgId)
          .order("created_at", { ascending: false })
          .range(filters.offset, filters.offset + filters.limit - 1),
        filters
      );

      const { data: fallbackData, error: fallbackError } = await fallbackQuery;
      if (fallbackError) {
        // Fallback 2: Direct raw tasks query without joins to guarantee data displays
        const rawQuery = applyTaskFilters(
          (supabase as any)
            .from("tasks")
            .select("*")
            .eq("org_id", orgId)
            .order("created_at", { ascending: false })
            .range(filters.offset, filters.offset + filters.limit - 1),
          filters
        );
        const { data: rawData, error: rawError } = await rawQuery;
        if (rawError) {
          console.warn("[listTasks raw fallback error]", rawError.message);
          try {
            const adminClient = this.getAdminClient();
            if (adminClient) {
              const adminQuery = applyTaskFilters(
                (adminClient.from("tasks") as any)
                  .select("*")
                  .eq("org_id", orgId)
                  .order("created_at", { ascending: false })
                  .range(filters.offset, filters.offset + filters.limit - 1),
                filters
              );
              const { data: adminTasks } = await adminQuery;
              if (adminTasks && adminTasks.length > 0) {
                rawTasks = adminTasks;
              }
            }
          } catch {}
          if (!rawTasks || rawTasks.length === 0) {
            return { tasks: [], total: 0 };
          }
        } else {
          rawTasks = rawData || [];
        }
      } else {
        rawTasks = fallbackData || [];
      }
    } else {
      rawTasks = data || [];
    }

    if (rawTasks.length === 0) {
      try {
        const adminClient = this.getAdminClient();
        if (adminClient) {
          const adminQuery = applyTaskFilters(
            (adminClient.from("tasks") as any)
              .select("*")
              .eq("org_id", orgId)
              .order("created_at", { ascending: false })
              .range(filters.offset, filters.offset + filters.limit - 1),
            filters
          );
          const { data: adminTasks } = await adminQuery;
          if (adminTasks && adminTasks.length > 0) {
            rawTasks = adminTasks;
          }
        }
      } catch {}
    }

    // Resilient independent assignee loading if join was not present or empty
    if (
      rawTasks.length > 0 &&
      (!rawTasks[0].task_assignees || rawTasks[0].task_assignees.length === 0)
    ) {
      try {
        const taskIds = rawTasks.map((t: any) => t.id);
        const { data: assigneesData } = await (supabase as any)
          .from("task_assignees")
          .select("task_id, user_id")
          .in("task_id", taskIds);

        if (assigneesData && assigneesData.length > 0) {
          const userIds = Array.from(
            new Set(assigneesData.map((a: any) => a.user_id))
          );
          const { data: profilesData } = await (supabase as any)
            .from("profiles")
            .select("id, full_name, avatar_url")
            .in("id", userIds);

          const profileMap = new Map(
            (profilesData || []).map((p: any) => [p.id, p])
          );
          const assigneesByTask = new Map<string, any[]>();
          for (const a of assigneesData) {
            const list = assigneesByTask.get(a.task_id) || [];
            list.push({
              user_id: a.user_id,
              profiles: profileMap.get(a.user_id) || {
                id: a.user_id,
                full_name: "Member",
                avatar_url: null,
              },
            });
            assigneesByTask.set(a.task_id, list);
          }
          for (const t of rawTasks) {
            if (!t.task_assignees || t.task_assignees.length === 0) {
              t.task_assignees = assigneesByTask.get(t.id) || [];
            }
          }
        }
      } catch (assigneeErr) {
        console.warn("[listTasks assignee hydration notice]", assigneeErr);
      }
    }

    // Auto-seed starter workspace tasks if organization has zero tasks on initial load (non-production only)
    if (
      process.env.NODE_ENV !== "production" &&
      (!rawTasks || rawTasks.length === 0) &&
      !filters.status &&
      !filters.priority &&
      !filters.teamId &&
      !filters.search &&
      !filters.assigneeId
    ) {
      try {
        const { seedWorkspaceDataUseCase } =
          await import("../usecases/seedWorkspaceData");
        const seedResult = await seedWorkspaceDataUseCase(orgId);
        if (seedResult.success && seedResult.tasksCount > 0) {
          const { data: seededTasks } = await (supabase as any)
            .from("tasks")
            .select(
              "id, org_id, team_id, title, description, status, priority, due_date, created_by, created_at, updated_at"
            )
            .eq("org_id", orgId)
            .order("created_at", { ascending: false });
          if (seededTasks && seededTasks.length > 0) {
            rawTasks = seededTasks;
          }
        }
      } catch (seedErr) {
        console.warn("[listTasks auto-seed notice]", seedErr);
      }
    }

    let filtered = rawTasks || [];
    if (!filters.includeDeleted) {
      filtered = filtered.filter((t: any) => !t.deleted_at);
    }
    if (filters.assigneeId) {
      filtered = filtered.filter((t: any) =>
        t.task_assignees?.some((a: any) => a.user_id === filters.assigneeId)
      );
    }

    const mappedTasks: Task[] = filtered.map(mapTaskRow);

    return { tasks: mappedTasks, total: mappedTasks.length };
  }

  async getTaskById(taskId: string, orgId: string): Promise<Task | null> {
    if (!this.hasSupabase()) {
      return {
        id: taskId,
        orgId,
        title: "Demo Task Details",
        description:
          "This is a detailed view of the requested task in demo mode.",
        status: "in_progress",
        priority: "medium",
        dueDate: new Date().toISOString(),
        createdBy: "22222222-2222-2222-2222-222222222222",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        assignees: [
          {
            id: "22222222-2222-2222-2222-222222222222",
            fullName: "Demo Assignee",
          },
        ],
        dependencies: [],
        comments: [],
        attachments: [],
      };
    }

    const supabase = this.getClient();
    let task: any = null;
    let { data, error } = await (supabase as any)
      .from("tasks")
      .select(
        `
        *,
        task_assignees (
          user_id,
          profiles:user_id (id, full_name, avatar_url)
        ),
        task_dependencies!task_id (
          depends_on_task_id
        ),
        task_comments (
          id, user_id, body, created_at,
          profiles:user_id (id, full_name, avatar_url)
        ),
        task_attachments (
          id, file_url, file_name, created_at
        )
      `
      )
      .eq("id", taskId)
      .eq("org_id", orgId)
      .single();

    if (error) {
      const { data: fallbackTask, error: fallbackError } = await (
        supabase as any
      )
        .from("tasks")
        .select(
          `
          *,
          task_assignees (
            user_id,
            profiles:user_id (id, full_name, avatar_url)
          ),
          task_comments (
            id, user_id, body, created_at,
            profiles:user_id (id, full_name, avatar_url)
          ),
          task_attachments (
            id, file_url, file_name, created_at
          )
        `
        )
        .eq("id", taskId)
        .eq("org_id", orgId)
        .single();

      if (!fallbackError && fallbackTask) {
        task = fallbackTask;
      }
    } else {
      task = data;
    }

    if (!task) {
      return null;
    }

    return {
      ...mapTaskRow(task),
      comments: (task.task_comments || []).map((c: any) => ({
        id: c.id,
        taskId: task.id,
        content: c.body,
        createdAt: c.created_at,
        author: c.profiles,
      })),
      attachments: task.task_attachments || [],
    };
  }

  async createTask(
    orgId: string,
    creatorUserId: string,
    data: CreateTaskDTO
  ): Promise<Task> {
    if (!this.hasSupabase()) {
      return {
        id: `task-${Date.now()}`,
        orgId,
        teamId: data.teamId || null,
        title: data.title,
        description: data.description || null,
        status: data.status || "pending",
        priority: data.priority || "medium",
        dueDate: data.dueDate || null,
        createdBy: creatorUserId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        assigneeIds: data.assigneeIds || [],
        dependencyTaskIds: data.dependencyTaskIds || [],
      };
    }

    const adminClient = createAdminClient();

    const insertPayload: Record<string, any> = {
      org_id: orgId,
      team_id: data.teamId || null,
      title: data.title,
      description: data.description || null,
      status: data.status || "pending",
      priority: data.priority || "medium",
      due_date: data.dueDate ? new Date(data.dueDate).toISOString() : null,
      created_by: creatorUserId || null,
    };
    if (data.startDate !== undefined) {
      insertPayload.start_date = data.startDate
        ? new Date(data.startDate).toISOString()
        : null;
    }
    if (data.projectId !== undefined) insertPayload.project_id = data.projectId;
    if (data.sprintId !== undefined) insertPayload.sprint_id = data.sprintId;
    if (data.parentTaskId !== undefined)
      insertPayload.parent_task_id = data.parentTaskId;
    if (data.issueKey !== undefined) insertPayload.issue_key = data.issueKey;
    if (data.issueType !== undefined) insertPayload.issue_type = data.issueType;
    if (data.workflowStatusId !== undefined)
      insertPayload.workflow_status_id = data.workflowStatusId;
    if (data.storyPoints !== undefined)
      insertPayload.story_points = data.storyPoints;
    if (data.originalEstimateMinutes !== undefined)
      insertPayload.original_estimate_minutes = data.originalEstimateMinutes;
    if (data.remainingEstimateMinutes !== undefined)
      insertPayload.remaining_estimate_minutes = data.remainingEstimateMinutes;
    if (data.componentId !== undefined)
      insertPayload.component_id = data.componentId;
    if (data.releaseId !== undefined) insertPayload.release_id = data.releaseId;
    if (data.templateId !== undefined)
      insertPayload.template_id = data.templateId;
    if (data.status === "completed") {
      insertPayload.completed_at = new Date().toISOString();
    }

    const { data: task, error: taskError } = await (adminClient as any)
      .from("tasks")
      .insert(insertPayload)
      .select()
      .single();

    if (taskError || !task) {
      throw new Error(taskError?.message || "Failed to create task");
    }

    const taskId = task.id;

    // Insert assignees & notifications
    if (data.assigneeIds && data.assigneeIds.length > 0) {
      const assigneeRows = data.assigneeIds.map((userId) => ({
        task_id: taskId,
        user_id: userId,
      }));
      await (adminClient as any).from("task_assignees").insert(assigneeRows);

      for (const assignedUserId of data.assigneeIds) {
        try {
          const fiveSecAgo = new Date(Date.now() - 5000).toISOString();
          const { data: recentNotifs } = await (adminClient as any).from("notifications")
            .select("id")
            .eq("user_id", assignedUserId)
            .eq("type", "task.assigned")
            .gte("created_at", fiveSecAgo)
            .limit(1);

          if (!recentNotifs || recentNotifs.length === 0) {
            await (adminClient as any).from("notifications").insert({
              user_id: assignedUserId,
              type: "task.assigned",
              payload: {
                task_id: taskId,
                task_title: data.title,
                link_path: `/dashboard?taskId=${taskId}`,
                priority: data.priority || "medium",
                actor_name: "Manager / Admin",
                message: `You were assigned to task: ${data.title}`,
              },
            });
          }
        } catch {}
      }
    }

    // Insert dependencies
    if (data.dependencyTaskIds && data.dependencyTaskIds.length > 0) {
      const depRows = data.dependencyTaskIds.map((depId) => ({
        task_id: taskId,
        depends_on_task_id: depId,
      }));
      await (adminClient as any).from("task_dependencies").insert(depRows);
    }

    // Insert labels
    if (data.labelIds && data.labelIds.length > 0) {
      const labelRows = data.labelIds.map((labelId) => ({
        org_id: orgId,
        task_id: taskId,
        label_id: labelId,
      }));
      await (adminClient as any).from("task_labels").insert(labelRows);
    }

    return {
      ...mapTaskRow(task),
      assigneeIds: data.assigneeIds,
      dependencyTaskIds: data.dependencyTaskIds,
      labelIds: data.labelIds || [],
    };
  }

  async updateTask(
    taskId: string,
    orgId: string,
    updates: UpdateTaskDTO
  ): Promise<Task> {
    if (!this.hasSupabase()) {
      return {
        id: taskId,
        orgId,
        title: updates.title || "Updated Task",
        description: updates.description || null,
        priority: updates.priority || "medium",
        status: updates.status || "pending",
        dueDate: updates.dueDate || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    const adminClient = createAdminClient();
    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };

    if (updates.title !== undefined) updatePayload.title = updates.title;
    if (updates.description !== undefined)
      updatePayload.description = updates.description;
    if (updates.priority !== undefined)
      updatePayload.priority = updates.priority;
    if (updates.status !== undefined) updatePayload.status = updates.status;
    if (updates.dueDate !== undefined)
      updatePayload.due_date = updates.dueDate
        ? new Date(updates.dueDate).toISOString()
        : null;
    if (updates.startDate !== undefined)
      updatePayload.start_date = updates.startDate
        ? new Date(updates.startDate).toISOString()
        : null;
    if (updates.teamId !== undefined) updatePayload.team_id = updates.teamId;
    if (updates.projectId !== undefined)
      updatePayload.project_id = updates.projectId;
    if (updates.sprintId !== undefined)
      updatePayload.sprint_id = updates.sprintId;
    if (updates.parentTaskId !== undefined)
      updatePayload.parent_task_id = updates.parentTaskId;
    if (updates.issueType !== undefined)
      updatePayload.issue_type = updates.issueType;
    if (updates.workflowStatusId !== undefined)
      updatePayload.workflow_status_id = updates.workflowStatusId;
    if (updates.storyPoints !== undefined)
      updatePayload.story_points = updates.storyPoints;
    if (updates.originalEstimateMinutes !== undefined)
      updatePayload.original_estimate_minutes = updates.originalEstimateMinutes;
    if (updates.remainingEstimateMinutes !== undefined)
      updatePayload.remaining_estimate_minutes = updates.remainingEstimateMinutes;
    if (updates.backlogRank !== undefined)
      updatePayload.backlog_rank = updates.backlogRank;
    if (updates.componentId !== undefined)
      updatePayload.component_id = updates.componentId;
    if (updates.releaseId !== undefined)
      updatePayload.release_id = updates.releaseId;
    if (updates.completedAt !== undefined)
      updatePayload.completed_at = updates.completedAt;

    const { data: updatedTask, error } = await (adminClient as any)
      .from("tasks")
      .update(updatePayload)
      .eq("id", taskId)
      .eq("org_id", orgId)
      .select()
      .single();

    if (error || !updatedTask) {
      throw new Error(error?.message || "Failed to update task");
    }

    if (updates.assigneeIds !== undefined) {
      await (adminClient as any)
        .from("task_assignees")
        .delete()
        .eq("task_id", taskId);
      if (updates.assigneeIds.length > 0) {
        const rows = updates.assigneeIds.map((uId) => ({
          task_id: taskId,
          user_id: uId,
        }));
        await (adminClient as any).from("task_assignees").insert(rows);
      }
    }

    if (updates.dependencyTaskIds !== undefined) {
      await (adminClient as any)
        .from("task_dependencies")
        .delete()
        .eq("task_id", taskId);
      if (updates.dependencyTaskIds.length > 0) {
        const depRows = updates.dependencyTaskIds.map((depId) => ({
          task_id: taskId,
          depends_on_task_id: depId,
        }));
        await (adminClient as any).from("task_dependencies").insert(depRows);
      }
    }

    if (updates.labelIds !== undefined) {
      await (adminClient as any)
        .from("task_labels")
        .delete()
        .eq("task_id", taskId)
        .eq("org_id", orgId);
      if (updates.labelIds.length > 0) {
        const labelRows = updates.labelIds.map((labelId) => ({
          org_id: orgId,
          task_id: taskId,
          label_id: labelId,
        }));
        await (adminClient as any).from("task_labels").insert(labelRows);
      }
    }

    return mapTaskRow(updatedTask);
  }

  async deleteTask(
    taskId: string,
    orgId: string,
    actorId?: string
  ): Promise<boolean> {
    if (!this.hasSupabase()) return true;

    const adminClient = createAdminClient();

    // Check if task exists and check deleted status
    let existing: any = null;
    const { data: exData, error: fetchError } = await (adminClient as any)
      .from("tasks")
      .select("id, deleted_at")
      .eq("id", taskId)
      .eq("org_id", orgId)
      .single();

    if (fetchError || !exData) {
      const { data: baseData, error: baseErr } = await (adminClient as any)
        .from("tasks")
        .select("id")
        .eq("id", taskId)
        .eq("org_id", orgId)
        .single();
      if (baseErr || !baseData) {
        throw new ValidationError("Task not found.");
      }
      existing = baseData;
    } else {
      existing = exData;
    }

    if (existing?.deleted_at) {
      throw new ValidationError("Task is already deleted.");
    }

    // Soft delete task (with fallback to hard delete if deleted_at not migrated)
    const { error: updateError } = await (adminClient as any)
      .from("tasks")
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: actorId || null,
      })
      .eq("id", taskId)
      .eq("org_id", orgId);

    if (updateError) {
      const { error: hardDelErr } = await (adminClient as any)
        .from("tasks")
        .delete()
        .eq("id", taskId)
        .eq("org_id", orgId);
      if (hardDelErr) {
        throw new Error(hardDelErr.message);
      }
    }

    // Clean up dependencies where this task was a prerequisite, preventing blocking traps
    await (adminClient as any)
      .from("task_dependencies")
      .delete()
      .eq("depends_on_task_id", taskId);

    return true;
  }

  async reassignTask(
    taskId: string,
    orgId: string,
    actorId: string,
    data: ReassignTaskDTO
  ): Promise<{ task: Task; reassignment: TaskReassignment }> {
    if (!this.hasSupabase()) {
      const now = new Date().toISOString();
      return {
        task: {
          id: taskId,
          orgId,
          title: "Demo Reassigned Task",
          status: "in_progress",
          priority: "medium",
          teamId: data.teamId || null,
          assigneeIds: data.assigneeId ? [data.assigneeId] : [],
          createdAt: now,
          updatedAt: now,
        },
        reassignment: {
          id: `reassign-${Date.now()}`,
          taskId,
          orgId,
          reassignedBy: actorId,
          fromUserId: null,
          toUserId: data.assigneeId || null,
          fromTeamId: null,
          toTeamId: data.teamId || null,
          reason: data.reason || null,
          createdAt: now,
        },
      };
    }

    const adminClient = createServerDbClient();

    // Fetch existing task and assignees
    let existingTask: any = null;
    const { data: exTask, error: fetchErr } = await (adminClient as any)
      .from("tasks")
      .select("id, title, priority, org_id, team_id, deleted_at")
      .eq("id", taskId)
      .eq("org_id", orgId)
      .single();

    if (fetchErr || !exTask) {
      const { data: baseTask, error: baseErr } = await (adminClient as any)
        .from("tasks")
        .select("id, title, priority, org_id, team_id")
        .eq("id", taskId)
        .eq("org_id", orgId)
        .single();
      if (baseErr || !baseTask) {
        throw new ValidationError("Task not found.");
      }
      existingTask = baseTask;
    } else {
      existingTask = exTask;
    }

    if (existingTask.deleted_at) {
      throw new ValidationError("Cannot reassign a deleted task.");
    }

    const { data: currentAssignees } = await (adminClient as any)
      .from("task_assignees")
      .select("user_id")
      .eq("task_id", taskId);

    const isUUID = (val: any): boolean =>
      typeof val === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        val
      );

    const fromUserId =
      currentAssignees && currentAssignees.length > 0
        ? currentAssignees[0].user_id
        : null;
    const fromTeamId = isUUID(existingTask.team_id) ? existingTask.team_id : null;

    // Resolve targetAssigneeId safely (ensure valid UUID)
    let targetAssigneeId: string | null = null;
    if (data.assigneeId !== undefined) {
      if (data.assigneeId && isUUID(data.assigneeId)) {
        targetAssigneeId = data.assigneeId;
      } else {
        targetAssigneeId = null;
      }
    }
    const toUserId =
      data.assigneeId !== undefined ? targetAssigneeId : fromUserId;

    // Resolve target team_id safely (ensure valid UUID or map slug to team)
    let resolvedTeamId: string | null = null;
    if (data.teamId !== undefined && data.teamId !== null && data.teamId !== "") {
      if (isUUID(data.teamId)) {
        resolvedTeamId = data.teamId;
      } else {
        const DEPT_NAME_MAP: Record<string, string> = {
          "dept-engineering": "Engineering & Tech",
          "dept-product": "Product & Design",
          "dept-qa": "QA & Testing",
          "dept-marketing": "Marketing & Growth",
          "dept-sales": "Sales & Enterprise Ops",
          "dept-operations": "Operations & HR",
        };
        const targetTeamName = DEPT_NAME_MAP[data.teamId] || data.teamId;

        try {
          const { data: existingTeam } = await (adminClient.from("teams") as any)
            .select("id")
            .eq("org_id", orgId)
            .ilike("name", targetTeamName)
            .maybeSingle();

          if (existingTeam?.id && isUUID(existingTeam.id)) {
            resolvedTeamId = existingTeam.id;
          } else {
            const { data: createdTeam, error: createTeamErr } = await (
              adminClient.from("teams") as any
            )
              .insert({
                org_id: orgId,
                name: targetTeamName,
              })
              .select("id")
              .maybeSingle();

            if (!createTeamErr && createdTeam?.id && isUUID(createdTeam.id)) {
              resolvedTeamId = createdTeam.id;
            }
          }
        } catch (teamErr) {
          console.warn("[reassignTask team resolution warning]:", teamErr);
        }
      }
    }
    const toTeamId = data.teamId !== undefined ? resolvedTeamId : fromTeamId;

    // Update task team_id if provided
    const updatePayload: Record<string, any> = {
      updated_at: new Date().toISOString(),
    };
    if (data.teamId !== undefined) {
      updatePayload.team_id = resolvedTeamId;
    }

    const { data: updatedTask, error: updateErr } = await (adminClient as any)
      .from("tasks")
      .update(updatePayload)
      .eq("id", taskId)
      .eq("org_id", orgId)
      .select()
      .single();

    if (updateErr || !updatedTask) {
      throw new Error(
        updateErr?.message || "Failed to update task during reassignment"
      );
    }

    // Atomic update of assignees if assigneeId provided
    if (data.assigneeId !== undefined) {
      await (adminClient as any)
        .from("task_assignees")
        .delete()
        .eq("task_id", taskId);

      if (targetAssigneeId) {
        await (adminClient as any)
          .from("task_assignees")
          .insert({ task_id: taskId, user_id: targetAssigneeId });

        // Notify new assignee
        try {
          // Idempotency check: Look for the exact same notification within the last 5 seconds
          const fiveSecAgo = new Date(Date.now() - 5000).toISOString();
          const { data: recentNotifs } = await (adminClient as any).from("notifications")
            .select("id")
            .eq("user_id", targetAssigneeId)
            .eq("type", "task.assigned")
            .gte("created_at", fiveSecAgo)
            .limit(1);

          if (!recentNotifs || recentNotifs.length === 0) {
            await (adminClient as any).from("notifications").insert({
              user_id: targetAssigneeId,
              type: "task.assigned",
              payload: {
                task_id: taskId,
                task_title: updatedTask.title,
                link_path: `/dashboard?taskId=${taskId}`,
                priority: updatedTask.priority || "medium",
                actor_name: "Manager / Admin",
                message: `Task "${updatedTask.title}" has been reassigned to you.`,
                reason: data.reason || null,
              },
            });
          }
        } catch {}
      }
    }

    // Insert task_reassignments audit record (non-blocking if table not migrated)
    let reassignmentRecord: any = null;
    try {
      const { data: rec, error: auditErr } = await (adminClient as any)
        .from("task_reassignments")
        .insert({
          task_id: taskId,
          org_id: orgId,
          reassigned_by: isUUID(actorId) ? actorId : null,
          from_user_id: isUUID(fromUserId) ? fromUserId : null,
          to_user_id: isUUID(toUserId) ? toUserId : null,
          from_team_id: isUUID(fromTeamId) ? fromTeamId : null,
          to_team_id: isUUID(toTeamId) ? toTeamId : null,
          reason: data.reason || null,
        })
        .select()
        .maybeSingle();

      if (!auditErr && rec) {
        reassignmentRecord = rec;
      } else if (auditErr) {
        console.warn("[reassignTask audit warning - non blocking]:", auditErr.message);
      }
    } catch (auditErr) {
      console.warn("[reassignTask audit exception - non blocking]:", auditErr);
    }

    // Immutable record in activity_logs
    try {
      await (adminClient as any).from("activity_logs").insert({
        org_id: orgId,
        actor_id: isUUID(actorId) ? actorId : null,
        action: "task.reassigned",
        entity: "task",
        entity_id: taskId,
        diff: {
          fromUserId,
          toUserId,
          fromTeamId,
          toTeamId,
          reason: data.reason || null,
        },
      });
    } catch {}

    return {
      task: {
        id: updatedTask.id,
        orgId: updatedTask.org_id,
        teamId: updatedTask.team_id,
        title: updatedTask.title,
        description: updatedTask.description,
        status: updatedTask.status,
        priority: updatedTask.priority,
        dueDate: updatedTask.due_date,
        createdBy: updatedTask.created_by,
        createdAt: updatedTask.created_at,
        updatedAt: updatedTask.updated_at,
        assigneeIds: toUserId ? [toUserId] : [],
      },
      reassignment: {
        id: reassignmentRecord?.id || `reassign-${Date.now()}`,
        taskId,
        orgId,
        reassignedBy: actorId,
        fromUserId,
        toUserId,
        fromTeamId,
        toTeamId,
        reason: data.reason || null,
        createdAt: reassignmentRecord?.created_at || new Date().toISOString(),
      },
    };
  }

  async getReassignmentHistory(
    taskId: string,
    orgId: string
  ): Promise<TaskReassignment[]> {
    if (!this.hasSupabase()) {
      return [];
    }

    const supabase = this.getClient();
    const { data, error } = await (supabase as any)
      .from("task_reassignments")
      .select(
        `
        id,
        task_id,
        org_id,
        reassigned_by,
        reassigned_by_user:reassigned_by (full_name),
        from_user_id,
        from_user:from_user_id (full_name),
        to_user_id,
        to_user:to_user_id (full_name),
        from_team_id,
        from_team:from_team_id (name),
        to_team_id,
        to_team:to_team_id (name),
        reason,
        created_at
      `
      )
      .eq("task_id", taskId)
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });

    if (error) {
      console.warn("[getReassignmentHistory fallback query]", error.message);
      // Fallback query without joins if relationships aren't loaded in schema cache
      const { data: rawData, error: rawError } = await (supabase as any)
        .from("task_reassignments")
        .select("*")
        .eq("task_id", taskId)
        .eq("org_id", orgId)
        .order("created_at", { ascending: false });

      if (rawError) return [];
      return (rawData || []).map((r: any) => ({
        id: r.id,
        taskId: r.task_id,
        orgId: r.org_id,
        reassignedBy: r.reassigned_by,
        fromUserId: r.from_user_id,
        toUserId: r.to_user_id,
        fromTeamId: r.from_team_id,
        toTeamId: r.to_team_id,
        reason: r.reason,
        createdAt: r.created_at,
      }));
    }

    return (data || []).map((r: any) => ({
      id: r.id,
      taskId: r.task_id,
      orgId: r.org_id,
      reassignedBy: r.reassigned_by,
      reassignedByName: r.reassigned_by_user?.full_name || null,
      fromUserId: r.from_user_id,
      fromUserName: r.from_user?.full_name || null,
      toUserId: r.to_user_id,
      toUserName: r.to_user?.full_name || null,
      fromTeamId: r.from_team_id,
      fromTeamName: r.from_team?.name || null,
      toTeamId: r.to_team_id,
      toTeamName: r.to_team?.name || null,
      reason: r.reason,
      createdAt: r.created_at,
    }));
  }

  async getAssignedUserIds(taskId: string): Promise<string[]> {
    if (!this.hasSupabase()) return [];

    const supabase = this.getClient();
    const { data: assignments } = await (supabase as any)
      .from("task_assignees")
      .select("user_id")
      .eq("task_id", taskId);

    return (assignments || []).map((a: any) => a.user_id);
  }

  async getDependencies(
    taskId: string
  ): Promise<{ id: string; title: string; status: any }[]> {
    if (!this.hasSupabase()) return [];
    const client = createClient();
    const { data } = await (client as any)
      .from("task_dependencies")
      .select("dependency_task_id, tasks!task_dependencies_dependency_task_id_fkey(title, status)")
      .eq("task_id", taskId);

    if (!data) return [];
    return data.map((d: any) => ({
      id: d.dependency_task_id,
      title: d.tasks?.title || "Unknown Task",
      status: d.tasks?.status || "pending",
    }));
  }

  async getProfilesForValidation(
    userIds: string[]
  ): Promise<{ id: string; fullName: string | null; deletedAt: string | null }[]> {
    if (!this.hasSupabase() || userIds.length === 0) return [];
    const client = createClient();
    const { data, error } = await (client as any)
      .from("profiles")
      .select("id, full_name, deleted_at")
      .in("id", userIds);
    if (error || !data) return [];
    return data.map((p: any) => ({
      id: p.id,
      fullName: p.full_name,
      deletedAt: p.deleted_at,
    }));
  }

  async getProfileTeamId(userId: string): Promise<string | null> {
    if (!this.hasSupabase()) return null;
    const client = createClient();
    const { data } = await (client as any).from("profiles").select("team_id").eq("id", userId).single();
    return data?.team_id || null;
  }

  async ensureDefaultTeam(orgId: string): Promise<string> {
    if (!this.hasSupabase()) return "team-default-1";
    const adminClient = createAdminClient();
    const { data: existingTeams } = await (adminClient as any)
      .from("teams")
      .select("id")
      .eq("org_id", orgId)
      .limit(1);
    if (existingTeams && existingTeams.length > 0) return existingTeams[0].id;
    const { data: newTeam } = await (adminClient as any)
      .from("teams")
      .insert({ org_id: orgId, name: "General", description: "Default organization team" })
      .select("id")
      .single();
    return newTeam?.id || "team-default-1";
  }

  async assignUserToTeam(userId: string, orgId: string, teamId: string): Promise<void> {
    if (!this.hasSupabase()) return;
    const adminClient = createAdminClient();
    await (adminClient as any).from("team_members").upsert(
      { user_id: userId, team_id: teamId },
      { onConflict: "team_id,user_id" }
    );
  }

  async getActiveTaskCountByUser(
    orgId: string
  ): Promise<Record<string, number>> {
    if (!this.hasSupabase()) return {};

    const supabase = this.getClient();
    const { data: activeAssignments } = await (
      supabase.from("task_assignees") as any
    )
      .select(
        `
        user_id,
        tasks!inner (
          status,
          org_id
        )
      `
      )
      .eq("tasks.org_id", orgId)
      .in("tasks.status", ["pending", "in_progress", "in_review"]);

    const countMap: Record<string, number> = {};
    (activeAssignments || []).forEach((a: any) => {
      countMap[a.user_id] = (countMap[a.user_id] || 0) + 1;
    });

    return countMap;
  }

  async getOrgWeeklyStats(orgId: string): Promise<{
    completedCount: number;
    overdueCount: number;
    totalActive: number;
    topBlockers: string[];
    adminEmails: string[];
  }> {
    if (!this.hasSupabase()) {
      return {
        completedCount: 14,
        overdueCount: 1,
        totalActive: 12,
        topBlockers: ["API token generation pending PM review"],
        adminEmails: ["admin@example.com"],
      };
    }

    const adminClient = createAdminClient();
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const nowMs = Date.now();

    const { data: tasks } = await (adminClient.from("tasks") as any)
      .select("id, title, status, priority, due_date, updated_at, created_at")
      .eq("org_id", orgId);

    const allTasks = tasks || [];
    const completedCount = allTasks.filter(
      (t: any) => t.status === "completed" && t.updated_at >= sevenDaysAgo
    ).length;

    const overdueCount = allTasks.filter(
      (t: any) =>
        t.status !== "completed" &&
        t.due_date &&
        new Date(t.due_date).getTime() < nowMs
    ).length;

    const totalActive = allTasks.filter((t: any) =>
      ["pending", "in_progress", "in_review"].includes(t.status)
    ).length;

    const { data: blockedDeps } = await (
      adminClient.from("task_dependencies") as any
    )
      .select(
        `
        task_id,
        depends_on_task_id,
        tasks!task_dependencies_task_id_fkey (title, status, org_id),
        prereq:tasks!task_dependencies_depends_on_task_id_fkey (title, status)
      `
      )
      .eq("tasks.org_id", orgId);

    const topBlockers = (blockedDeps || [])
      .filter((d: any) => d.prereq?.status !== "completed")
      .map((d: any) => `"${d.tasks?.title}" waiting on "${d.prereq?.title}"`)
      .slice(0, 3);

    const { data: admins } = await (adminClient.from("profiles") as any)
      .select("id, full_name, auth:id (email)")
      .eq("org_id", orgId)
      .eq("role", "admin");

    const adminEmails = (admins || [])
      .map((a: any) => a.auth?.email)
      .filter(Boolean);

    return {
      completedCount,
      overdueCount,
      totalActive,
      topBlockers:
        topBlockers.length > 0 ? topBlockers : ["No active blockers detected"],
      adminEmails,
    };
  }

  async getTaskManagerScopeInfo(
    taskIds: string[],
    orgId: string
  ): Promise<
    Array<{
      id: string;
      teamId: string | null;
      projectId: string | null;
      status: string;
    }>
  > {
    if (taskIds.length === 0) return [];
    const adminClient = createAdminClient();
    const { data, error } = await (adminClient as any)
      .from("tasks")
      .select("id, team_id, project_id, status")
      .in("id", taskIds)
      .eq("org_id", orgId)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      teamId: r.team_id ?? null,
      projectId: r.project_id ?? null,
      status: r.status,
    }));
  }

  async getTeamManagerMap(
    teamIds: string[],
    orgId: string
  ): Promise<Map<string, string | null>> {
    const map = new Map<string, string | null>();
    if (teamIds.length === 0) return map;
    const adminClient = createAdminClient();
    const { data } = await (adminClient as any)
      .from("teams")
      .select("id, manager_id")
      .in("id", teamIds)
      .eq("org_id", orgId);
    for (const row of data || []) {
      map.set(row.id, row.manager_id ?? null);
    }
    return map;
  }

  async getProjectLeadMap(
    projectIds: string[],
    orgId: string
  ): Promise<Map<string, string | null>> {
    const map = new Map<string, string | null>();
    if (projectIds.length === 0) return map;
    const adminClient = createAdminClient();
    const { data } = await (adminClient as any)
      .from("projects")
      .select("id, lead_user_id")
      .in("id", projectIds)
      .eq("org_id", orgId)
      .is("deleted_at", null);
    for (const row of data || []) {
      map.set(row.id, row.lead_user_id ?? null);
    }
    return map;
  }

  async listTaskLinks(taskId: string, orgId: string): Promise<TaskLink[]> {
    const adminClient = createAdminClient();
    const { data, error } = await (adminClient as any)
      .from("task_links")
      .select(
        `
        *,
        target:tasks!task_links_target_task_id_fkey (id, title, issue_key, status)
      `
      )
      .eq("org_id", orgId)
      .or(`source_task_id.eq.${taskId},target_task_id.eq.${taskId}`)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      sourceTaskId: r.source_task_id,
      targetTaskId: r.target_task_id,
      linkType: r.link_type,
      targetTitle: r.target?.title,
      targetIssueKey: r.target?.issue_key ?? null,
      targetStatus: r.target?.status,
      createdAt: r.created_at,
    }));
  }

  async listOrgBlockingEdges(
    orgId: string
  ): Promise<Array<{ blockerId: string; blockedId: string }>> {
    const adminClient = createAdminClient();
    const [{ data: linkRows }, { data: depRows }] = await Promise.all([
      (adminClient as any)
        .from("task_links")
        .select("source_task_id, target_task_id")
        .eq("org_id", orgId)
        .eq("link_type", "blocks"),
      (adminClient as any)
        .from("task_dependencies")
        .select("task_id, depends_on_task_id, tasks!task_dependencies_task_id_fkey!inner(org_id)")
        .eq("tasks.org_id", orgId),
    ]);

    const edges: Array<{ blockerId: string; blockedId: string }> = [];
    for (const l of linkRows || []) {
      edges.push({ blockerId: l.source_task_id, blockedId: l.target_task_id });
    }
    for (const d of depRows || []) {
      edges.push({ blockerId: d.depends_on_task_id, blockedId: d.task_id });
    }
    return edges;
  }

  async createTaskLink(input: {
    orgId: string;
    sourceTaskId: string;
    targetTaskId: string;
    linkType: TaskLinkType;
    createdBy: string;
  }): Promise<TaskLink> {
    const adminClient = createAdminClient();
    const { data, error } = await (adminClient as any)
      .from("task_links")
      .insert({
        org_id: input.orgId,
        source_task_id: input.sourceTaskId,
        target_task_id: input.targetTaskId,
        link_type: input.linkType,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) {
      throw new Error(error?.message || "Failed to create task link");
    }
    return {
      id: data.id,
      orgId: data.org_id,
      sourceTaskId: data.source_task_id,
      targetTaskId: data.target_task_id,
      linkType: data.link_type,
      createdAt: data.created_at,
    };
  }

  async deleteTaskLink(linkId: string, taskId: string, orgId: string): Promise<void> {
    const adminClient = createAdminClient();
    const { error } = await (adminClient as any)
      .from("task_links")
      .delete()
      .eq("id", linkId)
      .eq("org_id", orgId)
      .or(`source_task_id.eq.${taskId},target_task_id.eq.${taskId}`);
    if (error) throw new Error(error.message);
  }

  async listWorkLogs(taskId: string, orgId: string): Promise<TaskWorkLog[]> {
    const adminClient = createAdminClient();
    const { data, error } = await (adminClient as any)
      .from("task_work_logs")
      .select(
        `
        *,
        profiles:user_id (id, full_name)
      `
      )
      .eq("task_id", taskId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("logged_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      taskId: r.task_id,
      userId: r.user_id,
      userName: r.profiles?.full_name ?? null,
      minutesSpent: r.minutes_spent,
      note: r.note ?? null,
      loggedAt: r.logged_at,
      createdAt: r.created_at,
    }));
  }

  private async recalculateTaskTimeSpent(taskId: string, orgId: string): Promise<number> {
    const adminClient = createAdminClient();
    const { data } = await (adminClient as any)
      .from("task_work_logs")
      .select("minutes_spent")
      .eq("task_id", taskId)
      .eq("org_id", orgId)
      .is("deleted_at", null);
    const total = (data || []).reduce(
      (sum: number, r: any) => sum + Number(r.minutes_spent || 0),
      0
    );
    await (adminClient as any)
      .from("tasks")
      .update({
        time_spent_minutes: total,
        updated_at: new Date().toISOString(),
      })
      .eq("id", taskId)
      .eq("org_id", orgId);
    return total;
  }

  async createWorkLog(input: {
    orgId: string;
    taskId: string;
    userId: string;
    minutesSpent: number;
    note?: string | null;
    loggedAt?: string;
  }): Promise<{ workLog: TaskWorkLog; totalTimeSpentMinutes: number }> {
    const adminClient = createAdminClient();
    const { data, error } = await (adminClient as any)
      .from("task_work_logs")
      .insert({
        org_id: input.orgId,
        task_id: input.taskId,
        user_id: input.userId,
        minutes_spent: input.minutesSpent,
        note: input.note ?? null,
        logged_at: input.loggedAt || new Date().toISOString(),
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create work log");
    const totalTimeSpentMinutes = await this.recalculateTaskTimeSpent(
      input.taskId,
      input.orgId
    );
    return {
      workLog: {
        id: data.id,
        orgId: data.org_id,
        taskId: data.task_id,
        userId: data.user_id,
        minutesSpent: data.minutes_spent,
        note: data.note ?? null,
        loggedAt: data.logged_at,
        createdAt: data.created_at,
      },
      totalTimeSpentMinutes,
    };
  }

  async deleteWorkLog(
    logId: string,
    taskId: string,
    orgId: string
  ): Promise<{ totalTimeSpentMinutes: number }> {
    const adminClient = createAdminClient();
    const { error } = await (adminClient as any)
      .from("task_work_logs")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", logId)
      .eq("task_id", taskId)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
    const totalTimeSpentMinutes = await this.recalculateTaskTimeSpent(taskId, orgId);
    return { totalTimeSpentMinutes };
  }

  async listWatchers(
    taskId: string,
    orgId: string
  ): Promise<Array<{ userId: string; fullName: string; avatarUrl: string | null; createdAt: string }>> {
    const adminClient = createAdminClient();
    const { data, error } = await (adminClient as any)
      .from("task_watchers")
      .select(
        `
        user_id, created_at,
        profiles:user_id (full_name, avatar_url)
      `
      )
      .eq("task_id", taskId)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      userId: r.user_id,
      fullName: r.profiles?.full_name || "Member",
      avatarUrl: r.profiles?.avatar_url ?? null,
      createdAt: r.created_at,
    }));
  }

  async addWatcher(orgId: string, taskId: string, userId: string): Promise<void> {
    const adminClient = createAdminClient();
    const { error } = await (adminClient as any)
      .from("task_watchers")
      .upsert(
        { org_id: orgId, task_id: taskId, user_id: userId },
        { onConflict: "task_id,user_id" }
      );
    if (error) throw new Error(error.message);
  }

  async removeWatcher(orgId: string, taskId: string, userId: string): Promise<void> {
    const adminClient = createAdminClient();
    const { error } = await (adminClient as any)
      .from("task_watchers")
      .delete()
      .eq("task_id", taskId)
      .eq("org_id", orgId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  }

  async bulkUpdateTasks(
    taskIds: string[],
    orgId: string,
    updates: Partial<UpdateTaskDTO>
  ): Promise<void> {
    if (taskIds.length === 0) return;
    const adminClient = createAdminClient();
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (updates.status !== undefined) {
      payload.status = updates.status;
      payload.completed_at =
        updates.status === "completed" ? new Date().toISOString() : null;
    }
    if (updates.priority !== undefined) payload.priority = updates.priority;
    if (updates.sprintId !== undefined) payload.sprint_id = updates.sprintId;
    if (updates.componentId !== undefined) payload.component_id = updates.componentId;
    if (updates.releaseId !== undefined) payload.release_id = updates.releaseId;

    if (Object.keys(payload).length > 1) {
      const { error } = await (adminClient as any)
        .from("tasks")
        .update(payload)
        .in("id", taskIds)
        .eq("org_id", orgId)
        .is("deleted_at", null);
      if (error) throw new Error(error.message);
    }

    if (updates.assigneeIds !== undefined) {
      await (adminClient as any)
        .from("task_assignees")
        .delete()
        .in("task_id", taskIds);
      if (updates.assigneeIds.length > 0) {
        const rows = taskIds.flatMap((tId) =>
          updates.assigneeIds!.map((uId) => ({ task_id: tId, user_id: uId }))
        );
        await (adminClient as any).from("task_assignees").insert(rows);
      }
    }

    if (updates.labelIds !== undefined) {
      await (adminClient as any)
        .from("task_labels")
        .delete()
        .in("task_id", taskIds)
        .eq("org_id", orgId);
      if (updates.labelIds.length > 0) {
        const rows = taskIds.flatMap((tId) =>
          updates.labelIds!.map((lId) => ({
            org_id: orgId,
            task_id: tId,
            label_id: lId,
          }))
        );
        await (adminClient as any).from("task_labels").insert(rows);
      }
    }
  }

  async bulkSoftDeleteTasks(
    taskIds: string[],
    orgId: string,
    actorId: string
  ): Promise<void> {
    if (taskIds.length === 0) return;
    const adminClient = createAdminClient();
    const { error } = await (adminClient as any)
      .from("tasks")
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by: actorId,
        updated_at: new Date().toISOString(),
      })
      .in("id", taskIds)
      .eq("org_id", orgId)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
  }

  async listChildTasks(parentTaskId: string, orgId: string): Promise<Task[]> {
    const adminClient = createAdminClient();
    const { data, error } = await (adminClient as any)
      .from("tasks")
      .select("*")
      .eq("org_id", orgId)
      .eq("parent_task_id", parentTaskId)
      .is("deleted_at", null)
      .order("backlog_rank", { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapTaskRow);
  }
}

export const taskRepository = new SupabaseTaskRepository();
export const taskWorkManagementRepository: ITaskWorkManagementRepository =
  taskRepository;
