import { NextRequest } from "next/server";
import { taskController } from "@/domains/tasks";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "tasks:bulk");
    if (replay) return replay;

    const body = await request.json();
    const data = await taskController.bulkEditTasks(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
