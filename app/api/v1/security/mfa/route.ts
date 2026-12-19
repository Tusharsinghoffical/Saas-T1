import { NextRequest } from "next/server";
import { securityController } from "@/domains/security";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await securityController.getMfaStatus();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "security:mfa");
    if (replay) return replay;
    const data = await securityController.enrollMfa();
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const data = await securityController.verifyMfa(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
