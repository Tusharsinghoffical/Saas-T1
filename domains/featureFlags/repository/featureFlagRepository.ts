import { createClient } from "@/infrastructure/supabase/supabaseServer";
import {
  FeatureFlagKey,
  OrgFeatureFlag,
  isValidFeatureFlagKey,
} from "../entities/FeatureFlag";
import { ValidationError } from "@/shared/errors/domainErrors";

export interface IFeatureFlagRepository {
  listFlags(orgId: string): Promise<OrgFeatureFlag[]>;
  getFlag(
    orgId: string,
    flagKey: FeatureFlagKey
  ): Promise<OrgFeatureFlag | null>;
  upsertFlag(
    orgId: string,
    flagKey: FeatureFlagKey,
    enabled: boolean,
    updatedBy: string
  ): Promise<OrgFeatureFlag>;
}

function mapRow(row: any): OrgFeatureFlag {
  return {
    id: row.id,
    orgId: row.org_id,
    flagKey: row.flag_key as FeatureFlagKey,
    enabled: Boolean(row.enabled),
    updatedBy: row.updated_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SupabaseFeatureFlagRepository implements IFeatureFlagRepository {
  private hasSupabase(): boolean {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    return Boolean(url) && !url.includes("your-project-ref");
  }

  async listFlags(orgId: string): Promise<OrgFeatureFlag[]> {
    if (!this.hasSupabase()) {
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "Supabase configuration missing in production. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
        );
      }
      return [];
    }

    const client = createClient();
    const { data, error } = await (client.from("org_feature_flags") as any)
      .select("id, org_id, flag_key, enabled, updated_by, created_at, updated_at")
      .eq("org_id", orgId)
      .order("flag_key", { ascending: true });

    if (error) {
      throw new Error(`Failed to load feature flags: ${error.message}`);
    }

    return (data || [])
      .filter((r: any) => isValidFeatureFlagKey(r.flag_key))
      .map(mapRow);
  }

  async getFlag(
    orgId: string,
    flagKey: FeatureFlagKey
  ): Promise<OrgFeatureFlag | null> {
    if (!this.hasSupabase()) {
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "Supabase configuration missing in production. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
        );
      }
      return null;
    }

    const client = createClient();
    const { data, error } = await (client.from("org_feature_flags") as any)
      .select("id, org_id, flag_key, enabled, updated_by, created_at, updated_at")
      .eq("org_id", orgId)
      .eq("flag_key", flagKey)
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to fetch feature flag: ${error.message}`);
    }

    return data ? mapRow(data) : null;
  }

  async upsertFlag(
    orgId: string,
    flagKey: FeatureFlagKey,
    enabled: boolean,
    updatedBy: string
  ): Promise<OrgFeatureFlag> {
    if (!this.hasSupabase()) {
      throw new ValidationError(
        "Cannot persist feature flag: Supabase is not configured."
      );
    }

    const client = createClient();
    const nowIso = new Date().toISOString();
    const { data, error } = await (client.from("org_feature_flags") as any)
      .upsert(
        {
          org_id: orgId,
          flag_key: flagKey,
          enabled,
          updated_by: updatedBy,
          updated_at: nowIso,
        },
        { onConflict: "org_id,flag_key" }
      )
      .select("id, org_id, flag_key, enabled, updated_by, created_at, updated_at")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Failed to update feature flag.");
    }

    return mapRow(data);
  }
}

export const featureFlagRepository = new SupabaseFeatureFlagRepository();
