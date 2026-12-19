import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    CRON_SECRET: "test_cron_secret_32_characters_long",
  }),
}));

const mockRpc = vi.fn();
vi.mock("@/infrastructure/supabase/supabaseServer", () => ({
  createAdminClient: () => ({
    rpc: mockRpc,
  }),
}));

const mockRedisGet = vi.fn();
vi.mock("@/infrastructure/redis/redisClient", () => ({
  redisGet: (...args: any[]) => mockRedisGet(...args),
}));

const mockListR2Objects = vi.fn();
vi.mock("@/infrastructure/storage/r2Storage", () => ({
  listR2Objects: (...args: any[]) => mockListR2Objects(...args),
}));

vi.mock("@/infrastructure/email/resendClient", () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

describe("Quota Alert Cron (70% Thresholds — Upstash, Resend, Supabase, R2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CLOUDFLARE_R2_BUCKET = "tasq-test";
    process.env.CLOUDFLARE_R2_ENDPOINT = "https://acct.r2.cloudflarestorage.com";
    process.env.CLOUDFLARE_R2_ACCESS_KEY_ID = "key";
    process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY = "secret";
  });

  it("rejects unauthorized requests with 401", async () => {
    const { GET } = await import("@/app/api/v1/cron/quota-alert/route");
    const req = new Request("http://localhost/api/v1/cron/quota-alert", {
      headers: { authorization: "Bearer wrong_secret_32_characters_long" },
    });
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it("alerts when Upstash, Resend, Supabase DB, or R2 exceed 70% thresholds", async () => {
    mockRedisGet.mockImplementation(async (key: string) => {
      if (key.includes("upstash:commands") && key.length === "quota:upstash:commands:YYYY-MM".length) {
        return "360000"; // > 70% of 500,000
      }
      if (key.includes("upstash:commands")) {
        return "12000"; // > 70% of 16,666
      }
      if (key.includes("resend:emails") && key.length === "quota:resend:emails:YYYY-MM".length) {
        return "2200"; // > 70% of 3,000
      }
      if (key.includes("resend:emails")) {
        return "75"; // > 70% of 100
      }
      return null;
    });
    mockRpc.mockResolvedValue({ data: 360 * 1024 * 1024, error: null }); // > 350MB
    mockListR2Objects.mockResolvedValue([
      {
        key: "org-1/t1/big.zip",
        lastModified: new Date(),
        sizeBytes: 8 * 1024 * 1024 * 1024, // 8 GB > 7 GB
      },
    ]);

    const { GET } = await import("@/app/api/v1/cron/quota-alert/route");
    const req = new Request("http://localhost/api/v1/cron/quota-alert", {
      headers: { authorization: "Bearer test_cron_secret_32_characters_long" },
    });
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.alerts.length).toBe(6);
    expect(body.alerts.some((a: string) => a.includes("Upstash Redis monthly"))).toBe(true);
    expect(body.alerts.some((a: string) => a.includes("Resend daily"))).toBe(true);
    expect(body.alerts.some((a: string) => a.includes("Supabase Database"))).toBe(true);
    expect(body.alerts.some((a: string) => a.includes("Cloudflare R2"))).toBe(true);
  });
});
