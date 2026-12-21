import Link from "next/link";
import { Logo } from "@/components/ui/Logo";
import { ShieldCheck, Lock, Sparkles, ArrowLeft } from "lucide-react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-x-hidden bg-[#F8FAFC] text-slate-900 dark:bg-slate-950 dark:text-white">
      {/* Subtle architectural dot-grid & soft ambient aura */}
      <div
        className="pointer-events-none fixed inset-0 opacity-[0.45] dark:opacity-[0.15]"
        style={{
          backgroundImage:
            "radial-gradient(#cbd5e1 1px, transparent 1px)",
          backgroundSize: "24px 24px",
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed -top-32 left-1/2 h-[420px] w-[780px] -translate-x-1/2 rounded-full bg-gradient-to-r from-indigo-200/50 via-sky-200/40 to-violet-200/50 blur-3xl dark:from-indigo-900/30 dark:via-primary/20 dark:to-sky-900/20"
        aria-hidden="true"
      />

      {/* Clean Top Bar */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo size="md" href="/" priority />
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-3.5 py-1.5 text-xs font-semibold text-slate-600 shadow-xs backdrop-blur transition hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Home</span>
        </Link>
      </header>

      {/* Centered Elevated Auth Card */}
      <main className="relative z-10 mx-auto my-auto w-full max-w-[500px] px-4 py-4 sm:px-6">
        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white/95 shadow-[0_20px_60px_-15px_rgba(15,23,42,0.10)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 dark:shadow-black/60">
          <div className="h-1.5 w-full bg-gradient-to-r from-indigo-600 via-primary to-sky-500" />
          <div className="px-6 py-7 sm:px-9 sm:py-9">{children}</div>
        </div>
      </main>

      {/* Minimal Trust Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-lg px-4 pb-6 pt-4 text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            256-Bit TLS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
            Multi-Tenant RLS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            Zero-Cost Pilot
          </span>
        </div>
        <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
          © {new Date().getFullYear()} TASQ-ONE Work OS
        </p>
      </footer>
    </div>
  );
}
