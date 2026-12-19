import { NextRequest } from "next/server";
import { securityController } from "@/domains/security";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await securityController.getPolicy();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const data = await securityController.updatePolicy(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
