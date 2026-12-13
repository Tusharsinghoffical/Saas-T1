"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell,
  Check,
  Clock,
  AlertTriangle,
  AtSign,
  UserPlus,
  UserCheck,
  CheckCircle2,
  X,
  Volume2,
  VolumeX,
  MessageSquare,
  FileText,
  LifeBuoy,
  ArrowRight,
} from "lucide-react";
import { createClient } from "@/infrastructure/supabase/supabaseClient";
import { captureEvent } from "@/lib/analytics/posthog";
import { NotificationSkeleton } from "@/components/ui/skeleton";

export interface NotificationItem {
  id: string;
  user_id?: string;
  userId?: string;
  type:
    | "task.assigned"
    | "task.mentioned"
    | "task.due_soon"
    | "task.overdue"
    | string;
  payload?: {
    task_id?: string;
    taskId?: string;
    task_title?: string;
    taskTitle?: string;
    channel_id?: string;
    message_id?: string;
    page_id?: string;
    space_id?: string;
    request_id?: string;
    link_path?: string;
    actor_name?: string;
    actorName?: string;
    message?: string;
    reason?: string | null;
    priority?: string;
  } | null;
  read_at?: string | null;
  readAt?: string | null;
  created_at?: string;
  createdAt?: string;
}

/**
 * High-quality Web Audio chime sound synthesizer.
 * Produces a crystal-clear, premium Apple/Linear style notification chime
 * with zero external file dependencies or network latency.
 */
export function playNotificationSound() {
  try {
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume();
    }

    const now = ctx.currentTime;

    // Harmonic bell chime - Tone 1: E5 (659.25 Hz)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = "sine";
    osc1.frequency.setValueAtTime(659.25, now);
    osc1.frequency.exponentialRampToValueAtTime(880, now + 0.12); // Ramp to A5

    gain1.gain.setValueAtTime(0.25, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    osc1.connect(gain1);
    gain1.connect(ctx.destination);

    osc1.start(now);
    osc1.stop(now + 0.4);

    // Harmonic bell chime - Tone 2: C#6 (1108.73 Hz) sparkle
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(1108.73, now + 0.08);

    gain2.gain.setValueAtTime(0.001, now);
    gain2.gain.setValueAtTime(0.16, now + 0.08);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    osc2.connect(gain2);
    gain2.connect(ctx.destination);

    osc2.start(now + 0.08);
    osc2.stop(now + 0.5);
  } catch {
    // Graceful fallback if audio context is blocked by browser autoplay policy
  }
}

