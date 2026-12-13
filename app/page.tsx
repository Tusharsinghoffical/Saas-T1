"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Bot,
  Briefcase,
  Check,
  ChevronDown,
  Clock,
  FileText,
  FolderKanban,
  LifeBuoy,
  MessageSquare,
  Search,
  Sparkles,
  UserCheck,
  Users,
  Video,
  Zap,
} from "lucide-react";
import { MarketingNav } from "@/components/marketing/MarketingNav";
import { MarketingFooter } from "@/components/marketing/MarketingFooter";

type RoleKey = "admin" | "manager" | "hr" | "employee";

const ROLE_EXPERIENCE: Record<
  RoleKey,
  {
    label: string;
    headline: string;
    bullets: string[];
    routeHint: string;
    accent: string;
  }
> = {
  admin: {
    label: "Admin",
    headline: "Full control over teams, activity history, reports, and modules",
    bullets: [
      "Manage People & Access and assign managers or squads",
      "Monitor live productivity, completion rates, and activity logs",
      "Turn modules on or off per company in Settings",
    ],
    routeHint: "/admin/dashboard",
    accent: "from-indigo-600 to-violet-600",
  },
  manager: {
    label: "Manager",
    headline: "Run sprints, balance team workload, and track delivery speed",
    bullets: [
      "View Burndown, Burnup, Sprint Velocity, and 7-Day Flow",
      "Reassign tasks across team members with full audit context",
      "Review progress across Board, List, Calendar, and Timeline",
    ],
    routeHint: "/manager/dashboard",
    accent: "from-emerald-600 to-teal-600",
  },
  hr: {
    label: "HR",
    headline: "Keep people, onboarding help desk, and team updates organized",
    bullets: [
      "Track team directory, designations, and departments in real time",
      "Handle employee Help Desk tickets with clear SLA timers",
      "Share company guides and SOPs inside Notes & Docs",
    ],
    routeHint: "/manager/team",
    accent: "from-violet-600 to-fuchsia-600",
  },
  employee: {
    label: "Employee",
    headline: "Stay focused on your daily queue without extra clutter",
    bullets: [
      "See only tasks assigned to you and update status in one click",
      "Find Anything searches strictly within your own tasks, docs & chats",
      "Update My Profile once and sync across the whole workspace",
    ],
    routeHint: "/employee/dashboard",
    accent: "from-sky-600 to-indigo-600",
  },
};

const BENTO_FEATURES = [
  {
    span: "lg:col-span-2",
    badge: "Live",
    title: "Projects, Sprints & Multi-View Boards",
    desc: "Switch effortlessly between Kanban Board, List, Calendar, and 30-day Timeline views. Track assignees, due dates, and comments in real time.",
    icon: FolderKanban,
    tone: "bg-indigo-50 text-indigo-600 border-indigo-200",
  },
  {
    span: "",
    badge: "Live",
    title: "Team Chat & @Mentions",
    desc: "Channels and direct messages with #hashtags and targeted @mentions so only tagged teammates get alerted.",
    icon: MessageSquare,
    tone: "bg-violet-50 text-violet-600 border-violet-200",
  },
  {
    span: "",
    badge: "Live",
    title: "Private Quick Calls",
    desc: "Live peer-to-peer audio calls and auto-deleting voice clips with zero server recording or AI scanning.",
    icon: Video,
    tone: "bg-rose-50 text-rose-600 border-rose-200",
  },
  {
    span: "lg:col-span-2",
    badge: "Live",
    title: "AI Helper & Role-Scoped Find Anything",
    desc: "Ask questions across your permitted tasks, docs, and chats, generate daily standup summaries, build smart filters, or turn any message into a task.",
    icon: Bot,
    tone: "bg-fuchsia-50 text-fuchsia-600 border-fuchsia-200",
  },
  {
    span: "",
    badge: "Live",
    title: "Notes & Docs",
    desc: "Shared spaces, rich pages, version history, inline comments, and whiteboards.",
    icon: FileText,
    tone: "bg-teal-50 text-teal-600 border-teal-200",
  },
  {
    span: "",
    badge: "Live",
    title: "Team Reports",
    desc: "Burndown, Burnup, Sprint Velocity, Cumulative Flow, workload, and CSV export.",
    icon: BarChart3,
    tone: "bg-emerald-50 text-emerald-600 border-emerald-200",
  },
  {
    span: "",
    badge: "Live",
    title: "Help Desk",
    desc: "Support queues, SLA timers, and live ticket replies for IT, HR, and Managers.",
    icon: LifeBuoy,
    tone: "bg-cyan-50 text-cyan-600 border-cyan-200",
  },
  {
    span: "lg:col-span-3",
    badge: "Coming Soon",
    title: "Rules & Connected Apps",
    desc: "Automated trigger-action rules, scoped API keys, webhooks, and external app integrations are coming soon.",
    icon: Zap,
    tone: "bg-amber-50 text-amber-600 border-amber-200",
  },
];

