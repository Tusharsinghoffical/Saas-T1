import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { projectRepository } from "../repository/projectRepository";
import {
  createCustomFieldUseCase,
  createCustomWorkflowUseCase,
  createProjectUseCase,
  createRecurringRuleUseCase,
  deleteCustomFieldUseCase,
  deleteProjectUseCase,
  getProjectDetailUseCase,
  listProjectsUseCase,
  previewOrCommitImportUseCase,
  removeProjectMemberUseCase,
  setTaskCustomFieldValuesUseCase,
  updateProjectUseCase,
  upsertProjectMemberUseCase,
} from "../usecases/projectUsecases";
import { recordActivityLogUseCase } from "@/domains/activity";

const createProjectSchema = z
  .object({
    key: z.string().min(2).max(10),
    name: z.string().min(1).max(120),
    description: z.string().max(2000).nullable().optional(),
    teamId: z.string().uuid().nullable().optional(),
    leadUserId: z.string().uuid().nullable().optional(),
  })
  .strict();

const updateProjectSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    description: z.string().max(2000).nullable().optional(),
    teamId: z.string().uuid().nullable().optional(),
    leadUserId: z.string().uuid().nullable().optional(),
    defaultWorkflowId: z.string().uuid().nullable().optional(),
  })
  .strict();

const memberSchema = z
  .object({
    userId: z.string().uuid(),
    projectRole: z.enum(["lead", "member", "viewer"]).default("member"),
  })
  .strict();

const workflowSchema = z
  .object({
    name: z.string().min(1).max(100),
    isDefault: z.boolean().default(false),
    statuses: z
      .array(
        z
          .object({
            slug: z.string().min(1).max(40),
            name: z.string().min(1).max(60),
            category: z.enum(["todo", "in_progress", "done"]),
            color: z.string().max(20).default("#64748b"),
            position: z.number().int().min(0).default(0),
          })
          .strict()
      )
      .min(2)
      .max(20),
    transitions: z
      .array(
        z
          .object({
            fromSlug: z.string().min(1),
            toSlug: z.string().min(1),
            name: z.string().min(1).max(80),
            requiredFields: z.array(z.string()).default([]),
            allowedRoles: z.array(z.string()).default(["admin", "manager", "employee"]),
          })
          .strict()
      )
      .default([]),
  })
  .strict();

const customFieldSchema = z
  .object({
    name: z.string().min(1).max(80),
    fieldKey: z.string().min(1).max(50),
    fieldType: z.enum([
      "text",
      "long_text",
      "number",
      "currency",
      "date",
      "dropdown",
      "multi_select",
      "checkbox",
      "user",
      "url",
      "formula",
    ]),
    options: z.array(z.string().max(100)).max(50).optional(),
    formulaExpr: z.string().max(256).nullable().optional(),
    isRequired: z.boolean().optional(),
    position: z.number().int().min(0).optional(),
  })
  .strict();

const setCustomFieldValuesSchema = z
  .object({
    taskId: z.string().uuid(),
    values: z.record(z.string().uuid(), z.unknown()),
  })
  .strict();

const importSchema = z
  .object({
    format: z.enum(["csv", "jira_json", "trello_json"]),
    mode: z.enum(["dry_run", "commit"]),
    payload: z.unknown(),
  })
  .strict();

const metadataMutationSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("label"),
      name: z.string().min(1).max(50),
      color: z.string().max(20).default("#6366f1"),
    })
    .strict(),
  z
    .object({
      kind: z.literal("component"),
      name: z.string().min(1).max(80),
      description: z.string().max(500).nullable().optional(),
      leadUserId: z.string().uuid().nullable().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("release"),
      name: z.string().min(1).max(80),
      description: z.string().max(500).nullable().optional(),
      releaseDate: z.string().nullable().optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("release_status"),
      releaseId: z.string().uuid(),
      status: z.enum(["unreleased", "released", "archived"]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("template"),
      name: z.string().min(1).max(80),
      issueType: z.enum(["epic", "story", "task", "bug", "subtask"]).default("task"),
      titleTemplate: z.string().min(1).max(200),
      descriptionTemplate: z.string().max(2000).nullable().optional(),
      priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
      storyPoints: z.number().min(0).max(1000).nullable().optional(),
      defaultLabels: z.array(z.string()).default([]),
      defaultSubtasks: z.array(z.string()).default([]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("recurring_rule"),
      title: z.string().min(1).max(200),
      description: z.string().max(2000).nullable().optional(),
      issueType: z.enum(["epic", "story", "task", "bug", "subtask"]).default("task"),
      priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
      teamId: z.string().uuid().nullable().optional(),
      assigneeIds: z.array(z.string().uuid()).default([]),
      frequency: z.enum(["daily", "weekly", "monthly", "cron"]),
      cronExpr: z.string().max(100).nullable().optional(),
      templateId: z.string().uuid().nullable().optional(),
    })
    .strict(),
]);

