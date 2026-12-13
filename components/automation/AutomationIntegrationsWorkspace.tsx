"use client";

import React from "react";
import Link from "next/link";
import { Zap, Key, Webhook, Plug, Clock, ArrowLeft } from "lucide-react";

interface AutomationIntegrationsWorkspaceProps {
  role: "admin" | "manager";
}

const UPCOMING_FEATURES = [
  {
    title: "Automation Rules",
    description:
      "Automatically set task priority, change status, or post updates when tasks are created or updated.",
    icon: Zap,
    adminOnly: false,
  },
  {
    title: "Public API Keys",
    description:
      "Generate scoped REST API keys with OpenAPI docs to connect external scripts and CI pipelines.",
    icon: Key,
    adminOnly: true,
  },
  {
    title: "Webhooks",
    description:
      "Send real-time task events to your servers or receive incoming webhook triggers safely.",
    icon: Webhook,
    adminOnly: true,
  },
  {
    title: "Connected Apps",
    description:
      "Connect Slack, GitHub, GitLab, Google Calendar, Figma, Google Drive, and Email-to-Task.",
    icon: Plug,
    adminOnly: true,
  },
];

export function AutomationIntegrationsWorkspace({
  role,
}: AutomationIntegrationsWorkspaceProps) {
  const isAdmin = role === "admin";
  const visibleItems = UPCOMING_FEATURES.filter((item) => !item.adminOnly || isAdmin);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-gradient-to-br from-amber-50 via-white to-indigo-50/40 dark:from-amber-950/25 dark:via-slate-900 dark:to-indigo-950/20 p-6 sm:p-8 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-950/60 px-3 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300">
              <Clock className="h-3.5 w-3.5" />
              Coming Soon
            </span>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <Zap className="h-6 w-6 text-indigo-600 dark:text-indigo-400 flex-shrink-0" />
              Rules & Connected Apps
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              We are finalizing Automation Rules, Public API Keys, Webhooks, and App Integrations for a smooth launch. This section will be unlocked soon.
            </p>
          </div>

          <Link
            href={`/${role}/dashboard`}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-5 space-y-2 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </h2>
                </div>
                <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Coming Soon
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {item.description}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
