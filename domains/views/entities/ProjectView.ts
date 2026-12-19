/**
 * Pure Domain Entity: Saved Project Views
 * ZERO framework, database, or I/O imports.
 */

export type ProjectViewType = "board" | "list" | "calendar" | "timeline";

export interface ProjectViewConfig {
  groupBy?: "status" | "priority" | "assignee" | "issue_type" | "sprint" | "none";
  sortBy?: "backlog_rank" | "due_date" | "priority" | "created_at" | "story_points";
  sortDir?: "asc" | "desc";
  visibleColumns?: string[];
  filters?: {
    status?: string;
    priority?: string;
    issueType?: string;
    assigneeId?: string;
    sprintId?: string;
    labelId?: string;
    search?: string;
  };
}

export interface ProjectView {
  id: string;
  orgId: string;
  projectId: string;
  userId?: string | null;
  name: string;
  viewType: ProjectViewType;
  isShared: boolean;
  config: ProjectViewConfig;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}
