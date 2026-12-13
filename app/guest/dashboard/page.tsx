"use client";

import { useState } from "react";
import { LogOut, ShieldCheck } from "lucide-react";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";
import { SessionGuard } from "@/components/auth/SessionGuard";
import { Logo } from "@/components/ui/Logo";
import { performClientSignOut } from "@/lib/auth/clientSignOut";

export default function GuestDashboardPage() {
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleSignOut = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    await performClientSignOut("/");
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <SessionGuard />
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Logo size="xs" href="/guest/dashboard" priority />
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Guest Access
            </span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isLoggingOut}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            {isLoggingOut ? "Signing out..." : "Sign Out"}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        <ChatWorkspace role="guest" />
      </main>
    </div>
  );
}
