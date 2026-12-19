import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { recordActivityLogUseCase } from "@/domains/activity";
import { invalidateOrgDashboardCache } from "@/infrastructure/redis/redisClient";
import { UpdateTaskDTO } from "../entities/Task";
import {
  ITaskWorkManagementRepository,
  taskWorkManagementRepository,
} from "../repository/taskRepository";

export async function bulkEditTasksUseCase(
  context: RequestContext,
  input: {
    taskIds: string[];
    action: "update" | "delete";
    updates?: Partial<UpdateTaskDTO>;
  },
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<{ affectedCount: number; action: "update" | "delete" }> {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can bulk-edit tasks.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");

  const uniqueIds = Array.from(new Set(input.taskIds));
  if (uniqueIds.length === 0 || uniqueIds.length > 100) {
    throw new ValidationError("Bulk action requires between 1 and 100 tasks.");
  }

  const scopeInfos = await wmRepo.getTaskManagerScopeInfo(uniqueIds, context.orgId);
  if (scopeInfos.length !== uniqueIds.length) {
    throw new NotFoundError(
      "One or more tasks were not found in your organization."
    );
  }

  // Enforce manager team/project isolation on EVERY task ID (fail-closed anti-IDOR)
  if (context.role === "manager") {
    const teamIds = Array.from(
      new Set(scopeInfos.map((t) => t.teamId).filter((x): x is string => Boolean(x)))
    );
    const projectIds = Array.from(
      new Set(scopeInfos.map((t) => t.projectId).filter((x): x is string => Boolean(x)))
    );
    const [teamManagers, projectLeads] = await Promise.all([
      wmRepo.getTeamManagerMap(teamIds, context.orgId),
      wmRepo.getProjectLeadMap(projectIds, context.orgId),
    ]);

    for (const info of scopeInfos) {
      const managesTeam =
        info.teamId !== null && teamManagers.get(info.teamId) === context.userId;
      const leadsProject =
        info.projectId !== null &&
        projectLeads.get(info.projectId) === context.userId;
      if (!managesTeam && !leadsProject) {
        throw new ForbiddenError(
          `Manager scope violation: task '${info.id}' does not belong to your managed team or led project.`
        );
      }
    }
  }

  if (input.action === "delete") {
    await wmRepo.bulkSoftDeleteTasks(uniqueIds, context.orgId, context.userId);
    await recordActivityLogUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      action: "tasks.bulk_deleted",
      entity: "tasks",
      entityId: uniqueIds[0],
      diff: { taskIds: uniqueIds, count: uniqueIds.length },
    });
  } else {
    if (!input.updates || Object.keys(input.updates).length === 0) {
      throw new ValidationError("No update fields supplied for bulk edit.");
    }
    await wmRepo.bulkUpdateTasks(uniqueIds, context.orgId, input.updates);
    await recordActivityLogUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      action: "tasks.bulk_updated",
      entity: "tasks",
      entityId: uniqueIds[0],
      diff: { taskIds: uniqueIds, count: uniqueIds.length, updates: input.updates },
    });
  }

  await invalidateOrgDashboardCache(context.orgId);

  return { affectedCount: uniqueIds.length, action: input.action };
}
