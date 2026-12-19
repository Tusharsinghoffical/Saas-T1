import { NextRequest } from "next/server";
import { securityController } from "@/domains/security";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const data = await securityController.queryOrExportAudit(request.nextUrl.searchParams);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
