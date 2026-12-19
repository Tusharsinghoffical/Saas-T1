import { NextRequest } from "next/server";
import { mediaController } from "@/domains/media";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { ValidationError } from "@/shared/errors/domainErrors";

async function parseJsonBody(request: NextRequest) {
  try {
    return await request.json();
  } catch {
    throw new ValidationError("Invalid JSON request body.");
  }
}

export async function GET(request: NextRequest) {
  try {
    const data = await mediaController.getClipsOrPlayback(request.nextUrl.searchParams);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "media:clips");
    if (replay) return replay;
    const body = await parseJsonBody(request);
    const data = await mediaController.createClipUpload(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await parseJsonBody(request);
    const data = await mediaController.completeClipPlayback(body);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const clipId = request.nextUrl.searchParams.get("clipId") ?? "";
    const data = await mediaController.deleteClip(clipId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
