import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import { redisDel } from "@/infrastructure/redis/redisClient";
import {
  Project,
  ProjectMember,
  ProjectRole,
  WORK_MANAGEMENT_LIMITS,
  isValidProjectKey,
  normalizeProjectKey,
} from "../entities/Project";
import {
  CustomFieldDefinition,
  CustomFieldType,
  CustomFieldValue,
  evaluateSafeFormula,
  isValidCustomFieldKey,
  validateCustomFieldValue,
  validateFormulaSyntax,
} from "../entities/CustomField";
import {
  ImportDryRunResult,
  RecurrenceFrequency,
  computeNextRunAt,
  parseCsvImport,
  parseJiraJsonImport,
  parseTrelloJsonImport,
} from "../entities/ProjectMetadata";
import {
  IProjectRepository,
  projectRepository,
} from "../repository/projectRepository";
import { ITaskRepository, taskRepository } from "@/domains/tasks/repository/taskRepository";
import { isOrgFeatureEnabledUseCase } from "@/domains/featureFlags";

async function assertManagerProjectScope(
  context: RequestContext,
  project: Project,
  repo: IProjectRepository
): Promise<void> {
  if (context.role === "admin") return;
  if (context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can modify project settings.");
  }
  if (project.leadUserId === context.userId || project.createdBy === context.userId) {
    return;
  }
  if (!project.teamId) {
    throw new ForbiddenError("Managers cannot modify organization-level projects they do not lead.");
  }
  const managerId = await repo.getTeamManagerId(project.teamId, context.orgId);
  if (managerId !== context.userId) {
    throw new ForbiddenError(
      "Managers can only modify projects assigned to their managed team."
    );
  }
}

export async function listProjectsUseCase(
  context: RequestContext,
  repo: IProjectRepository = projectRepository
): Promise<Project[]> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot list organization projects.");
  }
  return await repo.listProjects(context.orgId);
}

export async function getProjectDetailUseCase(
  context: RequestContext,
  projectId: string,
  repo: IProjectRepository = projectRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot access this project.");
  }
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) {
    throw new NotFoundError("Project not found in your organization.");
  }

  const [members, workflowData, customFields, metadata] = await Promise.all([
    repo.listMembers(projectId, context.orgId),
    repo.listWorkflows(projectId, context.orgId),
    repo.listCustomFields(projectId, context.orgId),
    repo.listMetadata(projectId, context.orgId),
  ]);

  return {
    project,
    members,
    workflows: workflowData.workflows,
    statuses: workflowData.statuses,
    transitions: workflowData.transitions,
    customFields,
    ...metadata,
  };
}

export async function createProjectUseCase(
  context: RequestContext,
  input: {
    key: string;
    name: string;
    description?: string | null;
    teamId?: string | null;
    leadUserId?: string | null;
  },
  repo: IProjectRepository = projectRepository
): Promise<Project> {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can create projects.");
  }

  const key = normalizeProjectKey(input.key);
  if (!isValidProjectKey(key)) {
    throw new ValidationError(
      "Project key must be 2–10 uppercase alphanumeric characters starting with a letter (e.g. TQ, OPS2)."
    );
  }

  if (context.role === "manager" && input.teamId) {
    const managerId = await repo.getTeamManagerId(input.teamId, context.orgId);
    if (managerId !== context.userId) {
      throw new ForbiddenError("Managers can only create projects under their own managed team.");
    }
  }

  const count = await repo.countActiveProjects(context.orgId);
  if (count >= WORK_MANAGEMENT_LIMITS.MAX_PROJECTS_PER_ORG) {
    throw new ValidationError(
      `Organization limit reached (${WORK_MANAGEMENT_LIMITS.MAX_PROJECTS_PER_ORG} active projects).`
    );
  }

  const existing = await repo.getProjectByKey(key, context.orgId);
  if (existing) {
    throw new ValidationError(`Project key '${key}' is already in use in your organization.`);
  }

  const project = await repo.createProject({
    orgId: context.orgId,
    key,
    name: input.name.trim(),
    description: input.description ?? null,
    teamId: input.teamId ?? null,
    leadUserId: input.leadUserId ?? context.userId,
    createdBy: context.userId,
  });

  // Initialize default 4-status workflow and add creator as lead
  const [{ workflow }] = await Promise.all([
    repo.createDefaultWorkflow(context.orgId, project.id, `${key} Standard Workflow`),
    repo.upsertMember(project.id, context.orgId, context.userId, "lead"),
  ]);

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "project.created",
    entity: "projects",
    entityId: project.id,
    diff: { key: project.key, name: project.name },
  });

  return { ...project, defaultWorkflowId: workflow.id };
}

