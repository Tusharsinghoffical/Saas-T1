import {
  createServerDbClient,
  createClient,
} from "@/infrastructure/supabase/supabaseServer";
import { Sprint, SprintState } from "../entities/Sprint";

export interface ISprintRepository {
  listSprints(projectId: string, orgId: string): Promise<Sprint[]>;
  getSprintById(sprintId: string, orgId: string): Promise<Sprint | null>;
  getActiveSprintForProject(projectId: string, orgId: string): Promise<Sprint | null>;
  createSprint(input: {
    orgId: string;
    projectId: string;
    name: string;
    goal?: string | null;
    capacityPoints?: number | null;
    startDate?: string | null;
    endDate?: string | null;
    createdBy: string;
  }): Promise<Sprint>;
  updateSprint(
    sprintId: string,
    orgId: string,
    updates: Partial<{
      name: string;
      goal: string | null;
      state: SprintState;
      capacityPoints: number | null;
      startDate: string | null;
      endDate: string | null;
      completedAt: string | null;
    }>
  ): Promise<Sprint>;
  softDeleteSprint(sprintId: string, orgId: string): Promise<void>;
  listSprintTasks(
    sprintId: string,
    orgId: string
  ): Promise<Array<{ id: string; status: string; storyPoints: number | null }>>;
  moveTasksToSprint(
    taskIds: string[],
    orgId: string,
    targetSprintId: string | null
  ): Promise<void>;
  getTaskForReorder(
    taskId: string,
    orgId: string
  ): Promise<{ id: string; projectId: string | null; backlogRank: number; sprintId: string | null } | null>;
  getTaskRank(taskId: string, orgId: string): Promise<number | null>;
  updateTaskBacklogRank(
    taskId: string,
    orgId: string,
    backlogRank: number,
    sprintId?: string | null
  ): Promise<void>;
}

function mapSprint(row: any): Sprint {
  return {
    id: row.id,
    orgId: row.org_id,
    projectId: row.project_id,
    name: row.name,
    goal: row.goal ?? null,
    state: row.state,
    capacityPoints: row.capacity_points ?? null,
    startDate: row.start_date ?? null,
    endDate: row.end_date ?? null,
    completedAt: row.completed_at ?? null,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

export class SupabaseSprintRepository implements ISprintRepository {
  async listSprints(projectId: string, orgId: string): Promise<Sprint[]> {
    const supabase = createClient();
    const { data, error } = await (supabase as any)
      .from("sprints")
      .select("*")
      .eq("org_id", orgId)
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });

    if (error) throw new Error(error.message);
    return (data || []).map(mapSprint);
  }

  async getSprintById(sprintId: string, orgId: string): Promise<Sprint | null> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("sprints")
      .select("*")
      .eq("id", sprintId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !data) return null;
    return mapSprint(data);
  }

  async getActiveSprintForProject(projectId: string, orgId: string): Promise<Sprint | null> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("sprints")
      .select("*")
      .eq("org_id", orgId)
      .eq("project_id", projectId)
      .eq("state", "active")
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !data) return null;
    return mapSprint(data);
  }

  async createSprint(input: {
    orgId: string;
    projectId: string;
    name: string;
    goal?: string | null;
    capacityPoints?: number | null;
    startDate?: string | null;
    endDate?: string | null;
    createdBy: string;
  }): Promise<Sprint> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("sprints")
      .insert({
        org_id: input.orgId,
        project_id: input.projectId,
        name: input.name,
        goal: input.goal ?? null,
        state: "planned",
        capacity_points: input.capacityPoints ?? null,
        start_date: input.startDate ?? null,
        end_date: input.endDate ?? null,
        created_by: input.createdBy,
      })
      .select()
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Failed to create sprint");
    }
    return mapSprint(data);
  }

  async updateSprint(
    sprintId: string,
    orgId: string,
    updates: Partial<{
      name: string;
      goal: string | null;
      state: SprintState;
      capacityPoints: number | null;
      startDate: string | null;
      endDate: string | null;
      completedAt: string | null;
    }>
  ): Promise<Sprint> {
    const admin = createServerDbClient();
    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.goal !== undefined) payload.goal = updates.goal;
    if (updates.state !== undefined) payload.state = updates.state;
    if (updates.capacityPoints !== undefined) payload.capacity_points = updates.capacityPoints;
    if (updates.startDate !== undefined) payload.start_date = updates.startDate;
    if (updates.endDate !== undefined) payload.end_date = updates.endDate;
    if (updates.completedAt !== undefined) payload.completed_at = updates.completedAt;

    const { data, error } = await (admin as any)
      .from("sprints")
      .update(payload)
      .eq("id", sprintId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .select()
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Failed to update sprint");
    }
    return mapSprint(data);
  }

  async softDeleteSprint(sprintId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin as any)
      .from("tasks")
      .update({ sprint_id: null, updated_at: new Date().toISOString() })
      .eq("org_id", orgId)
      .eq("sprint_id", sprintId);

    const { error } = await (admin as any)
      .from("sprints")
      .update({
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", sprintId)
      .eq("org_id", orgId);

    if (error) throw new Error(error.message);
  }

  async listSprintTasks(
    sprintId: string,
    orgId: string
  ): Promise<Array<{ id: string; status: string; storyPoints: number | null }>> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("tasks")
      .select("id, status, story_points")
      .eq("org_id", orgId)
      .eq("sprint_id", sprintId)
      .is("deleted_at", null);

    if (error) throw new Error(error.message);
    return (data || []).map((r: any) => ({
      id: r.id,
      status: r.status,
      storyPoints: r.story_points ?? null,
    }));
  }

  async moveTasksToSprint(
    taskIds: string[],
    orgId: string,
    targetSprintId: string | null
  ): Promise<void> {
    if (taskIds.length === 0) return;
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("tasks")
      .update({
        sprint_id: targetSprintId,
        updated_at: new Date().toISOString(),
      })
      .in("id", taskIds)
      .eq("org_id", orgId);

    if (error) throw new Error(error.message);
  }

  async getTaskForReorder(
    taskId: string,
    orgId: string
  ): Promise<{ id: string; projectId: string | null; backlogRank: number; sprintId: string | null } | null> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("tasks")
      .select("id, project_id, backlog_rank, sprint_id")
      .eq("id", taskId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: data.id,
      projectId: data.project_id ?? null,
      backlogRank: Number(data.backlog_rank ?? 0),
      sprintId: data.sprint_id ?? null,
    };
  }

  async getTaskRank(taskId: string, orgId: string): Promise<number | null> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("tasks")
      .select("backlog_rank")
      .eq("id", taskId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !data) return null;
    return Number(data.backlog_rank ?? 0);
  }

  async updateTaskBacklogRank(
    taskId: string,
    orgId: string,
    backlogRank: number,
    sprintId?: string | null
  ): Promise<void> {
    const admin = createServerDbClient();
    const payload: Record<string, unknown> = {
      backlog_rank: backlogRank,
      updated_at: new Date().toISOString(),
    };
    if (sprintId !== undefined) {
      payload.sprint_id = sprintId;
    }

    const { error } = await (admin as any)
      .from("tasks")
      .update(payload)
      .eq("id", taskId)
      .eq("org_id", orgId);

    if (error) throw new Error(error.message);
  }
}

export const sprintRepository = new SupabaseSprintRepository();