async function enforceRate(orgId: string, userId: string, bucket: string, limit = 120) {
  const rl = await checkRateLimit(`ratelimit:${bucket}:${orgId}:${userId}`, limit, 60);
  if (!rl.success) {
    throw new RateLimitError(`Rate limit exceeded. Retry in ${rl.resetInSeconds}s.`, rl.resetInSeconds);
  }
}

export class ProjectController {
  async listProjects() {
    const auth = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    await enforceRate(auth.orgId, auth.userId, "projects:read");
    return await listProjectsUseCase(auth);
  }

  async createProject(body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    await enforceRate(auth.orgId, auth.userId, "projects:write", 30);

    const parsed = createProjectSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid project data.");
    }
    return await createProjectUseCase(auth, parsed.data);
  }

  async getProject(projectId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    await enforceRate(auth.orgId, auth.userId, "projects:detail");
    return await getProjectDetailUseCase(auth, projectId);
  }

  async updateProject(projectId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    await enforceRate(auth.orgId, auth.userId, "projects:write", 60);

    const parsed = updateProjectSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid project update.");
    }
    return await updateProjectUseCase(auth, projectId, parsed.data);
  }

  async deleteProject(projectId: string) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    await enforceRate(auth.orgId, auth.userId, "projects:write", 30);
    return await deleteProjectUseCase(auth, projectId);
  }

  async listMembers(projectId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const detail = await getProjectDetailUseCase(auth, projectId);
    return detail.members;
  }

  async upsertMember(projectId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const parsed = memberSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid member payload.");
    }
    return await upsertProjectMemberUseCase(auth, projectId, parsed.data);
  }

  async removeMember(projectId: string, userId: string) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    return await removeProjectMemberUseCase(auth, projectId, userId);
  }

  async listWorkflows(projectId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const detail = await getProjectDetailUseCase(auth, projectId);
    return {
      workflows: detail.workflows,
      statuses: detail.statuses,
      transitions: detail.transitions,
    };
  }

  async createWorkflow(projectId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const parsed = workflowSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid workflow payload.");
    }
    return await createCustomWorkflowUseCase(auth, projectId, parsed.data);
  }

  async listCustomFields(projectId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const detail = await getProjectDetailUseCase(auth, projectId);
    return detail.customFields;
  }

  async createCustomField(projectId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const parsed = customFieldSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid custom field.");
    }
    return await createCustomFieldUseCase(auth, projectId, parsed.data);
  }

  async setTaskCustomFieldValues(projectId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const parsed = setCustomFieldValuesSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid custom field values.");
    }
    return await setTaskCustomFieldValuesUseCase(
      auth,
      projectId,
      parsed.data.taskId,
      parsed.data.values
    );
  }

  async deleteCustomField(projectId: string, fieldId: string) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    return await deleteCustomFieldUseCase(auth, projectId, fieldId);
  }

  async listMetadata(projectId: string) {
    const auth = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const detail = await getProjectDetailUseCase(auth, projectId);
    return {
      labels: detail.labels,
      components: detail.components,
      releases: detail.releases,
      templates: detail.templates,
      recurringRules: detail.recurringRules,
    };
  }

  async createMetadata(projectId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    await enforceRate(auth.orgId, auth.userId, "projects:metadata", 60);

    const parsed = metadataMutationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid metadata payload.");
    }

    const project = await projectRepository.getProjectById(projectId, auth.orgId);
    if (!project) throw new ValidationError("Project not found in your organization.");

    const data = parsed.data;
    if (data.kind === "label") {
      const label = await projectRepository.createLabel({
        orgId: auth.orgId,
        projectId,
        name: data.name.trim(),
        color: data.color,
      });
      await recordActivityLogUseCase({
        orgId: auth.orgId,
        actorId: auth.userId,
        action: "label.created",
        entity: "labels",
        entityId: label.id,
        diff: { projectId, name: label.name },
      });
      return label;
    }

    if (data.kind === "component") {
      const component = await projectRepository.createComponent({
        orgId: auth.orgId,
        projectId,
        name: data.name.trim(),
        description: data.description ?? null,
        leadUserId: data.leadUserId ?? null,
      });
      await recordActivityLogUseCase({
        orgId: auth.orgId,
        actorId: auth.userId,
        action: "component.created",
        entity: "project_components",
        entityId: component.id,
        diff: { projectId, name: component.name },
      });
      return component;
    }

    if (data.kind === "release") {
      const release = await projectRepository.createRelease({
        orgId: auth.orgId,
        projectId,
        name: data.name.trim(),
        description: data.description ?? null,
        status: "unreleased",
        releaseDate: data.releaseDate ?? null,
      });
      await recordActivityLogUseCase({
        orgId: auth.orgId,
        actorId: auth.userId,
        action: "release.created",
        entity: "project_releases",
        entityId: release.id,
        diff: { projectId, name: release.name },
      });
      return release;
    }

    if (data.kind === "release_status") {
      const rel = await projectRepository.updateReleaseStatus(
        data.releaseId,
        auth.orgId,
        data.status
      );
      await recordActivityLogUseCase({
        orgId: auth.orgId,
        actorId: auth.userId,
        action: "release.updated",
        entity: "project_releases",
        entityId: rel.id,
        diff: { status: data.status },
      });
      return rel;
    }

    if (data.kind === "template") {
      const tpl = await projectRepository.createTaskTemplate({
        orgId: auth.orgId,
        projectId,
        name: data.name.trim(),
        issueType: data.issueType,
        titleTemplate: data.titleTemplate.trim(),
        descriptionTemplate: data.descriptionTemplate ?? null,
        priority: data.priority,
        storyPoints: data.storyPoints ?? null,
        defaultLabels: data.defaultLabels,
        defaultSubtasks: data.defaultSubtasks,
        createdBy: auth.userId,
      });
      await recordActivityLogUseCase({
        orgId: auth.orgId,
        actorId: auth.userId,
        action: "template.created",
        entity: "task_templates",
        entityId: tpl.id,
        diff: { projectId, name: tpl.name },
      });
      return tpl;
    }

    return await createRecurringRuleUseCase(auth, projectId, data);
  }

  async deleteMetadata(projectId: string, kind: string, itemId: string) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    const project = await projectRepository.getProjectById(projectId, auth.orgId);
    if (!project) throw new ValidationError("Project not found in your organization.");

    if (kind === "label") await projectRepository.deleteLabel(itemId, auth.orgId);
    else if (kind === "component") await projectRepository.deleteComponent(itemId, auth.orgId);
    else if (kind === "template") await projectRepository.deleteTaskTemplate(itemId, auth.orgId);
    else if (kind === "recurring_rule") await projectRepository.deleteRecurringRule(itemId, auth.orgId);
    else throw new ValidationError("Unsupported metadata kind.");

    await recordActivityLogUseCase({
      orgId: auth.orgId,
      actorId: auth.userId,
      action: `metadata.${kind}_deleted`,
      entity: kind,
      entityId: itemId,
      diff: { projectId },
    });
    return { success: true };
  }

  async importTasks(projectId: string, body: unknown) {
    const auth = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(auth, "work_management_v2");
    await enforceRate(auth.orgId, auth.userId, "projects:import", 20);

    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid import payload.");
    }
    return await previewOrCommitImportUseCase(auth, projectId, {
      format: parsed.data.format,
      mode: parsed.data.mode,
      payload: parsed.data.payload ?? "",
    });
  }
}

export const projectController = new ProjectController();
