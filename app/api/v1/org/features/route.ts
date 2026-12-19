import { NextRequest, NextResponse } from "next/server";
import { featureFlagController } from "@/domains/featureFlags";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { acquireIdempotencyKey } from "@/infrastructure/redis/redisClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_CACHE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

/**
 * GET /api/v1/org/features
 * Lists per-organization feature flags (all default OFF unless enabled by an admin).
 */
export async function GET(request: NextRequest) {
  try {
    const targetOrgId =
      request.nextUrl.searchParams.get("orgId") || undefined;
    const data = await featureFlagController.listFlags(targetOrgId);
    return NextResponse.json(
      { success: true, data },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}

/**
 * PATCH /api/v1/org/features
 * Admin-only per-organization feature flag toggle.
 */
export async function PATCH(request: NextRequest) {
  try {
    const idempotencyKey = request.headers.get("Idempotency-Key");
    if (idempotencyKey) {
      const isFirst = await acquireIdempotencyKey(
        `idemp:org-features:${idempotencyKey}`,
        3600
      );
      if (!isFirst) {
        return NextResponse.json(
          { success: true, message: "Idempotent request already processed" },
          { status: 200, headers: NO_CACHE_HEADERS }
        );
      }
    }

    const body = await request.json();
    const result = await featureFlagController.updateFlag(body);
    return NextResponse.json(
      { success: true, data: result.flag, changed: result.changed },
      { headers: NO_CACHE_HEADERS }
    );
  } catch (error) {
    return handleAuthError(error);
  }
}