export async function updateProjectUseCase(
  context: RequestContext,
  projectId: string,
  updates: Partial<{
    name: string;
    description: string | null;
    teamId: string | null;
    leadUserId: string | null;
    defaultWorkflowId: string | null;
  }>,
  repo: IProjectRepository = projectRepository
): Promise<{ project: Project; changed: boolean }> {
  const existing = await repo.getProjectById(projectId, context.orgId);
  if (!existing) {
    throw new NotFoundError("Project not found in your organization.");
  }

  await assertManagerProjectScope(context, existing, repo);

  // Idempotency check
  const nextName = updates.name !== undefined ? updates.name.trim() : existing.name;
  const nextDesc = updates.description !== undefined ? updates.description : existing.description;
  const nextTeam = updates.teamId !== undefined ? updates.teamId : existing.teamId;
  const nextLead = updates.leadUserId !== undefined ? updates.leadUserId : existing.leadUserId;
  const nextWf =
    updates.defaultWorkflowId !== undefined
      ? updates.defaultWorkflowId
      : existing.defaultWorkflowId;

  if (
    nextName === existing.name &&
    nextDesc === existing.description &&
    nextTeam === existing.teamId &&
    nextLead === existing.leadUserId &&
    nextWf === existing.defaultWorkflowId
  ) {
    return { project: existing, changed: false };
  }

  const updated = await repo.updateProject(projectId, context.orgId, {
    name: nextName,
    description: nextDesc,
    teamId: nextTeam,
    leadUserId: nextLead,
    defaultWorkflowId: nextWf,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "project.updated",
    entity: "projects",
    entityId: projectId,
    diff: updates,
  });

  await notifyWorkspaceUsersUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    includeAllOrgMembers: true,
    type: "project.updated",
    title: updated.name,
    message: `Updated project "${updated.name}"`,
    linkPath: `/projects/${projectId}`,
  });

  return { project: updated, changed: true };
}

export async function deleteProjectUseCase(
  context: RequestContext,
  projectId: string,
  repo: IProjectRepository = projectRepository
): Promise<{ success: boolean }> {
  const existing = await repo.getProjectById(projectId, context.orgId);
  if (!existing) {
    throw new NotFoundError("Project not found in your organization.");
  }
  await assertManagerProjectScope(context, existing, repo);

  await repo.softDeleteProject(projectId, context.orgId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "project.deleted",
    entity: "projects",
    entityId: projectId,
    diff: { key: existing.key, name: existing.name },
  });

  return { success: true };
}

export async function upsertProjectMemberUseCase(
  context: RequestContext,
  projectId: string,
  input: { userId: string; projectRole: ProjectRole },
  repo: IProjectRepository = projectRepository
): Promise<ProjectMember> {
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  await assertManagerProjectScope(context, project, repo);

  const member = await repo.upsertMember(
    projectId,
    context.orgId,
    input.userId,
    input.projectRole
  );

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "project.member_updated",
    entity: "project_members",
    entityId: projectId,
    diff: input,
  });

  return member;
}

export async function removeProjectMemberUseCase(
  context: RequestContext,
  projectId: string,
  userId: string,
  repo: IProjectRepository = projectRepository
): Promise<boolean> {
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  await assertManagerProjectScope(context, project, repo);

  await repo.removeMember(projectId, context.orgId, userId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "project.member_removed",
    entity: "project_members",
    entityId: projectId,
    diff: { userId },
  });

  return true;
}

