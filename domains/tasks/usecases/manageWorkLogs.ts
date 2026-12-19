import { RequestContext } from "@/shared/types/context";
import { ForbiddenError, NotFoundError } from "@/shared/errors/domainErrors";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { recordActivityLogUseCase } from "@/domains/activity";
import { TaskWorkLog } from "../entities/Task";
import {
  ITaskRepository,
  ITaskWorkManagementRepository,
  taskRepository,
  taskWorkManagementRepository,
} from "../repository/taskRepository";

export async function listWorkLogsUseCase(
  context: RequestContext,
  taskId: string,
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<TaskWorkLog[]> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot view work logs.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) throw new NotFoundError("Task not found in your organization.");
  return await wmRepo.listWorkLogs(taskId, context.orgId);
}

export async function logWorkTimeUseCase(
  context: RequestContext,
  taskId: string,
  input: { minutesSpent: number; note?: string | null; loggedAt?: string },
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<{ workLog: TaskWorkLog; totalTimeSpentMinutes: number }> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot log work time.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");

  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) throw new NotFoundError("Task not found in your organization.");

  if (context.role === "employee") {
    const assignedIds = await repo.getAssignedUserIds(taskId);
    if (assignedIds.length > 0 && !assignedIds.includes(context.userId)) {
      throw new ForbiddenError(
        "Employees can only log work on tasks assigned to them."
      );
    }
  }

  const res = await wmRepo.createWorkLog({
    orgId: context.orgId,
    taskId,
    userId: context.userId,
    minutesSpent: input.minutesSpent,
    note: input.note ?? null,
    loggedAt: input.loggedAt,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "work_log.created",
    entity: "task_work_logs",
    entityId: res.workLog.id,
    diff: {
      taskId,
      minutesSpent: input.minutesSpent,
      totalTimeSpentMinutes: res.totalTimeSpentMinutes,
    },
  });

  return res;
}

export async function deleteWorkLogUseCase(
  context: RequestContext,
  taskId: string,
  logId: string,
  repo: ITaskRepository = taskRepository,
  wmRepo: ITaskWorkManagementRepository = taskWorkManagementRepository
): Promise<{ totalTimeSpentMinutes: number }> {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can remove work logs.");
  }
  await assertOrgFeatureEnabledUseCase(context, "work_management_v2");
  const task = await repo.getTaskById(taskId, context.orgId);
  if (!task) throw new NotFoundError("Task not found in your organization.");

  const res = await wmRepo.deleteWorkLog(logId, taskId, context.orgId);

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "work_log.deleted",
    entity: "task_work_logs",
    entityId: logId,
    diff: { taskId, totalTimeSpentMinutes: res.totalTimeSpentMinutes },
  });

  return res;
}
