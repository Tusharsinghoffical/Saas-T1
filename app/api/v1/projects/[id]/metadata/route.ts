import { NextRequest } from "next/server";
import { projectController } from "@/domains/projects";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const data = await projectController.listMetadata(id);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const replay = await checkIdempotencyHeader(request, `projects:metadata:${id}`);
    if (replay) return replay;

    const body = await request.json();
    const data = await projectController.createMetadata(id, body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const kind = request.nextUrl.searchParams.get("kind");
    const itemId = request.nextUrl.searchParams.get("itemId");
    if (!kind || !itemId) {
      throw new ValidationError("Query parameters 'kind' and 'itemId' are required.");
    }
    const data = await projectController.deleteMetadata(id, kind, itemId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
