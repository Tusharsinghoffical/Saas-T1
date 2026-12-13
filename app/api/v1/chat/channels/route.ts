import { NextRequest } from "next/server";
import { messagingController } from "@/domains/messaging";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await messagingController.listChannels();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "chat:channels");
    if (replay) return replay;
    const body = await request.json();
    const data = await messagingController.createChannel(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const data = await messagingController.updateChannel(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const channelId = request.nextUrl.searchParams.get("channelId") ?? "";
    const data = await messagingController.deleteChannel(channelId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
