import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { securityRepository } from "../repository/securityRepository";
import {
  createCustomRoleUseCase,
  enrollMfaUseCase,
  exportAuditLogsCsvUseCase,
  revokeSecuritySessionUseCase,
  upsertOrgSecurityPolicyUseCase,
  verifyAndEnableMfaUseCase,
} from "../usecases/securityUsecases";

const PolicySchema = z
  .object({
    requireMfa: z.boolean(),
    sessionTimeoutMinutes: z.number().int().min(15).max(43200),
    ipAllowlistCidrs: z.array(z.string().min(3).max(50)).max(50),
    dataRetentionDays: z.number().int().min(30).max(3650),
    guestMaxExpiryDays: z.number().int().min(1).max(90),
    ssoConfig: z.record(z.unknown()).default({}),
  })
  .strict();

const CustomRoleSchema = z
  .object({
    name: z.string().min(2).max(60),
    baseRole: z.enum(["manager", "employee"]),
    permissions: z.array(z.string().min(3).max(60)).max(25),
  })
  .strict();

const VerifyMfaSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/, "Code must be 6 digits."),
  })
  .strict();

async function enforceSecurityRateLimit(key: string, limit: number) {
  const rl = await checkRateLimit(key, limit, 60);
  if (!rl.success) {
    throw new RateLimitError(`Rate limit exceeded. Retry in ${rl.resetInSeconds}s.`);
  }
}

export const securityController = {
  async getPolicy() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    return securityRepository.getOrgPolicy(context.orgId);
  },

  async updatePolicy(body: unknown) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    await enforceSecurityRateLimit(`security:policy:${context.orgId}`, 20);
    const parsed = PolicySchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid security policy.");
    return upsertOrgSecurityPolicyUseCase(context, parsed.data);
  },

  async listCustomRoles() {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    return securityRepository.listCustomRoles(context.orgId);
  },

  async createCustomRole(body: unknown) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    const parsed = CustomRoleSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid custom role.");
    return createCustomRoleUseCase(context, parsed.data);
  },

  async deleteCustomRole(roleId: string) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    if (!roleId) throw new ValidationError("roleId is required.");
    await securityRepository.softDeleteCustomRole(roleId, context.orgId);
    return { deleted: true };
  },

  async getMfaStatus() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    const row = await securityRepository.getMfaEnrollment(context.userId, context.orgId);
    return {
      enabled: Boolean(row?.enabled),
      verifiedAt: row?.verified_at ?? null,
    };
  },

  async enrollMfa() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    await enforceSecurityRateLimit(`security:mfa:${context.userId}`, 10);
    return enrollMfaUseCase(context);
  },

  async verifyMfa(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    await enforceSecurityRateLimit(`security:mfa_verify:${context.userId}`, 10);
    const parsed = VerifyMfaSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid TOTP code.");
    return verifyAndEnableMfaUseCase(context, parsed.data.code);
  },

  async listSessions() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    return securityRepository.listSessions(
      context.orgId,
      context.role === "admin" ? undefined : context.userId
    );
  },

  async revokeSession(sessionId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    if (!sessionId) throw new ValidationError("sessionId is required.");
    return revokeSecuritySessionUseCase(context, sessionId);
  },

  async queryOrExportAudit(searchParams: URLSearchParams) {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "enterprise_security");
    const action = searchParams.get("action") || undefined;
    const entity = searchParams.get("entity") || undefined;
    const limit = Number(searchParams.get("limit") || "100");
    return exportAuditLogsCsvUseCase(context, { action, entity, limit });
  },
};
