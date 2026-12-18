import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { PwaInstallPrompt } from "@/components/pwa/PwaInstallPrompt";
import { AnalyticsProvider } from "@/components/analytics/AnalyticsProvider";
import { GlobalStructuredData } from "@/components/seo/StructuredData";
import { SITE_URL } from "@/lib/seo/siteUrl";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
  preload: false,
});

export const viewport: Viewport = {
  themeColor: "#4F46E5",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  alternates: {
    canonical: "/",
  },
  title: {
    default: "TASQ-ONE | Affordable Alternative to Slack & Atlassian — AI Work OS",
    template: "%s | TASQ-ONE",
  },
  description:
    "TASQ-ONE is an affordable AI-powered business management and team collaboration platform—an all-in-one alternative to Slack and Atlassian with ~90% of core team chat, Kanban project management, AI task decomposition, RBAC, and Row-Level Security.",
  keywords: [
    "TASQ-ONE",
    "alternative of Slack",
    "Slack alternative",
    "alternative of Atlassian",
    "Atlassian alternative",
    "Jira alternative",
    "AI-powered business management platform",
    "affordable team collaboration platform",
    "AI task generation and decomposition",
    "Kanban project management",
    "multi-tenant Work OS",
    "Role-Based Access Control RBAC",
    "PostgreSQL Row-Level Security RLS",
    "team management software for startups and freelancers",
    "Slack और Jira का सस्ता विकल्प",
    "छोटे बिजनेस के लिए टीम मैनेजमेंट ऐप",
  ],
  authors: [{ name: "Tushar Singh", url: "https://codewithtushar.me" }],
  creator: "Tushar Singh",
  publisher: "TASQ-ONE",
  verification: {
    google: "iEynzvZDSUHGlZnqwk5b53KJlvxv6JEgcHZ3OjdHYHo",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "TASQ-ONE",
  },
  icons: {
    icon: "/icon-192.png",
    shortcut: "/icon-192.png",
    apple: "/icon-192.png",
  },
  openGraph: {
    title: "TASQ-ONE | Affordable Alternative to Slack & Atlassian — AI Work OS",
    description:
      "Affordable AI-powered business management and collaboration platform bringing ~90% of Slack and Atlassian capabilities into one workspace.",
    url: `${SITE_URL}/`,
    siteName: "TASQ-ONE",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: `${SITE_URL}/og-image.png`,
        width: 1200,
        height: 630,
        alt: "TASQ-ONE — Affordable AI-Powered Business Management & Collaboration Platform",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "TASQ-ONE | Affordable Alternative to Slack & Atlassian",
    description:
      "All-in-one AI-powered Work OS for startups, small businesses, and freelancers—team chat, Kanban projects, AI task decomposition, RBAC & RLS.",
    images: [`${SITE_URL}/og-image.png`],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} font-sans`}
      suppressHydrationWarning
    >
      <head>
        <link rel="manifest" href="/manifest.json" />
        <link rel="icon" href="/icon-192.png" type="image/png" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      </head>
      <body
        className="bg-background-light text-slate-900 antialiased selection:bg-primary/20 selection:text-primary"
        suppressHydrationWarning
      >
        <GlobalStructuredData />
        {children}
        <PwaInstallPrompt />
        <AnalyticsProvider />
      </body>
    </html>
  );
}
