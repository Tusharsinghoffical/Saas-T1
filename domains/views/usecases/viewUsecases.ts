import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import {
  IProjectRepository,
  projectRepository,
} from "@/domains/projects/repository/projectRepository";
import {
  ProjectView,
  ProjectViewConfig,
  ProjectViewType,
} from "../entities/ProjectView";
import { IViewRepository, viewRepository } from "../repository/viewRepository";

export async function listProjectViewsUseCase(
  context: RequestContext,
  projectId: string,
  repo: IViewRepository = viewRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<ProjectView[]> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot access saved project views.");
  }
  const project = await projectRepo.getProjectById(projectId, context.orgId);
  if (!project) {
    throw new NotFoundError("Project not found in your organization.");
  }
  return await repo.listProjectViews(projectId, context.orgId, context.userId);
}

export async function saveProjectViewUseCase(
  context: RequestContext,
  projectId: string,
  input: {
    id?: string;
    name: string;
    viewType: ProjectViewType;
    isShared: boolean;
    config: ProjectViewConfig;
  },
  repo: IViewRepository = viewRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<ProjectView> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot save views.");
  }
  const project = await projectRepo.getProjectById(projectId, context.orgId);
  if (!project) {
    throw new NotFoundError("Project not found in your organization.");
  }

  if (input.isShared && context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can save organization/project shared views.");
  }

  if (input.isShared && context.role === "manager") {
    const isLead = project.leadUserId === context.userId || project.createdBy === context.userId;
    const managerId = project.teamId
      ? await projectRepo.getTeamManagerId(project.teamId, context.orgId)
      : null;
    if (!isLead && managerId !== context.userId) {
      throw new ForbiddenError("Managers can only create shared views for projects they manage or lead.");
    }
  }

  const name = input.name.trim();
  if (!name) {
    throw new ValidationError("View name is required.");
  }

  if (input.id) {
    const existing = await repo.getViewById(input.id, context.orgId);
    if (!existing || existing.projectId !== projectId) {
      throw new NotFoundError("Saved view not found.");
    }
    if (existing.isShared) {
      if (context.role !== "admin" && context.role !== "manager") {
        throw new ForbiddenError("Only Admins or Managers can edit shared views.");
      }
    } else if (existing.userId !== context.userId && context.role !== "admin") {
      throw new ForbiddenError("You can only edit your own personal saved views.");
    }
  }

  const saved = await repo.saveProjectView({
    id: input.id,
    orgId: context.orgId,
    projectId,
    userId: input.isShared ? context.userId : context.userId,
    name,
    viewType: input.viewType,
    isShared: input.isShared,
    config: input.config,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: input.id ? "project_view.updated" : "project_view.created",
    entity: "project_views",
    entityId: saved.id,
    diff: { projectId, viewType: saved.viewType, isShared: saved.isShared, name: saved.name },
  });

  return saved;
}

export async function deleteProjectViewUseCase(
  context: RequestContext,
  projectId: string,
  viewId: string,
  repo: IViewRepository = viewRepository,
  projectRepo: IProjectRepository = projectRepository
): Promise<void> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot delete saved views.");
  }
  const [project, existing] = await Promise.all([
    projectRepo.getProjectById(projectId, context.orgId),
    repo.getViewById(viewId, context.orgId),
  ]);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  if (!existing || existing.projectId !== projectId) {
    throw new NotFoundError("Saved view not found in this project.");
  }

  if (existing.isShared) {
    if (context.role !== "admin" && context.role !== "manager") {
      throw new ForbiddenError("Only Admins or Managers can delete shared views.");
    }
    if (context.role === "manager") {
      const isLead = project.leadUserId === context.userId || project.createdBy === context.userId;
      const managerId = project.teamId
        ? await projectRepo.getTeamManagerId(project.teamId, context.orgId)
        : null;
      if (!isLead && managerId !== context.userId) {
        throw new ForbiddenError("Managers can only delete shared views on their managed projects.");
      }
    }
  } else if (existing.userId !== context.userId && context.role !== "admin") {
    throw new ForbiddenError("You can only delete your own personal saved views.");
  }

  await repo.softDeleteView(viewId, context.orgId);

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "project_view.deleted",
    entity: "project_views",
    entityId: viewId,
    diff: { projectId, name: existing.name },
  });
}
