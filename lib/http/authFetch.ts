"use client";

import { createClient } from "@/infrastructure/supabase/supabaseClient";

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.refreshSession();
      return Boolean(!error && data?.session);
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

/**
 * Fetches an authenticated API endpoint, automatically attempting a single
 * Supabase session refresh on 401 before redirecting to /login if expired.
 */
export async function fetchWithSession(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status !== 401) {
    return res;
  }

  const refreshed = await tryRefreshSession();
  if (refreshed) {
    const retryRes = await fetch(input, init);
    if (retryRes.status !== 401) {
      return retryRes;
    }
  }

  if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace(`/login?next=${next}`);
  }

  return res;
}
