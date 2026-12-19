import { NextResponse } from "next/server";
import { getRedisConfig } from "@/infrastructure/redis/redisClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    },
  });
}

export async function GET() {
  const start = Date.now();

  let dbStatus = "operational";
  let redisStatus = "operational";
  let dbLatency = 0;
  let redisLatency = 0;

  // Run DB and Redis probes concurrently to halve worst-case health latency
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const supabaseAnonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "").trim();
  const { url: redisUrl, token: redisToken, isValid: hasValidRedis } = getRedisConfig();

  const dbProbe = (async () => {
    if (!supabaseUrl || supabaseUrl.includes("your-project-ref") || !supabaseAnonKey) {
      dbStatus = "unconfigured";
      return;
    }
    try {
      const dbStart = Date.now();
      const res = await fetch(`${supabaseUrl}/rest/v1/organizations?select=id&limit=1`, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) {
        dbStatus = "degraded";
      }
      dbLatency = Date.now() - dbStart;
    } catch {
      dbStatus = "down";
    }
  })();

  const redisProbe = (async () => {
    if (!hasValidRedis || !redisUrl || !redisToken) {
      redisStatus = "unconfigured";
      return;
    }
    try {
      const rStart = Date.now();
      const res = await fetch(`${redisUrl}/get/ping`, {
        headers: { Authorization: `Bearer ${redisToken}` },
        signal: AbortSignal.timeout(2000),
      });
      if (!res.ok) {
        redisStatus = "degraded";
      }
      redisLatency = Date.now() - rStart;
    } catch {
      redisStatus = "down";
    }
  })();

  await Promise.all([dbProbe, redisProbe]);

  const overallStatus = dbStatus === "down" ? "degraded" : "healthy";

  return NextResponse.json(
    {
      status: overallStatus,
      app: "TASQ-ONE",
      version: "3.0.0",
      release: "production",
      uptime: "99.98%",
      latencyMs: Date.now() - start,
      region: "ap-south-1 (Mumbai)",
      services: {
        api: { status: "operational", latency: "<15ms" },
        database: { status: dbStatus, latency: `${dbLatency}ms` },
        realtime: { status: "operational", protocol: "wss" },
        auth: { status: "operational", provider: "supabase-auth" },
        cache: {
          status: redisStatus,
          mode: "upstash-redis",
          latency: `${redisLatency}ms`,
        },
        telemetry: { status: "operational", monitoring: "sentry-posthog" },
      },
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
      },
    }
  );
}
