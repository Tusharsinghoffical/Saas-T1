import { NextRequest, NextResponse } from "next/server";
import { authController } from "@/domains/auth/api/authController";

export const dynamic = "force-dynamic";

function resolvePublicOrigin(request: Request | NextRequest): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";

  if (host && !host.startsWith("0.0.0.0")) {
    const scheme =
      host.startsWith("localhost") || host.startsWith("127.0.0.1")
        ? "http"
        : proto === "http"
          ? "http"
          : "https";
    return `${scheme}://${host}`;
  }

  try {
    const reqUrl = new URL(request.url);
    if (reqUrl.hostname && reqUrl.hostname !== "0.0.0.0") {
      return reqUrl.origin;
    }
  } catch {
    // Ignore malformed request.url
  }

  return (
    process.env.NEXT_PUBLIC_APP_URL || "https://saas-t1.tasqoneworkos.workers.dev"
  );
}

function buildLogoutResponse(request: Request | NextRequest): NextResponse {
  const origin = resolvePublicOrigin(request);
  const response = NextResponse.redirect(new URL("/", origin), {
    status: 303,
  });
  response.headers.set(
    "Cache-Control",
    "private, no-store, no-cache, must-revalidate"
  );
  response.headers.set("Pragma", "no-cache");

  // Explicitly expire all Supabase auth cookies (including chunked .0, .1, etc.)
  if ("cookies" in request && typeof request.cookies?.getAll === "function") {
    for (const cookie of request.cookies.getAll()) {
      if (cookie.name.startsWith("sb-")) {
        response.cookies.set(cookie.name, "", {
          path: "/",
          maxAge: 0,
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
        });
      }
    }
  }
  return response;
}

export async function POST(request: Request | NextRequest) {
  try {
    await authController.logout();
  } catch {
    // Non-blocking logout failure
  }
  return buildLogoutResponse(request);
}

export async function GET(request: Request | NextRequest) {
  try {
    await authController.logout();
  } catch {
    // Non-blocking logout failure
  }
  return buildLogoutResponse(request);
}
