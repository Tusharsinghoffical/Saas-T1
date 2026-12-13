import { RequestContext } from "@/shared/types/context";
import {
  Task,
  CreateTaskDTO,
  validateIssueHierarchy,
} from "../entities/Task";
import { ITaskRepository, taskRepository } from "../repository/taskRepository";
import { invalidateOrgDashboardCache } from "@/infrastructure/redis/redisClient";
import { recordActivityLogUseCase } from "@/domains/activity";
import { hasExplicitMention, notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import {
  IProjectRepository,
  projectRepository,
} from "@/domains/projects/repository/projectRepository";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import {
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";

function hasPhase1CreateFields(data: CreateTaskDTO): boolean {
  return Boolean(
    data.projectId ||
      data.sprintId ||
      data.parentTaskId ||
      data.issueType ||
      data.workflowStatusId ||
      data.storyPoints !== undefined ||
      data.originalEstimateMinutes !== undefined ||
      data.remainingEstimateMinutes !== undefined ||
      data.startDate ||
      data.componentId ||
      data.releaseId ||
      data.templateId ||
      (data.labelIds && data.labelIds.length > 0)
  );
}

export async function createTaskUseCase(
  context: RequestContext,
  data: CreateTaskDTO,
  repo: ITaskRepository = taskRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<Task> {
  // Validate that no assignee is a soft-deleted/deactivated employee
  if (data.assigneeIds && data.assigneeIds.length > 0) {
    const profiles = await repo.getProfilesForValidation(data.assigneeIds);
    for (const p of profiles) {
      if (p.deletedAt) {
        throw new ValidationError(
          `Cannot assign task to deactivated user: ${p.fullName || p.id}`
        );
      }
    }
  }

  let issueKey: string | null = data.issueKey ?? null;
  let resolvedTeamId = data.teamId;

  if (hasPhase1CreateFields(data)) {
    await assertOrgFeatureEnabledUseCase(context, "work_management_v2");

    if (data.projectId) {
      const project = await projectRepo.getProjectById(
        data.projectId,
        context.orgId
      );
      if (!project) {
        throw new NotFoundError("Project not found in your organization.");
      }
      if (!resolvedTeamId && project.teamId) {
        resolvedTeamId = project.teamId;
      }
      if (!issueKey) {
        issueKey = await projectRepo.allocateIssueKey(
          data.projectId,
          context.orgId
        );
      }
    }

    const issueType = data.issueType || "task";
    let parentIssueType: Task["issueType"] | null = null;
    if (data.parentTaskId) {
      const parent = await repo.getTaskById(data.parentTaskId, context.orgId);
      if (!parent) {
        throw new NotFoundError("Parent task not found in your organization.");
      }
      if (data.projectId && parent.projectId && parent.projectId !== data.projectId) {
        throw new ValidationError(
          "Parent task must belong to the same project."
        );
      }
      parentIssueType = parent.issueType || "task";
    }

    const hierarchyCheck = validateIssueHierarchy(issueType, parentIssueType);
    if (!hierarchyCheck.valid) {
      throw new ValidationError(
        hierarchyCheck.reason || "Invalid issue hierarchy."
      );
    }
  }

  // If teamId not explicitly provided, resolve creator's team or default
  if (!resolvedTeamId) {
    try {
      const teamId = await repo.getProfileTeamId(context.userId);
      if (teamId) {
        resolvedTeamId = teamId;
      } else {
        resolvedTeamId = await repo.ensureDefaultTeam(context.orgId);
      }
    } catch {
      // Non-blocking fallback
    }
  }

  const taskPayload: CreateTaskDTO = {
    ...data,
    issueKey: issueKey ?? undefined,
    teamId: resolvedTeamId || null,
  };

  const task = await repo.createTask(context.orgId, context.userId, taskPayload);

  if (data.assigneeIds && data.assigneeIds.length > 0 && resolvedTeamId) {
    for (const assigneeId of data.assigneeIds) {
      try {
        await repo.assignUserToTeam(assigneeId, context.orgId, resolvedTeamId);
      } catch {
        // Non-blocking
      }
    }
  }

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "task.created",
    entity: "tasks",
    entityId: task.id,
    diff: {
      title: data.title,
      priority: data.priority,
      status: data.status,
      assigneeIds: data.assigneeIds,
      projectId: data.projectId,
      issueKey: task.issueKey,
      issueType: task.issueType,
    },
  });

  await invalidateOrgDashboardCache(context.orgId, resolvedTeamId);

  // Assigned users are notified directly by taskRepository.createTask.
  // If description has @mentions, notify ONLY those tagged users.
  let mentionedUserIds: string[] = [];
  if (data.description && hasExplicitMention(data.description)) {
    const res = await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      mentionText: data.description,
      excludeUserIds: data.assigneeIds || [],
      type: "task.mentioned",
      title: data.title,
      message: `Mentioned you in task: ${data.title}`,
      priority: data.priority || "medium",
      taskId: task.id,
      linkPath: `/dashboard?taskId=${task.id}`,
    });
    mentionedUserIds = res.notifiedUserIds;
  }

  // Only broadcast to everyone if this is an open/unassigned task without specific @tags
  if ((!data.assigneeIds || data.assigneeIds.length === 0) && mentionedUserIds.length === 0) {
    await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      includeAllOrgMembers: true,
      type: "task.updated",
      title: data.title,
      message: `Created new task: ${data.title}`,
      priority: data.priority || "medium",
      taskId: task.id,
      linkPath: `/dashboard?taskId=${task.id}`,
    });
  }

  return task;
}
