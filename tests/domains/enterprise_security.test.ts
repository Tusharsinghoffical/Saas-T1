import { describe, it, expect } from "vitest";
import {
  computeTotpCode,
  formatAuditLogsCsv,
  generateRecoveryCodes,
  generateTotpSecretBase32,
  hashRecoveryCode,
  isIpAllowedByCidrs,
  isValidIpv4Cidr,
  validateCustomPermissions,
  verifyTotpCode,
} from "@/domains/security/entities/SecurityPolicy";
import {
  createCustomRoleUseCase,
  upsertOrgSecurityPolicyUseCase,
} from "@/domains/security/usecases/securityUsecases";
import type { ISecurityRepository } from "@/domains/security/repository/securityRepository";
import { ForbiddenError, ValidationError } from "@/shared/errors/domainErrors";

describe("Phase 8 Enterprise Security Domain Tests", () => {
  it("generates and verifies RFC 6238 TOTP codes and recovery code hashes", () => {
    const secret = generateTotpSecretBase32();
    const now = 1_760_000_000_000;
    const validCode = computeTotpCode(secret, now);
    expect(validCode).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, validCode, now)).toBe(true);
    expect(verifyTotpCode(secret, "000000", now + 600_000)).toBe(false);
    expect(verifyTotpCode(secret, "abc123", now)).toBe(false);

    const codes = generateRecoveryCodes(4);
    expect(codes).toHaveLength(4);
    expect(hashRecoveryCode(codes[0])).toHaveLength(64);
  });

  it("validates IPv4 CIDRs and fails closed when allowlist is active", () => {
    expect(isValidIpv4Cidr("10.20.0.0/16")).toBe(true);
    expect(isValidIpv4Cidr("999.0.0.1/24")).toBe(false);
    expect(isValidIpv4Cidr("10.0.0.1/33")).toBe(false);

    expect(isIpAllowedByCidrs("203.0.113.42", ["203.0.113.0/24"])).toBe(true);
    expect(isIpAllowedByCidrs("198.51.100.1", ["203.0.113.0/24"])).toBe(false);
    expect(isIpAllowedByCidrs("not-an-ip", ["203.0.113.0/24"])).toBe(false);
    expect(isIpAllowedByCidrs("198.51.100.1", [])).toBe(true);
  });

  it("validates custom role permission matrix and neutralizes CSV formula injection", () => {
    expect(validateCustomPermissions(["tasks.create", "tasks.create", "docs.manage"])).toEqual([
      "tasks.create",
      "docs.manage",
    ]);
    expect(() => validateCustomPermissions(["admin.wildcard"])).toThrow();

    const csv = formatAuditLogsCsv([
      {
        id: "1",
        actor_id: "u1",
        action: "=CMD('calc')",
        entity: "+evil",
        entity_id: null,
        created_at: "2026-12-03T00:00:00Z",
      },
    ]);
    expect(csv).toContain(`"'=CMD('calc')"`);
    expect(csv).toContain(`"'+evil"`);
  });

  it("enforces Admin-only RBAC on security policy & custom role mutations", async () => {
    const stubRepo = {} as ISecurityRepository;

    await expect(
      upsertOrgSecurityPolicyUseCase(
        { orgId: "org-1", userId: "mgr-1", role: "manager", email: "m@test.com" },
        {
          requireMfa: true,
          sessionTimeoutMinutes: 60,
          ipAllowlistCidrs: [],
          dataRetentionDays: 365,
          guestMaxExpiryDays: 14,
          ssoConfig: {},
        },
        stubRepo
      )
    ).rejects.toThrow(ForbiddenError);

    await expect(
      upsertOrgSecurityPolicyUseCase(
        { orgId: "org-1", userId: "adm-1", role: "admin", email: "a@test.com" },
        {
          requireMfa: true,
          sessionTimeoutMinutes: 60,
          ipAllowlistCidrs: ["bad-cidr"],
          dataRetentionDays: 365,
          guestMaxExpiryDays: 14,
          ssoConfig: {},
        },
        stubRepo
      )
    ).rejects.toThrow(ValidationError);

    await expect(
      createCustomRoleUseCase(
        { orgId: "org-1", userId: "emp-1", role: "employee", email: "e@test.com" },
        { name: "Lead", baseRole: "employee", permissions: ["tasks.create"] },
        stubRepo
      )
    ).rejects.toThrow(ForbiddenError);
  });
});
