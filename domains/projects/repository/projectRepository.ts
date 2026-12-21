import {
  createAdminClient,
  createClient,
} from "@/infrastructure/supabase/supabaseServer";
import { Project, ProjectMember, ProjectRole } from "../entities/Project";
import {
  DEFAULT_WORKFLOW_STATUSES,
  Workflow,
  WorkflowStatus,
  WorkflowTransition,
} from "../entities/Workflow";
import {
  CustomFieldDefinition,
  CustomFieldValue,
} from "../entities/CustomField";
import {
  Label,
  ProjectComponent,
  ProjectRelease,
  RecurringTaskRule,
  TaskTemplate,
} from "../entities/ProjectMetadata";
import { ValidationError } from "@/shared/errors/domainErrors";

export interface IProjectRepository {
  countActiveProjects(orgId: string): Promise<number>;
  listProjects(orgId: string): Promise<Project[]>;
  getProjectById(projectId: string, orgId: string): Promise<Project | null>;
  getProjectByKey(key: string, orgId: string): Promise<Project | null>;
  createProject(input: {
    orgId: string;
    key: string;
    name: string;
    description?: string | null;
    teamId?: string | null;
    leadUserId?: string | null;
    createdBy: string;
  }): Promise<Project>;
  updateProject(
    projectId: string,
    orgId: string,
    updates: Partial<{
      name: string;
      description: string | null;
      teamId: string | null;
      leadUserId: string | null;
      defaultWorkflowId: string | null;
    }>
  ): Promise<Project>;
  softDeleteProject(projectId: string, orgId: string): Promise<boolean>;
  allocateIssueKey(projectId: string, orgId: string): Promise<string | null>;

  // Members
  listMembers(projectId: string, orgId: string): Promise<ProjectMember[]>;
  upsertMember(
    projectId: string,
    orgId: string,
    userId: string,
    projectRole: ProjectRole
  ): Promise<ProjectMember>;
  removeMember(projectId: string, orgId: string, userId: string): Promise<boolean>;

  // Workflows
  listWorkflows(projectId: string, orgId: string): Promise<{
    workflows: Workflow[];
    statuses: WorkflowStatus[];
    transitions: WorkflowTransition[];
  }>;
  createDefaultWorkflow(
    orgId: string,
    projectId: string,
    name?: string
  ): Promise<{ workflow: Workflow; statuses: WorkflowStatus[] }>;
  createCustomWorkflow(input: {
    orgId: string;
    projectId: string;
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
  }): Promise<{
    workflow: Workflow;
    statuses: WorkflowStatus[];
    transitions: WorkflowTransition[];
  }>;

  // Custom fields
  listCustomFields(projectId: string, orgId: string): Promise<CustomFieldDefinition[]>;
  createCustomField(input: {
    orgId: string;
    projectId: string;
    name: string;
    fieldKey: string;
    fieldType: CustomFieldDefinition["fieldType"];
    options: string[];
    formulaExpr?: string | null;
    isRequired: boolean;
    position: number;
  }): Promise<CustomFieldDefinition>;
  softDeleteCustomField(fieldId: string, projectId: string, orgId: string): Promise<boolean>;
  listTaskCustomFieldValues(taskIds: string[], orgId: string): Promise<CustomFieldValue[]>;
  upsertTaskCustomFieldValue(input: CustomFieldValue): Promise<CustomFieldValue>;

