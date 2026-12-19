import { NextRequest } from "next/server";
import { messagingController } from "@/domains/messaging";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await messagingController.listGuests();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "guests:invite");
    if (replay) return replay;
    const body = await request.json();
    const data = await messagingController.inviteGuest(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const invitationId = request.nextUrl.searchParams.get("invitationId");
    if (!invitationId) throw new ValidationError("Query parameter 'invitationId' is required.");
    const data = await messagingController.revokeGuest(invitationId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
