/**
 * Pure Domain Entity: Custom Workflows & Transition Guards
 * ZERO framework, database, or I/O imports.
 */

import { TaskStatus } from "@/domains/tasks/entities/Task";

export type WorkflowCategory = "todo" | "in_progress" | "done";

export interface Workflow {
  id: string;
  orgId: string;
  projectId: string;
  name: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface WorkflowStatus {
  id: string;
  orgId: string;
  workflowId: string;
  slug: string;
  name: string;
  category: WorkflowCategory;
  color: string;
  position: number;
}

export interface WorkflowTransition {
  id: string;
  orgId: string;
  workflowId: string;
  fromStatusId: string;
  toStatusId: string;
  name: string;
  requiredFields: string[];
  allowedRoles: string[];
}

export const DEFAULT_WORKFLOW_STATUSES: Array<{
  slug: string;
  name: string;
  category: WorkflowCategory;
  color: string;
  position: number;
}> = [
  { slug: "pending", name: "To Do", category: "todo", color: "#64748b", position: 0 },
  { slug: "in_progress", name: "In Progress", category: "in_progress", color: "#3b82f6", position: 1 },
  { slug: "in_review", name: "In Review", category: "in_progress", color: "#8b5cf6", position: 2 },
  { slug: "completed", name: "Done", category: "done", color: "#10b981", position: 3 },
];

export function categoryToLegacyTaskStatus(
  category: WorkflowCategory,
  slug?: string
): TaskStatus {
  if (slug === "in_review") return "in_review";
  if (category === "todo") return "pending";
  if (category === "in_progress") return "in_progress";
  return "completed";
}

export function validateWorkflowTransition(params: {
  fromStatusId: string;
  toStatusId: string;
  actorRole: string;
  transitions: WorkflowTransition[];
  taskFields: Record<string, unknown>;
}): { allowed: boolean; reason?: string } {
  if (params.fromStatusId === params.toStatusId) {
    return { allowed: true };
  }

  // If workflow defines explicit transitions, require a matching rule
  if (params.transitions.length > 0) {
    const rule = params.transitions.find(
      (t) =>
        t.fromStatusId === params.fromStatusId &&
        t.toStatusId === params.toStatusId
    );
    if (!rule) {
      return {
        allowed: false,
        reason: "This workflow does not allow transitioning directly between these statuses.",
      };
    }

    if (
      rule.allowedRoles.length > 0 &&
      !rule.allowedRoles.includes(params.actorRole)
    ) {
      return {
        allowed: false,
        reason: `Role '${params.actorRole}' is not permitted to execute transition '${rule.name}'.`,
      };
    }

    for (const reqField of rule.requiredFields) {
      const val = params.taskFields[reqField];
      const isEmpty =
        val === undefined ||
        val === null ||
        (typeof val === "string" && val.trim() === "") ||
        (Array.isArray(val) && val.length === 0);
      if (isEmpty) {
        return {
          allowed: false,
          reason: `Field '${reqField}' is required before moving to this status.`,
        };
      }
    }
  }

  return { allowed: true };
}
