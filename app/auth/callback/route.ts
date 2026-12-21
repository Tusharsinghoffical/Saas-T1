import { NextResponse } from "next/server";
import { createClient } from "@/infrastructure/supabase/supabaseServer";
import {
  decryptRedirectTarget,
  sanitizeInternalPath,
} from "@/lib/security/urlCrypto";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const nextToken = searchParams.get("next_token");
  const rawNext = searchParams.get("next");

  const requestOrigin = new URL(request.url).origin;
  const defaultAppUrl =
    process.env.NEXT_PUBLIC_APP_URL || "https://saas-t1.tasqoneworkos.workers.dev";

  let safeOrigin = defaultAppUrl;
  try {
    const allowedHost = new URL(defaultAppUrl).host;
    const forwardedHost =
      request.headers.get("x-forwarded-host") || request.headers.get("host");
    const forwardedProto =
      request.headers.get("x-forwarded-proto") === "http" ? "http" : "https";

    if (forwardedHost && forwardedHost === allowedHost) {
      safeOrigin = `${forwardedProto}://${forwardedHost}`;
    } else if (
      process.env.NODE_ENV !== "production" &&
      (requestOrigin.startsWith("http://localhost:") ||
        requestOrigin.startsWith("http://127.0.0.1:"))
    ) {
      safeOrigin = requestOrigin;
    }
  } catch {
    safeOrigin = defaultAppUrl;
  }

  if (code) {
    const supabase = createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data.user) {
      let role =
        (data.user.app_metadata?.role as string) ||
        (data.user.user_metadata?.role as string);

      if (!role) {
        const { data: profileData } = await supabase
          .from("profiles")
          .select("role")
          .eq("id", data.user.id)
          .maybeSingle();

        const profile = profileData as { role?: string } | null;
        if (profile?.role) {
          role = profile.role;
        }
      }

      const type = searchParams.get("type");
      if (type === "invite" || type === "recovery") {
        return NextResponse.redirect(`${safeOrigin}/accept-invite`);
      }

      const decryptedNext = await decryptRedirectTarget(nextToken);
      let targetPath =
        decryptedNext ||
        sanitizeInternalPath(rawNext, "/admin/dashboard");

      const roleDefault =
        role === "admin"
          ? "/admin/dashboard"
          : role === "manager"
            ? "/manager/dashboard"
            : role === "guest"
              ? "/guest/dashboard"
              : "/employee/dashboard";

      if (targetPath === "/admin/dashboard") {
        targetPath = roleDefault;
      } else if (role === "guest" && !targetPath.startsWith("/guest")) {
        targetPath = "/guest/dashboard";
      } else if (role === "employee" && (targetPath.startsWith("/admin") || targetPath.startsWith("/manager") || targetPath.startsWith("/guest"))) {
        targetPath = "/employee/dashboard";
      } else if (role === "manager" && (targetPath.startsWith("/admin") || targetPath.startsWith("/employee") || targetPath.startsWith("/guest"))) {
        targetPath = "/manager/dashboard";
      }

      return NextResponse.redirect(`${safeOrigin}${targetPath}`);
    }
  }

  return NextResponse.redirect(
    `${safeOrigin}/login?error=Authentication%20failed`
  );
}
