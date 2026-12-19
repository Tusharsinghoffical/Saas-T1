export type UserRole = "admin" | "manager" | "employee" | "guest";

export type IssueType = "epic" | "story" | "task" | "bug" | "subtask";
export type TaskStatus = "pending" | "in_progress" | "in_review" | "completed";
export type TaskPriority = "low" | "medium" | "high" | "urgent";

export interface ProjectItem {
  id: string;
  orgId: string;
  key: string;
  name: string;
  description?: string | null;
  teamId?: string | null;
  leadUserId?: string | null;
  defaultWorkflowId?: string | null;
  taskSeq: number;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTask {
  id: string;
  orgId: string;
  teamId?: string | null;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string | null;
  startDate?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  projectId?: string | null;
  sprintId?: string | null;
  parentTaskId?: string | null;
  issueKey?: string | null;
  issueType?: IssueType;
  workflowStatusId?: string | null;
  storyPoints?: number | null;
  originalEstimateMinutes?: number | null;
  remainingEstimateMinutes?: number | null;
  timeSpentMinutes?: number;
  backlogRank?: number;
  componentId?: string | null;
  releaseId?: string | null;
  labelIds?: string[];
  assignees?: Array<{ id: string; fullName: string; avatarUrl?: string | null }>;
  assigneeIds?: string[];
  dependencyTaskIds?: string[];
}

export interface SprintItem {
  id: string;
  projectId: string;
  name: string;
  goal?: string | null;
  state: "planned" | "active" | "completed";
  capacityPoints?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  completedAt?: string | null;
}

export interface WorkflowStatusItem {
  id: string;
  workflowId: string;
  slug: string;
  name: string;
  category: "todo" | "in_progress" | "done";
  color: string;
  position: number;
}

export interface WorkflowTransitionItem {
  id: string;
  workflowId: string;
  fromStatusId: string;
  toStatusId: string;
  name: string;
  requiredFields: string[];
  allowedRoles: string[];
}

export interface CustomFieldDef {
  id: string;
  fieldKey: string;
  name: string;
  fieldType:
    | "text"
    | "long_text"
    | "number"
    | "currency"
    | "date"
    | "dropdown"
    | "multi_select"
    | "checkbox"
    | "user"
    | "url"
    | "formula";
  options?: string[];
  formulaExpr?: string | null;
  isRequired: boolean;
}

export interface ProjectSavedView {
  id: string;
  name: string;
  viewType: "board" | "list" | "calendar" | "timeline";
  isShared: boolean;
  config: {
    groupBy?: "status" | "priority" | "assignee" | "issue_type" | "sprint" | "none";
    sortBy?: "backlog_rank" | "due_date" | "priority" | "created_at" | "story_points";
    sortDir?: "asc" | "desc";
    filters?: {
      status?: string;
      priority?: string;
      issueType?: string;
      sprintId?: string;
      search?: string;
    };
  };
}

export interface ProjectDetailBundle {
  project: ProjectItem;
  members: Array<{ id: string; userId: string; projectRole: string }>;
  workflows: Array<{ id: string; name: string; isDefault: boolean }>;
  statuses: WorkflowStatusItem[];
  transitions: WorkflowTransitionItem[];
  customFields: CustomFieldDef[];
  labels: Array<{ id: string; name: string; color: string }>;
  components: Array<{ id: string; name: string; description?: string | null }>;
  releases: Array<{ id: string; name: string; status: string; releaseDate?: string | null }>;
  templates: Array<{
    id: string;
    name: string;
    issueType: IssueType;
    titleTemplate: string;
    descriptionTemplate?: string | null;
    priority: TaskPriority;
    storyPoints?: number | null;
  }>;
  recurringRules: Array<{
    id: string;
    title: string;
    frequency: string;
    cronExpr?: string | null;
    nextRunAt: string;
    isActive: boolean;
  }>;
}
