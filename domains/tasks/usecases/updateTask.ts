import { RequestContext } from "@/shared/types/context";
import {
  Task,
  UpdateTaskDTO,
  canEmployeeUpdateTask,
  validateDependencyPrerequisites,
  validateIssueHierarchy,
} from "../entities/Task";
import { ITaskRepository, taskRepository } from "../repository/taskRepository";
import { invalidateOrgDashboardCache } from "@/infrastructure/redis/redisClient";
import { recordActivityLogUseCase } from "@/domains/activity";
import { hasExplicitMention, notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import {
  IProjectRepository,
  projectRepository,
} from "@/domains/projects/repository/projectRepository";
import { validateWorkflowTransition } from "@/domains/projects/entities/Workflow";

function hasPhase1UpdateFields(updates: UpdateTaskDTO): boolean {
  return (
    updates.projectId !== undefined ||
    updates.sprintId !== undefined ||
    updates.parentTaskId !== undefined ||
    updates.issueType !== undefined ||
    updates.workflowStatusId !== undefined ||
    updates.storyPoints !== undefined ||
    updates.originalEstimateMinutes !== undefined ||
    updates.remainingEstimateMinutes !== undefined ||
    updates.backlogRank !== undefined ||
    updates.startDate !== undefined ||
    updates.componentId !== undefined ||
    updates.releaseId !== undefined ||
    updates.labelIds !== undefined
  );
}

export async function updateTaskUseCase(
  context: RequestContext,
  taskId: string,
  updates: UpdateTaskDTO,
  repo: ITaskRepository = taskRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<Task> {
  if (updates.assigneeIds && updates.assigneeIds.length > 0) {
    const profiles = await repo.getProfilesForValidation(updates.assigneeIds);
    for (const p of profiles) {
      if (p.deletedAt) {
        throw new ValidationError(
          `Cannot assign task to deactivated user: ${p.fullName || p.id}`
        );
      }
    }
  }

  const isManagerOrAdmin =
    context.role === "admin" || context.role === "manager";

  // 1. Employee access rule: employees may only update status (and workflowStatusId when enabled) on tasks they are assigned to
  if (!isManagerOrAdmin) {
    if (
      updates.title !== undefined ||
      updates.description !== undefined ||
      updates.priority !== undefined ||
      updates.dueDate !== undefined ||
      updates.startDate !== undefined ||
      updates.teamId !== undefined ||
      updates.assigneeIds !== undefined ||
      updates.dependencyTaskIds !== undefined ||
      updates.projectId !== undefined ||
      updates.sprintId !== undefined ||
      updates.parentTaskId !== undefined ||
      updates.issueType !== undefined ||
      updates.storyPoints !== undefined ||
      updates.originalEstimateMinutes !== undefined ||
      updates.remainingEstimateMinutes !== undefined ||
      updates.backlogRank !== undefined ||
      updates.componentId !== undefined ||
      updates.releaseId !== undefined ||
      updates.labelIds !== undefined
    ) {
      throw new ForbiddenError(
        "Employees are only permitted to update task status (pending, in_progress, in_review, completed)."
      );
    }

    const assignedUserIds = await repo.getAssignedUserIds(taskId);
    const isAssigned = canEmployeeUpdateTask(context.userId, assignedUserIds);

    if (!isAssigned && assignedUserIds.length > 0) {
      throw new ForbiddenError(
        "Forbidden: You can only update tasks assigned to you."
      );
    }
  }

  const phase1Changed = hasPhase1UpdateFields(updates);
  if (phase1Changed) {
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
  }

  const existingTask = await repo.getTaskById(taskId, context.orgId);

  if (existingTask && (phase1Changed || existingTask.projectId)) {
    const targetProjectId =
      updates.projectId !== undefined ? updates.projectId : existingTask.projectId;

    // Hierarchy check if issueType or parentTaskId changed
    if (updates.issueType !== undefined || updates.parentTaskId !== undefined) {
      const nextIssueType = updates.issueType ?? existingTask.issueType ?? "task";
      const nextParentId =
        updates.parentTaskId !== undefined
          ? updates.parentTaskId
          : existingTask.parentTaskId;
      let parentIssueType: Task["issueType"] | null = null;
      if (nextParentId) {
        if (nextParentId === taskId) {
          throw new ValidationError("A task cannot be its own parent.");
        }
        const parent = await repo.getTaskById(nextParentId, context.orgId);
        if (!parent) {
          throw new NotFoundError("Parent task not found in your organization.");
        }
        parentIssueType = parent.issueType || "task";
      }
      const hierarchy = validateIssueHierarchy(nextIssueType, parentIssueType);
      if (!hierarchy.valid) {
        throw new ValidationError(hierarchy.reason || "Invalid issue hierarchy.");
      }
    }

    // Custom workflow transition check when project has a workflow with transitions
    if (
      targetProjectId &&
      existingTask.workflowStatusId &&
      updates.workflowStatusId &&
      updates.workflowStatusId !== existingTask.workflowStatusId
    ) {
      const wfData = await projectRepo.listWorkflows(targetProjectId, context.orgId);
      if (wfData.transitions.length > 0) {
        const currentValues = {
          title: updates.title ?? existingTask.title,
          description: updates.description ?? existingTask.description,
          dueDate: updates.dueDate ?? existingTask.dueDate,
          storyPoints: updates.storyPoints ?? existingTask.storyPoints,
          assigneeIds: updates.assigneeIds ?? existingTask.assigneeIds,
          priority: updates.priority ?? existingTask.priority,
        };
        const wfCheck = validateWorkflowTransition({
          fromStatusId: existingTask.workflowStatusId,
          toStatusId: updates.workflowStatusId,
          actorRole: context.role,
          transitions: wfData.transitions,
          taskFields: currentValues,
        });
        if (!wfCheck.allowed) {
          throw new ForbiddenError(
            wfCheck.reason || "Workflow transition not permitted."
          );
        }
      }
    }
  }

  // 2. Dependency blocking rule
  if (updates.status === "in_progress" || updates.status === "completed") {
    const dependencies = await repo.getDependencies(taskId);
    const validation = validateDependencyPrerequisites(
      updates.status,
      dependencies
    );

    if (!validation.allowed) {
      const blockers = validation.blockingDependencies
        .map((b) => `"${b.title}"`)
        .join(", ");
      throw new ValidationError(
        `Move Blocked: Cannot move task to ${updates.status} until prerequisite task(s) ${blockers} are Completed.`
      );
    }
  }

  const finalUpdates: UpdateTaskDTO = { ...updates };
  if (updates.status !== undefined && existingTask && updates.status !== existingTask.status) {
    finalUpdates.completedAt =
      updates.status === "completed" ? new Date().toISOString() : null;
  }

  // 3. Persist update in database
  const updatedTask = await repo.updateTask(taskId, context.orgId, finalUpdates);

  // 4. Record Activity Log
  const action =
    !isManagerOrAdmin && updates.status
      ? "task.status_changed"
      : "task.updated";

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action,
    entity: "tasks",
    entityId: taskId,
    diff: finalUpdates,
  });

  // 5. Invalidate Dashboard Cache
  await invalidateOrgDashboardCache(context.orgId, updates.teamId);

  // 6. Notify @mentioned users specifically, assigned users on pure reassignment, or all org members on general updates
  let mentionedIds: string[] = [];
  if (updates.description && hasExplicitMention(updates.description)) {
    const res = await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      mentionText: updates.description,
      type: "task.mentioned",
      title: updatedTask.title,
      message: `Mentioned you in task "${updatedTask.title}"`,
      priority: updatedTask.priority || "medium",
      taskId,
      linkPath: `/dashboard?taskId=${taskId}`,
    });
    mentionedIds = res.notifiedUserIds;
  }

  const statusChanged =
    updates.status !== undefined &&
    existingTask &&
    updates.status !== existingTask.status;

  const hasContentOrStatusUpdate =
    statusChanged ||
    updates.title !== undefined ||
    updates.description !== undefined ||
    updates.priority !== undefined ||
    updates.dueDate !== undefined ||
    updates.teamId !== undefined;

  if (!hasContentOrStatusUpdate && updates.assigneeIds && updates.assigneeIds.length > 0) {
    // Only assignee(s) changed -> notify ONLY the assigned user(s)
    await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      recipientUserIds: updates.assigneeIds,
      excludeUserIds: mentionedIds,
      type: "task.assigned",
      title: updatedTask.title,
      message: `Assigned you to task "${updatedTask.title}"`,
      priority: updatedTask.priority || "medium",
      taskId,
      linkPath: `/dashboard?taskId=${taskId}`,
    });
  } else if (hasContentOrStatusUpdate) {
    // Task was updated -> notify all workspace members so everyone can click and view the update
    await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      includeAllOrgMembers: true,
      excludeUserIds: mentionedIds,
      type: "task.updated",
      title: updatedTask.title,
      message: statusChanged
        ? `Updated status to "${updates.status!.replace("_", " ")}"`
        : updates.assigneeIds
          ? "Updated task assignment and details"
          : "Updated task details",
      priority: updatedTask.priority || "medium",
      taskId,
      linkPath: `/dashboard?taskId=${taskId}`,
    });
  }

  return updatedTask;
}
