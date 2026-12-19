import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { redisDel } from "@/infrastructure/redis/redisClient";
import {
  IProjectRepository,
  projectRepository,
} from "@/domains/projects/repository/projectRepository";
import { Project } from "@/domains/projects/entities/Project";
import {
  Sprint,
  computeBacklogRankBetween,
  computeSprintCarryOver,
  validateSprintTransition,
} from "../entities/Sprint";
import { ISprintRepository, sprintRepository } from "../repository/sprintRepository";

async function assertManagerSprintScope(
  context: RequestContext,
  project: Project,
  projectRepo: IProjectRepository
): Promise<void> {
  if (context.role === "admin") return;
  if (context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can manage sprints or backlog order.");
  }
  if (project.leadUserId === context.userId || project.createdBy === context.userId) {
    return;
  }
  if (!project.teamId) {
    throw new ForbiddenError("Managers cannot modify organization-level projects they do not lead.");
  }
  const managerId = await projectRepo.getTeamManagerId(project.teamId, context.orgId);
  if (managerId !== context.userId) {
    throw new ForbiddenError("Managers can only modify sprints in their managed team's project.");
  }
}

export async function listSprintsUseCase(
  context: RequestContext,
  projectId: string,
  repo: ISprintRepository = sprintRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<Sprint[]> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot access project sprints.");
  }
  const project = await projectRepo.getProjectById(projectId, context.orgId);
  if (!project) {
    throw new NotFoundError("Project not found in your organization.");
  }
  return await repo.listSprints(projectId, context.orgId);
}

