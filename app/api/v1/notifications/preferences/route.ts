import { NextRequest } from "next/server";
import { z } from "zod";
import { requireRole, handleAuthError } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import { jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PreferencesSchema = z
  .object({
    digestFrequency: z.enum(["immediate", "hourly", "daily", "off"]),
    quietHoursStart: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    quietHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
    webPushSubscription: z.record(z.unknown()).nullable().optional(),
    preferredLocale: z.enum(["en", "hi"]).default("en"),
  })
  .strict();

export async function GET() {
  try {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    let prefData: Record<string, unknown> | null = null;
    try {
      const db = createServerDbClient();
      const { data, error } = await (db.from("notification_preferences") as any)
        .select("*")
        .eq("user_id", context.userId)
        .eq("org_id", context.orgId)
        .maybeSingle();
      if (!error && data) {
        prefData = data;
      }
    } catch {
      // Fall back safely to defaults when preferences table or service role is unavailable
    }

    return jsonNoCache({
      success: true,
      data: prefData ?? {
        user_id: context.userId,
        org_id: context.orgId,
        digest_frequency: "immediate",
        quiet_hours_start: null,
        quiet_hours_end: null,
        web_push_subscription: null,
        preferred_locale: "en",
      },
    });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    const body = await request.json();
    const parsed = PreferencesSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid notification preferences.");
    }

    if (parsed.data.preferredLocale === "hi") {
      await assertOrgFeatureEnabledUseCase(context, "i18n_hi");
    }

    const db = createServerDbClient();
    const { data, error } = await (db.from("notification_preferences") as any)
      .upsert(
        {
          user_id: context.userId,
          org_id: context.orgId,
          digest_frequency: parsed.data.digestFrequency,
          quiet_hours_start: parsed.data.quietHoursStart ?? null,
          quiet_hours_end: parsed.data.quietHoursEnd ?? null,
          web_push_subscription: parsed.data.webPushSubscription ?? null,
          preferred_locale: parsed.data.preferredLocale,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .select()
      .single();

    if (error) throw new Error(`Failed to save notification preferences: ${error.message}`);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
