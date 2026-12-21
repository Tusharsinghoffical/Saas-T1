import { NextRequest } from "next/server";
import { reportController } from "@/domains/reports";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await reportController.listSchedules();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "reports:schedules");
    if (replay) return replay;

    const body = await request.json();
    const data = await reportController.createSchedule(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const scheduleId = request.nextUrl.searchParams.get("scheduleId");
    if (!scheduleId) {
      throw new ValidationError("Query parameter 'scheduleId' is required.");
    }
    const data = await reportController.deleteSchedule(scheduleId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