  // Metadata: Labels, Components, Releases, Templates, Recurring Rules
  listMetadata(projectId: string, orgId: string): Promise<{
    labels: Label[];
    components: ProjectComponent[];
    releases: ProjectRelease[];
    templates: TaskTemplate[];
    recurringRules: RecurringTaskRule[];
  }>;
  createLabel(input: Omit<Label, "id">): Promise<Label>;
  deleteLabel(id: string, orgId: string): Promise<boolean>;
  createComponent(input: Omit<ProjectComponent, "id">): Promise<ProjectComponent>;
  deleteComponent(id: string, orgId: string): Promise<boolean>;
  createRelease(input: Omit<ProjectRelease, "id">): Promise<ProjectRelease>;
  updateReleaseStatus(
    id: string,
    orgId: string,
    status: ProjectRelease["status"]
  ): Promise<ProjectRelease>;
  createTaskTemplate(
    input: Omit<TaskTemplate, "id"> & { createdBy: string }
  ): Promise<TaskTemplate>;
  deleteTaskTemplate(id: string, orgId: string): Promise<boolean>;
  countOrgRecurringRules(orgId: string): Promise<number>;
  createRecurringRule(
    input: Omit<RecurringTaskRule, "id" | "lastRunAt"> & { createdBy: string }
  ): Promise<RecurringTaskRule>;
  deleteRecurringRule(id: string, orgId: string): Promise<boolean>;
  listDueRecurringRules(nowIso: string): Promise<RecurringTaskRule[]>;
  markRecurringRuleExecuted(
    ruleId: string,
    orgId: string,
    lastRunAt: string,
    nextRunAt: string
  ): Promise<void>;
  getTeamManagerId(teamId: string, orgId: string): Promise<string | null>;
}

function mapProject(r: any): Project {
  return {
    id: r.id,
    orgId: r.org_id,
    key: r.key,
    name: r.name,
    description: r.description ?? null,
    teamId: r.team_id ?? null,
    leadUserId: r.lead_user_id ?? null,
    defaultWorkflowId: r.default_workflow_id ?? null,
    nextIssueNumber: r.next_issue_number ?? 1,
    createdBy: r.created_by ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null,
  };
}

export class SupabaseProjectRepository implements IProjectRepository {
  private assertConfigured(): void {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    if (!url || url.includes("your-project-ref")) {
      throw new ValidationError("Supabase is not configured.");
    }
  }

  private getClient(useAdmin = false) {
    this.assertConfigured();
    return useAdmin ? createAdminClient() : createClient();
  }

  async countActiveProjects(orgId: string): Promise<number> {
    const supabase = this.getClient();
    const { count, error } = await (supabase.from("projects") as any)
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    return count || 0;
  }

