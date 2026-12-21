import { NextRequest } from "next/server";
import { ingestIncomingWebhookUseCase } from "@/domains/integrations";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ token: string }>;
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    const body = await request.json();
    const task = await ingestIncomingWebhookUseCase(token, body);
    return jsonNoCache({ success: true, data: { id: task.id, title: task.title } }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}
