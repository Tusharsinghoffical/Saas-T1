"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchWithSession } from "@/lib/http/authFetch";
import { subscribeRealtimeChannel } from "@/infrastructure/supabase/supabaseClient";
import {
  AtSign,
  Bookmark,
  CheckSquare,
  Hash,
  Heart,
  Lock,
  MessageSquare,
  Pin,
  Plus,
  Radio,
  Search,
  Send,
  Target,
  ThumbsUp,
  Trash2,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";

interface ChatWorkspaceProps {
  role: "admin" | "manager" | "employee" | "guest";
}

interface MemberItem {
  id: string;
  fullName: string;
  email?: string;
}

interface TaskTargetItem {
  id: string;
  title: string;
  issueKey?: string | null;
}

const QUICK_HASHTAGS = ["urgent", "update", "help", "bug", "done", "review"];
const REACTION_EMOJIS = [
  { emoji: "👍", label: "Like" },
  { emoji: "❤️", label: "Love" },
  { emoji: "🎉", label: "Celebrate" },
  { emoji: "👀", label: "Seen" },
];

export function ChatWorkspace({ role }: ChatWorkspaceProps) {
  const isGuest = role === "guest";
  const canManageGuests = role === "admin" || role === "manager";
  const [channels, setChannels] = useState<any[]>([]);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [tasks, setTasks] = useState<TaskTargetItem[]>([]);
  const [myUserId, setMyUserId] = useState<string>("");
  const [myName, setMyName] = useState<string>("Someone");

  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [threadParent, setThreadParent] = useState<any | null>(null);
  const [threadMessages, setThreadMessages] = useState<any[]>([]);
  const [draft, setDraft] = useState("");
  const [threadDraft, setThreadDraft] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");

  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelType, setNewChannelType] = useState<"public" | "private" | "dm">("public");
  const [dmTargetUserId, setDmTargetUserId] = useState<string>("");
  const [guestEmail, setGuestEmail] = useState("");

  const [searchFilter, setSearchFilter] = useState("");
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const [showTagMenu, setShowTagMenu] = useState(false);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [liveConnected, setLiveConnected] = useState(false);

  const [flagDisabled, setFlagDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const broadcastTypingRef = useRef<any>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openedDeepLinkRef = useRef<string | null>(null);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) ?? null,
    [channels, activeChannelId]
  );

  const loadChannels = useCallback(async () => {
    setError(null);
    try {
      const res = await fetchWithSession("/api/v1/chat/channels");
      const json = await res.json();
      if (res.status === 403 && String(json.error || "").includes("team_chat")) {
        setFlagDisabled(true);
        return;
      }
      if (!res.ok || !json.success) {
        setError(json.error || "Could not load channels right now.");
        return;
      }
      setFlagDisabled(false);
      const list = json.data || [];
      setChannels(list);
      if (list.length > 0 && !activeChannelId) {
        setActiveChannelId(list[0].id);
      }
    } catch {
      setError("Could not load channels right now. Please try again.");
    }
  }, [activeChannelId]);

  const loadMessages = useCallback(async () => {
    if (!activeChannelId) return;
    const res = await fetchWithSession(`/api/v1/chat/messages?channelId=${activeChannelId}`);
    const json = await res.json().catch(() => ({}));
    if (json?.success) setMessages(json.data || []);
  }, [activeChannelId]);

  useEffect(() => {
    loadChannels();
    fetchWithSession("/api/v1/user/profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.data?.id) setMyUserId(j.data.id);
        if (j?.data?.fullName) setMyName(j.data.fullName);
      })
      .catch(() => {});

    if (!isGuest) {
      fetchWithSession("/api/v1/org/members")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (Array.isArray(j?.data)) {
            setMembers(
              j.data.map((m: any) => ({
                id: m.id,
                fullName: m.fullName || m.email || "Teammate",
                email: m.email || "",
              }))
            );
          }
        })
        .catch(() => {});

      fetchWithSession("/api/v1/tasks?limit=30")
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const list = Array.isArray(j?.data) ? j.data : j?.data?.tasks || [];
          setTasks(
            list.map((t: any) => ({
              id: t.id,
              title: t.title,
              issueKey: t.issueKey || t.issue_key || null,
            }))
          );
        })
        .catch(() => {});
    }
  }, [loadChannels, isGuest]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  // Deep-link from notifications: ?channelId=...&messageId=...
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const chId = params.get("channelId");
    const mId = params.get("messageId");
    if (chId) setActiveChannelId(chId);
    if (mId) setHighlightedMsgId(mId);

    const onDeepLink = (ev: any) => {
      if (ev?.detail?.channelId) setActiveChannelId(ev.detail.channelId);
      if (ev?.detail?.messageId) setHighlightedMsgId(ev.detail.messageId);
    };
    window.addEventListener("tasq:open_deeplink", onDeepLink);
    return () => window.removeEventListener("tasq:open_deeplink", onDeepLink);
  }, []);

  useEffect(() => {
    if (!highlightedMsgId || messages.length === 0) return;
    if (openedDeepLinkRef.current === highlightedMsgId) return;
    const match = messages.find((m) => m.id === highlightedMsgId);
    if (match) {
      openedDeepLinkRef.current = highlightedMsgId;
      loadThread(match);
    }
  }, [highlightedMsgId, messages]);

  // Live Realtime Messages, Reactions & Typing Indicator
  useEffect(() => {
    if (!activeChannelId) return;
    const unsubscribe = subscribeRealtimeChannel((supabase) => {
      const rt = supabase
        .channel(`chat-room-${activeChannelId}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "messages" },
          () => loadMessages()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "message_reactions" },
          () => loadMessages()
        )
        .on("broadcast", { event: "typing" }, (payload: any) => {
          const who = payload?.payload?.name;
          const uid = payload?.payload?.userId;
          if (!who || uid === myUserId) return;
          setTypingUsers((prev) => (prev.includes(who) ? prev : [...prev, who]));
          setTimeout(() => {
            setTypingUsers((prev) => prev.filter((x) => x !== who));
          }, 2500);
        })
        .subscribe((status: string) => setLiveConnected(status === "SUBSCRIBED"));
      broadcastTypingRef.current = rt;
      return rt;
    });

    return () => {
      broadcastTypingRef.current = null;
      unsubscribe();
    };
  }, [activeChannelId, myUserId, loadMessages]);

  const emitTyping = () => {
    if (!broadcastTypingRef.current || typingTimerRef.current) return;
    try {
      broadcastTypingRef.current.send({
        type: "broadcast",
        event: "typing",
        payload: { userId: myUserId, name: myName },
      });
    } catch {}
    typingTimerRef.current = setTimeout(() => {
      typingTimerRef.current = null;
    }, 1500);
  };

  const loadThread = async (parentMsg: any) => {
    setThreadParent(parentMsg);
    const res = await fetchWithSession(
      `/api/v1/chat/messages?channelId=${parentMsg.channelId}&parentMessageId=${parentMsg.id}`
    );
    const json = await res.json();
    if (json?.success) setThreadMessages(json.data || []);
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    emitTyping();
    const lastWord = val.split(/\s/).pop() || "";
    setShowMentionMenu(lastWord.startsWith("@") && members.length > 0);
    setShowTagMenu(lastWord.startsWith("#"));
  };

  const insertToken = (token: string) => {
    const parts = draft.split(/(\s+)/);
    const last = parts[parts.length - 1] || "";
    if (last.startsWith("@") || last.startsWith("#")) {
      parts[parts.length - 1] = token + " ";
      setDraft(parts.join(""));
    } else {
      setDraft((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${token} `);
    }
    setShowMentionMenu(false);
    setShowTagMenu(false);
  };

  const sendMessage = async (e: React.FormEvent, parentId?: string | null) => {
    e.preventDefault();
    const text = (parentId ? threadDraft : draft).trim();
    if (!text || !activeChannelId) return;
    const res = await fetchWithSession("/api/v1/chat/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channelId: activeChannelId,
        parentMessageId: parentId ?? null,
        body: text,
        linkedTaskId: !parentId && selectedTaskId ? selectedTaskId : null,
      }),
    });
    if (res.ok) {
      if (parentId) {
        setThreadDraft("");
        if (threadParent) await loadThread(threadParent);
      } else {
        setDraft("");
        setSelectedTaskId("");
        setShowMentionMenu(false);
        setShowTagMenu(false);
        await loadMessages();
      }
    } else {
      const j = await res.json().catch(() => ({}));
      setError(j?.error || "Could not send message.");
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    await fetchWithSession("/api/v1/chat/messages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "react", messageId, emoji }),
    });
    await loadMessages();
  };

  const handleStartDm = async (member: MemberItem) => {
    const dmName = `DM: ${member.fullName}`;
    const existing = channels.find(
      (c) => c.channelType === "dm" && c.name.toLowerCase() === dmName.toLowerCase()
    );
    if (existing) {
      setActiveChannelId(existing.id);
      return;
    }
    const res = await fetchWithSession("/api/v1/chat/channels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: dmName,
        channelType: "dm",
        memberUserIds: [member.id],
      }),
    });
    if (res.ok) {
      const json = await res.json();
      await loadChannels();
      if (json?.data?.id) setActiveChannelId(json.data.id);
    }
  };

  const filteredMessages = useMemo(() => {
    return messages.filter((m) => {
      if (onlyPinned && !m.isPinned) return false;
      const q = searchFilter.trim().toLowerCase();
      if (!q) return true;
      return (
        String(m.body || "").toLowerCase().includes(q) ||
        String(m.senderName || "").toLowerCase().includes(q)
      );
    });
  }, [messages, onlyPinned, searchFilter]);

  const renderMessageBody = (body: string) => {
    const tokens = String(body || "").split(/(@[A-Za-z0-9._-]+|#[A-Za-z0-9_-]+)/g);
    return tokens.map((tok, idx) => {
      if (tok.startsWith("@")) {
        return (
          <span
            key={idx}
            className="mx-0.5 inline-block rounded bg-indigo-500/15 px-1.5 py-0.5 font-semibold text-indigo-600 dark:text-indigo-300"
          >
            {tok}
          </span>
        );
      }
      if (tok.startsWith("#") && tok.length > 1) {
        return (
          <button
            key={idx}
            type="button"
            onClick={() => setSearchFilter(tok)}
            title={`Filter chat by ${tok}`}
            className="mx-0.5 inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
          >
            {tok}
          </button>
        );
      }
      return <React.Fragment key={idx}>{tok}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="h-6 w-6 text-indigo-600" />
              {isGuest ? "Guest Channel Portal" : "Team Chat & Channels"}
            </h1>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                liveConnected
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                  : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              }`}
            >
              <Radio className="h-2.5 w-2.5 animate-pulse" />
              {liveConnected ? "Live" : "Syncing"}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isGuest
              ? "Chat with the team in your invited channels."
              : "Send live messages, tag people with @, add #hashtags, link tasks, like & reply in threads."}
          </p>
        </div>

        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter messages or #tag..."
              className="h-8 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyPinned((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              onlyPinned
                ? "border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                : "border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            }`}
          >
            <Pin className="h-3 w-3" />
            Pinned
          </button>
        </div>
      </div>

      {flagDisabled && (
        <FeatureDisabledCard
          title="Team Chat is turned off"
          flagKey="team_chat"
          canEnable={role === "admin"}
          onEnabled={loadChannels}
          icon={<MessageSquare className="h-6 w-6 text-amber-500" />}
        />
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {statusNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          {statusNotice}
        </div>
      )}

      {!flagDisabled && (
        <div className="grid grid-cols-1 lg:grid-cols-[270px_1fr] gap-4 min-h-[540px]">
          {/* Channel & DM Sidebar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
            {!isGuest && (
              <div className="space-y-2">
                <Input
                  value={newChannelName}
                  onChange={(e) => setNewChannelName(e.target.value)}
                  placeholder="New channel name..."
                  className="text-xs h-8"
                />
                <div className="flex gap-1.5">
                  <select
                    value={newChannelType}
                    onChange={(e) => setNewChannelType(e.target.value as any)}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2 text-xs"
                  >
                    <option value="public">Public</option>
                    <option value="private">Private</option>
                    <option value="dm">Direct Message</option>
                  </select>
                  <Button
                    size="sm"
                    onClick={async () => {
                      if (!newChannelName.trim()) return;
                      const res = await fetchWithSession("/api/v1/chat/channels", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          name: newChannelName.trim(),
                          channelType: newChannelType,
                          memberUserIds: dmTargetUserId ? [dmTargetUserId] : [],
                        }),
                      });
                      if (res.ok) {
                        setNewChannelName("");
                        await loadChannels();
                      }
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1 max-h-48 lg:max-h-none overflow-y-auto">
              <div className="text-[11px] font-bold uppercase text-slate-400">
                Channels ({channels.length})
              </div>
              {channels.map((ch) => (
                <div
                  key={ch.id}
                  className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium transition ${
                    activeChannelId === ch.id
                      ? "bg-indigo-600 text-white"
                      : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveChannelId(ch.id);
                      setThreadParent(null);
                    }}
                    className="flex flex-1 min-w-0 items-center gap-2 py-0.5 text-left"
                  >
                    {ch.channelType === "private" ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Hash className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">{ch.name}</span>
                  </button>
                  {(role === "admin" || ch.createdBy === myUserId) && channels.length > 1 && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (!window.confirm(`Delete channel "${ch.name}"?`)) return;
                        const res = await fetchWithSession(
                          `/api/v1/chat/channels?channelId=${encodeURIComponent(ch.id)}`,
                          { method: "DELETE" }
                        );
                        if (res.ok) {
                          if (activeChannelId === ch.id) setActiveChannelId(null);
                          setStatusNotice("Channel deleted.");
                          await loadChannels();
                        } else {
                          const j = await res.json().catch(() => ({}));
                          setError(j?.error || "Could not delete channel.");
                        }
                      }}
                      title={role === "admin" ? "Master Delete Channel" : "Delete Channel"}
                      className={`rounded p-1 transition ${
                        activeChannelId === ch.id
                          ? "text-white/70 hover:text-white"
                          : "text-slate-400 hover:text-rose-500"
                      }`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {!isGuest && members.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="text-[11px] font-bold uppercase text-slate-400">
                  Direct Message Teammate
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {members
                    .filter((m) => m.id !== myUserId)
                    .slice(0, 6)
                    .map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleStartDm(m)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {m.fullName.split(" ")[0]}
                      </button>
                    ))}
                </div>
              </div>
            )}

            {canManageGuests && activeChannelId && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <div className="text-[11px] font-bold uppercase text-slate-400 flex items-center gap-1">
                  <UserPlus className="h-3 w-3" /> Invite Guest (14d)
                </div>
                <Input
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder="guest@partner.com"
                  className="text-xs h-8"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  onClick={async () => {
                    if (!guestEmail.trim() || !activeChannelId) return;
                    const res = await fetchWithSession("/api/v1/guests", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        email: guestEmail.trim(),
                        channelIds: [activeChannelId],
                        expiresInDays: 14,
                      }),
                    });
                    if (res.ok) {
                      setGuestEmail("");
                      setStatusNotice("Guest invite sent.");
                    } else {
                      const j = await res.json();
                      setError(j.error || "Enable guest_access flag first.");
                    }
                  }}
                >
                  Send Guest Invite
                </Button>
              </div>
            )}
          </div>

          {/* Messages Pane */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3">
            {activeChannel && (
              <div className="flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                  <Hash className="h-4 w-4 text-indigo-500" />
                  <span>{activeChannel.name}</span>
                </div>
                <span className="text-[11px] text-slate-400">
                  {filteredMessages.length} message{filteredMessages.length === 1 ? "" : "s"}
                </span>
              </div>
            )}

            <div className="space-y-3 overflow-y-auto max-h-[420px] flex-1">
              {filteredMessages.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <MessageSquare className="h-8 w-8 text-slate-300 mx-auto" />
                  <p className="text-xs text-slate-500">
                    No messages here yet. Say hello, type <strong>@</strong> to tag a teammate, or{" "}
                    <strong>#</strong> to add a hashtag!
                  </p>
                </div>
              ) : (
                filteredMessages.map((m) => {
                  const reactionMap = new Map<string, { count: number; mine: boolean }>();
                  for (const rx of m.reactions || []) {
                    const curr = reactionMap.get(rx.emoji) || { count: 0, mine: false };
                    curr.count += 1;
                    if (rx.userId === myUserId) curr.mine = true;
                    reactionMap.set(rx.emoji, curr);
                  }
                  const linkedTask = m.linkedTaskId
                    ? tasks.find((t) => t.id === m.linkedTaskId)
                    : null;

                  return (
                    <div
                      key={m.id}
                      className={`rounded-xl p-3 text-xs space-y-2 transition ${
                        highlightedMsgId === m.id
                          ? "bg-indigo-50 dark:bg-indigo-950/40 ring-2 ring-indigo-500"
                          : m.isPinned
                            ? "bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900"
                            : "bg-slate-50/80 dark:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {m.senderName || "Member"}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}
                          </span>
                          {m.isPinned && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              Pinned
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-slate-400">
                          <button
                            type="button"
                            onClick={() => loadThread(m)}
                            className="hover:text-indigo-600 font-medium"
                          >
                            Reply
                          </button>
                          {!isGuest && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  await fetchWithSession("/api/v1/chat/messages", {
                                    method: "PATCH",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      action: "pin",
                                      messageId: m.id,
                                      isPinned: !m.isPinned,
                                    }),
                                  });
                                  await loadMessages();
                                }}
                                title="Pin message"
                                className="hover:text-amber-500"
                              >
                                <Pin className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await fetchWithSession("/api/v1/chat/messages", {
                                    method: "PATCH",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({
                                      action: "convert_to_task",
                                      messageId: m.id,
                                    }),
                                  });
                                  if (res.ok) {
                                    setStatusNotice("Message turned into a task!");
                                  }
                                }}
                                title="Turn message into Task"
                                className="hover:text-emerald-500"
                              >
                                <CheckSquare className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await fetchWithSession("/api/v1/chat/messages", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: "bookmark",
                                  messageId: m.id,
                                }),
                              });
                              setStatusNotice("Saved to bookmarks.");
                            }}
                            title="Save / Bookmark"
                            className="hover:text-indigo-500"
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                          </button>
                          {(role === "admin" || m.senderId === myUserId) && (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await fetchWithSession(
                                  `/api/v1/chat/messages?messageId=${encodeURIComponent(m.id)}`,
                                  { method: "DELETE" }
                                );
                                if (res.ok) {
                                  setStatusNotice("Message deleted.");
                                  await loadMessages();
                                }
                              }}
                              title={role === "admin" ? "Master Delete Message" : "Delete My Message"}
                              className="hover:text-rose-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {renderMessageBody(m.body)}
                      </p>

                      {linkedTask && (
                        <div className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
                          <Target className="h-3 w-3" />
                          Target Task: {linkedTask.issueKey ? `${linkedTask.issueKey} — ` : ""}
                          {linkedTask.title}
                        </div>
                      )}

                      {/* Like / Emoji Reaction Bar */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {REACTION_EMOJIS.map((item) => {
                          const info = reactionMap.get(item.emoji);
                          return (
                            <button
                              key={item.emoji}
                              type="button"
                              onClick={() => handleToggleReaction(m.id, item.emoji)}
                              title={item.label}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition ${
                                info?.mine
                                  ? "border-indigo-400 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                                  : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                              }`}
                            >
                              <span>{item.emoji}</span>
                              {info?.count ? <span className="font-semibold">{info.count}</span> : null}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}

              {threadParent && (
                <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-indigo-950/20 p-3 space-y-2">
                  <div className="flex justify-between text-xs font-bold">
                    <span>Replies to {threadParent.senderName || "Message"}</span>
                    <button onClick={() => setThreadParent(null)}>Close</button>
                  </div>
                  {threadMessages.map((tm) => (
                    <div key={tm.id} className="text-xs">
                      <strong>{tm.senderName || "Member"}:</strong> {renderMessageBody(tm.body)}
                    </div>
                  ))}
                  <form onSubmit={(e) => sendMessage(e, threadParent.id)} className="flex gap-2">
                    <Input
                      value={threadDraft}
                      onChange={(e) => setThreadDraft(e.target.value)}
                      placeholder="Write a reply..."
                      className="text-xs h-8"
                    />
                    <Button size="sm" type="submit">
                      Reply
                    </Button>
                  </form>
                </div>
              )}
            </div>

            {/* Typing Indicator */}
            {typingUsers.length > 0 && (
              <div className="text-[11px] italic text-indigo-500">
                {typingUsers.join(", ")} {typingUsers.length === 1 ? "is" : "are"} typing...
              </div>
            )}

            {/* Quick Tagging Toolbar + @ / # Pickers */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 relative">
              {/* @Mention Popup */}
              {showMentionMenu && members.length > 0 && (
                <div className="flex flex-wrap gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 p-2 dark:border-indigo-800 dark:bg-indigo-950/60">
                  <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 mr-1">
                    Mention teammate:
                  </span>
                  {members.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => insertToken(`@${m.fullName.replace(/\s+/g, "")}`)}
                      className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-indigo-700 shadow-sm hover:bg-indigo-100 dark:bg-slate-900 dark:text-indigo-200"
                    >
                      @{m.fullName}
                    </button>
                  ))}
                </div>
              )}

              {/* #Hashtag Popup */}
              {showTagMenu && (
                <div className="flex flex-wrap gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-2 dark:border-emerald-800 dark:bg-emerald-950/60">
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 mr-1">
                    Add hashtag:
                  </span>
                  {QUICK_HASHTAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => insertToken(`#${tag}`)}
                      className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-700 shadow-sm hover:bg-emerald-100 dark:bg-slate-900 dark:text-emerald-200"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setShowMentionMenu((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  <AtSign className="h-3 w-3 text-indigo-500" />
                  Mention
                </button>
                <button
                  type="button"
                  onClick={() => setShowTagMenu((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  <Hash className="h-3 w-3 text-emerald-500" />
                  Hashtag
                </button>
                <button
                  type="button"
                  onClick={() => insertToken("👍")}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  <ThumbsUp className="h-3 w-3 text-blue-500" />
                  Like
                </button>
                <button
                  type="button"
                  onClick={() => insertToken("❤️")}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                >
                  <Heart className="h-3 w-3 text-rose-500" />
                </button>
                {!isGuest && tasks.length > 0 && (
                  <select
                    value={selectedTaskId}
                    onChange={(e) => setSelectedTaskId(e.target.value)}
                    className="ml-auto max-w-[210px] rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                  >
                    <option value="">Target Task (optional)...</option>
                    {tasks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.issueKey ? `${t.issueKey} — ` : ""}
                        {t.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <form onSubmit={(e) => sendMessage(e, null)} className="flex gap-2">
                <Input
                  value={draft}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder="Type a message... use @name to tag someone or #topic"
                  disabled={!activeChannelId}
                />
                <Button type="submit" disabled={!activeChannelId}>
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
