import { RequestContext } from "@/shared/types/context";
import { ForbiddenError, NotFoundError } from "@/shared/errors/domainErrors";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { recordActivityLogUseCase } from "@/domains/activity";
import {
  ITaskRepository,
  ITaskWorkManagementRepository,
  taskRepository,
  taskWorkManagementRepository,
} from "../repository/taskRepository";

export async function listWatchersUseCase(
  context: RequestContext,
  taskId: string,
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot access watchers.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) throw new NotFoundError("Task not found in your organization.");
  return await wmRepo.listWatchers(taskId, context.orgId);
}

export async function toggleWatchTaskUseCase(
  context: RequestContext,
  taskId: string,
  watch: boolean,
  targetUserId?: string,
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<void> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot watch tasks.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");

  const resolvedUserId =
    targetUserId && (context.role === "admin" || context.role === "manager")
      ? targetUserId
      : context.userId;

  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) throw new NotFoundError("Task not found in your organization.");

  if (watch) {
    await wmRepo.addWatcher(context.orgId, taskId, resolvedUserId);
  } else {
    await wmRepo.removeWatcher(context.orgId, taskId, resolvedUserId);
  }

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: watch ? "task_watcher.added" : "task_watcher.removed",
    entity: "task_watchers",
    entityId: taskId,
    diff: { userId: resolvedUserId },
  });
}
