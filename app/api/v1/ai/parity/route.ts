import { NextRequest } from "next/server";
import { aiParityController } from "@/domains/ai";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "ai:parity");
    if (replay) return replay;
    const body = await request.json();
    const data = await aiParityController.handleAction(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
