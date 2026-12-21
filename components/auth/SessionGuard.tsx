"use client";

import { useEffect } from "react";
import { createClient } from "@/infrastructure/supabase/supabaseClient";

/**
 * Keeps Supabase browser session active and cleanly redirects to /login
 * if the session signs out or expires across tabs.
 */
export function SessionGuard() {
  useEffect(() => {
    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT" && typeof window !== "undefined") {
        if (!window.location.pathname.startsWith("/login")) {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.replace(`/login?next=${next}`);
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  return null;
}
