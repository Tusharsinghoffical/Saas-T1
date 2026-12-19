import { NextRequest } from "next/server";
import { viewController } from "@/domains/views";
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
    const data = await viewController.listViews(id);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const replay = await checkIdempotencyHeader(request, `projects:views:save:${id}`);
    if (replay) return replay;

    const body = await request.json();
    const data = await viewController.saveView(id, body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const viewId = request.nextUrl.searchParams.get("viewId");
    if (!viewId) {
      throw new ValidationError("Query parameter 'viewId' is required.");
    }
    const data = await viewController.deleteView(id, viewId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
