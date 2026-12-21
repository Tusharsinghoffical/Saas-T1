import { NextRequest } from "next/server";
import { searchController } from "@/domains/search";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await searchController.listFilters();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "search:filters");
    if (replay) return replay;

    const body = await request.json();
    const data = await searchController.saveFilter(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const filterId = request.nextUrl.searchParams.get("filterId");
    if (!filterId) {
      throw new ValidationError("Query parameter 'filterId' is required.");
    }
    const data = await searchController.deleteFilter(filterId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
