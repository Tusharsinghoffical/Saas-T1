import { NextResponse } from "next/server";
import { createAdminClient } from "@/infrastructure/supabase/supabaseServer";
import { sendEmail } from "@/infrastructure/email/resendClient";
import { logger } from "@/infrastructure/logger/logger";
import { getEnv } from "@/lib/env";
import * as crypto from "crypto";
import { redisGet } from "@/infrastructure/redis/redisClient";
import { listR2Objects } from "@/infrastructure/storage/r2Storage";

export const dynamic = "force-dynamic";

const UPSTASH_MONTHLY_LIMIT = 500_000;
const UPSTASH_DAILY_PACING_LIMIT = 16_666;
const RESEND_DAILY_LIMIT = 100;
const RESEND_MONTHLY_LIMIT = 3_000;
const SUPABASE_DB_LIMIT_BYTES = 500 * 1024 * 1024; // 500 MB
const R2_STORAGE_LIMIT_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
const THRESHOLD_RATIO = 0.7;

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get("authorization");
    let cronSecret = process.env.CRON_SECRET;
    if (!cronSecret) {
      try {
        cronSecret = getEnv().CRON_SECRET;
      } catch {
        cronSecret = undefined;
      }
    }
    if (!cronSecret || !authHeader) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const expectedHeader = `Bearer ${cronSecret}`;
    const providedHeader = authHeader;

    if (
      providedHeader.length !== expectedHeader.length ||
      !crypto.timingSafeEqual(
        Buffer.from(providedHeader),
        Buffer.from(expectedHeader)
      )
    ) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const adminClient = createAdminClient();
    const today = new Date().toISOString().split("T")[0];
    const month = today.slice(0, 7);
    const warnings: string[] = [];

    // 1. Upstash Redis Quota (500,000 cmds/month + daily pacing)
    const [upstashMonthStr, upstashDayStr] = await Promise.all([
      redisGet(`quota:upstash:commands:${month}`),
      redisGet(`quota:upstash:commands:${today}`),
    ]);
    const upstashMonthCount = upstashMonthStr ? parseInt(upstashMonthStr, 10) : 0;
    const upstashDayCount = upstashDayStr ? parseInt(upstashDayStr, 10) : 0;

    if (upstashMonthCount > UPSTASH_MONTHLY_LIMIT * THRESHOLD_RATIO) {
      warnings.push(
        `⚠️ Upstash Redis monthly commands: ${upstashMonthCount} / ${UPSTASH_MONTHLY_LIMIT} (Over 70%)`
      );
    }
    if (upstashDayCount > UPSTASH_DAILY_PACING_LIMIT * THRESHOLD_RATIO) {
      warnings.push(
        `⚠️ Upstash Redis daily pacing commands: ${upstashDayCount} / ${UPSTASH_DAILY_PACING_LIMIT} (Over 70% daily pace)`
      );
    }

    // 2. Resend Email Quota (100/day, 3,000/month)
    const [resendDayStr, resendMonthStr] = await Promise.all([
      redisGet(`quota:resend:emails:${today}`),
      redisGet(`quota:resend:emails:${month}`),
    ]);
    const resendDayCount = resendDayStr ? parseInt(resendDayStr, 10) : 0;
    const resendMonthCount = resendMonthStr ? parseInt(resendMonthStr, 10) : 0;

    if (resendDayCount > RESEND_DAILY_LIMIT * THRESHOLD_RATIO) {
      warnings.push(
        `⚠️ Resend daily emails sent: ${resendDayCount} / ${RESEND_DAILY_LIMIT} (Over 70%)`
      );
    }
    if (resendMonthCount > RESEND_MONTHLY_LIMIT * THRESHOLD_RATIO) {
      warnings.push(
        `⚠️ Resend monthly emails sent: ${resendMonthCount} / ${RESEND_MONTHLY_LIMIT} (Over 70%)`
      );
    }

    // 3. Supabase DB Size Quota (500 MB limit)
    const { data: dbSize, error: sizeErr } = await adminClient.rpc("get_db_size");
    if (!sizeErr && typeof dbSize === "number") {
      if (dbSize > SUPABASE_DB_LIMIT_BYTES * THRESHOLD_RATIO) {
        warnings.push(
          `⚠️ Supabase Database size is ${Math.round(dbSize / 1024 / 1024)}MB / 500MB (Over 70%).`
        );
      }
    }

    // 4. Cloudflare R2 Storage Quota (10 GB free-tier limit)
    const r2Bucket = process.env.CLOUDFLARE_R2_BUCKET || "";
    const r2Endpoint = process.env.CLOUDFLARE_R2_ENDPOINT || "";
    const r2AccessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID || "";
    const r2SecretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY || "";

    let r2Bytes = 0;
    if (
      r2Bucket &&
      r2Endpoint &&
      r2AccessKeyId &&
      r2SecretAccessKey &&
      !r2Endpoint.includes("your-account-id")
    ) {
      const objects = await listR2Objects({
        bucket: r2Bucket,
        endpoint: r2Endpoint,
        accessKeyId: r2AccessKeyId,
        secretAccessKey: r2SecretAccessKey,
      });
      r2Bytes = objects.reduce((acc, obj) => acc + (obj.sizeBytes || 0), 0);
      if (r2Bytes > R2_STORAGE_LIMIT_BYTES * THRESHOLD_RATIO) {
        warnings.push(
          `⚠️ Cloudflare R2 storage is ${(r2Bytes / (1024 * 1024 * 1024)).toFixed(2)}GB / 10GB (Over 70%).`
        );
      }
    }

    if (warnings.length > 0) {
      logger.warn({ event: "quota_threshold_alert", warnings });
      const adminEmail = process.env.ADMIN_ALERT_EMAIL;
      if (adminEmail) {
        await sendEmail({
          to: adminEmail,
          subject: "🚨 TASQ-ONE Quota Warning",
          html: `<p>The following free-tier quotas are nearing their 70% limits:</p><ul>${warnings.map((w) => `<li>${w}</li>`).join("")}</ul>`,
          skipDlq: true,
        });
      }
    }

    return NextResponse.json({
      success: true,
      alerts: warnings,
      metrics: {
        upstashMonthCount,
        upstashDayCount,
        resendDayCount,
        resendMonthCount,
        dbSizeBytes: typeof dbSize === "number" ? dbSize : null,
        r2StorageBytes: r2Bytes,
      },
    });
  } catch (error: any) {
    logger.error({ event: "quota_alert_exception", error: error.message });
    return NextResponse.json({ error: "Internal Error" }, { status: 500 });
  }
}
