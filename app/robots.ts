import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo/siteUrl";

export default function robots(): MetadataRoute.Robots {
  const disallowed = ["/admin/", "/manager/", "/employee/", "/api/"];

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/llms.txt", "/llms-full.txt"],
        disallow: disallowed,
      },
      {
        userAgent: [
          "Googlebot",
          "Bingbot",
          "LinkedInBot",
          "GPTBot",
          "OAI-SearchBot",
          "ChatGPT-User",
          "PerplexityBot",
          "ClaudeBot",
          "anthropic-ai",
          "Google-Extended",
          "Applebot-Extended",
          "CCBot",
        ],
        allow: ["/", "/llms.txt", "/llms-full.txt"],
        disallow: disallowed,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