export async function createCustomWorkflowUseCase(
  context: RequestContext,
  projectId: string,
  input: {
    name: string;
    isDefault: boolean;
    statuses: Array<{
      slug: string;
      name: string;
      category: "todo" | "in_progress" | "done";
      color: string;
      position: number;
    }>;
    transitions: Array<{
      fromSlug: string;
      toSlug: string;
      name: string;
      requiredFields: string[];
      allowedRoles: string[];
    }>;
  },
  repo: IProjectRepository = projectRepository
) {
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  await assertManagerProjectScope(context, project, repo);

  if (input.statuses.length < 2) {
    throw new ValidationError("A workflow must define at least 2 statuses.");
  }

  const created = await repo.createCustomWorkflow({
    orgId: context.orgId,
    projectId,
    ...input,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "workflow.created",
    entity: "workflows",
    entityId: created.workflow.id,
    diff: { projectId, name: input.name },
  });

  return created;
}

export async function createCustomFieldUseCase(
  context: RequestContext,
  projectId: string,
  input: {
    name: string;
    fieldKey: string;
    fieldType: CustomFieldType;
    options?: string[];
    formulaExpr?: string | null;
    isRequired?: boolean;
    position?: number;
  },
  repo: IProjectRepository = projectRepository
): Promise<CustomFieldDefinition> {
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  await assertManagerProjectScope(context, project, repo);

  if (!isValidCustomFieldKey(input.fieldKey)) {
    throw new ValidationError(
      "Field key must be lowercase snake_case starting with a letter (max 50 chars)."
    );
  }

  const existingFields = await repo.listCustomFields(projectId, context.orgId);
  if (existingFields.length >= WORK_MANAGEMENT_LIMITS.MAX_CUSTOM_FIELDS_PER_PROJECT) {
    throw new ValidationError(
      `Project custom field limit reached (${WORK_MANAGEMENT_LIMITS.MAX_CUSTOM_FIELDS_PER_PROJECT}).`
    );
  }
  if (existingFields.some((f) => f.fieldKey === input.fieldKey)) {
    throw new ValidationError(`Custom field key '${input.fieldKey}' already exists in this project.`);
  }

  if (input.fieldType === "formula") {
    const check = validateFormulaSyntax(input.formulaExpr || "");
    if (!check.valid) {
      throw new ValidationError(check.error || "Invalid formula expression.");
    }
    const numericKeys = new Set(
      existingFields
        .filter((f) => f.fieldType === "number" || f.fieldType === "currency")
        .map((f) => f.fieldKey)
    );
    numericKeys.add("story_points");
    numericKeys.add("original_estimate_minutes");
    numericKeys.add("remaining_estimate_minutes");
    numericKeys.add("time_spent_minutes");

    for (const ref of check.referencedFields) {
      if (!numericKeys.has(ref)) {
        throw new ValidationError(
          `Formula references unknown or non-numeric field '${ref}'.`
        );
      }
    }
  }

  const created = await repo.createCustomField({
    orgId: context.orgId,
    projectId,
    name: input.name.trim(),
    fieldKey: input.fieldKey,
    fieldType: input.fieldType,
    options: input.options || [],
    formulaExpr: input.fieldType === "formula" ? input.formulaExpr || null : null,
    isRequired: Boolean(input.isRequired),
    position: input.position ?? existingFields.length,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "custom_field.created",
    entity: "custom_field_definitions",
    entityId: created.id,
    diff: { projectId, fieldKey: created.fieldKey, fieldType: created.fieldType },
  });

  return created;
}

export async function deleteCustomFieldUseCase(
  context: RequestContext,
  projectId: string,
  fieldId: string,
  repo: IProjectRepository = projectRepository
): Promise<boolean> {
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  await assertManagerProjectScope(context, project, repo);

  await repo.softDeleteCustomField(fieldId, projectId, context.orgId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "custom_field.deleted",
    entity: "custom_field_definitions",
    entityId: fieldId,
    diff: { projectId },
  });
  return true;
}

