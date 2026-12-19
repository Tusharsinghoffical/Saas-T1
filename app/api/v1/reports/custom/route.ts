import { NextRequest } from "next/server";
import { reportController } from "@/domains/reports";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await reportController.listCustomReports();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "reports:custom");
    if (replay) return replay;

    const body = await request.json();
    const data = await reportController.handleCustomReport(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const reportId = request.nextUrl.searchParams.get("reportId");
    if (!reportId) {
      throw new ValidationError("Query parameter 'reportId' is required.");
    }
    const data = await reportController.deleteCustomReport(reportId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
