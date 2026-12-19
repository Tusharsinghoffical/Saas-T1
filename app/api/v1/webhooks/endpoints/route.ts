import { NextRequest } from "next/server";
import { integrationsController } from "@/domains/integrations";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await integrationsController.listWebhooks();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "webhooks:create");
    if (replay) return replay;

    const body = await request.json();
    const data = await integrationsController.createWebhook(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const endpointId = request.nextUrl.searchParams.get("endpointId");
    if (!endpointId) throw new ValidationError("Query parameter 'endpointId' is required.");
    const data = await integrationsController.deleteWebhookEndpoint(endpointId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
