import { NextRequest } from "next/server";
import { ingestIncomingWebhookUseCase } from "@/domains/integrations";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/v1/integrations/slack/commands?token=tqin_...
 * Converts a Slack `/tasq <title>` slash command payload into a workspace task.
 */
export async function POST(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get("token") || "";
    const form = await request.formData().catch(() => null);
    const text = form
      ? String(form.get("text") || "")
      : String(((await request.json().catch(() => ({}))) as any)?.text || "");

    const task = await ingestIncomingWebhookUseCase(token, {
      title: text || "Slack Slash Command Task",
      description: "Created via Slack /tasq command",
      priority: "medium",
    });

    return jsonNoCache({
      response_type: "ephemeral",
      text: `Created TASQ-ONE task: *${task.title}*`,
    });
  } catch (error) {
    return handleAuthError(error);
  }
}
