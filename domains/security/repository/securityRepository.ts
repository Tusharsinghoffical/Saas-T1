import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import { CustomRoleRecord, GranularPermission, OrgSecurityPolicyRecord } from "../entities/SecurityPolicy";

export interface ISecurityRepository {
  getOrgPolicy(orgId: string): Promise<OrgSecurityPolicyRecord>;
  upsertOrgPolicy(input: {
    orgId: string;
    requireMfa: boolean;
    sessionTimeoutMinutes: number;
    ipAllowlistCidrs: string[];
    dataRetentionDays: number;
    guestMaxExpiryDays: number;
    ssoConfig: Record<string, unknown>;
  }): Promise<OrgSecurityPolicyRecord>;

  listCustomRoles(orgId: string): Promise<CustomRoleRecord[]>;
  createCustomRole(input: {
    orgId: string;
    name: string;
    baseRole: "manager" | "employee";
    permissions: GranularPermission[];
    createdBy: string;
  }): Promise<CustomRoleRecord>;
  softDeleteCustomRole(roleId: string, orgId: string): Promise<void>;

  getMfaEnrollment(userId: string, orgId: string): Promise<any | null>;
  upsertMfaEnrollment(input: {
    userId: string;
    orgId: string;
    totpSecretEncrypted: string;
    recoveryCodeHashes: string[];
    enabled: boolean;
    verifiedAt?: string | null;
  }): Promise<void>;

  listSessions(orgId: string, userId?: string): Promise<any[]>;
  revokeSession(sessionId: string, orgId: string): Promise<void>;
  queryAuditLogs(orgId: string, filters: { action?: string; entity?: string; limit?: number }): Promise<any[]>;
}

export class SupabaseSecurityRepository implements ISecurityRepository {
  async getOrgPolicy(orgId: string): Promise<OrgSecurityPolicyRecord> {
    const admin = createServerDbClient();
    const { data } = await (admin.from("org_security_policies") as any)
      .select("*")
      .eq("org_id", orgId)
      .maybeSingle();

    if (!data) {
      return {
        orgId,
        requireMfa: false,
        sessionTimeoutMinutes: 480,
        ipAllowlistCidrs: [],
        dataRetentionDays: 365,
        guestMaxExpiryDays: 30,
        ssoConfig: {},
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      orgId: data.org_id,
      requireMfa: Boolean(data.require_mfa),
      sessionTimeoutMinutes: data.session_timeout_minutes,
      ipAllowlistCidrs: data.ip_allowlist_cidrs ?? [],
      dataRetentionDays: data.data_retention_days,
      guestMaxExpiryDays: data.guest_max_expiry_days,
      ssoConfig: data.sso_config ?? {},
      updatedAt: data.updated_at,
    };
  }

  async upsertOrgPolicy(input: {
    orgId: string;
    requireMfa: boolean;
    sessionTimeoutMinutes: number;
    ipAllowlistCidrs: string[];
    dataRetentionDays: number;
    guestMaxExpiryDays: number;
    ssoConfig: Record<string, unknown>;
  }): Promise<OrgSecurityPolicyRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("org_security_policies") as any)
      .upsert(
        {
          org_id: input.orgId,
          require_mfa: input.requireMfa,
          session_timeout_minutes: input.sessionTimeoutMinutes,
          ip_allowlist_cidrs: input.ipAllowlistCidrs,
          data_retention_days: input.dataRetentionDays,
          guest_max_expiry_days: input.guestMaxExpiryDays,
          sso_config: input.ssoConfig,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "org_id" }
      )
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to save org security policy: ${error?.message}`);
    return {
      orgId: data.org_id,
      requireMfa: Boolean(data.require_mfa),
      sessionTimeoutMinutes: data.session_timeout_minutes,
      ipAllowlistCidrs: data.ip_allowlist_cidrs ?? [],
      dataRetentionDays: data.data_retention_days,
      guestMaxExpiryDays: data.guest_max_expiry_days,
      ssoConfig: data.sso_config ?? {},
      updatedAt: data.updated_at,
    };
  }

  async listCustomRoles(orgId: string): Promise<CustomRoleRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("custom_roles") as any)
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (error) throw new Error(`Failed to list custom roles: ${error.message}`);
    return (data ?? []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      name: r.name,
      baseRole: r.base_role,
      permissions: r.permissions ?? [],
      createdAt: r.created_at,
    }));
  }

  async createCustomRole(input: {
    orgId: string;
    name: string;
    baseRole: "manager" | "employee";
    permissions: GranularPermission[];
    createdBy: string;
  }): Promise<CustomRoleRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("custom_roles") as any)
      .insert({
        org_id: input.orgId,
        name: input.name,
        base_role: input.baseRole,
        permissions: input.permissions,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to create custom role: ${error?.message}`);
    return {
      id: data.id,
      orgId: data.org_id,
      name: data.name,
      baseRole: data.base_role,
      permissions: data.permissions ?? [],
      createdAt: data.created_at,
    };
  }

  async softDeleteCustomRole(roleId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin.from("custom_roles") as any)
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", roleId)
      .eq("org_id", orgId);
  }

  async getMfaEnrollment(userId: string, orgId: string): Promise<any | null> {
    const admin = createServerDbClient();
    const { data } = await (admin.from("user_mfa_enrollments") as any)
      .select("*")
      .eq("user_id", userId)
      .eq("org_id", orgId)
      .maybeSingle();
    return data ?? null;
  }

  async upsertMfaEnrollment(input: {
    userId: string;
    orgId: string;
    totpSecretEncrypted: string;
    recoveryCodeHashes: string[];
    enabled: boolean;
    verifiedAt?: string | null;
  }): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin.from("user_mfa_enrollments") as any).upsert(
      {
        user_id: input.userId,
        org_id: input.orgId,
        totp_secret_encrypted: input.totpSecretEncrypted,
        recovery_code_hashes: input.recoveryCodeHashes,
        enabled: input.enabled,
        verified_at: input.verifiedAt ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
    if (error) throw new Error(`Failed to update MFA enrollment: ${error.message}`);
  }

  async listSessions(orgId: string, userId?: string): Promise<any[]> {
    const admin = createServerDbClient();
    let q = (admin.from("user_security_sessions") as any)
      .select("*")
      .eq("org_id", orgId)
      .is("revoked_at", null)
      .order("last_seen_at", { ascending: false })
      .limit(100);
    if (userId) q = q.eq("user_id", userId);
    const { data, error } = await q;
    if (error) throw new Error(`Failed to list sessions: ${error.message}`);
    return data ?? [];
  }

  async revokeSession(sessionId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin.from("user_security_sessions") as any)
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", sessionId)
      .eq("org_id", orgId);
  }

  async queryAuditLogs(
    orgId: string,
    filters: { action?: string; entity?: string; limit?: number }
  ): Promise<any[]> {
    const admin = createServerDbClient();
    let q = (admin.from("activity_logs") as any)
      .select("id, actor_id, action, entity, entity_id, diff, created_at")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(Math.min(500, filters.limit ?? 100));
    if (filters.action) q = q.eq("action", filters.action);
    if (filters.entity) q = q.eq("entity", filters.entity);
    const { data, error } = await q;
    if (error) throw new Error(`Failed to query audit logs: ${error.message}`);
    return data ?? [];
  }
}

export const securityRepository = new SupabaseSecurityRepository();
