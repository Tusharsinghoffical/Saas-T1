import React from "react";
import { SITE_URL } from "@/lib/seo/siteUrl";

export function GlobalStructuredData() {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: "TASQ-ONE",
        url: SITE_URL,
        logo: `${SITE_URL}/icon-512.png`,
        email: "tasqoneworkos@gmail.com",
        founder: {
          "@type": "Person",
          name: "Tushar Singh",
          url: "https://codewithtushar.me",
        },
        sameAs: ["https://codewithtushar.me"],
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: "TASQ-ONE — Affordable AI-Powered Business Management & Collaboration Platform",
        description:
          "All-in-one affordable alternative to Slack and Atlassian for startups, small businesses, and freelancers.",
        inLanguage: ["en", "hi"],
        publisher: { "@id": `${SITE_URL}/#organization` },
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${SITE_URL}/#software`,
        name: "TASQ-ONE Work OS",
        applicationCategory: "BusinessApplication",
        applicationSubCategory: "Project Management, Team Collaboration & AI Work OS",
        operatingSystem: "Web, Windows, macOS, Android, iOS",
        url: SITE_URL,
        image: `${SITE_URL}/og-image.png`,
        inLanguage: ["en", "hi"],
        description:
          "TASQ-ONE is an affordable, AI-powered multi-tenant business management and team collaboration platform—an all-in-one alternative to Slack and Atlassian combining Kanban project tracking, team chat, AI task decomposition, RBAC, and PostgreSQL Row-Level Security.",
        featureList: [
          "Team communication and collaboration channels with @mentions",
          "Project and task management with Kanban boards and workflow tracking",
          "AI-powered task generation and project decomposition",
          "Multi-tenant SaaS architecture with PostgreSQL Row-Level Security (RLS)",
          "Role-Based Access Control (RBAC) for Admins, Managers, HR, and Employees",
          "Notes, Docs, Private Quick Calls, Team Reports, and Help Desk",
        ],
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "INR",
          availability: "https://schema.org/InStock",
        },
        creator: {
          "@type": "Person",
          name: "Tushar Singh",
          url: "https://codewithtushar.me",
        },
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(graph) }}
    />
  );
}
