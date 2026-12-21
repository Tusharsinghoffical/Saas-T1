import { NextRequest } from "next/server";
import { authenticatePublicApiKeyUseCase } from "@/domains/integrations";
import { createTaskUseCase, listTasksUseCase } from "@/domains/tasks";
import { createTaskSchema, taskFilterSchema } from "@/lib/validators/task";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticatePublicApiKeyUseCase(
      request.headers.get("authorization"),
      "tasks:read"
    );
    const parsed = taskFilterSchema.safeParse({
      status: request.nextUrl.searchParams.get("status") || undefined,
      priority: request.nextUrl.searchParams.get("priority") || undefined,
      projectId: request.nextUrl.searchParams.get("projectId") || undefined,
      limit: request.nextUrl.searchParams.get("limit") || 50,
      offset: request.nextUrl.searchParams.get("offset") || 0,
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid query parameters.");
    }
    const data = await listTasksUseCase(auth, parsed.data);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticatePublicApiKeyUseCase(
      request.headers.get("authorization"),
      "tasks:write"
    );
    const body = await request.json();
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message || "Invalid task payload.");
    }
    const data = await createTaskUseCase(auth, parsed.data);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}