export async function setTaskCustomFieldValuesUseCase(
  context: RequestContext,
  projectId: string,
  taskId: string,
  valuesByFieldId: Record<string, unknown>,
  repo: IProjectRepository = projectRepository,
  taskRepo: ITaskRepository = taskRepository
): Promise<{ saved: CustomFieldValue[]; computedFormulas: Record<string, number | null> }> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot edit custom field values.");
  }

  const [project, task, defs] = await Promise.all([
    repo.getProjectById(projectId, context.orgId),
    taskRepo.getTaskById(taskId, context.orgId),
    repo.listCustomFields(projectId, context.orgId),
  ]);

  if (!project) throw new NotFoundError("Project not found in your organization.");
  if (!task || task.projectId !== projectId) {
    throw new NotFoundError("Task not found in this project.");
  }

  const defMap = new Map(defs.map((d) => [d.id, d]));
  const saved: CustomFieldValue[] = [];

  for (const [fieldId, rawVal] of Object.entries(valuesByFieldId)) {
    const def = defMap.get(fieldId);
    if (!def) {
      throw new ValidationError(`Custom field '${fieldId}' does not belong to this project.`);
    }
    const validation = validateCustomFieldValue(def, rawVal);
    if (!validation.valid) {
      throw new ValidationError(validation.error || "Invalid custom field value.");
    }
    const res = await repo.upsertTaskCustomFieldValue({
      orgId: context.orgId,
      taskId,
      fieldId,
      value: validation.normalized,
      updatedBy: context.userId,
    });
    saved.push(res);
  }

  // Recompute formula fields safely from numeric fields
  const allVals = await repo.listTaskCustomFieldValues([taskId], context.orgId);
  const valByFieldId = new Map(allVals.map((v) => [v.fieldId, v.value]));
  const numericContext: Record<string, number | null> = {
    story_points: task.storyPoints ?? null,
    original_estimate_minutes: task.originalEstimateMinutes ?? null,
    remaining_estimate_minutes: task.remainingEstimateMinutes ?? null,
    time_spent_minutes: task.timeSpentMinutes ?? 0,
  };
  for (const d of defs) {
    if (d.fieldType === "number" || d.fieldType === "currency") {
      const raw = valByFieldId.get(d.id);
      numericContext[d.fieldKey] = typeof raw === "number" ? raw : null;
    }
  }

  const computedFormulas: Record<string, number | null> = {};
  for (const d of defs) {
    if (d.fieldType === "formula" && d.formulaExpr) {
      computedFormulas[d.fieldKey] = evaluateSafeFormula(d.formulaExpr, numericContext);
    }
  }

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "task.custom_fields_updated",
    entity: "tasks",
    entityId: taskId,
    diff: { projectId, fieldIds: Object.keys(valuesByFieldId) },
  });

  return { saved, computedFormulas };
}

export async function previewOrCommitImportUseCase(
  context: RequestContext,
  projectId: string,
  input: {
    format: "csv" | "jira_json" | "trello_json";
    mode: "dry_run" | "commit";
    payload: unknown;
  },
  repo: IProjectRepository = projectRepository,
  taskRepo: ITaskRepository = taskRepository
): Promise<ImportDryRunResult & { createdTaskIds?: string[] }> {
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  await assertManagerProjectScope(context, project, repo);

  let preview: ImportDryRunResult;
  if (input.format === "csv") {
    preview = parseCsvImport(typeof input.payload === "string" ? input.payload : "");
  } else if (input.format === "jira_json") {
    preview = parseJiraJsonImport(input.payload);
  } else {
    preview = parseTrelloJsonImport(input.payload);
  }

  if (input.mode === "dry_run") {
    return preview;
  }

  if (preview.items.length === 0) {
    throw new ValidationError("No valid tasks found to import.");
  }

  const createdTaskIds: string[] = [];
  for (const item of preview.items) {
    const issueKey = await repo.allocateIssueKey(projectId, context.orgId);
    const created = await taskRepo.createTask(context.orgId, context.userId, {
      title: item.title,
      description: item.description ?? null,
      status: item.status,
      priority: item.priority,
      dueDate: item.dueDate ?? null,
      teamId: project.teamId ?? null,
      projectId,
      issueKey,
      issueType: item.issueType,
      storyPoints: item.storyPoints ?? null,
    });
    createdTaskIds.push(created.id);
  }

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "project.imported",
    entity: "projects",
    entityId: projectId,
    diff: {
      format: input.format,
      importedCount: createdTaskIds.length,
    },
  });

  await redisDel(`dashboard:admin:${context.orgId}:charts`);

  return { ...preview, createdTaskIds };
}

