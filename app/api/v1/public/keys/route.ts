import { NextRequest } from "next/server";
import { integrationsController } from "@/domains/integrations";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await integrationsController.listApiKeys();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "public:keys");
    if (replay) return replay;

    const body = await request.json();
    const data = await integrationsController.createApiKey(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const keyId = request.nextUrl.searchParams.get("keyId");
    if (!keyId) throw new ValidationError("Query parameter 'keyId' is required.");
    const data = await integrationsController.revokeApiKey(keyId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
