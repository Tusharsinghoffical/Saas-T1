import { NextRequest } from "next/server";
import { projectController } from "@/domains/projects";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await projectController.listProjects();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "projects:create");
    if (replay) return replay;

    const body = await request.json();
    const project = await projectController.createProject(body);
    return jsonNoCache({ success: true, data: project }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}
