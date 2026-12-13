import { RequestContext } from "@/shared/types/context";
import {
  ITaskRepository,
  taskRepository,
} from "../repository/taskRepository";
import {
  Task,
  TaskReassignment,
  ReassignTaskDTO,
  canUserReassignTask,
} from "../entities/Task";
import { ForbiddenError, ValidationError } from "@/shared/errors/domainErrors";
import { invalidateOrgDashboardCache } from "@/infrastructure/redis/redisClient";
import { recordActivityLogUseCase } from "@/domains/activity";
import { notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import { createAdminClient, createClient } from "@/infrastructure/supabase/supabaseServer";

export async function reassignTaskUseCase(
  context: RequestContext,
  taskId: string,
  data: ReassignTaskDTO,
  repo: ITaskRepository = taskRepository
): Promise<{
  success: boolean;
  task: Task;
  reassignment: TaskReassignment;
  message: string;
}> {
  // Pure domain invariant check: only Admin and Manager can reassign tasks
  if (!canUserReassignTask(context.role)) {
    throw new ForbiddenError(
      "You do not have permission to reassign tasks. Only Admins and Managers can reassign tasks."
    );
  }

  if (!taskId) {
    throw new ValidationError("Task ID is required.");
  }

  // Fetch the task first to enforce Manager team isolation
  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) {
    throw new ValidationError("Task not found.");
  }

  // Prevent IDOR: Managers can only act on tasks within their own team
  if (context.role === "manager") {
    if (!task.teamId) {
      throw new ForbiddenError("Managers cannot reassign organization-level tasks.");
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    if (Boolean(url) && !url.includes("your-project-ref")) {
      let adminClient: any;
      try {
        adminClient = createAdminClient();
      } catch {
        adminClient = createClient();
      }
      const { data: team } = await (adminClient as any)
        .from("teams")
        .select("manager_id")
        .eq("id", task.teamId)
        .single();
  
      if (!team || team.manager_id !== context.userId) {
        throw new ForbiddenError(
          "You do not have permission to reassign this task. Managers can only reassign tasks belonging to their assigned team."
        );
      }
    }
  }

  // Must provide at least one reallocation parameter
  if (data.assigneeId === undefined && data.teamId === undefined) {
    throw new ValidationError(
      "Please provide a target employee (assigneeId) or target department (teamId) to reassign."
    );
  }

  const result = await repo.reassignTask(
    taskId,
    context.orgId,
    context.userId,
    data
  );

  // Record immutable activity log for audit stream
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "task.reassigned",
    entity: "tasks",
    entityId: taskId,
    diff: {
      fromUserId: result.reassignment.fromUserId,
      toUserId: result.reassignment.toUserId,
      fromTeamId: result.reassignment.fromTeamId,
      toTeamId: result.reassignment.toTeamId,
      reason: data.reason || null,
    },
  });

  // Invalidate Dashboard Cache
  await invalidateOrgDashboardCache(context.orgId);

  const notifyIds: string[] = [];
  if (result.reassignment.fromUserId && result.reassignment.fromUserId !== result.reassignment.toUserId) {
    notifyIds.push(result.reassignment.fromUserId);
  }
  await notifyWorkspaceUsersUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    recipientUserIds: notifyIds,
    includeAllOrgMembers: !data.assigneeId,
    type: data.assigneeId ? "task.assigned" : "task.updated",
    title: result.task.title,
    message: data.assigneeId
      ? `Reallocated task "${result.task.title}"`
      : `Transferred task "${result.task.title}" to another department`,
    reason: data.reason || null,
    priority: result.task.priority || "medium",
    taskId,
    linkPath: `/dashboard?taskId=${taskId}`,
  });

  return {
    success: true,
    task: result.task,
    reassignment: result.reassignment,
    message: "Task reassigned successfully.",
  };
}
