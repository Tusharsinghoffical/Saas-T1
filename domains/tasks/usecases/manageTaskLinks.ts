import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { recordActivityLogUseCase } from "@/domains/activity";
import {
  TaskLink,
  TaskLinkType,
  validateNoBlockingCycle,
} from "../entities/Task";
import {
  ITaskRepository,
  ITaskWorkManagementRepository,
  taskRepository,
  taskWorkManagementRepository,
} from "../repository/taskRepository";

export async function listTaskLinksUseCase(
  context: RequestContext,
  taskId: string,
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<TaskLink[]> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot view task links.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) throw new NotFoundError("Task not found in your organization.");
  return await wmRepo.listTaskLinks(taskId, context.orgId);
}

export async function addTaskLinkUseCase(
  context: RequestContext,
  sourceTaskId: string,
  targetTaskId: string,
  linkType: TaskLinkType,
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<TaskLink> {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can link tasks.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");

  const [source, target] = await Promise.all([
    repo.getTaskById(sourceTaskId, context.orgId),
    repo.getTaskById(targetTaskId, context.orgId),
  ]);
  if (!source || !target) {
    throw new NotFoundError("Both tasks must exist in your organization.");
  }

  if (linkType === "blocks") {
    const existingEdges = await wmRepo.listOrgBlockingEdges(context.orgId);
    const cycleCheck = validateNoBlockingCycle(
      sourceTaskId,
      targetTaskId,
      existingEdges
    );
    if (!cycleCheck.valid) {
      throw new ValidationError(
        `Circular blocking dependency detected (${cycleCheck.cyclePath?.join(" -> ")}).`
      );
    }
  } else if (sourceTaskId === targetTaskId) {
    throw new ValidationError("A task cannot link to itself.");
  }

  const link = await wmRepo.createTaskLink({
    orgId: context.orgId,
    sourceTaskId,
    targetTaskId,
    linkType,
    createdBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "task_link.created",
    entity: "task_links",
    entityId: link.id,
    diff: { sourceTaskId, targetTaskId, linkType },
  });

  return link;
}

export async function removeTaskLinkUseCase(
  context: RequestContext,
  taskId: string,
  linkId: string,
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<void> {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can remove task links.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) throw new NotFoundError("Task not found in your organization.");

  await wmRepo.deleteTaskLink(linkId, taskId, context.orgId);

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "task_link.deleted",
    entity: "task_links",
    entityId: linkId,
    diff: { taskId },
  });
}
