import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { PwaInstallPrompt } from "@/components/pwa/PwaInstallPrompt";
import { AnalyticsProvider } from "@/components/analytics/AnalyticsProvider";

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
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "https://saas-t1.tasqoneworkos.workers.dev"
  ),
  title: "TASQ-ONE | All-in-One Business Workspace",
  description:
    "Affordable team collaboration, project management, team chat, docs, quick calls, and AI-powered business operations in one centralized workspace.",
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
    title: "TASQ-ONE | Business Management Platform",
    description:
      "Manage projects, teams, tasks, chat, docs, and workflows in one centralized workspace.",
    url: "https://saas-t1.tasqoneworkos.workers.dev/",
    siteName: "TASQ-ONE",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "TASQ-ONE Business Management Platform",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "TASQ-ONE | Business Management Platform",
    description:
      "Manage projects, teams, tasks, chat, docs, and workflows in one centralized workspace.",
    images: ["/og-image.png"],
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
        {children}
        <PwaInstallPrompt />
        <AnalyticsProvider />
      </body>
    </html>
  );
}
