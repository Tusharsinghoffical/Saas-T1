import { NextRequest, NextResponse } from "next/server";
import { acquireIdempotencyKey } from "@/infrastructure/redis/redisClient";

export const NO_CACHE_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
} as const;

export function jsonNoCache(payload: unknown, status: number = 200): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: NO_CACHE_HEADERS,
  });
}

/**
 * Checks the optional Idempotency-Key header.
 * Returns a 200 duplicate-ack response if the key was already processed; otherwise null.
 */
export async function checkIdempotencyHeader(
  request: NextRequest,
  scope: string
): Promise<NextResponse | null> {
  const key = request.headers.get("Idempotency-Key");
  if (!key) return null;
  const isFirst = await acquireIdempotencyKey(`idemp:${scope}:${key}`, 3600);
  if (!isFirst) {
    return jsonNoCache(
      { success: true, idempotentReplay: true, message: "Request already processed" },
      200
    );
  }
  return null;
}
