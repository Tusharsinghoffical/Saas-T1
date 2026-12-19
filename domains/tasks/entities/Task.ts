/**
 * Pure Domain Entity: Task & Business Invariants
 * ZERO framework (Next.js), database (Supabase), or I/O imports.
 */

export type TaskStatus = "pending" | "in_progress" | "in_review" | "completed";
export type TaskPriority = "low" | "medium" | "high" | "urgent";
export type IssueType = "epic" | "story" | "task" | "bug" | "subtask";
export type TaskLinkType = "blocks" | "relates_to" | "duplicates";

export interface TaskLink {
  id: string;
  orgId: string;
  sourceTaskId: string;
  targetTaskId: string;
  linkType: TaskLinkType;
  targetTitle?: string;
  targetIssueKey?: string | null;
  targetStatus?: TaskStatus;
  createdAt: string;
}

export interface TaskWorkLog {
  id: string;
  orgId: string;
  taskId: string;
  userId: string;
  userName?: string | null;
  minutesSpent: number;
  note?: string | null;
  loggedAt: string;
  createdAt: string;
}

export interface TaskDependency {
  id: string;
  title: string;
  status: TaskStatus;
}

export interface TaskAssignee {
  id: string;
  fullName: string;
  avatarUrl?: string | null;
}

export interface Task {
  id: string;
  orgId: string;
  teamId?: string | null;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
  assignees?: TaskAssignee[];
  assigneeIds?: string[];
  dependencies?: TaskDependency[];
  dependencyTaskIds?: string[];
  tags?: string[];
  subtasks?: { id: string; title: string; completed: boolean }[];
  deletedAt?: string | null;
  deletedBy?: string | null;
  comments?: any[];
  attachments?: any[];
  attachmentsCount?: number;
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
  startDate?: string | null;
  completedAt?: string | null;
  componentId?: string | null;
  releaseId?: string | null;
  templateId?: string | null;
  labelIds?: string[];
}

export interface TaskReassignment {
  id: string;
  taskId: string;
  orgId: string;
  reassignedBy: string | null;
  reassignedByName?: string | null;
  fromUserId: string | null;
  fromUserName?: string | null;
  toUserId: string | null;
  toUserName?: string | null;
  fromTeamId?: string | null;
  fromTeamName?: string | null;
  toTeamId?: string | null;
  toTeamName?: string | null;
  reason?: string | null;
  createdAt: string;
}

export interface ReassignTaskDTO {
  assigneeId?: string | null;
  teamId?: string | null;
  reason?: string | null;
}

export interface CreateTaskDTO {
  title: string;
  description?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string | null;
  startDate?: string | null;
  teamId?: string | null;
  assigneeIds?: string[];
  dependencyTaskIds?: string[];
  projectId?: string | null;
  sprintId?: string | null;
  parentTaskId?: string | null;
  issueKey?: string | null;
  issueType?: IssueType;
  workflowStatusId?: string | null;
  storyPoints?: number | null;
  originalEstimateMinutes?: number | null;
  remainingEstimateMinutes?: number | null;
  componentId?: string | null;
  releaseId?: string | null;
  templateId?: string | null;
  labelIds?: string[];
}

export interface UpdateTaskDTO {
  title?: string;
  description?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  dueDate?: string | null;
  startDate?: string | null;
  teamId?: string | null;
  assigneeIds?: string[];
  dependencyTaskIds?: string[];
  projectId?: string | null;
  sprintId?: string | null;
  parentTaskId?: string | null;
  issueKey?: string | null;
  issueType?: IssueType;
  workflowStatusId?: string | null;
  storyPoints?: number | null;
  originalEstimateMinutes?: number | null;
  remainingEstimateMinutes?: number | null;
  backlogRank?: number;
  componentId?: string | null;
  releaseId?: string | null;
  labelIds?: string[];
  completedAt?: string | null;
}

export interface TaskFilterDTO {
  status?: TaskStatus;
  priority?: TaskPriority;
  assigneeId?: string;
  teamId?: string;
  projectId?: string;
  sprintId?: string;
  issueType?: IssueType;
  parentTaskId?: string;
  search?: string;
  includeDeleted?: boolean;
  limit: number;
  offset: number;
}

/**
 * Pure Business Rule:
 * Only Admins and Managers are authorized to reassign tasks.
 */
export function canUserReassignTask(role: string): boolean {
  return role === "admin" || role === "manager";
}

/**
 * Pure Business Rule:
 * Only Admins and Managers are authorized to delete tasks.
 */
export function canUserDeleteTask(role: string): boolean {
  return role === "admin" || role === "manager";
}

/**
 * Pure Business Rule:
 * An employee can only update the status of tasks they are assigned to.
 */
export function canEmployeeUpdateTask(
  userId: string,
  assignedUserIds: string[]
): boolean {
  if (!userId || !assignedUserIds || assignedUserIds.length === 0) {
    return false;
  }
  return assignedUserIds.includes(userId);
}

/**
 * Pure Business Rule:
 * A task cannot move to "in_progress" or "completed" if any of its dependency prerequisites are not yet completed.
 */
