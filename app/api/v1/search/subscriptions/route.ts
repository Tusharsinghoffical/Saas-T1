import { NextRequest } from "next/server";
import { searchController } from "@/domains/search";
import { handleAuthError } from "@/shared/middleware/rbacGuard";
import { checkIdempotencyHeader, jsonNoCache } from "@/shared/http/apiResponse";
import { ValidationError } from "@/shared/errors/domainErrors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await searchController.listSubscriptions();
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const replay = await checkIdempotencyHeader(request, "search:subscriptions");
    if (replay) return replay;

    const body = await request.json();
    const data = await searchController.createSubscription(body);
    return jsonNoCache({ success: true, data }, 201);
  } catch (error) {
    return handleAuthError(error);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const subId = request.nextUrl.searchParams.get("subId");
    if (!subId) {
      throw new ValidationError("Query parameter 'subId' is required.");
    }
    const data = await searchController.deleteSubscription(subId);
    return jsonNoCache({ success: true, data });
  } catch (error) {
    return handleAuthError(error);
  }
}
