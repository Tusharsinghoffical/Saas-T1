import {
  createClient,
  createServerDbClient,
} from "@/infrastructure/supabase/supabaseServer";
import { UserRole } from "@/infrastructure/supabase/database.types";
import { RequestContext } from "@/shared/types/context";
import {
  UnauthorizedError,
  ForbiddenError,
  DomainError,
} from "@/shared/errors/domainErrors";
import { NextResponse } from "next/server";

export { type RequestContext };

export class AuthError extends DomainError {
  constructor(
    message: string,
    public statusCode: number = 401
  ) {
    super(message, statusCode);
    this.name = "AuthError";
  }
}

// In-memory cache for resolved user contexts (15s TTL) to prevent hammering Supabase auth on parallel requests
const authContextCache = new Map<
  string,
  { context: RequestContext; expiresAt: number; tokenHash?: string }
>();
const tokenToUserCache = new Map<string, { userId: string; expiresAt: number }>();

async function hashAccessToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function invalidateAuthCache(userId?: string) {
  if (userId) {
    authContextCache.delete(userId);
    for (const [hash, entry] of tokenToUserCache.entries()) {
      if (entry.userId === userId) {
        tokenToUserCache.delete(hash);
      }
    }
  } else {
    authContextCache.clear();
    tokenToUserCache.clear();
  }
}

/**
 * Validates that the requesting user is authenticated and retrieves
 * their org_id and role from the Supabase JWT claims or profile.
 */
export async function requireAuth(): Promise<RequestContext> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const hasSupabase =
    Boolean(supabaseUrl) && !supabaseUrl.includes("your-project-ref");

  if (!hasSupabase) {
    throw new UnauthorizedError(
      "Authentication required: Supabase configuration missing."
    );
  }

  const supabase = createClient();
  let tokenHash: string | undefined;

  // Reuse verified context when the exact same access_token was verified within the last 10s
  if (typeof supabase.auth.getSession === "function") {
    try {
      const sessionRes = await supabase.auth.getSession();
      const accessToken = sessionRes?.data?.session?.access_token;
      const expiresAtSec = sessionRes?.data?.session?.expires_at;
      const notExpired =
        typeof expiresAtSec !== "number" ||
        expiresAtSec > Math.floor(Date.now() / 1000) + 15;
      if (accessToken && notExpired) {
        tokenHash = await hashAccessToken(accessToken);
        const tokenEntry = tokenToUserCache.get(tokenHash);
        const now = Date.now();
        if (tokenEntry && tokenEntry.expiresAt > now) {
          const cachedByToken = authContextCache.get(tokenEntry.userId);
          if (
            cachedByToken &&
            cachedByToken.expiresAt > now &&
            cachedByToken.tokenHash === tokenHash
          ) {
            return cachedByToken.context;
          }
        }
      }
    } catch {
      // Fall through to remote auth verification
    }
  }

  let {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    try {
      const refreshed = await supabase.auth.refreshSession();
      if (!refreshed.error && refreshed.data?.user) {
        user = refreshed.data.user;
        error = null;
        if (refreshed.data.session?.access_token) {
          tokenHash = await hashAccessToken(refreshed.data.session.access_token);
        }
      }
    } catch {
      // Ignore refresh errors and fail closed below
    }
  }

  if (error || !user) {
    throw new UnauthorizedError("Authentication required.");
  }

  // Fast L1 Memory Cache Check (0ms)
  const cached = authContextCache.get(user.id);
  if (cached && cached.expiresAt > Date.now()) {
    if (tokenHash && !cached.tokenHash) {
      cached.tokenHash = tokenHash;
      tokenToUserCache.set(tokenHash, {
        userId: user.id,
        expiresAt: Math.min(cached.expiresAt, Date.now() + 10_000),
      });
    }
    return cached.context;
  }

  // 1. Extract custom claims injected by Auth Hook
  let orgId =
    (user.app_metadata?.org_id as string) ||
    (user.user_metadata?.org_id as string);

  let role = ((user.app_metadata?.role as string) ||
    (user.user_metadata?.role as string) ||
    null) as UserRole | null;

  // 2. Fallback to profiles table via regular client
  if (!orgId || !role) {
    const { data } = await supabase
      .from("profiles")
      .select("org_id, role, deleted_at")
      .eq("id", user.id)
      .maybeSingle();

    const profile = data as { org_id?: string; role?: string; deleted_at?: string | null } | null;
    if (profile?.deleted_at) {
      throw new ForbiddenError("Your account has been deactivated.");
    }
    if (profile?.org_id) {
      orgId = profile.org_id;
    }
    if (profile?.role) {
      role = profile.role as UserRole;
    }
  }

  // 3. Fallback to DB Client (service role when available, else RLS client)
  if (!orgId || !role) {
    try {
      const adminClient = createServerDbClient();
      const { data: prof } = await (adminClient.from("profiles") as any)
        .select("org_id, role, deleted_at")
        .eq("id", user.id)
        .maybeSingle();

      if (prof?.deleted_at) {
        throw new ForbiddenError("Your account has been deactivated.");
      }
      if (prof?.org_id) {
        orgId = prof.org_id;
      }
      if (prof?.role) {
        role = prof.role as UserRole;
      }
    } catch (adminErr) {
      if (adminErr instanceof ForbiddenError) throw adminErr;
      console.error("[requireAuth] Admin fallback lookup failed:", adminErr);
    }
  }

  if (!role) {
    throw new ForbiddenError(
      "Forbidden: User profile is unassigned or role could not be verified."
    );
  }

  if (!orgId && role !== "guest") {
    // If role is verified (non-guest) but org_id is unassigned, link to primary organization
    try {
      const adminClient = createServerDbClient();
      const { data: primaryOrg } = await (
        adminClient.from("organizations") as any
      )
        .select("id")
        .limit(1)
        .maybeSingle();

      if (primaryOrg?.id) {
        orgId = primaryOrg.id;
        await (adminClient.from("profiles") as any)
          .update({ org_id: orgId })
          .eq("id", user.id);
      }
    } catch (healErr) {
      console.warn("[requireAuth] Org link warning:", healErr);
    }
  }

  if (!orgId) {
    throw new ForbiddenError(
      "Forbidden: Organization membership could not be verified. Please contact your administrator."
    );
  }

  const context: RequestContext = {
    userId: user.id,
    orgId,
    role,
    email: user.email || "",
  };

  // Cache for 15 seconds to eliminate repeated DB lookups on parallel requests (token shortcut bounded to 10s)
  const now = Date.now();
  const contextExpiresAt = now + 15000;
  authContextCache.set(user.id, {
    context,
    expiresAt: contextExpiresAt,
    tokenHash,
  });
  if (tokenHash) {
    tokenToUserCache.set(tokenHash, {
      userId: user.id,
      expiresAt: now + 10000,
    });
  }

  return context;
}

