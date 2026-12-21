import { Logo } from "@/components/ui/Logo";
import {
  ShieldCheck,
  Lock,
  Sparkles,
  CheckCircle2,
  Layers,
  Zap,
} from "lucide-react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen flex-col bg-gradient-to-br from-slate-50 via-white to-indigo-50/40 text-slate-900 dark:from-slate-950 dark:via-slate-950 dark:to-indigo-950/30 dark:text-white lg:grid lg:grid-cols-12">
      {/* Left Brand & Security Panel (Desktop) */}
      <aside className="relative hidden overflow-hidden bg-slate-950 px-10 py-12 text-white lg:col-span-5 lg:flex lg:flex-col lg:justify-between xl:px-14">
        <div
          className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 rounded-full bg-indigo-600/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-primary/20 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <div className="inline-flex items-center rounded-2xl bg-white px-4 py-2.5 shadow-lg shadow-black/25">
            <Logo size="lg" href="/" priority />
          </div>
          <div className="mt-8 inline-flex items-center gap-2 rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-1 text-xs font-semibold text-indigo-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Enterprise Multi-Tenant Work OS</span>
          </div>
          <h1 className="mt-5 text-3xl font-black leading-tight tracking-tight text-white xl:text-4xl">
            One isolated workspace for tasks, chat, docs &amp; AI execution.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-400">
            Engineered with PostgreSQL Row-Level Security, AES-256-GCM encrypted
            redirect tokens, and role-confined portals for Admins, Managers, and
            Teams.
          </p>

          <ul className="mt-8 space-y-3.5 text-xs font-medium text-slate-300">
            <li className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
              </span>
              <span>Strict per-organization database isolation (RLS)</span>
            </li>
            <li className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-400">
                <Layers className="h-4 w-4" />
              </span>
              <span>Projects, Kanban, Team Chat, Wiki Docs &amp; Service Desk</span>
            </li>
            <li className="flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                <Zap className="h-4 w-4" />
              </span>
              <span>Sub-second AI Copilot &amp; automated rate-limit protection</span>
            </li>
          </ul>
        </div>

        <div className="relative z-10 border-t border-slate-800/80 pt-6 text-xs text-slate-400">
          © {new Date().getFullYear()} TASQ-ONE Work OS · Zero-Trust Tenant Architecture
        </div>
      </aside>

      {/* Right Auth Form Column */}
      <div className="relative flex flex-1 flex-col justify-between px-4 py-6 sm:px-8 sm:py-10 lg:col-span-7 lg:px-12">
        {/* Mobile Header / Logo */}
        <div className="relative z-10 mb-4 flex justify-center lg:hidden">
          <Logo size="md" href="/" priority />
        </div>

        {/* Main Auth Card */}
        <div className="relative z-10 my-auto mx-auto w-full max-w-lg">
          <div className="rounded-3xl border border-slate-200/90 bg-white/95 px-6 py-7 shadow-2xl shadow-slate-900/5 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-black/50 sm:px-10 sm:py-9">
            {children}
          </div>
        </div>

        {/* Trust & Security Badges Footer */}
        <div className="relative z-10 mx-auto w-full max-w-lg pt-6 text-center">
          <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] font-semibold text-slate-500 dark:text-slate-400 sm:gap-6">
            <div className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>256-Bit TLS Security</span>
            </div>
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
              <span>Multi-Tenant RLS Isolated</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              <span>Zero-Cost Pilot Mode</span>
            </div>
          </div>
          <div className="mt-2.5 text-[11px] text-slate-400 dark:text-slate-500 lg:hidden">
            © {new Date().getFullYear()} TASQ-ONE Work OS. All rights reserved.
          </div>
        </div>
      </div>
    </div>
  );
}
