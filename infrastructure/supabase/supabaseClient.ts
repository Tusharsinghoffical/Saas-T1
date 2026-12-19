import { createBrowserClient } from "@supabase/ssr";
import { Database } from "./database.types";

let browserClient: ReturnType<typeof createBrowserClient<Database>> | null = null;

/**
 * Creates or returns the singleton Supabase browser client so all components
 * share one auth session and one Realtime WebSocket connection per tab.
 */
export function createClient() {
  if (typeof window !== "undefined" && browserClient) {
    return browserClient;
  }

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const supabaseAnonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ""
  ).trim();

  const client = createBrowserClient<Database>(supabaseUrl, supabaseAnonKey);
  if (typeof window !== "undefined") {
    browserClient = client;
  }
  return client;
}

/**
 * Defers subscribing a Supabase Realtime channel slightly so React StrictMode
 * double-mounts and rapid route switches do not open and abort WebSocket
 * handshakes mid-load. Delayed channel removal also keeps the singleton
 * socket alive across normal client-side route transitions.
 */
export function subscribeRealtimeChannel(
  setup: (supabase: ReturnType<typeof createClient>) => any,
  delayMs: number = 150
): () => void {
  if (typeof window === "undefined") return () => {};
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  if (!supabaseUrl || supabaseUrl.includes("your-project-ref")) {
    return () => {};
  }

  let active = true;
  let channel: any = null;
  const supabase = createClient();

  const timer = setTimeout(() => {
    if (!active) return;
    try {
      channel = setup(supabase);
    } catch {
      // Non-fatal in offline/restricted environments
    }
  }, delayMs);

  return () => {
    active = false;
    clearTimeout(timer);
    if (channel) {
      const ch = channel;
      channel = null;
      setTimeout(() => {
        try {
          supabase.removeChannel(ch);
        } catch {}
      }, 250);
    }
  };
}
