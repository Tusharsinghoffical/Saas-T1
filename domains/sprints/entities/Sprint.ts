/**
 * Pure Domain Entity: Sprint & Backlog Ordering Invariants
 * ZERO framework, database, or I/O imports.
 */

export type SprintState = "planned" | "active" | "completed";

export interface Sprint {
  id: string;
  orgId: string;
  projectId: string;
  name: string;
  goal?: string | null;
  state: SprintState;
  capacityPoints?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  completedAt?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export function validateSprintTransition(
  currentState: SprintState,
  targetState: SprintState
): { allowed: boolean; reason?: string } {
  if (currentState === targetState) {
    return { allowed: true };
  }
  if (currentState === "planned" && targetState === "active") {
    return { allowed: true };
  }
  if (currentState === "active" && targetState === "completed") {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: `Invalid sprint state transition from '${currentState}' to '${targetState}'.`,
  };
}

export function computeSprintCarryOver(
  sprintTasks: Array<{ id: string; status: string; storyPoints?: number | null }>
): {
  completedIds: string[];
  unfinishedIds: string[];
  completedPoints: number;
  unfinishedPoints: number;
} {
  const completedIds: string[] = [];
  const unfinishedIds: string[] = [];
  let completedPoints = 0;
  let unfinishedPoints = 0;

  for (const t of sprintTasks) {
    const pts = typeof t.storyPoints === "number" ? t.storyPoints : 0;
    if (t.status === "completed") {
      completedIds.push(t.id);
      completedPoints += pts;
    } else {
      unfinishedIds.push(t.id);
      unfinishedPoints += pts;
    }
  }

  return { completedIds, unfinishedIds, completedPoints, unfinishedPoints };
}

/**
 * Computes a stable fractional backlog rank between two neighbor tasks.
 */
export function computeBacklogRankBetween(
  prevRank?: number | null,
  nextRank?: number | null
): number {
  if (prevRank === null || prevRank === undefined) {
    if (nextRank === null || nextRank === undefined) return 1000;
    return nextRank - 100;
  }
  if (nextRank === null || nextRank === undefined) {
    return prevRank + 100;
  }
  return (prevRank + nextRank) / 2;
}
