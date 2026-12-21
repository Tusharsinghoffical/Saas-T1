import { NextRequest } from "next/server";
import { ingestIncomingWebhookUseCase } from "@/domains/integrations";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/v1/integrations/email-inbound?token=tqin_...
 * Converts an inbound email webhook (subject -> title, text -> description) into a task.
 */
export async function POST(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get("token") || "";
    const body = await request.json();
    const task = await ingestIncomingWebhookUseCase(token, {
      title: body.subject || body.title,
      description: body.text || body.description || "",
      priority: body.priority || "medium",
    });
    return jsonNoCache({ success: true, data: { id: task.id, title: task.title } }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}
