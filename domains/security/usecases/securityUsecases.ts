import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { decryptSecret, encryptSecret } from "@/domains/integrations/entities/CryptoVault";
import {
  formatAuditLogsCsv,
  generateRecoveryCodes,
  generateTotpSecretBase32,
  hashRecoveryCode,
  isValidIpv4Cidr,
  validateCustomPermissions,
  verifyTotpCode,
} from "../entities/SecurityPolicy";
import { ISecurityRepository, securityRepository } from "../repository/securityRepository";

export async function upsertOrgSecurityPolicyUseCase(
  context: RequestContext,
  input: {
    requireMfa: boolean;
    sessionTimeoutMinutes: number;
    ipAllowlistCidrs: string[];
    dataRetentionDays: number;
    guestMaxExpiryDays: number;
    ssoConfig: Record<string, unknown>;
  },
  repo: ISecurityRepository = securityRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Organization Admins can update security policies.");
  }
  for (const cidr of input.ipAllowlistCidrs) {
    if (!isValidIpv4Cidr(cidr)) {
      throw new ValidationError(`Invalid IPv4/CIDR entry: ${cidr}`);
    }
  }
  const updated = await repo.upsertOrgPolicy({
    orgId: context.orgId,
    requireMfa: input.requireMfa,
    sessionTimeoutMinutes: input.sessionTimeoutMinutes,
    ipAllowlistCidrs: input.ipAllowlistCidrs,
    dataRetentionDays: input.dataRetentionDays,
    guestMaxExpiryDays: input.guestMaxExpiryDays,
    ssoConfig: input.ssoConfig,
  });
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "security_policy.updated",
    entity: "org_security_policies",
    entityId: context.orgId,
    diff: {
      requireMfa: updated.requireMfa,
      sessionTimeoutMinutes: updated.sessionTimeoutMinutes,
      cidrCount: updated.ipAllowlistCidrs.length,
    },
  });
  return updated;
}

export async function createCustomRoleUseCase(
  context: RequestContext,
  input: { name: string; baseRole: "manager" | "employee"; permissions: string[] },
  repo: ISecurityRepository = securityRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Organization Admins can create custom roles.");
  }
  let validPermissions;
  try {
    validPermissions = validateCustomPermissions(input.permissions);
  } catch (err: any) {
    throw new ValidationError(err?.message || "Invalid custom role permissions.");
  }
  const role = await repo.createCustomRole({
    orgId: context.orgId,
    name: input.name.trim(),
    baseRole: input.baseRole,
    permissions: validPermissions,
    createdBy: context.userId,
  });
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "custom_role.created",
    entity: "custom_roles",
    entityId: role.id,
    diff: { name: role.name, baseRole: role.baseRole, permissions: role.permissions },
  });
  return role;
}

export async function enrollMfaUseCase(
  context: RequestContext,
  repo: ISecurityRepository = securityRepository
) {
  const secret = generateTotpSecretBase32();
  const recoveryCodes = generateRecoveryCodes(8);
  const recoveryCodeHashes = recoveryCodes.map(hashRecoveryCode);

  await repo.upsertMfaEnrollment({
    userId: context.userId,
    orgId: context.orgId,
    totpSecretEncrypted: encryptSecret(secret),
    recoveryCodeHashes,
    enabled: false,
    verifiedAt: null,
  });

  const otpauthUri = `otpauth://totp/TASQ-ONE:${encodeURIComponent(context.email)}?secret=${secret}&issuer=TASQ-ONE`;
  return { secret, otpauthUri, recoveryCodes };
}

export async function verifyAndEnableMfaUseCase(
  context: RequestContext,
  code: string,
  repo: ISecurityRepository = securityRepository
) {
  const enrollment = await repo.getMfaEnrollment(context.userId, context.orgId);
  if (!enrollment) {
    throw new NotFoundError("MFA enrollment not started.");
  }
  const secret = decryptSecret(enrollment.totp_secret_encrypted);
  if (!verifyTotpCode(secret, code)) {
    throw new ValidationError("Invalid 6-digit TOTP code.");
  }
  await repo.upsertMfaEnrollment({
    userId: context.userId,
    orgId: context.orgId,
    totpSecretEncrypted: enrollment.totp_secret_encrypted,
    recoveryCodeHashes: enrollment.recovery_code_hashes ?? [],
    enabled: true,
    verifiedAt: new Date().toISOString(),
  });
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "mfa.enabled",
    entity: "user_mfa_enrollments",
    entityId: context.userId,
  });
  return { enabled: true };
}

export async function revokeSecuritySessionUseCase(
  context: RequestContext,
  sessionId: string,
  repo: ISecurityRepository = securityRepository
) {
  const sessions = await repo.listSessions(
    context.orgId,
    context.role === "admin" ? undefined : context.userId
  );
  const found = sessions.find((s) => s.id === sessionId);
  if (!found) {
    throw new NotFoundError("Active session not found in your scope.");
  }
  await repo.revokeSession(sessionId, context.orgId);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "security_session.revoked",
    entity: "user_security_sessions",
    entityId: sessionId,
  });
  return { revoked: true };
}

export async function exportAuditLogsCsvUseCase(
  context: RequestContext,
  filters: { action?: string; entity?: string; limit?: number },
  repo: ISecurityRepository = securityRepository
) {
  if (context.role !== "admin") {
    throw new ForbiddenError("Only Organization Admins can export security audit logs.");
  }
  const logs = await repo.queryAuditLogs(context.orgId, filters);
  return {
    rows: logs,
    csv: formatAuditLogsCsv(logs),
  };
}