  async listProjects(orgId: string): Promise<Project[]> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("projects") as any)
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapProject);
  }

  async getProjectById(projectId: string, orgId: string): Promise<Project | null> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("projects") as any)
      .select("*")
      .eq("id", projectId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapProject(data) : null;
  }

  async getProjectByKey(key: string, orgId: string): Promise<Project | null> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("projects") as any)
      .select("*")
      .eq("org_id", orgId)
      .eq("key", key)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? mapProject(data) : null;
  }

  async createProject(input: {
    orgId: string;
    key: string;
    name: string;
    description?: string | null;
    teamId?: string | null;
    leadUserId?: string | null;
    createdBy: string;
  }): Promise<Project> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("projects") as any)
      .insert({
        org_id: input.orgId,
        key: input.key,
        name: input.name,
        description: input.description ?? null,
        team_id: input.teamId ?? null,
        lead_user_id: input.leadUserId ?? input.createdBy,
        created_by: input.createdBy,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create project.");
    return mapProject(data);
  }

  async updateProject(
    projectId: string,
    orgId: string,
    updates: Partial<{
      name: string;
      description: string | null;
      teamId: string | null;
      leadUserId: string | null;
      defaultWorkflowId: string | null;
    }>
  ): Promise<Project> {
    const supabase = this.getClient();
    const payload: Record<string, any> = { updated_at: new Date().toISOString() };
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.teamId !== undefined) payload.team_id = updates.teamId;
    if (updates.leadUserId !== undefined) payload.lead_user_id = updates.leadUserId;
    if (updates.defaultWorkflowId !== undefined) {
      payload.default_workflow_id = updates.defaultWorkflowId;
    }

    const { data, error } = await (supabase.from("projects") as any)
      .update(payload)
      .eq("id", projectId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update project.");
    return mapProject(data);
  }

  async softDeleteProject(projectId: string, orgId: string): Promise<boolean> {
    const supabase = this.getClient();
    const { error } = await (supabase.from("projects") as any)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", projectId)
      .eq("org_id", orgId)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    return true;
  }

  async allocateIssueKey(projectId: string, orgId: string): Promise<string | null> {
    const supabase = this.getClient();
    const { data, error } = await (supabase as any).rpc(
      "allocate_project_issue_key",
      { p_project_id: projectId, p_org_id: orgId }
    );
    if (error) throw new Error(error.message);
    return typeof data === "string" ? data : null;
  }

  async listMembers(projectId: string, orgId: string): Promise<ProjectMember[]> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("project_members") as any)
      .select(
        "project_id, user_id, org_id, project_role, created_at, profiles:user_id (full_name, avatar_url, role)"
      )
      .eq("project_id", projectId)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      projectId: r.project_id,
      userId: r.user_id,
      orgId: r.org_id,
      projectRole: r.project_role,
      fullName: r.profiles?.full_name ?? null,
      avatarUrl: r.profiles?.avatar_url ?? null,
      role: r.profiles?.role ?? null,
      createdAt: r.created_at,
    }));
  }

  async upsertMember(
    projectId: string,
    orgId: string,
    userId: string,
    projectRole: ProjectRole
  ): Promise<ProjectMember> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("project_members") as any)
      .upsert(
        { project_id: projectId, org_id: orgId, user_id: userId, project_role: projectRole },
        { onConflict: "project_id,user_id" }
      )
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to add project member.");
    return {
      projectId: data.project_id,
      userId: data.user_id,
      orgId: data.org_id,
      projectRole: data.project_role,
      createdAt: data.created_at,
    };
  }

  async removeMember(projectId: string, orgId: string, userId: string): Promise<boolean> {
    const supabase = this.getClient();
    const { error } = await (supabase.from("project_members") as any)
      .delete()
      .eq("project_id", projectId)
      .eq("org_id", orgId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return true;
  }

  async listWorkflows(projectId: string, orgId: string): Promise<{
    workflows: Workflow[];
    statuses: WorkflowStatus[];
    transitions: WorkflowTransition[];
  }> {
    const supabase = this.getClient();
    const [wfRes, stRes, trRes] = await Promise.all([
      (supabase.from("workflows") as any)
        .select("*")
        .eq("project_id", projectId)
        .eq("org_id", orgId)
        .is("deleted_at", null),
      (supabase.from("workflow_statuses") as any)
        .select("*")
        .eq("org_id", orgId)
        .order("position", { ascending: true }),
      (supabase.from("workflow_transitions") as any)
        .select("*")
        .eq("org_id", orgId),
    ]);

    if (wfRes.error) throw new Error(wfRes.error.message);
    const workflows: Workflow[] = (wfRes.data || []).map((w: any) => ({
      id: w.id,
      orgId: w.org_id,
      projectId: w.project_id,
      name: w.name,
      isDefault: Boolean(w.is_default),
      createdAt: w.created_at,
      updatedAt: w.updated_at,
      deletedAt: w.deleted_at ?? null,
    }));
    const wfIds = new Set(workflows.map((w) => w.id));

    const statuses: WorkflowStatus[] = (stRes.data || [])
      .filter((s: any) => wfIds.has(s.workflow_id))
      .map((s: any) => ({
        id: s.id,
        orgId: s.org_id,
        workflowId: s.workflow_id,
        slug: s.slug,
        name: s.name,
        category: s.category,
        color: s.color,
        position: s.position,
      }));

    const transitions: WorkflowTransition[] = (trRes.data || [])
      .filter((t: any) => wfIds.has(t.workflow_id))
      .map((t: any) => ({
        id: t.id,
        orgId: t.org_id,
        workflowId: t.workflow_id,
        fromStatusId: t.from_status_id,
        toStatusId: t.to_status_id,
        name: t.name,
        requiredFields: Array.isArray(t.required_fields) ? t.required_fields : [],
        allowedRoles: Array.isArray(t.allowed_roles) ? t.allowed_roles : [],
      }));

    return { workflows, statuses, transitions };
  }

  async createDefaultWorkflow(
    orgId: string,
    projectId: string,
    name = "Default Workflow"
  ): Promise<{ workflow: Workflow; statuses: WorkflowStatus[] }> {
    const res = await this.createCustomWorkflow({
      orgId,
      projectId,
      name,
      isDefault: true,
      statuses: DEFAULT_WORKFLOW_STATUSES,
      transitions: [],
    });
    return { workflow: res.workflow, statuses: res.statuses };
  }

  async createCustomWorkflow(input: {
    orgId: string;
    projectId: string;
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
  }): Promise<{
    workflow: Workflow;
    statuses: WorkflowStatus[];
    transitions: WorkflowTransition[];
  }> {
    const supabase = this.getClient();
    const { data: wfData, error: wfErr } = await (supabase.from("workflows") as any)
      .insert({
        org_id: input.orgId,
        project_id: input.projectId,
        name: input.name,
        is_default: input.isDefault,
      })
      .select("*")
      .single();
    if (wfErr || !wfData) throw new Error(wfErr?.message || "Failed to create workflow.");

    const statusRows = input.statuses.map((s) => ({
      org_id: input.orgId,
      workflow_id: wfData.id,
      slug: s.slug,
      name: s.name,
      category: s.category,
      color: s.color,
      position: s.position,
    }));

    const { data: stData, error: stErr } = await (supabase.from("workflow_statuses") as any)
      .insert(statusRows)
      .select("*");
    if (stErr) throw new Error(stErr.message);

    const statuses: WorkflowStatus[] = (stData || []).map((s: any) => ({
      id: s.id,
      orgId: s.org_id,
      workflowId: s.workflow_id,
      slug: s.slug,
      name: s.name,
      category: s.category,
      color: s.color,
      position: s.position,
    }));

    const statusBySlug = new Map(statuses.map((s) => [s.slug, s.id]));
    const transitionRows = input.transitions
      .map((t) => {
        const fromId = statusBySlug.get(t.fromSlug);
        const toId = statusBySlug.get(t.toSlug);
        if (!fromId || !toId) return null;
        return {
          org_id: input.orgId,
          workflow_id: wfData.id,
          from_status_id: fromId,
          to_status_id: toId,
          name: t.name,
          required_fields: t.requiredFields,
          allowed_roles: t.allowedRoles,
        };
      })
      .filter(Boolean);

    let transitions: WorkflowTransition[] = [];
    if (transitionRows.length > 0) {
      const { data: trData, error: trErr } = await (
        supabase.from("workflow_transitions") as any
      )
        .insert(transitionRows)
        .select("*");
      if (trErr) throw new Error(trErr.message);
      transitions = (trData || []).map((t: any) => ({
        id: t.id,
        orgId: t.org_id,
        workflowId: t.workflow_id,
        fromStatusId: t.from_status_id,
        toStatusId: t.to_status_id,
        name: t.name,
        requiredFields: Array.isArray(t.required_fields) ? t.required_fields : [],
        allowedRoles: Array.isArray(t.allowed_roles) ? t.allowed_roles : [],
      }));
    }

    if (input.isDefault) {
      await (supabase.from("projects") as any)
        .update({ default_workflow_id: wfData.id })
        .eq("id", input.projectId)
        .eq("org_id", input.orgId);
    }

    return {
      workflow: {
        id: wfData.id,
        orgId: wfData.org_id,
        projectId: wfData.project_id,
        name: wfData.name,
        isDefault: Boolean(wfData.is_default),
        createdAt: wfData.created_at,
        updatedAt: wfData.updated_at,
        deletedAt: wfData.deleted_at ?? null,
      },
      statuses,
      transitions,
    };
  }

  async listCustomFields(projectId: string, orgId: string): Promise<CustomFieldDefinition[]> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("custom_field_definitions") as any)
      .select("*")
      .eq("project_id", projectId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("position", { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map((f: any) => ({
      id: f.id,
      orgId: f.org_id,
      projectId: f.project_id,
      name: f.name,
      fieldKey: f.field_key,
      fieldType: f.field_type,
      options: Array.isArray(f.options_json) ? f.options_json : [],
      formulaExpr: f.formula_expr ?? null,
      isRequired: Boolean(f.is_required),
      position: f.position ?? 0,
      createdAt: f.created_at,
      deletedAt: f.deleted_at ?? null,
    }));
  }

  async createCustomField(input: {
    orgId: string;
    projectId: string;
    name: string;
    fieldKey: string;
    fieldType: CustomFieldDefinition["fieldType"];
    options: string[];
    formulaExpr?: string | null;
    isRequired: boolean;
    position: number;
  }): Promise<CustomFieldDefinition> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("custom_field_definitions") as any)
      .insert({
        org_id: input.orgId,
        project_id: input.projectId,
        name: input.name,
        field_key: input.fieldKey,
        field_type: input.fieldType,
        options_json: input.options,
        formula_expr: input.formulaExpr ?? null,
        is_required: input.isRequired,
        position: input.position,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create custom field.");
    return {
      id: data.id,
      orgId: data.org_id,
      projectId: data.project_id,
      name: data.name,
      fieldKey: data.field_key,
      fieldType: data.field_type,
      options: Array.isArray(data.options_json) ? data.options_json : [],
      formulaExpr: data.formula_expr ?? null,
      isRequired: Boolean(data.is_required),
      position: data.position ?? 0,
      createdAt: data.created_at,
      deletedAt: data.deleted_at ?? null,
    };
  }

  async softDeleteCustomField(
    fieldId: string,
    projectId: string,
    orgId: string
  ): Promise<boolean> {
    const supabase = this.getClient();
    const { error } = await (supabase.from("custom_field_definitions") as any)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", fieldId)
      .eq("project_id", projectId)
      .eq("org_id", orgId)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    return true;
  }

  async listTaskCustomFieldValues(taskIds: string[], orgId: string): Promise<CustomFieldValue[]> {
    if (taskIds.length === 0) return [];
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("custom_field_values") as any)
      .select("*")
      .eq("org_id", orgId)
      .in("task_id", taskIds);
    if (error) throw new Error(error.message);
    return (data || []).map((v: any) => ({
      id: v.id,
      orgId: v.org_id,
      taskId: v.task_id,
      fieldId: v.field_id,
      value: v.value_json,
      updatedBy: v.updated_by ?? null,
      updatedAt: v.updated_at,
    }));
  }

  async upsertTaskCustomFieldValue(input: CustomFieldValue): Promise<CustomFieldValue> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("custom_field_values") as any)
      .upsert(
        {
          org_id: input.orgId,
          task_id: input.taskId,
          field_id: input.fieldId,
          value_json: input.value,
          updated_by: input.updatedBy ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "task_id,field_id" }
      )
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to save custom field value.");
    return {
      id: data.id,
      orgId: data.org_id,
      taskId: data.task_id,
      fieldId: data.field_id,
      value: data.value_json,
      updatedBy: data.updated_by ?? null,
      updatedAt: data.updated_at,
    };
  }

  async listMetadata(projectId: string, orgId: string) {
    const supabase = this.getClient();
    const [lblRes, cmpRes, relRes, tplRes, recRes] = await Promise.all([
      (supabase.from("labels") as any)
        .select("*")
        .eq("org_id", orgId)
        .or(`project_id.eq.${projectId},project_id.is.null`)
        .is("deleted_at", null),
      (supabase.from("project_components") as any)
        .select("*")
        .eq("org_id", orgId)
        .eq("project_id", projectId)
        .is("deleted_at", null),
      (supabase.from("project_releases") as any)
        .select("*")
        .eq("org_id", orgId)
        .eq("project_id", projectId)
        .is("deleted_at", null),
      (supabase.from("task_templates") as any)
        .select("*")
        .eq("org_id", orgId)
        .or(`project_id.eq.${projectId},project_id.is.null`)
        .is("deleted_at", null),
      (supabase.from("recurring_task_rules") as any)
        .select("*")
        .eq("org_id", orgId)
        .or(`project_id.eq.${projectId},project_id.is.null`)
        .is("deleted_at", null),
    ]);

    return {
      labels: (lblRes.data || []).map((l: any) => ({
        id: l.id,
        orgId: l.org_id,
        projectId: l.project_id ?? null,
        name: l.name,
        color: l.color,
      })),
      components: (cmpRes.data || []).map((c: any) => ({
        id: c.id,
        orgId: c.org_id,
        projectId: c.project_id,
        name: c.name,
        description: c.description ?? null,
        leadUserId: c.lead_user_id ?? null,
      })),
      releases: (relRes.data || []).map((r: any) => ({
        id: r.id,
        orgId: r.org_id,
        projectId: r.project_id,
        name: r.name,
        description: r.description ?? null,
        status: r.status,
        releaseDate: r.release_date ?? null,
        releasedAt: r.released_at ?? null,
      })),
      templates: (tplRes.data || []).map((t: any) => ({
        id: t.id,
        orgId: t.org_id,
        projectId: t.project_id ?? null,
        name: t.name,
        issueType: t.issue_type,
        titleTemplate: t.title_template,
        descriptionTemplate: t.description_template ?? null,
        priority: t.priority,
        storyPoints: t.story_points ?? null,
        defaultLabels: t.default_labels || [],
        defaultSubtasks: t.default_subtasks || [],
      })),
      recurringRules: (recRes.data || []).map((r: any) => ({
        id: r.id,
        orgId: r.org_id,
        projectId: r.project_id ?? null,
        templateId: r.template_id ?? null,
        title: r.title,
        description: r.description ?? null,
        issueType: r.issue_type,
        priority: r.priority,
        teamId: r.team_id ?? null,
        assigneeIds: r.assignee_ids || [],
        frequency: r.frequency,
        cronExpr: r.cron_expr ?? null,
        nextRunAt: r.next_run_at,
        lastRunAt: r.last_run_at ?? null,
        isActive: Boolean(r.is_active),
      })),
    };
  }

  async createLabel(input: Omit<Label, "id">): Promise<Label> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("labels") as any)
      .insert({
        org_id: input.orgId,
        project_id: input.projectId ?? null,
        name: input.name,
        color: input.color,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create label.");
    return {
      id: data.id,
      orgId: data.org_id,
      projectId: data.project_id ?? null,
      name: data.name,
      color: data.color,
    };
  }

  async deleteLabel(id: string, orgId: string): Promise<boolean> {
    const supabase = this.getClient();
    const { error } = await (supabase.from("labels") as any)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
    return true;
  }

  async createComponent(input: Omit<ProjectComponent, "id">): Promise<ProjectComponent> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("project_components") as any)
      .insert({
        org_id: input.orgId,
        project_id: input.projectId,
        name: input.name,
        description: input.description ?? null,
        lead_user_id: input.leadUserId ?? null,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create component.");
    return {
      id: data.id,
      orgId: data.org_id,
      projectId: data.project_id,
      name: data.name,
      description: data.description ?? null,
      leadUserId: data.lead_user_id ?? null,
    };
  }

  async deleteComponent(id: string, orgId: string): Promise<boolean> {
    const supabase = this.getClient();
    const { error } = await (supabase.from("project_components") as any)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
    return true;
  }

  async createRelease(input: Omit<ProjectRelease, "id">): Promise<ProjectRelease> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("project_releases") as any)
      .insert({
        org_id: input.orgId,
        project_id: input.projectId,
        name: input.name,
        description: input.description ?? null,
        status: input.status,
        release_date: input.releaseDate ?? null,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create release.");
    return {
      id: data.id,
      orgId: data.org_id,
      projectId: data.project_id,
      name: data.name,
      description: data.description ?? null,
      status: data.status,
      releaseDate: data.release_date ?? null,
      releasedAt: data.released_at ?? null,
    };
  }

  async updateReleaseStatus(
    id: string,
    orgId: string,
    status: ProjectRelease["status"]
  ): Promise<ProjectRelease> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("project_releases") as any)
      .update({
        status,
        released_at: status === "released" ? new Date().toISOString() : null,
      })
      .eq("id", id)
      .eq("org_id", orgId)
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update release.");
    return {
      id: data.id,
      orgId: data.org_id,
      projectId: data.project_id,
      name: data.name,
      description: data.description ?? null,
      status: data.status,
      releaseDate: data.release_date ?? null,
      releasedAt: data.released_at ?? null,
    };
  }

  async createTaskTemplate(
    input: Omit<TaskTemplate, "id"> & { createdBy: string }
  ): Promise<TaskTemplate> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("task_templates") as any)
      .insert({
        org_id: input.orgId,
        project_id: input.projectId ?? null,
        name: input.name,
        issue_type: input.issueType,
        title_template: input.titleTemplate,
        description_template: input.descriptionTemplate ?? null,
        priority: input.priority,
        story_points: input.storyPoints ?? null,
        default_labels: input.defaultLabels,
        default_subtasks: input.defaultSubtasks,
        created_by: input.createdBy,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create template.");
    return {
      id: data.id,
      orgId: data.org_id,
      projectId: data.project_id ?? null,
      name: data.name,
      issueType: data.issue_type,
      titleTemplate: data.title_template,
      descriptionTemplate: data.description_template ?? null,
      priority: data.priority,
      storyPoints: data.story_points ?? null,
      defaultLabels: data.default_labels || [],
      defaultSubtasks: data.default_subtasks || [],
    };
  }

  async deleteTaskTemplate(id: string, orgId: string): Promise<boolean> {
    const supabase = this.getClient();
    const { error } = await (supabase.from("task_templates") as any)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
    return true;
  }

  async countOrgRecurringRules(orgId: string): Promise<number> {
    const supabase = this.getClient();
    const { count, error } = await (supabase.from("recurring_task_rules") as any)
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("is_active", true)
      .is("deleted_at", null);
    if (error) throw new Error(error.message);
    return count || 0;
  }

  async createRecurringRule(
    input: Omit<RecurringTaskRule, "id" | "lastRunAt"> & { createdBy: string }
  ): Promise<RecurringTaskRule> {
    const supabase = this.getClient();
    const { data, error } = await (supabase.from("recurring_task_rules") as any)
      .insert({
        org_id: input.orgId,
        project_id: input.projectId ?? null,
        template_id: input.templateId ?? null,
        title: input.title,
        description: input.description ?? null,
        issue_type: input.issueType,
        priority: input.priority,
        team_id: input.teamId ?? null,
        assignee_ids: input.assigneeIds,
        frequency: input.frequency,
        cron_expr: input.cronExpr ?? null,
        next_run_at: input.nextRunAt,
        is_active: input.isActive,
        created_by: input.createdBy,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create recurring rule.");
    return {
      id: data.id,
      orgId: data.org_id,
      projectId: data.project_id ?? null,
      templateId: data.template_id ?? null,
      title: data.title,
      description: data.description ?? null,
      issueType: data.issue_type,
      priority: data.priority,
      teamId: data.team_id ?? null,
      assigneeIds: data.assignee_ids || [],
      frequency: data.frequency,
      cronExpr: data.cron_expr ?? null,
      nextRunAt: data.next_run_at,
      lastRunAt: data.last_run_at ?? null,
      isActive: Boolean(data.is_active),
    };
  }

  async deleteRecurringRule(id: string, orgId: string): Promise<boolean> {
    const supabase = this.getClient();
    const { error } = await (supabase.from("recurring_task_rules") as any)
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq("id", id)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
    return true;
  }

  async listDueRecurringRules(nowIso: string): Promise<RecurringTaskRule[]> {
    const admin = this.getClient(true);
    const { data, error } = await (admin.from("recurring_task_rules") as any)
      .select("*")
      .eq("is_active", true)
      .is("deleted_at", null)
      .lte("next_run_at", nowIso)
      .limit(100);
    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      projectId: r.project_id ?? null,
      templateId: r.template_id ?? null,
      title: r.title,
      description: r.description ?? null,
      issueType: r.issue_type,
      priority: r.priority,
      teamId: r.team_id ?? null,
      assigneeIds: r.assignee_ids || [],
      frequency: r.frequency,
      cronExpr: r.cron_expr ?? null,
      nextRunAt: r.next_run_at,
      lastRunAt: r.last_run_at ?? null,
      isActive: Boolean(r.is_active),
    }));
  }

  async markRecurringRuleExecuted(
    ruleId: string,
    orgId: string,
    lastRunAt: string,
    nextRunAt: string
  ): Promise<void> {
    const admin = this.getClient(true);
    await (admin.from("recurring_task_rules") as any)
      .update({ last_run_at: lastRunAt, next_run_at: nextRunAt })
      .eq("id", ruleId)
      .eq("org_id", orgId);
  }

  async getTeamManagerId(teamId: string, orgId: string): Promise<string | null> {
    const supabase = this.getClient();
    const { data } = await (supabase.from("teams") as any)
      .select("manager_id")
      .eq("id", teamId)
      .eq("org_id", orgId)
      .maybeSingle();
    return data?.manager_id ?? null;
  }
}

export const projectRepository = new SupabaseProjectRepository();
