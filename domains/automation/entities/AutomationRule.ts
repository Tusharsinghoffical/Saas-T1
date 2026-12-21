/**
 * Pure Domain Entity: Automation Rules & Loop Guards
 * ZERO framework, database, or I/O imports.
 */

export type AutomationTriggerType =
  | "task.created"
  | "task.updated"
  | "task.status_changed"
  | "task.comment_added";

export interface AutomationCondition {
  status?: string;
  priority?: string;
  issueType?: string;
  titleContains?: string;
}

export type AutomationActionType =
  | "set_status"
  | "set_priority"
  | "assign_user"
  | "add_comment"
  | "send_webhook";

export interface AutomationAction {
  type: AutomationActionType;
  value: string;
}

export interface AutomationRule {
  id: string;
  orgId: string;
  projectId: string | null;
  name: string;
  triggerType: AutomationTriggerType;
  condition: AutomationCondition;
  action: AutomationAction;
  isActive: boolean;
  runCount: number;
  lastRunAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export const AUTOMATION_LIMITS = {
  MAX_RULES_PER_ORG: 50,
  MAX_LOOP_DEPTH: 3,
} as const;

export function evaluateRuleConditions(
  condition: AutomationCondition,
  task: {
    status?: string;
    priority?: string;
    issueType?: string;
    title?: string;
  }
): boolean {
  if (condition.status && task.status !== condition.status) return false;
  if (condition.priority && task.priority !== condition.priority) return false;
  if (condition.issueType && task.issueType !== condition.issueType) return false;
  if (
    condition.titleContains &&
    !(task.title || "")
      .toLowerCase()
      .includes(condition.titleContains.toLowerCase())
  ) {
    return false;
  }
  return true;
}
