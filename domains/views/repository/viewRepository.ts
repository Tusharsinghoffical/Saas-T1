import {
  createServerDbClient,
  createClient,
} from "@/infrastructure/supabase/supabaseServer";
import {
  ProjectView,
  ProjectViewConfig,
  ProjectViewType,
} from "../entities/ProjectView";

export interface IViewRepository {
  listProjectViews(
    projectId: string,
    orgId: string,
    userId: string
  ): Promise<ProjectView[]>;
  getViewById(viewId: string, orgId: string): Promise<ProjectView | null>;
  saveProjectView(input: {
    id?: string;
    orgId: string;
    projectId: string;
    userId: string | null;
    name: string;
    viewType: ProjectViewType;
    isShared: boolean;
    config: ProjectViewConfig;
  }): Promise<ProjectView>;
  softDeleteView(viewId: string, orgId: string): Promise<void>;
}

function mapView(row: any): ProjectView {
  return {
    id: row.id,
    orgId: row.org_id,
    projectId: row.project_id,
    userId: row.user_id ?? null,
    name: row.name,
    viewType: row.view_type,
    isShared: Boolean(row.is_shared),
    config: (row.config || {}) as ProjectViewConfig,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? null,
  };
}

export class SupabaseViewRepository implements IViewRepository {
  async listProjectViews(
    projectId: string,
    orgId: string,
    userId: string
  ): Promise<ProjectView[]> {
    const supabase = createClient();
    const { data, error } = await (supabase as any)
      .from("project_views")
      .select("*")
      .eq("org_id", orgId)
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .or(`is_shared.eq.true,user_id.eq.${userId}`)
      .order("created_at", { ascending: true });

    if (error) throw new Error(error.message);
    return (data || []).map(mapView);
  }

  async getViewById(viewId: string, orgId: string): Promise<ProjectView | null> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("project_views")
      .select("*")
      .eq("id", viewId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !data) return null;
    return mapView(data);
  }

  async saveProjectView(input: {
    id?: string;
    orgId: string;
    projectId: string;
    userId: string | null;
    name: string;
    viewType: ProjectViewType;
    isShared: boolean;
    config: ProjectViewConfig;
  }): Promise<ProjectView> {
    const admin = createServerDbClient();
    if (input.id) {
      const { data, error } = await (admin as any)
        .from("project_views")
        .update({
          name: input.name,
          view_type: input.viewType,
          is_shared: input.isShared,
          config: input.config,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.id)
        .eq("org_id", input.orgId)
        .eq("project_id", input.projectId)
        .select()
        .single();
      if (error || !data) throw new Error(error?.message || "Failed to update view");
      return mapView(data);
    }

    const { data, error } = await (admin as any)
      .from("project_views")
      .insert({
        org_id: input.orgId,
        project_id: input.projectId,
        user_id: input.userId,
        name: input.name,
        view_type: input.viewType,
        is_shared: input.isShared,
        config: input.config,
      })
      .select()
      .single();

    if (error || !data) throw new Error(error?.message || "Failed to create view");
    return mapView(data);
  }

  async softDeleteView(viewId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("project_views")
      .update({
        deleted_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", viewId)
      .eq("org_id", orgId);

    if (error) throw new Error(error.message);
  }
}

export const viewRepository = new SupabaseViewRepository();
