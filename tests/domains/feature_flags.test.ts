import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  PARITY_FEATURE_FLAGS,
  buildDefaultFeatureFlagsMap,
  mergeFeatureFlags,
  isFeatureEnabled,
  isValidFeatureFlagKey,
} from "@/domains/featureFlags/entities/FeatureFlag";
import { listOrgFeatureFlagsUseCase } from "@/domains/featureFlags/usecases/listOrgFeatureFlags";
import { updateOrgFeatureFlagUseCase } from "@/domains/featureFlags/usecases/updateOrgFeatureFlag";
import {
  isOrgFeatureEnabledUseCase,
  assertOrgFeatureEnabledUseCase,
} from "@/domains/featureFlags/usecases/isOrgFeatureEnabled";
import { IFeatureFlagRepository } from "@/domains/featureFlags/repository/featureFlagRepository";
import { FeatureFlagController } from "@/domains/featureFlags/api/featureFlagController";
import {
  ForbiddenError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import {
  FIXTURE_ORGS,
  makeRequestContext,
} from "@/tests/fixtures/multiTenantFixtures";

vi.mock("@/domains/activity", () => ({
  recordActivityLogUseCase: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/shared/middleware/rbacGuard", async () => {
  const actual = await vi.importActual<any>("@/shared/middleware/rbacGuard");
  return {
    ...actual,
    requireRole: vi.fn(),
  };
});

describe("Feature Flag Mechanism (G8) — Entities, UseCases & Controller", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("1. Pure Domain Entities (Default OFF & Fail Closed)", () => {
    it("defaults every parity module flag to false", () => {
      const defaults = buildDefaultFeatureFlagsMap();
      for (const flag of PARITY_FEATURE_FLAGS) {
        expect(flag.defaultEnabled).toBe(false);
        expect(defaults[flag.key]).toBe(false);
        expect(isFeatureEnabled(defaults, flag.key)).toBe(false);
      }
      expect(isFeatureEnabled(null, "team_chat")).toBe(false);
      expect(isFeatureEnabled(undefined, "ephemeral_huddles")).toBe(false);
    });

    it("merges persisted flags and ignores unknown keys", () => {
      const merged = mergeFeatureFlags([
        { flagKey: "team_chat", enabled: true },
        { flagKey: "unknown_future_flag" as any, enabled: true },
      ]);
      expect(merged.team_chat).toBe(true);
      expect(merged.docs_wiki).toBe(false);
      expect((merged as any).unknown_future_flag).toBeUndefined();
      expect(isValidFeatureFlagKey("team_chat")).toBe(true);
      expect(isValidFeatureFlagKey("evil_key")).toBe(false);
    });
  });

  describe("2. UseCases — RBAC, Cross-Org IDOR & Idempotency", () => {
    const createMockRepo = (
      initialRows: Array<{
        id: string;
        orgId: string;
        flagKey: any;
        enabled: boolean;
      }> = []
    ): IFeatureFlagRepository => ({
      listFlags: vi.fn().mockResolvedValue(initialRows),
      getFlag: vi
        .fn()
        .mockImplementation(async (orgId, flagKey) =>
          initialRows.find((r) => r.orgId === orgId && r.flagKey === flagKey) ||
          null
        ),
      upsertFlag: vi
        .fn()
        .mockImplementation(async (orgId, flagKey, enabled, updatedBy) => ({
          id: "flag-row-1",
          orgId,
          flagKey,
          enabled,
          updatedBy,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })),
    });

    it("blocks guests from listing organization feature flags", async () => {
      const guestCtx = makeRequestContext("alphaGuest");
      const repo = createMockRepo();

      await expect(
        listOrgFeatureFlagsUseCase(guestCtx, undefined, repo)
      ).rejects.toThrow(ForbiddenError);
      expect(repo.listFlags).not.toHaveBeenCalled();
    });

    it("rejects cross-org targetOrgId read and write attempts (IDOR)", async () => {
      const alphaAdmin = makeRequestContext("alphaAdmin");
      const repo = createMockRepo();

      await expect(
        listOrgFeatureFlagsUseCase(alphaAdmin, FIXTURE_ORGS.beta.id, repo)
      ).rejects.toThrow(ForbiddenError);

      await expect(
        updateOrgFeatureFlagUseCase(
          alphaAdmin,
          {
            flagKey: "team_chat",
            enabled: true,
            targetOrgId: FIXTURE_ORGS.beta.id,
          },
          repo
        )
      ).rejects.toThrow(ForbiddenError);
      expect(repo.upsertFlag).not.toHaveBeenCalled();
    });

    it("blocks manager, employee, and guest from toggling feature flags", async () => {
      const repo = createMockRepo();
      for (const roleKey of [
        "alphaManager",
        "alphaEmployee",
        "alphaGuest",
      ] as const) {
        const ctx = makeRequestContext(roleKey);
        await expect(
          updateOrgFeatureFlagUseCase(
            ctx,
            { flagKey: "team_chat", enabled: true },
            repo
          )
        ).rejects.toThrow(ForbiddenError);
      }
      expect(repo.upsertFlag).not.toHaveBeenCalled();
    });

    it("rejects unknown feature flag keys with ValidationError", async () => {
      const alphaAdmin = makeRequestContext("alphaAdmin");
      const repo = createMockRepo();

      await expect(
        updateOrgFeatureFlagUseCase(
          alphaAdmin,
          { flagKey: "nonexistent_flag", enabled: true },
          repo
        )
      ).rejects.toThrow(ValidationError);
    });

    it("enforces idempotency: no-op toggle writes no DB update and no activity log", async () => {
      const { recordActivityLogUseCase } = await import("@/domains/activity");
      const alphaAdmin = makeRequestContext("alphaAdmin");
      const repo = createMockRepo([
        {
          id: "flag-1",
          orgId: FIXTURE_ORGS.alpha.id,
          flagKey: "team_chat",
          enabled: true,
        },
      ]);

      // 1. Disabling an already-disabled (absent) flag is a no-op
      const noopDefault = await updateOrgFeatureFlagUseCase(
        alphaAdmin,
        { flagKey: "docs_wiki", enabled: false },
        repo
      );
      expect(noopDefault.changed).toBe(false);
      expect(repo.upsertFlag).not.toHaveBeenCalled();
      expect(recordActivityLogUseCase).not.toHaveBeenCalled();

      // 2. Enabling an already-enabled flag is a no-op
      const noopExisting = await updateOrgFeatureFlagUseCase(
        alphaAdmin,
        { flagKey: "team_chat", enabled: true },
        repo
      );
      expect(noopExisting.changed).toBe(false);
      expect(repo.upsertFlag).not.toHaveBeenCalled();
      expect(recordActivityLogUseCase).not.toHaveBeenCalled();

      // 3. Real state transition writes DB + activity log
      const changed = await updateOrgFeatureFlagUseCase(
        alphaAdmin,
        { flagKey: "docs_wiki", enabled: true },
        repo
      );
      expect(changed.changed).toBe(true);
      expect(repo.upsertFlag).toHaveBeenCalledWith(
        FIXTURE_ORGS.alpha.id,
        "docs_wiki",
        true,
        alphaAdmin.userId
      );
      expect(recordActivityLogUseCase).toHaveBeenCalledTimes(1);
    });

    it("fails closed in assertOrgFeatureEnabledUseCase when module is disabled", async () => {
      const alphaEmployee = makeRequestContext("alphaEmployee");
      const repo = createMockRepo();

      await expect(
        assertOrgFeatureEnabledUseCase(alphaEmployee, "ephemeral_huddles", repo)
      ).rejects.toThrow(ForbiddenError);

      const enabled = await isOrgFeatureEnabledUseCase(
        FIXTURE_ORGS.alpha.id,
        "ephemeral_huddles",
        repo
      );
      expect(enabled).toBe(false);
    });
  });

  describe("3. Controller Zod .strict() Validation & Role Gate", () => {
    it("rejects extra/unknown keys on PATCH payload via Zod .strict()", async () => {
      const { requireRole } = await import("@/shared/middleware/rbacGuard");
      (requireRole as any).mockResolvedValueOnce(
        makeRequestContext("alphaAdmin")
      );

      const controller = new FeatureFlagController();
      await expect(
        controller.updateFlag({
          flagKey: "team_chat",
          enabled: true,
          unexpectedField: "exploit",
        })
      ).rejects.toThrow(ValidationError);
    });
  });
});