export async function createSprintUseCase(
  context: RequestContext,
  projectId: string,
  input: {
    name: string;
    goal?: string | null;
    capacityPoints?: number | null;
    startDate?: string | null;
    endDate?: string | null;
  },
  repo: ISprintRepository = sprintRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<Sprint> {
  const project = await projectRepo.getProjectById(projectId, context.orgId);
  if (!project) {
    throw new NotFoundError("Project not found in your organization.");
  }
  await assertManagerSprintScope(context, project, projectRepo);

  const name = input.name.trim();
  if (!name) {
    throw new ValidationError("Sprint name is required.");
  }
  if (input.startDate && input.endDate && new Date(input.endDate) < new Date(input.startDate)) {
    throw new ValidationError("Sprint end date cannot be before start date.");
  }

  const sprint = await repo.createSprint({
    orgId: context.orgId,
    projectId,
    name,
    goal: input.goal ?? null,
    capacityPoints: input.capacityPoints ?? null,
    startDate: input.startDate ?? null,
    endDate: input.endDate ?? null,
    createdBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "sprint.created",
    entity: "sprints",
    entityId: sprint.id,
    diff: { projectId, name: sprint.name, capacityPoints: sprint.capacityPoints },
  });

  return sprint;
}

export async function startSprintUseCase(
  context: RequestContext,
  projectId: string,
  sprintId: string,
  input: { startDate?: string | null; endDate?: string | null; goal?: string | null },
  repo: ISprintRepository = sprintRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<Sprint> {
  const [project, sprint] = await Promise.all([
    projectRepo.getProjectById(projectId, context.orgId),
    repo.getSprintById(sprintId, context.orgId),
  ]);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  if (!sprint || sprint.projectId !== projectId) {
    throw new NotFoundError("Sprint not found in this project.");
  }
  await assertManagerSprintScope(context, project, projectRepo);

  // Idempotent if already active
  if (sprint.state === "active") {
    return sprint;
  }

  const check = validateSprintTransition(sprint.state, "active");
  if (!check.allowed) {
    throw new ValidationError(check.reason || "Cannot start sprint.");
  }

  const existingActive = await repo.getActiveSprintForProject(projectId, context.orgId);
  if (existingActive && existingActive.id !== sprint.id) {
    throw new ValidationError(
      `Sprint '${existingActive.name}' is already active in this project. Complete it before starting another.`
    );
  }

  const startDate = input.startDate ?? sprint.startDate ?? new Date().toISOString();
  const defaultEnd = new Date(new Date(startDate).getTime() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const endDate = input.endDate ?? sprint.endDate ?? defaultEnd;
  if (new Date(endDate) < new Date(startDate)) {
    throw new ValidationError("Sprint end date cannot be before start date.");
  }

  const updated = await repo.updateSprint(sprintId, context.orgId, {
    state: "active",
    startDate,
    endDate,
    goal: input.goal !== undefined ? input.goal : sprint.goal ?? null,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "sprint.started",
    entity: "sprints",
    entityId: sprintId,
    diff: { projectId, startDate, endDate },
  });

  await redisDel(`dashboard:admin:${context.orgId}:charts`);
  return updated;
}

export async function completeSprintUseCase(
  context: RequestContext,
  projectId: string,
  sprintId: string,
  input: { targetSprintId?: string | null },
  repo: ISprintRepository = sprintRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<{
  sprint: Sprint;
  summary: {
    completedCount: number;
    carriedOverCount: number;
    completedPoints: number;
    unfinishedPoints: number;
    movedToSprintId: string | null;
  };
}> {
  const [project, sprint] = await Promise.all([
    projectRepo.getProjectById(projectId, context.orgId),
    repo.getSprintById(sprintId, context.orgId),
  ]);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  if (!sprint || sprint.projectId !== projectId) {
    throw new NotFoundError("Sprint not found in this project.");
  }
  await assertManagerSprintScope(context, project, projectRepo);

  if (sprint.state === "completed") {
    const tasks = await repo.listSprintTasks(sprintId, context.orgId);
    const carry = computeSprintCarryOver(tasks);
    return {
      sprint,
      summary: {
        completedCount: carry.completedIds.length,
        carriedOverCount: carry.unfinishedIds.length,
        completedPoints: carry.completedPoints,
        unfinishedPoints: carry.unfinishedPoints,
        movedToSprintId: input.targetSprintId ?? null,
      },
    };
  }

  const check = validateSprintTransition(sprint.state, "completed");
  if (!check.allowed) {
    throw new ValidationError(check.reason || "Cannot complete sprint.");
  }

  let movedToSprintId: string | null = null;
  if (input.targetSprintId) {
    if (input.targetSprintId === sprintId) {
      throw new ValidationError("Cannot carry over tasks into the sprint being completed.");
    }
    const target = await repo.getSprintById(input.targetSprintId, context.orgId);
    if (!target || target.projectId !== projectId || target.state === "completed") {
      throw new ValidationError("Target carry-over sprint must be an open sprint in the same project.");
    }
    movedToSprintId = target.id;
  }

  const tasks = await repo.listSprintTasks(sprintId, context.orgId);
  const carry = computeSprintCarryOver(tasks);

  if (carry.unfinishedIds.length > 0) {
    await repo.moveTasksToSprint(carry.unfinishedIds, context.orgId, movedToSprintId);
  }

  const updated = await repo.updateSprint(sprintId, context.orgId, {
    state: "completed",
    completedAt: new Date().toISOString(),
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "sprint.completed",
    entity: "sprints",
    entityId: sprintId,
    diff: {
      projectId,
      completedCount: carry.completedIds.length,
      carriedOverCount: carry.unfinishedIds.length,
      movedToSprintId,
    },
  });

  await redisDel(`dashboard:admin:${context.orgId}:charts`);
  return {
    sprint: updated,
    summary: {
      completedCount: carry.completedIds.length,
      carriedOverCount: carry.unfinishedIds.length,
      completedPoints: carry.completedPoints,
      unfinishedPoints: carry.unfinishedPoints,
      movedToSprintId,
    },
  };
}

export async function deleteSprintUseCase(
  context: RequestContext,
  projectId: string,
  sprintId: string,
  repo: ISprintRepository = sprintRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<void> {
  const [project, sprint] = await Promise.all([
    projectRepo.getProjectById(projectId, context.orgId),
    repo.getSprintById(sprintId, context.orgId),
  ]);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  if (!sprint || sprint.projectId !== projectId) {
    throw new NotFoundError("Sprint not found in this project.");
  }
  await assertManagerSprintScope(context, project, projectRepo);

  await repo.softDeleteSprint(sprintId, context.orgId);

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "sprint.deleted",
    entity: "sprints",
    entityId: sprintId,
    diff: { projectId, name: sprint.name },
  });
}

export async function reorderBacklogTaskUseCase(
  context: RequestContext,
  projectId: string,
  input: {
    taskId: string;
    prevTaskId?: string | null;
    nextTaskId?: string | null;
    targetSprintId?: string | null;
  },
  repo: ISprintRepository = sprintRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<{ taskId: string; backlogRank: number; sprintId: string | null }> {
  const [project, task] = await Promise.all([
    projectRepo.getProjectById(projectId, context.orgId),
    repo.getTaskForReorder(input.taskId, context.orgId),
  ]);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  if (!task || task.projectId !== projectId) {
    throw new NotFoundError("Task not found in this project.");
  }
  await assertManagerSprintScope(context, project, projectRepo);

  let nextSprintId = task.sprintId;
  if (input.targetSprintId !== undefined) {
    if (input.targetSprintId !== null) {
      const sprint = await repo.getSprintById(input.targetSprintId, context.orgId);
      if (!sprint || sprint.projectId !== projectId) {
        throw new ValidationError("Target sprint does not belong to this project.");
      }
      if (sprint.state === "completed") {
        throw new ValidationError("Cannot move backlog items into a completed sprint.");
      }
    }
    nextSprintId = input.targetSprintId;
  }

  const [prevRank, nextRank] = await Promise.all([
    input.prevTaskId ? repo.getTaskRank(input.prevTaskId, context.orgId) : Promise.resolve(null),
    input.nextTaskId ? repo.getTaskRank(input.nextTaskId, context.orgId) : Promise.resolve(null),
  ]);

  const newRank = computeBacklogRankBetween(prevRank, nextRank);

  // Idempotent guard
  if (newRank === task.backlogRank && nextSprintId === task.sprintId) {
    return { taskId: task.id, backlogRank: task.backlogRank, sprintId: task.sprintId };
  }

  await repo.updateTaskBacklogRank(
    task.id,
    context.orgId,
    newRank,
    input.targetSprintId !== undefined ? nextSprintId : undefined
  );

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "backlog.reordered",
    entity: "tasks",
    entityId: task.id,
    diff: { projectId, backlogRank: newRank, sprintId: nextSprintId },
  });

  return { taskId: task.id, backlogRank: newRank, sprintId: nextSprintId };
}
