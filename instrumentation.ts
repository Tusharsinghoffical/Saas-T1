import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    try {
      const proc = process as any;
      const dns =
        typeof proc.getBuiltinModule === "function"
          ? proc.getBuiltinModule("dns")
          : await import("node:dns");
      dns?.setDefaultResultOrder?.("ipv4first");

      // Prevent glibc/undici 4s+ AAAA DNS timeouts by defaulting unspecified lookups to IPv4
      if (process.env.FORCE_IPV4_DNS !== "false" && dns && !dns.__ipv4Patched) {
        const origLookup = dns.lookup;
        if (typeof origLookup === "function") {
          dns.lookup = function patchedLookup(
            hostname: string,
            options: any,
            callback?: any
          ) {
            if (typeof options === "function") {
              return origLookup.call(this, hostname, { family: 4 }, options);
            }
            if (options && typeof options === "object" && !options.family) {
              return origLookup.call(
                this,
                hostname,
                { ...options, family: 4 },
                callback
              );
            }
            return origLookup.call(this, hostname, options, callback);
          };
          dns.__ipv4Patched = true;
        }
      }

      const net =
        typeof proc.getBuiltinModule === "function"
          ? proc.getBuiltinModule("net")
          : await import("node:net");
      net?.setDefaultAutoSelectFamilyAttemptTimeout?.(500);
    } catch {
      // Non-Node / Workers compatibility
    }
    await import("./sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;