export function assertAllowedRole(
  authContext: RequestContext,
  allowedRoles: UserRole[]
): void {
  if (!allowedRoles.includes(authContext.role)) {
    throw new ForbiddenError(
      `Forbidden: Action requires one of [${allowedRoles.join(", ")}] roles. Current role: ${authContext.role}`
    );
  }
}

/**
 * Enforces Role-Based Access Control (RBAC) on API route handlers.
 * Throws 403 if the user's role is not included in allowedRoles.
 */
export async function requireRole(
  allowedRoles: UserRole[]
): Promise<RequestContext> {
  const authContext = await requireAuth();
  assertAllowedRole(authContext, allowedRoles);
  return authContext;
}

/**
 * SECURITY FIX (FAIL 4.1): Sanitizes API error responses.
 *
 * Problem: The previous catch-all returned raw `(error as Error)?.message`
 * which exposes Postgres table/column names, constraint violations, Supabase
 * error codes, and internal stack paths in production responses.
 *
 * Fix: DomainErrors (business-layer, intentionally user-visible) are passed
 * through verbatim. All other errors (DB, network, runtime) are hidden behind
 * a generic "Internal server error" in production. The full error is always
 * written to server-side console for ops visibility (structured log pickup).
 *
 * In development (NODE_ENV !== "production") the original message is included
 * in an `_debug` field for easier troubleshooting.
 */
export function handleAuthError(error: unknown) {
  if (
    (error as any)?.digest === "DYNAMIC_SERVER_USAGE" ||
    (error as any)?.message?.includes("DYNAMIC_SERVER_USAGE")
  ) {
    throw error;
  }

  const err = error as any;
  const isDomainError =
    error instanceof DomainError ||
    err?.name === "DomainError" ||
    err?.name === "ValidationError" ||
    err?.name === "UnauthorizedError" ||
    err?.name === "ForbiddenError" ||
    err?.name === "NotFoundError" ||
    err?.name === "RateLimitError";

  if (
    isDomainError ||
    (typeof err?.statusCode === "number" &&
      err.statusCode >= 400 &&
      err.statusCode < 500)
  ) {
    return NextResponse.json(
      {
        success: false,
        error: err.message || "Request validation failed.",
        ...(err.details ? { details: err.details } : {}),
      },
      { status: err.statusCode || 400 }
    );
  }

  // Infrastructure / runtime errors: log full detail server-side only
  console.error("[handleAuthError] Unhandled internal error:", error);

  const isProd = process.env.NODE_ENV === "production";

  return NextResponse.json(
    {
      success: false,
      error: isProd
        ? "Internal server error. Please contact support."
        : err?.message || "Internal server error. Please contact support.",
      ...(isProd ? {} : { _debug: err?.message }),
    },
    { status: 500 }
  );
}
