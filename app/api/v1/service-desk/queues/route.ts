import { NextRequest } from "next/server";
import { serviceDeskController } from "@/domains/serviceDesk";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await serviceDeskController.listQueues();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "sd:queues");
    if (replay) return replay;
    const body = await request.json();
    const data = await serviceDeskController.createQueue(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const queueId = request.nextUrl.searchParams.get("queueId") ?? "";
    const data = await serviceDeskController.deleteQueue(queueId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
