import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { isOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { acquireIdempotencyKey } from "@/infrastructure/redis/redisClient";
import {
  AUTOMATION_LIMITS,
  AutomationAction,
  AutomationCondition,
  AutomationTriggerType,
  evaluateRuleConditions,
} from "../entities/AutomationRule";
import {
  IAutomationRepository,
  automationRepository,
} from "../repository/automationRepository";

export async function listAutomationRulesUseCase(
  context: RequestContext,
  projectId?: string | null,
  repo: IAutomationRepository = automationRepository
) {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can view automation rules.");
  }
  return await repo.listRules(context.orgId, projectId);
}

export async function createAutomationRuleUseCase(
  context: RequestContext,
  input: {
    projectId?: string | null;
    name: string;
    triggerType: AutomationTriggerType;
    condition: AutomationCondition;
    action: AutomationAction;
  },
  repo: IAutomationRepository = automationRepository
) {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can create automation rules.");
  }
  const count = await repo.countOrgRules(context.orgId);
  if (count >= AUTOMATION_LIMITS.MAX_RULES_PER_ORG) {
    throw new ValidationError(
      `Organization automation rule limit reached (${AUTOMATION_LIMITS.MAX_RULES_PER_ORG}).`
    );
  }

  const rule = await repo.createRule({
    orgId: context.orgId,
    projectId: input.projectId ?? null,
    name: input.name.trim(),
    triggerType: input.triggerType,
    condition: input.condition,
    action: input.action,
    createdBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "automation_rule.created",
    entity: "automation_rules",
    entityId: rule.id,
    diff: { name: rule.name, triggerType: rule.triggerType },
  });

  return rule;
}

export async function toggleAutomationRuleUseCase(
  context: RequestContext,
  ruleId: string,
  isActive: boolean,
  repo: IAutomationRepository = automationRepository
) {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can toggle automation rules.");
  }
  const existing = await repo.getRuleById(ruleId, context.orgId);
  if (!existing) throw new NotFoundError("Automation rule not found.");
  if (existing.isActive === isActive) return existing;

  const updated = await repo.toggleRule(ruleId, context.orgId, isActive);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "automation_rule.toggled",
    entity: "automation_rules",
    entityId: ruleId,
    diff: { isActive },
  });
  return updated;
}

export async function deleteAutomationRuleUseCase(
  context: RequestContext,
  ruleId: string,
  repo: IAutomationRepository = automationRepository
): Promise<void> {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can delete automation rules.");
  }
  const existing = await repo.getRuleById(ruleId, context.orgId);
  if (!existing) throw new NotFoundError("Automation rule not found.");
  await repo.softDeleteRule(ruleId, context.orgId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "automation_rule.deleted",
    entity: "automation_rules",
    entityId: ruleId,
    diff: { name: existing.name },
  });
}

export async function executeAutomationTriggerUseCase(
  params: {
    orgId: string;
    triggerType: AutomationTriggerType;
    task: {
      id: string;
      projectId?: string | null;
      status?: string;
      priority?: string;
      issueType?: string;
      title?: string;
    };
    depth?: number;
  },
  repo: IAutomationRepository = automationRepository,
  actionRunner?: (ruleId: string, action: AutomationAction) => Promise<void>
): Promise<{ executed: number; skippedDepth: boolean }> {
  const depth = params.depth ?? 0;
  if (depth >= AUTOMATION_LIMITS.MAX_LOOP_DEPTH) {
    return { executed: 0, skippedDepth: true };
  }

  const enabled = await isOrgFeatureEnabledUseCase(params.orgId, "automation_engine");
  if (!enabled) return { executed: 0, skippedDepth: false };

  const rules = await repo.listMatchingActiveRules(
    params.orgId,
    params.triggerType,
    params.task.projectId
  );

  let executed = 0;
  for (const rule of rules) {
    if (!evaluateRuleConditions(rule.condition, params.task)) {
      continue;
    }
    // 10s per-rule-per-task cooldown prevents infinite trigger loops
    const acquired = await acquireIdempotencyKey(
      `auto-cooldown:${rule.id}:${params.task.id}`,
      10
    );
    if (!acquired) {
      await repo.recordRun({
        orgId: params.orgId,
        ruleId: rule.id,
        taskId: params.task.id,
        status: "skipped",
        errorMessage: "Cooldown guard prevented duplicate execution.",
      });
      continue;
    }

    try {
      if (actionRunner) {
        await actionRunner(rule.id, rule.action);
      }
      await repo.recordRun({
        orgId: params.orgId,
        ruleId: rule.id,
        taskId: params.task.id,
        status: "success",
      });
      executed++;
    } catch (err: any) {
      await repo.recordRun({
        orgId: params.orgId,
        ruleId: rule.id,
        taskId: params.task.id,
        status: "failed",
        errorMessage: err?.message || "Automation action failed.",
      });
    }
  }

  return { executed, skippedDepth: false };
}
