import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  isPrivateOrReservedIp,
  validateWebhookUrlStructure,
} from "@/domains/integrations/entities/SsrfGuard";
import {
  decryptSecret,
  encryptSecret,
  generateScopedApiKey,
  signWebhookPayload,
  verifyWebhookSignature,
} from "@/domains/integrations/entities/CryptoVault";
import {
  authenticatePublicApiKeyUseCase,
  createApiKeyUseCase,
} from "@/domains/integrations/usecases/integrationsUsecases";
import {
  evaluateRuleConditions,
} from "@/domains/automation/entities/AutomationRule";
import { executeAutomationTriggerUseCase } from "@/domains/automation/usecases/automationUsecases";
import { ForbiddenError, ValidationError } from "@/shared/errors/domainErrors";

let mockFlags: Record<string, boolean> = {
  automation_engine: true,
  public_api: true,
};

vi.mock("@/domains/featureFlags", () => ({
  assertOrgFeatureEnabledUseCase: vi.fn(async (_ctx: any, key: string) => {
    if (!mockFlags[key]) throw new ForbiddenError(`Flag '${key}' disabled`);
  }),
  isOrgFeatureEnabledUseCase: vi.fn(async (_org: string, key: string) => Boolean(mockFlags[key])),
}));

vi.mock("@/domains/activity", () => ({
  recordActivityLogUseCase: vi.fn(async () => {}),
}));

vi.mock("@/infrastructure/redis/redisClient", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    acquireIdempotencyKey: vi.fn(async () => true),
  };
});

describe("Phase 4 Automation, Public API & Integrations — Security & Domain Suites", () => {
  beforeEach(() => {
    mockFlags = { automation_engine: true, public_api: true };
  });

  describe("SSRF Guard", () => {
    it("blocks private IPv4, loopback, link-local metadata, IPv6 ULA/loopback, and IPv4-mapped IPv6", () => {
      const blockedIps = [
        "127.0.0.1",
        "10.0.0.5",
        "172.16.4.1",
        "192.168.1.1",
        "169.254.169.254",
        "100.64.0.1",
        "::1",
        "::ffff:127.0.0.1",
        "fc00::1",
        "fe80::1",
      ];
      for (const ip of blockedIps) {
        expect(isPrivateOrReservedIp(ip)).toBe(true);
      }
      expect(isPrivateOrReservedIp("93.184.216.34")).toBe(false);
    });

    it("rejects localhost, internal domains, credentialed URLs, and non-HTTP(S) schemes", () => {
      const badUrls = [
        "http://localhost:3000/hook",
        "https://169.254.169.254/latest/meta-data",
        "https://metadata.google.internal/computeMetadata",
        "https://user:pass@example.com/hook",
        "file:///etc/passwd",
      ];
      for (const u of badUrls) {
        expect(() => validateWebhookUrlStructure(u)).toThrow(ValidationError);
      }
      expect(validateWebhookUrlStructure("https://hooks.example.com/tasq").hostname).toBe(
        "hooks.example.com"
      );
    });
  });

  describe("Crypto Vault, HMAC Signing & Scoped API Keys", () => {
    it("encrypts and decrypts OAuth/webhook secrets with AES-256-GCM", () => {
      const secret = "oauth_refresh_token_super_secret";
      const enc = encryptSecret(secret);
      expect(enc).not.toContain(secret);
      expect(decryptSecret(enc)).toBe(secret);
    });

    it("signs and verifies webhook payloads using timingSafeEqual", () => {
      const body = JSON.stringify({ event: "task.created", id: "t1" });
      const sig = signWebhookPayload("whsec_test123", body);
      expect(verifyWebhookSignature("whsec_test123", body, sig)).toBe(true);
      expect(verifyWebhookSignature("whsec_wrong", body, sig)).toBe(false);
    });

    it("enforces scopes and org feature flag on authenticatePublicApiKeyUseCase", async () => {
      const { rawKey, keyHash, keyPrefix } = generateScopedApiKey();
      const mockRepo: any = {
        findActiveApiKeyByHash: vi.fn(async (h: string) =>
          h === keyHash
            ? {
                id: "key-1",
                orgId: "org-1",
                name: "CI Key",
                keyPrefix,
                keyHash,
                scopes: ["tasks:read"],
                lastUsedAt: null,
                expiresAt: null,
                revokedAt: null,
                createdAt: new Date().toISOString(),
              }
            : null
        ),
        touchApiKeyLastUsed: vi.fn(async () => {}),
      };

      const ctx = await authenticatePublicApiKeyUseCase(
        `Bearer ${rawKey}`,
        "tasks:read",
        mockRepo
      );
      expect(ctx.orgId).toBe("org-1");

      await expect(
        authenticatePublicApiKeyUseCase(`Bearer ${rawKey}`, "tasks:write", mockRepo)
      ).rejects.toThrow(ForbiddenError);

      await expect(
        createApiKeyUseCase(
          { userId: "m1", orgId: "org-1", role: "manager", email: "m@x.com" },
          { name: "Blocked", scopes: ["tasks:read"] },
          mockRepo
        )
      ).rejects.toThrow(ForbiddenError);
    });
  });

  describe("Automation Engine & Loop Depth Guard", () => {
    it("evaluates conditions and halts execution at MAX_LOOP_DEPTH", async () => {
      expect(
        evaluateRuleConditions(
          { priority: "urgent", titleContains: "outage" },
          { priority: "urgent", title: "DB Outage on EU-1" }
        )
      ).toBe(true);

      const mockRepo: any = {
        listMatchingActiveRules: vi.fn(async () => [
          {
            id: "r1",
            orgId: "org-1",
            projectId: null,
            name: "Auto Assign",
            triggerType: "task.created",
            condition: { priority: "urgent" },
            action: { type: "set_status", value: "in_progress" },
            isActive: true,
            runCount: 0,
          },
        ]),
        recordRun: vi.fn(async () => {}),
      };

      const depthBlocked = await executeAutomationTriggerUseCase(
        {
          orgId: "org-1",
          triggerType: "task.created",
          task: { id: "t1", priority: "urgent", title: "Test" },
          depth: 3,
        },
        mockRepo
      );
      expect(depthBlocked.skippedDepth).toBe(true);
      expect(depthBlocked.executed).toBe(0);

      const runner = vi.fn(async () => {});
      const ok = await executeAutomationTriggerUseCase(
        {
          orgId: "org-1",
          triggerType: "task.created",
          task: { id: "t1", priority: "urgent", title: "Test" },
          depth: 0,
        },
        mockRepo,
        runner
      );
      expect(ok.executed).toBe(1);
      expect(runner).toHaveBeenCalledTimes(1);
    });
  });
});