export function NotificationBell({ userId: propUserId }: { userId?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const rolePrefix = pathname?.startsWith("/manager")
    ? "/manager"
    : pathname?.startsWith("/admin")
      ? "/admin"
      : "/employee";

  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isWiggling, setIsWiggling] = useState(false);
  const [activeUserId, setActiveUserId] = useState<string | undefined>(
    propUserId
  );
  const [filterTab, setFilterTab] = useState<"all" | "unread">("all");
  const [isLoading, setIsLoading] = useState(true);
  const [liveToast, setLiveToast] = useState<NotificationItem | null>(null);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const isFirstLoadRef = useRef(true);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Initialize sound preference
  useEffect(() => {
    try {
      const stored = localStorage.getItem("tasq_notification_sound");
      if (stored !== null) {
        setSoundEnabled(stored === "true");
      }
    } catch {
      // Ignore
    }
  }, []);

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("tasq_notification_sound", String(next));
      } catch {
        // Ignore
      }
      if (next) playNotificationSound();
      return next;
    });
  };

  // Fetch current user id if not provided
  useEffect(() => {
    if (propUserId) {
      setActiveUserId(propUserId);
      return;
    }
    fetch("/api/v1/dashboard/me")
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data?.profile?.id) {
          setActiveUserId(json.data.profile.id);
        }
      })
      .catch(() => {});
  }, [propUserId]);

  const triggerAlertFeedback = useCallback((toastItem?: NotificationItem | null) => {
    if (soundEnabled) {
      playNotificationSound();
    }
    setIsWiggling(true);
    setTimeout(() => setIsWiggling(false), 1200);
    if (toastItem) {
      setLiveToast(toastItem);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setLiveToast(null);
      }, 7000);
    }
  }, [soundEnabled]);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const items: NotificationItem[] = json.data;

        // Check if there are brand new notifications that we haven't seen yet
        let newestUnread: NotificationItem | null = null;
        items.forEach((n) => {
          const isUnread = !n.read_at && !n.readAt;
          if (isUnread && !seenNotifIdsRef.current.has(n.id)) {
            if (!isFirstLoadRef.current && !newestUnread) {
              newestUnread = n;
            }
          }
          seenNotifIdsRef.current.add(n.id);
        });

        isFirstLoadRef.current = false;
        setNotifications(items);
        const unread = items.filter((n) => !n.read_at && !n.readAt).length;
        setUnreadCount(unread);

        if (newestUnread) {
          triggerAlertFeedback(newestUnread);
        }
      }
    } catch {
      // Ignore network errors gracefully
    } finally {
      setIsLoading(false);
    }
  }, [triggerAlertFeedback]);

  // Real-time Subscriptions (BroadcastChannel + Supabase Realtime per-user + Focus/Visibility Sync)
  useEffect(() => {
    fetchNotifications();

    // 1. Cross-tab BroadcastChannel listener
    let notifBc: BroadcastChannel | null = null;
    let activityBc: BroadcastChannel | null = null;
    try {
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        notifBc = new BroadcastChannel("tasq-notifications-channel");
        notifBc.onmessage = () => {
          fetchNotifications();
        };

        activityBc = new BroadcastChannel("tasq-activity-channel");
        activityBc.onmessage = () => {
          fetchNotifications();
        };
      }
    } catch {
      // Ignore
    }

    // 2. Supabase Realtime subscription strictly scoped once activeUserId is known
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
    const hasSupabase =
      Boolean(supabaseUrl) && !supabaseUrl.includes("your-project-ref");

    let channel: any = null;
    if (hasSupabase && activeUserId) {
      try {
        const supabase = createClient();
        const channelId = `realtime:notifications:${activeUserId}:${Math.random().toString(36).slice(2, 9)}`;

        channel = (supabase as any)
          .channel(channelId)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "notifications",
              filter: `user_id=eq.${activeUserId}`,
            },
            (payload: any) => {
              const incoming = payload.new as NotificationItem | undefined;
              if (!incoming || !incoming.id) {
                fetchNotifications();
                return;
              }
              const targetUid = incoming.user_id || incoming.userId;
              if (targetUid && targetUid !== activeUserId) return;

              const isUnread = !incoming.read_at && !incoming.readAt;
              const isBrandNew =
                payload.eventType === "INSERT" &&
                isUnread &&
                !seenNotifIdsRef.current.has(incoming.id);
              seenNotifIdsRef.current.add(incoming.id);

              setNotifications((prev) => {
                const next = [
                  incoming,
                  ...prev.filter((x) => x.id !== incoming.id),
                ];
                setUnreadCount(
                  next.filter((n) => !n.read_at && !n.readAt).length
                );
                return next;
              });

              if (isBrandNew) {
                triggerAlertFeedback(incoming);
              }
            }
          )
          .subscribe();
      } catch (err) {
        console.warn("Notification realtime subscription error:", err);
      }
    }

    const onVisibilityOrFocus = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        fetchNotifications();
      }
    };
    window.addEventListener("focus", onVisibilityOrFocus);
    document.addEventListener("visibilitychange", onVisibilityOrFocus);

    const fallbackInterval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        fetchNotifications();
      }
    }, 25000);

    return () => {
      if (notifBc) notifBc.close();
      if (activityBc) activityBc.close();
      if (channel) {
        const supabase = createClient();
        supabase.removeChannel(channel);
      }
      window.removeEventListener("focus", onVisibilityOrFocus);
      document.removeEventListener("visibilitychange", onVisibilityOrFocus);
      clearInterval(fallbackInterval);
    };
  }, [activeUserId, fetchNotifications, triggerAlertFeedback]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const handleMarkAsRead = async (id: string = "all") => {
    const nowIso = new Date().toISOString();
    if (id === "all") {
      setNotifications(
        notifications.map((n) => ({
          ...n,
          read_at: n.read_at || nowIso,
          readAt: n.readAt || nowIso,
        }))
      );
      setUnreadCount(0);
    } else {
      setNotifications(
        notifications.map((n) =>
          n.id === id
            ? { ...n, read_at: n.read_at || nowIso, readAt: n.readAt || nowIso }
            : n
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    }

    try {
      await fetch("/api/v1/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
    } catch {
      // Ignore
    }
  };

  const getNotificationIcon = (type: string, message?: string) => {
    if (message?.toLowerCase().includes("reassigned")) {
      return (
        <UserCheck className="h-4 w-4 text-purple-600 dark:text-purple-400" />
      );
    }
    switch (type) {
      case "task.assigned":
        return (
          <UserPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
        );
      case "task.mentioned":
      case "chat.mentioned":
      case "doc.mentioned":
      case "service_desk.mentioned":
        return <AtSign className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
      case "doc.updated":
      case "doc.commented":
        return <FileText className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
      case "service_desk.created":
      case "service_desk.updated":
      case "service_desk.replied":
        return <LifeBuoy className="h-4 w-4 text-rose-600 dark:text-rose-400" />;
      case "task.due_soon":
        return <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />;
      case "task.overdue":
        return (
          <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
        );
      default:
        return (
          <MessageSquare className="h-4 w-4 text-teal-600 dark:text-teal-400" />
        );
    }
  };

  const getNotificationBg = (type: string, message?: string) => {
    if (message?.toLowerCase().includes("reassigned")) {
      return "bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800/60";
    }
    switch (type) {
      case "task.assigned":
        return "bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/60";
      case "task.mentioned":
        return "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60";
      case "task.due_soon":
        return "bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/60";
      case "task.overdue":
        return "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60";
      default:
        return "bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800/60";
    }
  };

  const getNotificationTypeLabel = (notif: NotificationItem) => {
    const msg = notif.payload?.message?.toLowerCase() || "";
    if (msg.includes("reassigned") || msg.includes("reallocated")) return "Reassigned";
    switch (notif.type) {
      case "task.assigned":
        return "Assigned";
      case "task.updated":
        return "Task Update";
      case "task.commented":
        return "Task Reply";
      case "task.mentioned":
      case "chat.mentioned":
      case "doc.mentioned":
      case "service_desk.mentioned":
        return "Mention";
      case "chat.replied":
        return "Chat Reply";
      case "chat.dm":
        return "Direct Message";
      case "doc.updated":
        return "Doc Update";
      case "doc.commented":
        return "Doc Comment";
      case "project.updated":
        return "Project Update";
      case "service_desk.created":
      case "service_desk.updated":
      case "service_desk.replied":
        return "Help Desk";
      case "task.due_soon":
        return "Due Soon";
      case "task.overdue":
        return "Overdue";
      default:
        return "Activity";
    }
  };

  const resolveNotificationHref = (notif: NotificationItem): string | null => {
    const p = notif.payload;
    if (!p) return null;
    if (p.link_path) {
      return p.link_path.startsWith("/") ? `${rolePrefix}${p.link_path}` : `${rolePrefix}/${p.link_path}`;
    }
    if (p.channel_id) {
      return `${rolePrefix}/chat?channelId=${encodeURIComponent(p.channel_id)}${
        p.message_id ? `&messageId=${encodeURIComponent(p.message_id)}` : ""
      }`;
    }
    if (p.page_id) {
      return `${rolePrefix}/docs?${p.space_id ? `spaceId=${encodeURIComponent(p.space_id)}&` : ""}pageId=${encodeURIComponent(p.page_id)}`;
    }
    if (p.request_id) {
      return `${rolePrefix}/service-desk?requestId=${encodeURIComponent(p.request_id)}`;
    }
    const tid = p.task_id || p.taskId;
    if (tid) {
      return `${rolePrefix}/dashboard?taskId=${encodeURIComponent(tid)}`;
    }
    return null;
  };

  const formatRelativeTime = (isoString?: string | null) => {
    if (!isoString) return "Recently";
    const date = new Date(isoString);
    const timeMs = date.getTime();
    if (isNaN(timeMs)) return "Recently";

    const diffMs = Math.max(0, Date.now() - timeMs);
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return "1d ago";
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  const displayedNotifications = notifications.filter((n) => {
    if (filterTab === "unread") {
      return !n.read_at && !n.readAt;
    }
    return true;
  });

  return (
    <div className="relative" ref={dropdownRef}>
      {/* ── Notification Trigger Button ── */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Notifications"
        title="Notifications"
        className={`group relative flex h-9 w-9 items-center justify-center rounded-xl border transition-all duration-200 ${
          isOpen
            ? "border-primary bg-primary/10 text-primary shadow-xs"
            : "border-slate-200/90 bg-white text-slate-700 shadow-xs hover:border-primary/40 hover:bg-primary/5 hover:text-primary dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-200 dark:hover:border-primary/40 dark:hover:bg-slate-800"
        }`}
      >
        <Bell
          className={`h-4.5 w-4.5 transition-transform duration-200 group-hover:scale-110 ${
            isWiggling ? "animate-bounce text-primary" : ""
          }`}
        />

        {/* Unread Counter Badge */}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white shadow-sm ring-2 ring-white dark:ring-slate-900">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60" />
            <span className="relative">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          </span>
        )}
      </button>

      {/* ── Mobile Backdrop to prevent overlapping clicks ── */}
      {isOpen && (
        <div
          className="fixed inset-0 z-[65] bg-slate-950/50 backdrop-blur-sm sm:hidden"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* ── Dropdown Panel with High Z-Index and Solid Opaque Background ── */}
      {isOpen && (
        <div className="animate-fade-in fixed inset-x-2 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full z-[70] mt-2 sm:w-[420px] max-w-[calc(100vw-1rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 flex flex-col max-h-[min(560px,calc(100vh-5rem))]">
          {/* Header Bar */}
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800 flex-shrink-0">
            <div className="flex items-center gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                Notifications
              </h4>
              {unreadCount > 0 && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-extrabold text-primary dark:text-primary-400">
                  {unreadCount} new
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Sound Toggle Button */}
              <button
                type="button"
                onClick={toggleSound}
                className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 shadow-2xs transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                title={
                  soundEnabled
                    ? "Notification sound enabled (Click to mute)"
                    : "Notification sound muted (Click to unmute)"
                }
              >
                {soundEnabled ? (
                  <Volume2 className="h-3 w-3 text-emerald-500" />
                ) : (
                  <VolumeX className="h-3 w-3 text-slate-400" />
                )}
                <span className="hidden xs:inline">
                  {soundEnabled ? "Sound" : "Muted"}
                </span>
              </button>

              {/* Mark All Read Button */}
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleMarkAsRead("all")}
                  className="flex items-center gap-1 text-[11px] font-semibold text-primary transition hover:text-primary-700 dark:text-primary-400"
                >
                  <Check className="h-3 w-3" />
                  <span>Mark read</span>
                </button>
              )}

              {/* Mobile Close Button */}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 sm:hidden"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Filter Segment Tabs */}
          <div className="flex border-b border-slate-100 bg-white px-3 py-2 dark:border-slate-800/80 dark:bg-slate-900 flex-shrink-0">
            <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-0.5 text-xs font-semibold dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setFilterTab("all")}
                className={`rounded-lg px-2.5 py-1 text-[11px] transition ${
                  filterTab === "all"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                All ({notifications.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterTab("unread")}
                className={`rounded-lg px-2.5 py-1 text-[11px] transition ${
                  filterTab === "unread"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Unread ({unreadCount})
              </button>
            </div>
          </div>

          {/* Notifications Scroll List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
            {isLoading && notifications.length === 0 ? (
              <NotificationSkeleton count={4} />
            ) : (
              <>
                {displayedNotifications.map((notif) => {
                  const isUnread = !notif.read_at && !notif.readAt;
                  const createdDate = notif.createdAt || notif.created_at;
                  const actor =
                    notif.payload?.actor_name || notif.payload?.actorName;
                  const taskTitle =
                    notif.payload?.task_title || notif.payload?.taskTitle;
                  const reason = notif.payload?.reason;
                  const message =
                    notif.payload?.message || "You have a new update.";

                  return (
                    <div
                      key={notif.id}
                      onClick={() => {
                        captureEvent("notification_clicked", {
                          notificationId: notif.id,
                          type: notif.type,
                          taskId: notif.payload?.task_id || notif.payload?.taskId,
                        });
                        if (isUnread) handleMarkAsRead(notif.id);
                        const href = resolveNotificationHref(notif);
                        if (href) {
                          setIsOpen(false);
                          if (typeof window !== "undefined") {
                            window.dispatchEvent(
                              new CustomEvent("tasq:open_deeplink", {
                                detail: {
                                  href,
                                  taskId: notif.payload?.task_id || notif.payload?.taskId || null,
                                  channelId: notif.payload?.channel_id || null,
                                  messageId: notif.payload?.message_id || null,
                                  spaceId: notif.payload?.space_id || null,
                                  pageId: notif.payload?.page_id || null,
                                  requestId: notif.payload?.request_id || null,
                                },
                              })
                            );
                          }
                          router.push(href);
                        }
                      }}
                      className={`group relative flex cursor-pointer items-start gap-3 p-3.5 transition-all duration-150 ${
                        isUnread
                          ? "bg-indigo-50/80 hover:bg-indigo-100/80 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50"
                          : "bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800"
                      }`}
                    >
                      {/* Left Column: Icon Pill */}
                      <div
                        className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl border shadow-2xs ${getNotificationBg(
                          notif.type,
                          message
                        )}`}
                      >
                        {getNotificationIcon(notif.type, message)}
                      </div>

                      {/* Middle Column: Text & Content */}
                      <div className="min-w-0 flex-1 space-y-1">
                        {/* Top row: Type Tag + Relative Time */}
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                              isUnread
                                ? "bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary-300"
                                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                            }`}
                          >
                            {getNotificationTypeLabel(notif)}
                          </span>
                          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
                            {formatRelativeTime(createdDate)}
                          </span>
                        </div>

                        {/* Title / Description */}
                        <p
                          className={`text-xs leading-snug ${
                            isUnread
                              ? "font-bold text-slate-900 dark:text-white"
                              : "font-normal text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {taskTitle ? (
                            <span>
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {taskTitle}
                              </span>
                              {" — "}
                              {message}
                            </span>
                          ) : (
                            message
                          )}
                        </p>

                        {/* Optional Reason Quote */}
                        {reason && (
                          <div className="rounded-lg border-l-2 border-primary/50 bg-slate-50 px-2 py-1 text-[11px] italic text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                            &ldquo;{reason}&rdquo;
                          </div>
                        )}

                        {/* Footer: Actor Info & Open/Reply */}
                        <div className="flex items-center justify-between pt-1 text-[10px] text-slate-400 dark:text-slate-500">
                          <span>{actor ? `by ${actor}` : "Workspace update"}</span>

                          <div className="flex items-center gap-2">
                            {resolveNotificationHref(notif) && (
                              <span className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 dark:text-indigo-400">
                                Open &amp; reply
                                <ArrowRight className="h-2.5 w-2.5" />
                              </span>
                            )}
                            {isUnread && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMarkAsRead(notif.id);
                                }}
                                className="flex items-center gap-0.5 text-primary hover:underline sm:opacity-0 sm:group-hover:opacity-100"
                                title="Mark as read"
                              >
                                <Check className="h-2.5 w-2.5" />
                                <span>Mark read</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Unread Pulse Dot */}
                      {isUnread && (
                        <span className="mt-2 flex h-2 w-2 flex-shrink-0 relative">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
                          <span className="relative inline-flex h-2 w-2 rounded-full bg-primary" />
                        </span>
                      )}
                    </div>
                  );
                })}

                {/* Empty State */}
                {displayedNotifications.length === 0 && (
                  <div className="bg-white p-8 text-center text-xs text-slate-400 dark:bg-slate-900">
                    <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-emerald-500/70" />
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      {filterTab === "unread"
                        ? "All caught up!"
                        : "No notifications right now"}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {filterTab === "unread"
                        ? "You have no unread notifications."
                        : "When tasks are assigned or updated, you'll see them here."}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Live Real-Time Popup Toast ── */}
      {liveToast && (
        <div
          onClick={() => {
            const isUnread = !liveToast.read_at && !liveToast.readAt;
            if (isUnread) handleMarkAsRead(liveToast.id);
            const href = resolveNotificationHref(liveToast);
            setLiveToast(null);
            if (href) {
              setIsOpen(false);
              if (typeof window !== "undefined") {
                window.dispatchEvent(
                  new CustomEvent("tasq:open_deeplink", {
                    detail: {
                      href,
                      taskId: liveToast.payload?.task_id || liveToast.payload?.taskId || null,
                      channelId: liveToast.payload?.channel_id || null,
                      messageId: liveToast.payload?.message_id || null,
                      spaceId: liveToast.payload?.space_id || null,
                      pageId: liveToast.payload?.page_id || null,
                      requestId: liveToast.payload?.request_id || null,
                    },
                  })
                );
              }
              router.push(href);
            }
          }}
          className="fixed bottom-4 right-4 z-[90] flex w-[calc(100vw-2rem)] max-w-sm cursor-pointer items-start gap-3 rounded-2xl border border-indigo-200 bg-white p-3.5 shadow-2xl transition hover:border-indigo-400 dark:border-indigo-800/70 dark:bg-slate-900"
          role="alert"
        >
          <div
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${getNotificationBg(
              liveToast.type,
              liveToast.payload?.message
            )}`}
          >
            {getNotificationIcon(liveToast.type, liveToast.payload?.message)}
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                {getNotificationTypeLabel(liveToast)}
              </span>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={(e) => {
                  e.stopPropagation();
                  setLiveToast(null);
                }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2">
              {liveToast.payload?.message || "New notification"}
            </p>
            {(liveToast.payload?.reason || liveToast.payload?.actor_name) && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {liveToast.payload?.actor_name ? `${liveToast.payload.actor_name}: ` : ""}
                {liveToast.payload?.reason || ""}
              </p>
            )}
            <p className="pt-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">
              Click to open &rarr;
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