export function validateDependencyPrerequisites(
  targetStatus: TaskStatus,
  dependencies: { id: string; title: string; status: TaskStatus }[]
): { allowed: boolean; blockingDependencies: { id: string; title: string }[] } {
  if (targetStatus !== "in_progress" && targetStatus !== "completed") {
    return { allowed: true, blockingDependencies: [] };
  }

  const incompletePrereqs = dependencies.filter(
    (dep) => dep.status !== "completed"
  );

  if (incompletePrereqs.length > 0) {
    return {
      allowed: false,
      blockingDependencies: incompletePrereqs.map((d) => ({
        id: d.id,
        title: d.title,
      })),
    };
  }

  return { allowed: true, blockingDependencies: [] };
}

/**
 * Pure Business Rule:
 * Enforces Epic -> Story/Task/Bug -> Subtask hierarchy invariants.
 */
export function validateIssueHierarchy(
  issueType: IssueType,
  parentIssueType?: IssueType | null
): { valid: boolean; reason?: string } {
  if (issueType === "subtask" && !parentIssueType) {
    return {
      valid: false,
      reason: "A Subtask must belong to a parent Story, Task, or Bug.",
    };
  }
  if (issueType === "subtask" && parentIssueType === "subtask") {
    return {
      valid: false,
      reason: "Subtasks cannot be nested under another Subtask.",
    };
  }
  if (issueType === "epic" && parentIssueType) {
    return {
      valid: false,
      reason: "Epics sit at the top of the hierarchy and cannot have a parent task.",
    };
  }
  if (
    parentIssueType &&
    issueType !== "subtask" &&
    parentIssueType !== "epic"
  ) {
    return {
      valid: false,
      reason: "Only Epics can be parents of Stories, Tasks, or Bugs.",
    };
  }
  return { valid: true };
}

/**
 * Pure Graph Cycle Detection (DFS):
 * Verifies adding directed blocking edge (sourceBlocksId -> targetBlockedId)
 * does not introduce a cycle in the blocking graph.
 */
export function validateNoBlockingCycle(
  sourceBlocksId: string,
  targetBlockedId: string,
  existingEdges: Array<{ blockerId: string; blockedId: string }>
): { valid: boolean; cyclePath?: string[] } {
  if (sourceBlocksId === targetBlockedId) {
    return { valid: false, cyclePath: [sourceBlocksId, targetBlockedId] };
  }

  const adj = new Map<string, string[]>();
  for (const edge of existingEdges) {
    const list = adj.get(edge.blockerId) || [];
    list.push(edge.blockedId);
    adj.set(edge.blockerId, list);
  }

  // If targetBlockedId can already reach sourceBlocksId, adding sourceBlocksId -> targetBlockedId creates a cycle!
  const visited = new Set<string>();
  const path: string[] = [];

  function dfs(node: string): boolean {
    if (node === sourceBlocksId) {
      path.push(node);
      return true;
    }
    if (visited.has(node)) return false;
    visited.add(node);
    path.push(node);

    const neighbors = adj.get(node) || [];
    for (const next of neighbors) {
      if (dfs(next)) return true;
    }
    path.pop();
    return false;
  }

  if (dfs(targetBlockedId)) {
    return {
      valid: false,
      cyclePath: [sourceBlocksId, ...path],
    };
  }

  return { valid: true };
}

export function computeParentProgressRollup(
  children: Array<{ status: TaskStatus; storyPoints?: number | null }>
): {
  totalCount: number;
  completedCount: number;
  percentComplete: number;
  totalStoryPoints: number;
  completedStoryPoints: number;
} {
  const totalCount = children.length;
  const completedCount = children.filter((c) => c.status === "completed").length;
  const percentComplete =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  let totalStoryPoints = 0;
  let completedStoryPoints = 0;
  for (const c of children) {
    const pts = typeof c.storyPoints === "number" ? c.storyPoints : 0;
    totalStoryPoints += pts;
    if (c.status === "completed") {
      completedStoryPoints += pts;
    }
  }

  return {
    totalCount,
    completedCount,
    percentComplete,
    totalStoryPoints,
    completedStoryPoints,
  };
}

export function computeTimeRollup(
  ownTask: {
    timeSpentMinutes?: number;
    originalEstimateMinutes?: number | null;
    remainingEstimateMinutes?: number | null;
  },
  children: Array<{
    timeSpentMinutes?: number;
    originalEstimateMinutes?: number | null;
    remainingEstimateMinutes?: number | null;
  }>
): {
  ownSpentMinutes: number;
  childSpentMinutes: number;
  totalSpentMinutes: number;
  totalOriginalEstimateMinutes: number;
  totalRemainingEstimateMinutes: number;
} {
  const ownSpentMinutes = ownTask.timeSpentMinutes || 0;
  const childSpentMinutes = children.reduce(
    (sum, c) => sum + (c.timeSpentMinutes || 0),
    0
  );
  const totalOriginalEstimateMinutes =
    (ownTask.originalEstimateMinutes || 0) +
    children.reduce((sum, c) => sum + (c.originalEstimateMinutes || 0), 0);
  const totalRemainingEstimateMinutes =
    (ownTask.remainingEstimateMinutes || 0) +
    children.reduce((sum, c) => sum + (c.remainingEstimateMinutes || 0), 0);

  return {
    ownSpentMinutes,
    childSpentMinutes,
    totalSpentMinutes: ownSpentMinutes + childSpentMinutes,
    totalOriginalEstimateMinutes,
    totalRemainingEstimateMinutes,
  };
}

