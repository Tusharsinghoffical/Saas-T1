import { NextRequest } from "next/server";
import { sprintController } from "@/domains/sprints";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const replay = await checkIdempotencyHeader(request, `projects:backlog:reorder:${id}`);
    if (replay) return replay;

    const body = await request.json();
    const data = await sprintController.reorderBacklog(id, body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
