import { NextRequest } from "next/server";
import { messagingController } from "@/domains/messaging";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const data = await messagingController.listMessages(request.nextUrl.searchParams);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "chat:messages");
    if (replay) return replay;
    const body = await request.json();
    const data = await messagingController.sendMessage(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const data = await messagingController.handleMessageAction(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const messageId = request.nextUrl.searchParams.get("messageId");
    if (!messageId) throw new ValidationError("Query parameter 'messageId' is required.");
    const data = await messagingController.deleteMessage(messageId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
