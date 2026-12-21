"use client";

import React from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Menu, ChevronRight, Search } from "lucide-react";
import { NotificationBell } from "@/components/notifications/NotificationBell";

const CommandPalette = dynamic(
  () => import("@/components/search/CommandPalette").then((m) => m.CommandPalette),
  { ssr: false }
);

interface DashboardHeaderProps {
  onOpenMobileMenu?: () => void;
  breadcrumbs?: { label: string; href?: string }[];
  statusLabel?: string;
  isRealtimeConnected?: boolean;
  userInitials?: string;
  userId?: string;
}

export function DashboardHeader({
  onOpenMobileMenu,
  breadcrumbs = [{ label: "Workspace" }, { label: "Dashboard" }],
  statusLabel = "Active",
  isRealtimeConnected = true,
  userInitials,
  userId,
}: DashboardHeaderProps) {
  const pathname = usePathname();
  const [currentInitials, setCurrentInitials] = React.useState(userInitials);
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  const rolePrefix: "/admin" | "/manager" | "/employee" = pathname?.startsWith("/manager")
    ? "/manager"
    : pathname?.startsWith("/employee")
      ? "/employee"
      : "/admin";

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  React.useEffect(() => {
    setCurrentInitials(userInitials);
  }, [userInitials]);

  React.useEffect(() => {
    const handleProfileUpdate = (e: any) => {
      const updated = e.detail || e.data?.profile;
      if (updated?.fullName) {
        const parts = updated.fullName.trim().split(" ");
        const inits =
          parts.length > 1
            ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
            : parts[0].slice(0, 2).toUpperCase();
        setCurrentInitials(inits);
      }
    };

    window.addEventListener("tasq:profile_updated", handleProfileUpdate);

    let bc: BroadcastChannel | null = null;
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      bc = new BroadcastChannel("tasq-profile-channel");
      bc.onmessage = (event) => {
        if (event.data?.type === "PROFILE_UPDATED" && event.data.profile) {
          handleProfileUpdate({ detail: event.data.profile });
        }
      };
    }

    return () => {
      window.removeEventListener("tasq:profile_updated", handleProfileUpdate);
      if (bc) bc.close();
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 flex h-16 w-full items-center justify-between gap-2 border-b border-slate-200/80 bg-white/80 px-3 backdrop-blur-xl transition-colors duration-200 dark:border-slate-800/80 dark:bg-slate-900/80 sm:px-6">
      {/* Left side: Hamburger (mobile) + Breadcrumbs */}
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 md:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
        )}

        {/* Breadcrumb Trail */}
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-xs sm:gap-1.5">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.label}>
                {idx > 0 && (
                  <ChevronRight className="hidden h-3 w-3 shrink-0 text-slate-300 dark:text-slate-600 sm:inline" />
                )}
                {isLast ? (
                  <span className="truncate font-bold text-slate-900 dark:text-white">
                    {crumb.label}
                  </span>
                ) : crumb.href ? (
                  <Link
                    href={crumb.href}
                    className="hidden cursor-pointer truncate rounded-md px-1 py-0.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-400 sm:inline"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="hidden truncate text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 sm:inline">
                    {crumb.label}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </nav>

        {/* Realtime Status Badge (hidden on smallest screens) */}
        <span
          className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition-all ${
            isRealtimeConnected
              ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-400"
          }`}
        >
          <span className="relative flex h-1.5 w-1.5">
            {isRealtimeConnected && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                isRealtimeConnected ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
          </span>
          <span>{isRealtimeConnected ? "Live Sync" : "Connecting…"}</span>
        </span>
      </div>

      {/* Right side: Actions & Controls */}
      <div className="flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="inline-flex sm:hidden h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-white text-slate-700 shadow-xs transition hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200"
          aria-label="Quick Search"
          title="Quick Search"
        >
          <Search className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="hidden sm:inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-1.5 text-xs text-slate-500 transition hover:border-indigo-400 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300"
          title="Find Anything (Cmd/Ctrl+K)"
        >
          <Search className="h-3.5 w-3.5" />
          <span>Search</span>
          <kbd className="rounded bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[10px] font-mono border border-slate-200 dark:border-slate-700">
            ⌘K
          </kbd>
        </button>

        {/* Notification Bell */}
        <NotificationBell userId={userId} />

        {/* Mobile User Avatar Pill */}
        {currentInitials && (
          <div className="flex md:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-violet-600 text-xs font-bold text-white shadow-xs">
              {currentInitials}
            </div>
          </div>
        )}
      </div>

      {paletteOpen && (
        <CommandPalette
          rolePrefix={rolePrefix}
          onClose={() => setPaletteOpen(false)}
        />
      )}
    </header>
  );
}
