import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import { Organization, OrgSettingsUpdate } from "../entities/Organization";

export interface IOrgRepository {
  getOrgById(orgId: string): Promise<Organization | null>;
  updateOrg(orgId: string, updates: OrgSettingsUpdate): Promise<Organization>;
  listOrganizations(): Promise<{ id: string; name: string }[]>;
}

export class SupabaseOrgRepository implements IOrgRepository {
  private hasSupabase(): boolean {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    return Boolean(url) && !url.includes("your-project-ref");
  }

  async getOrgById(orgId: string): Promise<Organization | null> {
    if (!this.hasSupabase()) {
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "Supabase configuration missing in production. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
        );
      }
      return null;
    }

    const adminClient = createServerDbClient();
    const { data: org, error } = await (
      adminClient.from("organizations") as any
    )
      .select(
        "id, name, timezone, slack_webhook_url, slack_notifications_enabled, logo_url, created_at"
      )
      .eq("id", orgId)
      .single();

    if (!error && org) {
      return {
        id: org.id,
        name: org.name,
        logoUrl: org.logo_url ?? null,
        timezone: org.timezone,
        slackWebhookUrl: org.slack_webhook_url ?? null,
        slackNotificationsEnabled: org.slack_notifications_enabled ?? true,
        createdAt: org.created_at,
      };
    }

    // Fallback to core columns if optional columns (e.g. logo_url / slack_*) are not yet migrated
    const { data: coreOrg, error: coreError } = await (
      adminClient.from("organizations") as any
    )
      .select("id, name, timezone, created_at")
      .eq("id", orgId)
      .single();

    if (coreError || !coreOrg) {
      return null;
    }

    return {
      id: coreOrg.id,
      name: coreOrg.name,
      logoUrl: null,
      timezone: coreOrg.timezone,
      slackWebhookUrl: null,
      slackNotificationsEnabled: true,
      createdAt: coreOrg.created_at,
    };
  }

  async updateOrg(
    orgId: string,
    updates: OrgSettingsUpdate
  ): Promise<Organization> {
    if (!this.hasSupabase()) {
      throw new Error(
        "Cannot update organization: Supabase is not configured."
      );
    }

    const adminClient = createServerDbClient();
    const dbPayload: Record<string, any> = {};
    if (updates.name !== undefined) dbPayload.name = updates.name;
    if (updates.timezone !== undefined) dbPayload.timezone = updates.timezone;
    if (updates.slackWebhookUrl !== undefined)
      dbPayload.slack_webhook_url = updates.slackWebhookUrl;
    if (updates.slackNotificationsEnabled !== undefined) {
      dbPayload.slack_notifications_enabled = updates.slackNotificationsEnabled;
    }

    const { data: updatedOrg, error } = await (
      adminClient.from("organizations") as any
    )
      .update(dbPayload)
      .eq("id", orgId)
      .select(
        "id, name, timezone, slack_webhook_url, slack_notifications_enabled, logo_url, created_at"
      )
      .single();

    if (!error && updatedOrg) {
      return {
        id: updatedOrg.id,
        name: updatedOrg.name,
        logoUrl: updatedOrg.logo_url ?? null,
        timezone: updatedOrg.timezone,
        slackWebhookUrl: updatedOrg.slack_webhook_url ?? null,
        slackNotificationsEnabled: updatedOrg.slack_notifications_enabled ?? true,
        createdAt: updatedOrg.created_at,
      };
    }

    // Fallback to core organization columns if optional columns are not yet migrated
    const corePayload: Record<string, any> = {};
    if (updates.name !== undefined) corePayload.name = updates.name;
    if (updates.timezone !== undefined) corePayload.timezone = updates.timezone;

    const { data: coreUpdated, error: coreError } = await (
      adminClient.from("organizations") as any
    )
      .update(corePayload)
      .eq("id", orgId)
      .select("id, name, timezone, created_at")
      .single();

    if (coreError || !coreUpdated) {
      throw new Error(coreError?.message || error?.message || "Failed to update organization");
    }

    return {
      id: coreUpdated.id,
      name: coreUpdated.name,
      logoUrl: null,
      timezone: coreUpdated.timezone,
      slackWebhookUrl: null,
      slackNotificationsEnabled: true,
      createdAt: coreUpdated.created_at,
    };
  }

  async listOrganizations(): Promise<{ id: string; name: string }[]> {
    if (!this.hasSupabase()) {
      if (process.env.NODE_ENV === "production") {
        throw new Error(
          "Supabase configuration missing in production. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
        );
      }
      return [];
    }

    const adminClient = createServerDbClient();
    const { data: orgs, error } = await (
      adminClient.from("organizations") as any
    ).select("id, name");
    if (error || !orgs) {
      throw new Error(error?.message || "Failed to list organizations");
    }
    return orgs;
  }
}

export const orgRepository = new SupabaseOrgRepository();
