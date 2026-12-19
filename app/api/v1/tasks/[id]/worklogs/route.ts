import { NextRequest } from "next/server";
import { taskController } from "@/domains/tasks";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const data = await taskController.listWorkLogs(id);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const replay = await checkIdempotencyHeader(request, `tasks:worklogs:${id}`);
    if (replay) return replay;

    const body = await request.json();
    const data = await taskController.logWorkTime(id, body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const logId = request.nextUrl.searchParams.get("logId");
    if (!logId) {
      throw new ValidationError("Query parameter 'logId' is required.");
    }
    const data = await taskController.deleteWorkLog(id, logId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
