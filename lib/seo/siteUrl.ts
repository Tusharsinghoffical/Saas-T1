const rawEnvUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

/**
 * Canonical public production URL.
 * Guards against local dev NEXT_PUBLIC_APP_URL values leaking into OG, sitemap, or JSON-LD tags.
 */
export const SITE_URL =
  rawEnvUrl && !rawEnvUrl.includes("localhost") && !rawEnvUrl.includes("127.0.0.1")
    ? rawEnvUrl.replace(/\/+$/, "")
    : "https://saas-t1.tasqoneworkos.workers.dev";
