/**
 * Pure Domain Entity: Project & Per-Org Work Management Limits
 * ZERO framework, database, or I/O imports.
 */

export type ProjectRole = "lead" | "member" | "viewer";

export const WORK_MANAGEMENT_LIMITS = {
  MAX_PROJECTS_PER_ORG: 50,
  MAX_CUSTOM_FIELDS_PER_PROJECT: 50,
  MAX_IMPORT_ROWS_PER_BATCH: 500,
  MAX_BULK_EDIT_TASKS: 100,
  MAX_RECURRING_RULES_PER_ORG: 25,
} as const;

export interface Project {
  id: string;
  orgId: string;
  key: string;
  name: string;
  description?: string | null;
  teamId?: string | null;
  leadUserId?: string | null;
  defaultWorkflowId?: string | null;
  nextIssueNumber: number;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface ProjectMember {
  projectId: string;
  userId: string;
  orgId: string;
  projectRole: ProjectRole;
  fullName?: string | null;
  avatarUrl?: string | null;
  role?: string | null;
  createdAt?: string;
}

const PROJECT_KEY_REGEX = /^[A-Z][A-Z0-9]{1,9}$/;

export function normalizeProjectKey(rawKey: string): string {
  return (rawKey || "").trim().toUpperCase();
}

export function isValidProjectKey(key: string): boolean {
  return PROJECT_KEY_REGEX.test(key);
}
