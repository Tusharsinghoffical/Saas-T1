import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  encryptRedirectTarget,
  encryptStringToken,
} from "@/lib/security/urlCrypto";

export type UserRole = "admin" | "manager" | "employee" | "guest";

function decodeBase64Url(input: string): string {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  return atob(b64 + pad);
}

const verifiedTokenCache = new Map<
  string,
  { role: string; emailVerified: boolean; email: string; expiresAt: number }
>();

async function hashAccessToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function parseSessionFromCookies(
  cookies: Array<{ name: string; value: string }>
): { accessToken?: string; isFresh: boolean } | null {
  try {
    const authCookies = cookies
      .filter((c) => /^sb-[^-]+-auth-token(\.\d+)?$/.test(c.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (authCookies.length === 0) return null;

    const combined = authCookies.map((c) => c.value).join("");
    const rawJson = combined.startsWith("base64-")
      ? decodeBase64Url(combined.slice("base64-".length))
      : decodeURIComponent(combined);

    const parsed = JSON.parse(rawJson) as {
      expires_at?: number;
      access_token?: string;
    };

    let exp = typeof parsed.expires_at === "number" ? parsed.expires_at : 0;
    if (!exp && typeof parsed.access_token === "string") {
      const parts = parsed.access_token.split(".");
      if (parts.length === 3) {
        const claims = JSON.parse(decodeBase64Url(parts[1])) as { exp?: number };
        if (typeof claims.exp === "number") exp = claims.exp;
      }
    }

    return {
      accessToken: parsed.access_token,
      isFresh: exp > Math.floor(Date.now() / 1000) + 90,
    };
  } catch {
    return null;
  }
}

/**
 * Pure evaluation helper for strict 4-way RBAC routing (Admin / Manager / Employee / Guest).
 * Evaluates whether a role is authorized for a target pathname,
 * returning the appropriate dashboard redirection URL if blocked.
 */
export function evaluateRoleAccess(
  role: UserRole | string,
  pathname: string
): string | null {
  const isAdminRoute = pathname.startsWith("/admin");
  const isManagerRoute = pathname.startsWith("/manager");
  const isEmployeeRoute = pathname.startsWith("/employee");
  const isGuestRoute = pathname.startsWith("/guest");

  if (!isAdminRoute && !isManagerRoute && !isEmployeeRoute && !isGuestRoute) {
    return null;
  }

  // 1. Role: admin -> Confined to /admin/*
  if (role === "admin") {
    if (isManagerRoute || isEmployeeRoute || isGuestRoute) {
      return "/admin/dashboard";
    }
    return null;
  }

  // 2. Role: manager -> Confined to /manager/*
  if (role === "manager") {
    if (isAdminRoute || isEmployeeRoute || isGuestRoute) {
      return "/manager/dashboard";
    }
    return null;
  }

  // 3. Role: guest -> Strictly confined to /guest/*
  if (role === "guest") {
    if (isAdminRoute || isManagerRoute || isEmployeeRoute) {
      return "/guest/dashboard";
    }
    return null;
  }

  // 4. Role: employee (or unassigned fallback -> least privilege) -> Confined to /employee/*
  if (role === "employee" || !role) {
    if (isAdminRoute || isManagerRoute || isGuestRoute) {
      return "/employee/dashboard";
    }
    return null;
  }

  // Fail closed on unrecognized role values
  return "/login";
}

/**
 * Evaluates whether an incoming request requires canonical hostname or HTTPS 308 redirection.
 * Preserves query strings and paths, while ignoring local development hosts.
 */
export function evaluateCanonicalRedirect(
  url: URL,
  headers: Headers,
  canonicalAppUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL
): string | null {
  const host =
    headers.get("x-forwarded-host") || headers.get("host") || url.host;
  const proto =
    headers.get("x-forwarded-proto") || url.protocol.replace(":", "");

  // Skip local development
  if (
    !host ||
    host.includes("localhost") ||
    host.startsWith("127.0.0.1") ||
    host.startsWith("0.0.0.0") ||
    host.includes("192.168.")
  ) {
    return null;
  }

  let canonicalHost = "";
  if (canonicalAppUrl) {
    try {
      const parsed = new URL(canonicalAppUrl);
      if (!parsed.host.includes("localhost")) {
        canonicalHost = parsed.host;
      }
    } catch {}
  }

  let targetHost = host;
  let shouldRedirect = false;

  // Check canonical host mismatch (e.g. www vs apex)
  if (canonicalHost && host.toLowerCase() !== canonicalHost.toLowerCase()) {
    const cleanHost = host.toLowerCase().replace(/^www\./, "");
    const cleanCanonical = canonicalHost.toLowerCase().replace(/^www\./, "");
    if (cleanHost === cleanCanonical) {
      targetHost = canonicalHost;
      shouldRedirect = true;
    }
  }

  // Check HTTP -> HTTPS
  if (proto.toLowerCase() === "http") {
    shouldRedirect = true;
  }

  if (shouldRedirect) {
    const search = url.search;
    const pathname = url.pathname;
    return `https://${targetHost}${pathname}${search}`;
  }

  return null;
}

export async function middleware(request: NextRequest) {
  // 1. Enforce canonical hostname & HTTPS permanent redirect (308) in production
  const canonicalRedirectUrl = evaluateCanonicalRedirect(
    request.nextUrl,
    request.headers
  );
  if (canonicalRedirectUrl) {
    return NextResponse.redirect(new URL(canonicalRedirectUrl), 308);
  }

  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const pathname = request.nextUrl.pathname;
  const isAdminRoute = pathname.startsWith("/admin");
  const isManagerRoute = pathname.startsWith("/manager");
  const isEmployeeRoute = pathname.startsWith("/employee");
  const isGuestRoute = pathname.startsWith("/guest");
  const isProtectedRoute =
    isAdminRoute || isManagerRoute || isEmployeeRoute || isGuestRoute;

  const isApiRoute = pathname.startsWith("/api/v1/");
  if (isApiRoute) {
    response.headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
  }

  const allCookies = request.cookies.getAll();
  const hasAuthCookie = allCookies.some((c) => c.name.startsWith("sb-"));
  const parsedSession = hasAuthCookie ? parseSessionFromCookies(allCookies) : null;

  // Skip remote auth checks on public pages and unauthenticated API probes (e.g. /api/v1/health).
  // For authenticated `/api/v1/*` requests, skip redundant remote `getUser()` when the JWT still has >90s left.
  if (!isProtectedRoute) {
    if (!isApiRoute || !hasAuthCookie || parsedSession?.isFresh) {
      return response;
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  const hasSupabase =
    Boolean(supabaseUrl) && !supabaseUrl.includes("your-project-ref");

  // Fail-closed: If Supabase configuration is missing, protected routes MUST NOT be accessible
  if (!hasSupabase) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("error", "database_unreachable");
    return NextResponse.redirect(loginUrl);
  }

  // Fast L1 cache lookup for already-verified fresh access tokens on page/RSC navigation (<1ms)
  let tokenHash: string | undefined;
  if (isProtectedRoute && parsedSession?.isFresh && parsedSession.accessToken) {
    tokenHash = await hashAccessToken(parsedSession.accessToken);
    const cached = verifiedTokenCache.get(tokenHash);
    if (cached && cached.expiresAt > Date.now()) {
      if (!cached.emailVerified) {
        const verifyUrl = new URL("/auth/verify-email", request.url);
        verifyUrl.searchParams.set("et", await encryptStringToken(cached.email));
        return NextResponse.redirect(verifyUrl);
      }
      const redirectPath = evaluateRoleAccess(cached.role, pathname);
      if (redirectPath) {
        return NextResponse.redirect(new URL(redirectPath, request.url));
      }
      return response;
    }
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isApiRoute) {
    return response;
  }

  // Helper to preserve refreshed auth cookies on redirects
  const redirectWithCookies = (targetUrl: URL) => {
    const redirectRes = NextResponse.redirect(targetUrl);
    for (const c of response.cookies.getAll()) {
      redirectRes.cookies.set(c);
    }
    return redirectRes;
  };

  // 1. Unauthenticated users cannot access protected workspace routes
  if (isProtectedRoute && !user) {
    const loginUrl = new URL("/login", request.url);
    const nextToken = await encryptRedirectTarget(pathname);
    loginUrl.searchParams.set("next_token", nextToken);
    return redirectWithCookies(loginUrl);
  }

  if (user) {
    // ── Email verification enforcement ──
    const isEmailVerified = Boolean(user.email_confirmed_at);
    if (isProtectedRoute && !isEmailVerified) {
      const verifyUrl = new URL("/auth/verify-email", request.url);
      verifyUrl.searchParams.set("et", await encryptStringToken(user.email || ""));
      return redirectWithCookies(verifyUrl);
    }

    let role =
      (user.app_metadata?.role as string) ||
      (user.user_metadata?.role as string) ||
      null;

    if (!role) {
      try {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", user.id)
          .maybeSingle();

        if (profile?.role) {
          role = profile.role as string;
        } else {
          // Principle of least privilege: default to employee, never escalate
          role = "employee";
        }
      } catch {
        role = "employee";
      }
    }

    // Cache verified token claims briefly (20s) to make sidebar navigations sub-millisecond
    if (tokenHash && response.cookies.getAll().length === 0) {
      if (verifiedTokenCache.size > 500) {
        verifiedTokenCache.clear();
      }
      verifiedTokenCache.set(tokenHash, {
        role,
        emailVerified: isEmailVerified,
        email: user.email || "",
        expiresAt: Date.now() + 20_000,
      });
    }

    // 2. Strict 3-Way Cross-Role Confinement
    const redirectPath = evaluateRoleAccess(role, pathname);
    if (redirectPath) {
      return redirectWithCookies(new URL(redirectPath, request.url));
    }
  }

  if (pathname.startsWith("/api/v1/")) {
    response.headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
  }

  return response;
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/manager/:path*",
    "/employee/:path*",
    "/guest/:path*",
    "/api/v1/:path*",
  ],
};