const FAQS = [
  {
    q: "How is each company's workspace kept separate?",
    a: "Every company's data is isolated at the database level so members only ever access their own organization's tasks, docs, and messages.",
  },
  {
    q: "What changes when I update My Profile?",
    a: "Saving your name, email, designation, phone, department, or bio updates PostgreSQL and Auth immediately and syncs across your sidebar, header, and team directory.",
  },
  {
    q: "Can Employees see Admin tools or other people's private tasks?",
    a: "No. Every portal and search result is tailored by role—Employees only see their own assigned work, accessible channels, and shared docs.",
  },
  {
    q: "Are Quick Calls or voice clips recorded?",
    a: "Never. Quick Calls run peer-to-peer with zero server recording, and voice clips auto-delete after playback or expiry.",
  },
];

export default function HomePage() {
  const [selectedRole, setSelectedRole] = useState<RoleKey>("admin");
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const activeRole = ROLE_EXPERIENCE[selectedRole];

  return (
    <div className="min-h-screen overflow-x-clip bg-white text-slate-900 selection:bg-indigo-500/20">
      <MarketingNav />

      {/* 1. SPLIT ASYMMETRIC HERO */}
      <section className="relative border-b border-slate-200/80 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-indigo-100/60 via-white to-slate-50 pt-12 pb-16 sm:pt-20 sm:pb-24">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8">
          {/* Left Column */}
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-white px-3.5 py-1.5 text-xs font-bold text-indigo-700 shadow-xs">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>TASQ-ONE v3.0 • Unified Team Work OS</span>
            </div>

            <h1 className="text-3xl font-black tracking-tight text-slate-950 sm:text-5xl lg:leading-[1.1]">
              One calm workspace for{" "}
              <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-sky-600 bg-clip-text text-transparent">
                tasks, chat, docs &amp; AI
              </span>
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base">
              Replace scattered chats and spreadsheets with role-ready portals for Admins, Managers,
              HR, and Employees—synced live across desktop and mobile.
            </p>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                href="/signup"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-slate-950 px-7 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-indigo-600 active:scale-[0.98]"
              >
                <span>Start Free Workspace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 bg-white px-7 py-3.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
              >
                <span>Sign In</span>
              </Link>
              <Link
                href="/features"
                className="inline-flex items-center justify-center px-3 py-2 text-sm font-semibold text-indigo-700 hover:underline"
              >
                All Features →
              </Link>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-emerald-600" /> Instant Profile &amp; Task Sync
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-emerald-600" /> Role-Scoped Search
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-emerald-600" /> Private P2P Calls
              </span>
            </div>
          </div>

          {/* Right Column: Live Interactive Workspace Card */}
          <div className="lg:col-span-6">
            <div className="rounded-3xl border border-slate-200/90 bg-white p-4 shadow-2xl shadow-indigo-950/10 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                  <span className="ml-2 text-xs font-bold text-slate-700">Live Role Switcher</span>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Live Sync
                </span>
              </div>

              {/* Role Selector Pills */}
              <div className="mt-4 grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1">
                {(Object.keys(ROLE_EXPERIENCE) as RoleKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedRole(key)}
                    className={`cursor-pointer rounded-lg py-2 text-xs font-bold transition ${
                      selectedRole === key
                        ? "bg-white text-indigo-700 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {ROLE_EXPERIENCE[key].label}
                  </button>
                ))}
              </div>

              {/* Active Role Preview Body */}
              <div className="mt-4 space-y-4 rounded-2xl border border-slate-100 bg-slate-50/80 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r ${activeRole.accent} px-3 py-1 text-[11px] font-bold text-white`}
                  >
                    <Briefcase className="h-3 w-3" />
                    {activeRole.label} Portal
                  </span>
                  <code className="rounded bg-white px-2 py-0.5 text-[11px] font-mono text-slate-500 border border-slate-200">
                    {activeRole.routeHint}
                  </code>
                </div>

                <h3 className="text-base font-bold text-slate-900">{activeRole.headline}</h3>

                <ul className="space-y-2 text-xs text-slate-600">
                  {activeRole.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>

                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                    <p className="text-[10px] font-semibold text-slate-400">SEARCH</p>
                    <p className="text-xs font-bold text-slate-900 mt-0.5">Role-Scoped</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                    <p className="text-[10px] font-semibold text-slate-400">PROFILE</p>
                    <p className="text-xs font-bold text-slate-900 mt-0.5">Global Sync</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                    <p className="text-[10px] font-semibold text-slate-400">CALLS</p>
                    <p className="text-xs font-bold text-slate-900 mt-0.5">P2P Private</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. HOW IT WORKS (3-STEP HORIZONTAL STRIP) */}
      <section className="border-b border-slate-200/80 bg-slate-50 py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                step: "01",
                title: "Set Up Your Team in Seconds",
                desc: "Add Admins, Managers, HR, and Employees—everyone automatically gets a clean portal tailored to their role.",
                icon: Users,
              },
              {
                step: "02",
                title: "Work Together in Real Time",
                desc: "Track tasks across 4 views, discuss in channels with @mentions, write docs, and hop into private Quick Calls.",
                icon: Search,
              },
              {
                step: "03",
                title: "Measure Progress & Stay Aligned",
                desc: "Use AI Helper for quick answers and summaries, and check Burndown, Burnup, and Velocity inside Team Reports.",
                icon: BarChart3,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-950 text-xs font-black text-white">
                    {item.step}
                  </div>
                  <div>
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                      <Icon className="h-4 w-4 text-indigo-600" />
                      {item.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. BENTO GRID MODULES */}
      <section className="py-16 sm:py-22">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                Modular Workspace
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
                Built for Real Daily Work
              </h2>
            </div>
            <Link
              href="/features"
              className="text-xs font-bold text-indigo-600 hover:underline sm:text-sm"
            >
              See full feature breakdown →
            </Link>
          </div>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {BENTO_FEATURES.map((f) => {
              const Icon = f.icon;
              return (
                <div
                  key={f.title}
                  className={`rounded-2xl border border-slate-200 bg-slate-50/70 p-6 transition hover:border-indigo-300 hover:bg-white hover:shadow-md ${f.span}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${f.tone}`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        f.badge === "Coming Soon"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {f.badge === "Coming Soon" && <Clock className="h-3 w-3" />}
                      {f.badge}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-bold text-slate-900">{f.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. BEFORE VS WITH TASQ-ONE + FAQ TWO-COLUMN */}
      <section className="border-t border-slate-200/80 bg-slate-50 py-16 sm:py-20">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          {/* Left: Comparison */}
          <div className="space-y-4 lg:col-span-5">
            <h2 className="text-2xl font-black tracking-tight text-slate-950">
              Why Teams Switch to TASQ-ONE
            </h2>
            <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
              Stop jumping between five separate apps just to assign work, send an update, and check
              progress.
            </p>
            <div className="space-y-3 pt-2">
              <div className="rounded-2xl border border-rose-200/80 bg-white p-4 text-xs">
                <p className="font-bold text-rose-700">Without TASQ-ONE</p>
                <p className="mt-1 text-slate-600">
                  Tasks lost in WhatsApp threads, outdated spreadsheets, and everyone seeing
                  cluttered menus they don&apos;t use.
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-white p-4 text-xs shadow-xs">
                <p className="font-bold text-emerald-700">With TASQ-ONE</p>
                <p className="mt-1 text-slate-600">
                  One sticky-sidebar workspace with role-specific tools, targeted notifications,
                  live profile sync, and clear team reports.
                </p>
              </div>
            </div>
          </div>

          {/* Right: FAQ Accordion */}
          <div className="space-y-3 lg:col-span-7">
            <h3 className="text-lg font-bold text-slate-900">Common Questions</h3>
            {FAQS.map((faq, idx) => (
              <div
                key={faq.q}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 p-4 text-left text-xs font-bold text-slate-900 transition hover:text-indigo-600 sm:text-sm"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                      openFaq === idx ? "rotate-180 text-indigo-600" : ""
                    }`}
                  />
                </button>
                {openFaq === idx && (
                  <div className="border-t border-slate-100 px-4 pb-4 pt-3 text-xs leading-relaxed text-slate-600">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. LIGHT HIGH-CONTRAST FINAL CTA */}
      <section className="py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-sky-50 p-8 shadow-sm sm:flex-row sm:items-center sm:p-12">
            <div className="space-y-2 max-w-xl">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                <UserCheck className="h-4 w-4" /> Ready in under 60 seconds
              </span>
              <h2 className="text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
                Launch Your Workspace Today
              </h2>
              <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
                Create your organization, invite your team, and start tracking tasks, chat, docs,
                and reports from one unified portal.
              </p>
            </div>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <Link
                href="/signup"
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-7 py-3.5 text-sm font-bold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-700"
              >
                <span>Get Started Free</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-2xl border border-slate-300 bg-white px-6 py-3.5 text-sm font-bold text-slate-800 transition hover:bg-slate-50"
              >
                Sign In
              </Link>
            </div>
          </div>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
}
