"use client";

import { createClient } from "@/infrastructure/supabase/supabaseClient";
import { sanitizeInternalPath } from "@/lib/security/urlCrypto";

/**
 * Shared client-side sign-out helper.
 * Clears Supabase browser cookies/session, local cooldown state, and hits
 * the server logout route without importing server actions.
 */
export async function performClientSignOut(redirectTo: string = "/"): Promise<void> {
  const safeRedirect = sanitizeInternalPath(redirectTo, "/");
  try {
    const supabase = createClient();
    await supabase.auth.signOut().catch(() => {});
    await fetch("/api/v1/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    }).catch(() => {});
    try {
      sessionStorage.removeItem("tasq_login_attempts");
      sessionStorage.removeItem("tasq_login_lockout_until");
      sessionStorage.removeItem("tasqone_signup_cooldown");
    } catch {}
  } catch {
    // Best-effort logout
  } finally {
    window.location.href = safeRedirect;
  }
}