export async function createRecurringRuleUseCase(
  context: RequestContext,
  projectId: string,
  input: {
    title: string;
    description?: string | null;
    issueType?: "epic" | "story" | "task" | "bug" | "subtask";
    priority?: "low" | "medium" | "high" | "urgent";
    teamId?: string | null;
    assigneeIds?: string[];
    frequency: RecurrenceFrequency;
    cronExpr?: string | null;
    templateId?: string | null;
  },
  repo: IProjectRepository = projectRepository
) {
  const project = await repo.getProjectById(projectId, context.orgId);
  if (!project) throw new NotFoundError("Project not found in your organization.");
  await assertManagerProjectScope(context, project, repo);

  const count = await repo.countOrgRecurringRules(context.orgId);
  if (count >= WORK_MANAGEMENT_LIMITS.MAX_RECURRING_RULES_PER_ORG) {
    throw new ValidationError(
      `Organization recurring rule limit reached (${WORK_MANAGEMENT_LIMITS.MAX_RECURRING_RULES_PER_ORG}).`
    );
  }

  let nextRunAt: string;
  try {
    nextRunAt = computeNextRunAt(input.frequency, new Date(), input.cronExpr);
  } catch (err: any) {
    throw new ValidationError(err?.message || "Invalid recurrence schedule.");
  }

  const rule = await repo.createRecurringRule({
    orgId: context.orgId,
    projectId,
    templateId: input.templateId ?? null,
    title: input.title.trim(),
    description: input.description ?? null,
    issueType: input.issueType || "task",
    priority: input.priority || "medium",
    teamId: input.teamId ?? project.teamId ?? null,
    assigneeIds: input.assigneeIds || [],
    frequency: input.frequency,
    cronExpr: input.cronExpr ?? null,
    nextRunAt,
    isActive: true,
    createdBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "recurring_rule.created",
    entity: "recurring_task_rules",
    entityId: rule.id,
    diff: { projectId, frequency: rule.frequency, nextRunAt },
  });

  return rule;
}

export async function runDueRecurringTasksUseCase(
  now: Date = new Date(),
  repo: IProjectRepository = projectRepository,
  taskRepo: ITaskRepository = taskRepository
): Promise<{ processed: number; createdTasks: number }> {
  const nowIso = now.toISOString();
  const dueRules = await repo.listDueRecurringRules(nowIso);
  let createdTasks = 0;

  for (const rule of dueRules) {
    const enabled = await isOrgFeatureEnabledUseCase(
      rule.orgId,
      "work_management_v2"
    );
    if (!enabled) continue;

    const issueKey = rule.projectId
      ? await repo.allocateIssueKey(rule.projectId, rule.orgId)
      : null;

    await taskRepo.createTask(rule.orgId, rule.createdBy || "", {
      title: rule.title,
      description: rule.description ?? null,
      priority: rule.priority,
      status: "pending",
      teamId: rule.teamId ?? null,
      assigneeIds: rule.assigneeIds,
      projectId: rule.projectId ?? null,
      issueKey,
      issueType: rule.issueType,
      templateId: rule.templateId ?? null,
    });

    const nextRun = computeNextRunAt(rule.frequency, now, rule.cronExpr);
    await repo.markRecurringRuleExecuted(rule.id, rule.orgId, nowIso, nextRun);

    await recordActivityLogUseCase({
      orgId: rule.orgId,
      actorId: null,
      action: "recurring_rule.executed",
      entity: "recurring_task_rules",
      entityId: rule.id,
      diff: { title: rule.title, nextRunAt: nextRun },
    });

    createdTasks++;
  }

  return { processed: dueRules.length, createdTasks };
}
