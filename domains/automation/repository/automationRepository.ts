import {
  createServerDbClient,
} from "@/infrastructure/supabase/supabaseServer";
import {
  AutomationAction,
  AutomationCondition,
  AutomationRule,
  AutomationTriggerType,
} from "../entities/AutomationRule";

export interface IAutomationRepository {
  listRules(orgId: string, projectId?: string | null): Promise<AutomationRule[]>;
  countOrgRules(orgId: string): Promise<number>;
  getRuleById(ruleId: string, orgId: string): Promise<AutomationRule | null>;
  createRule(input: {
    orgId: string;
    projectId?: string | null;
    name: string;
    triggerType: AutomationTriggerType;
    condition: AutomationCondition;
    action: AutomationAction;
    createdBy: string;
  }): Promise<AutomationRule>;
  toggleRule(ruleId: string, orgId: string, isActive: boolean): Promise<AutomationRule>;
  softDeleteRule(ruleId: string, orgId: string): Promise<void>;
  listMatchingActiveRules(
    orgId: string,
    triggerType: AutomationTriggerType,
    projectId?: string | null
  ): Promise<AutomationRule[]>;
  recordRun(input: {
    orgId: string;
    ruleId: string;
    taskId?: string | null;
    status: "success" | "skipped" | "failed";
    errorMessage?: string | null;
  }): Promise<void>;
}

function mapRule(r: any): AutomationRule {
  return {
    id: r.id,
    orgId: r.org_id,
    projectId: r.project_id ?? null,
    name: r.name,
    triggerType: r.trigger_type,
    condition: (r.condition_json || {}) as AutomationCondition,
    action: (r.action_json || { type: "set_priority", value: "high" }) as AutomationAction,
    isActive: Boolean(r.is_active),
    runCount: Number(r.run_count || 0),
    lastRunAt: r.last_run_at ?? null,
    createdBy: r.created_by ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export class SupabaseAutomationRepository implements IAutomationRepository {
  async listRules(orgId: string, projectId?: string | null): Promise<AutomationRule[]> {
    const supabase = createServerDbClient();
    let q = (supabase as any)
      .from("automation_rules")
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (projectId) q = q.eq("project_id", projectId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []).map(mapRule);
  }

  async countOrgRules(orgId: string): Promise<number> {
    const admin = createServerDbClient();
    const { count } = await (admin as any)
      .from("automation_rules")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .is("deleted_at", null);
    return count || 0;
  }

  async getRuleById(ruleId: string, orgId: string): Promise<AutomationRule | null> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("automation_rules")
      .select("*")
      .eq("id", ruleId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? mapRule(data) : null;
  }

  async createRule(input: {
    orgId: string;
    projectId?: string | null;
    name: string;
    triggerType: AutomationTriggerType;
    condition: AutomationCondition;
    action: AutomationAction;
    createdBy: string;
  }): Promise<AutomationRule> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("automation_rules")
      .insert({
        org_id: input.orgId,
        project_id: input.projectId ?? null,
        name: input.name,
        trigger_type: input.triggerType,
        condition_json: input.condition,
        action_json: input.action,
        is_active: true,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create automation rule");
    return mapRule(data);
  }

  async toggleRule(ruleId: string, orgId: string, isActive: boolean): Promise<AutomationRule> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("automation_rules")
      .update({ is_active: isActive, updated_at: new Date().toISOString() })
      .eq("id", ruleId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update automation rule");
    return mapRule(data);
  }

  async softDeleteRule(ruleId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("automation_rules")
      .update({ deleted_at: new Date().toISOString(), is_active: false })
      .eq("id", ruleId)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
  }

  async listMatchingActiveRules(
    orgId: string,
    triggerType: AutomationTriggerType,
    projectId?: string | null
  ): Promise<AutomationRule[]> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("automation_rules")
      .select("*")
      .eq("org_id", orgId)
      .eq("trigger_type", triggerType)
      .eq("is_active", true)
      .is("deleted_at", null);
    return (data || [])
      .map(mapRule)
      .filter((r: AutomationRule) => !r.projectId || r.projectId === projectId);
  }

  async recordRun(input: {
    orgId: string;
    ruleId: string;
    taskId?: string | null;
    status: "success" | "skipped" | "failed";
    errorMessage?: string | null;
  }): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any).from("automation_runs").insert({
      org_id: input.orgId,
      rule_id: input.ruleId,
      task_id: input.taskId ?? null,
      status: input.status,
      error_message: input.errorMessage ?? null,
    });
    if (input.status === "success") {
      const rule = await this.getRuleById(input.ruleId, input.orgId);
      if (rule) {
        await (admin as any)
          .from("automation_rules")
          .update({
            run_count: rule.runCount + 1,
            last_run_at: new Date().toISOString(),
          })
          .eq("id", input.ruleId)
          .eq("org_id", input.orgId);
      }
    }
  }
}

export const automationRepository = new SupabaseAutomationRepository();
