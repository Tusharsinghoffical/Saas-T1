"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  ChevronDown,
  ChevronUp,
  Clock,
  Globe,
  LifeBuoy,
  MessageSquare,
  Plus,
  Radio,
  Trash2,
} from "lucide-react";
import { SupportedLocale, t } from "@/shared/i18n/translations";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";
import { fetchWithSession } from "@/lib/http/authFetch";
import { subscribeRealtimeChannel } from "@/infrastructure/supabase/supabaseClient";

interface QueueItem {
  id: string;
  name: string;
  canned_responses_json?: Array<{ title: string; body: string }>;
}

interface RequestItem {
  id: string;
  queue_id: string;
  requester_id?: string | null;
  subject: string;
  description: string;
  priority: "low" | "medium" | "high" | "urgent";
  status: "open" | "in_progress" | "resolved" | "closed";
  sla_due_at: string;
  slaBreached?: boolean;
}

interface CommentItem {
  id: string;
  body: string;
  is_internal: boolean;
  created_at: string;
}

const STATUS_LABELS: Record<string, string> = {
  open: "Open",
  in_progress: "Being Worked On",
  resolved: "Resolved",
  closed: "Closed",
};

export function ServiceDeskWorkspace({ role }: { role: "admin" | "manager" | "employee" }) {
  const [locale, setLocale] = useState<SupportedLocale>("en");
  const [queues, setQueues] = useState<QueueItem[]>([]);
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [selectedReqId, setSelectedReqId] = useState("");
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");

  const [flagMsg, setFlagMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // New Queue (Admin / Manager only)
  const [newQueueName, setNewQueueName] = useState("");

  // New Request
  const [reqQueueId, setReqQueueId] = useState("");
  const [reqSubject, setReqSubject] = useState("");
  const [reqDescription, setReqDescription] = useState("");
  const [reqPriority, setReqPriority] = useState<"low" | "medium" | "high" | "urgent">("medium");

  // Comment
  const [commentBody, setCommentBody] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);

  // Notification Preferences (optional collapsible)
  const [showPrefs, setShowPrefs] = useState(false);
  const [digestFreq, setDigestFreq] = useState<"immediate" | "hourly" | "daily" | "off">("immediate");
  const [quietStart, setQuietStart] = useState("22:00");
  const [quietEnd, setQuietEnd] = useState("07:00");

  const isAgent = role === "admin" || role === "manager";

  const selectedRequest = useMemo(
    () => requests.find((r) => r.id === selectedReqId) ?? null,
    [requests, selectedReqId]
  );

  const activeQueue = useMemo(
    () => queues.find((q) => q.id === selectedRequest?.queue_id) ?? null,
    [queues, selectedRequest]
  );

  const loadAll = useCallback(async () => {
    setErrorMsg(null);
    try {
      const qRes = await fetchWithSession("/api/v1/service-desk/queues", { cache: "no-store" });
      if (qRes.status === 403) {
        const qj = await qRes.json().catch(() => ({}));
        setFlagMsg(qj?.error || "Help Desk is turned off for your organization.");
        return;
      }
      if (!qRes.ok) {
        const qj = await qRes.json().catch(() => ({}));
        setErrorMsg(qj?.error || "Could not load Help Desk right now.");
        return;
      }
      setFlagMsg(null);
      const qList: QueueItem[] = (await qRes.json()).data ?? [];
      setQueues(qList);
      if (qList.length > 0) {
        setReqQueueId((prev) => prev || qList[0].id);
      }

      const [rRes, pRes] = await Promise.all([
        fetchWithSession("/api/v1/service-desk/requests", { cache: "no-store" }),
        fetchWithSession("/api/v1/notifications/preferences", { cache: "no-store" }),
      ]);

      if (rRes.ok) {
        const rList: RequestItem[] = (await rRes.json()).data ?? [];
        setRequests(rList);
        if (rList.length > 0) {
          setSelectedReqId((prev) => prev || rList[0].id);
        }
      }
      if (pRes.ok) {
        const pref = (await pRes.json()).data;
        if (pref) {
          setDigestFreq(pref.digest_frequency ?? "immediate");
          setQuietStart(pref.quiet_hours_start ?? "22:00");
          setQuietEnd(pref.quiet_hours_end ?? "07:00");
          if (pref.preferred_locale === "hi") setLocale("hi");
        }
      }
    } catch {
      setErrorMsg("Network error loading Help Desk.");
    }
  }, []);

  const loadComments = useCallback(async (requestId: string) => {
    if (!requestId) {
      setComments([]);
      return;
    }
    const res = await fetchWithSession(
      `/api/v1/service-desk/comments?requestId=${encodeURIComponent(requestId)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      setComments((await res.json()).data ?? []);
    }
  }, []);

  useEffect(() => {
    loadAll();
    fetchWithSession("/api/v1/user/profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.data?.id) setCurrentUserId(j.data.id);
      })
      .catch(() => {});
  }, [loadAll]);

  useEffect(() => {
    if (selectedReqId) loadComments(selectedReqId);
  }, [selectedReqId, loadComments]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reqId = new URLSearchParams(window.location.search).get("requestId");
    if (reqId) setSelectedReqId(reqId);

    const onDeepLink = (ev: any) => {
      if (ev?.detail?.requestId) setSelectedReqId(ev.detail.requestId);
    };
    window.addEventListener("tasq:open_deeplink", onDeepLink);
    return () => window.removeEventListener("tasq:open_deeplink", onDeepLink);
  }, []);

  // Live Sync on requests & replies
  useEffect(() => {
    return subscribeRealtimeChannel((supabase) =>
      supabase
        .channel("help-desk-sync")
        .on("postgres_changes", { event: "*", schema: "public", table: "service_requests" }, () => {
          loadAll();
        })
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "service_request_comments" },
          () => {
            if (selectedReqId) loadComments(selectedReqId);
          }
        )
        .subscribe()
    );
  }, [loadAll, loadComments, selectedReqId]);

  const handleCreateQueue = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetchWithSession("/api/v1/service-desk/queues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newQueueName.trim(),
        cannedResponsesJson: [
          {
            title: "Working on it",
            body: "Thanks for reaching out! We received your request and are reviewing it.",
          },
          {
            title: "Resolved",
            body: "Your request has been resolved. Let us know if you need more help.",
          },
        ],
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to create category.");
      return;
    }
    setNewQueueName("");
    setStatusMsg("Support category added.");
    await loadAll();
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqQueueId) return;
    setErrorMsg(null);
    const res = await fetchWithSession("/api/v1/service-desk/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        queueId: reqQueueId,
        subject: reqSubject.trim(),
        description: reqDescription.trim(),
        priority: reqPriority,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to send request.");
      return;
    }
    setReqSubject("");
    setReqDescription("");
    setStatusMsg("Help request sent! Our team can see it now.");
    await loadAll();
    if (json.data?.id) setSelectedReqId(json.data.id);
  };

  const handleStatusChange = async (
    requestId: string,
    status: "open" | "in_progress" | "resolved" | "closed"
  ) => {
    const res = await fetchWithSession("/api/v1/service-desk/requests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId, status }),
    });
    if (res.ok) {
      setStatusMsg(`Marked request as ${STATUS_LABELS[status] || status}.`);
      await loadAll();
    } else {
      const j = await res.json().catch(() => ({}));
      setErrorMsg(j?.error || "Could not update status.");
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReqId || !commentBody.trim()) return;
    const res = await fetchWithSession("/api/v1/service-desk/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: selectedReqId,
        body: commentBody.trim(),
        isInternal: isAgent ? isInternalNote : false,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to send reply.");
      return;
    }
    setCommentBody("");
    setIsInternalNote(false);
    await loadComments(selectedReqId);
  };

  const handleSavePreferences = async (nextLocale: SupportedLocale = locale) => {
    setErrorMsg(null);
    const res = await fetchWithSession("/api/v1/notifications/preferences", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        digestFrequency: digestFreq,
        quietHoursStart: quietStart || null,
        quietHoursEnd: quietEnd || null,
        preferredLocale: nextLocale,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to save preferences.");
      return;
    }
    setLocale(nextLocale);
    setStatusMsg("Settings saved.");
  };

  if (flagMsg) {
    return (
      <FeatureDisabledCard
        title="Help Desk is turned off"
        flagKey="service_desk"
        canEnable={role === "admin"}
        onEnabled={loadAll}
        icon={<LifeBuoy className="h-6 w-6 text-amber-500" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-indigo-500/10 p-2.5 text-indigo-600 dark:text-indigo-400">
            <LifeBuoy className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                {role === "admin"
                  ? "Company Help Desk & Support Queues"
                  : role === "manager"
                    ? "Team Help Desk"
                    : "Help Desk"}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                <Radio className="h-2.5 w-2.5 animate-pulse" />
                Live
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {role === "admin"
                ? "Create support categories, reply to team requests, use quick replies, and update ticket status."
                : role === "manager"
                  ? "View and answer help requests from your team and update progress."
                  : "Ask IT, HR, or your Manager for help and track answers live."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-slate-400" />
          <button
            type="button"
            onClick={() => handleSavePreferences(locale === "en" ? "hi" : "en")}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Language: {locale === "hi" ? "Hindi" : "English"}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Ask for Help (+ Queue creator for Admin/Manager only) */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 lg:col-span-4">
          {isAgent && (
            <form onSubmit={handleCreateQueue} className="space-y-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Add Support Category
              </h2>
              <div className="flex gap-1.5">
                <input
                  value={newQueueName}
                  onChange={(e) => setNewQueueName(e.target.value)}
                  placeholder="e.g. IT Help, HR, Access..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  required
                />
                <button
                  type="submit"
                  className="flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>
            </form>
          )}

          <form onSubmit={handleSubmitRequest} className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isAgent ? "Create Help Request" : "Ask for Help"}
            </h2>
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-[11px] text-slate-500">Category</label>
                {role === "admin" && reqQueueId && queues.length > 1 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!window.confirm("Master Delete this support category?")) return;
                      const res = await fetchWithSession(
                        `/api/v1/service-desk/queues?queueId=${encodeURIComponent(reqQueueId)}`,
                        { method: "DELETE" }
                      );
                      if (res.ok) {
                        setReqQueueId("");
                        setStatusMsg("Category deleted.");
                        await loadAll();
                      }
                    }}
                    title="Master Delete Category"
                    className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-500 hover:underline"
                  >
                    <Trash2 className="h-3 w-3" /> Delete category
                  </button>
                )}
              </div>
              <select
                value={reqQueueId}
                onChange={(e) => setReqQueueId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {queues.length === 0 && <option value="">No support category yet</option>}
                {queues.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.name}
                  </option>
                ))}
              </select>
            </div>
            <input
              value={reqSubject}
              onChange={(e) => setReqSubject(e.target.value)}
              placeholder="What do you need help with?"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              required
            />
            <textarea
              rows={3}
              value={reqDescription}
              onChange={(e) => setReqDescription(e.target.value)}
              placeholder="Explain your problem in simple words..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="flex gap-2">
              <select
                value={reqPriority}
                onChange={(e) => setReqPriority(e.target.value as any)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="low">Low Priority</option>
                <option value="medium">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
              <button
                type="submit"
                disabled={!reqQueueId}
                className="flex-1 rounded-lg bg-emerald-600 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                Send Request
              </button>
            </div>
          </form>

          {isAgent && (
            <div className="border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowPrefs((v) => !v)}
                className="flex w-full items-center justify-between font-semibold text-slate-600 dark:text-slate-300"
              >
                <span className="flex items-center gap-1.5">
                  <Bell className="h-3.5 w-3.5 text-indigo-500" />
                  {t(locale, "notifications.quietHours")}
                </span>
                {showPrefs ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {showPrefs && (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      value={digestFreq}
                      onChange={(e) => setDigestFreq(e.target.value as any)}
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    >
                      <option value="immediate">Instant</option>
                      <option value="hourly">Hourly</option>
                      <option value="daily">Daily</option>
                      <option value="off">Off</option>
                    </select>
                    <input
                      value={quietStart}
                      onChange={(e) => setQuietStart(e.target.value)}
                      placeholder="22:00"
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <input
                      value={quietEnd}
                      onChange={(e) => setQuietEnd(e.target.value)}
                      placeholder="07:00"
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-1 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSavePreferences(locale)}
                    className="w-full rounded-lg bg-slate-200 py-1.5 text-xs font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Save Notification Settings
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Center: Requests List */}
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 lg:col-span-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {isAgent ? `All Help Requests (${requests.length})` : `My Requests (${requests.length})`}
          </h2>
          {requests.map((r) => (
            <div
              key={r.id}
              onClick={() => setSelectedReqId(r.id)}
              className={`w-full cursor-pointer rounded-xl border p-3 text-left text-xs transition ${
                r.id === selectedReqId
                  ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/10"
                  : "border-slate-200 bg-slate-50/70 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/70"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-white truncate">{r.subject}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                    {STATUS_LABELS[r.status] || r.status}
                  </span>
                  {(role === "admin" || r.requester_id === currentUserId) && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const res = await fetchWithSession(
                          `/api/v1/service-desk/requests?requestId=${encodeURIComponent(r.id)}`,
                          { method: "DELETE" }
                        );
                        if (res.ok) {
                          if (selectedReqId === r.id) setSelectedReqId("");
                          setStatusMsg("Help request deleted.");
                          await loadAll();
                        }
                      }}
                      title={role === "admin" ? "Master Delete Request" : "Delete My Request"}
                      className="rounded p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1 capitalize">
                  <Clock className="h-3 w-3" />
                  {r.priority} priority
                </span>
                {isAgent && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      r.slaBreached
                        ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {r.slaBreached ? "Overdue" : "On Track"}
                  </span>
                )}
              </div>
            </div>
          ))}
          {requests.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-500">
              No requests yet. Use the form on the left if you need help!
            </p>
          )}
        </div>

        {/* Right: Replies & Agent Controls */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-indigo-500" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Replies &amp; Updates
              </h2>
            </div>
            {isAgent && selectedRequest && (
              <select
                value={selectedRequest.status}
                onChange={(e) => handleStatusChange(selectedRequest.id, e.target.value as any)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="open">Open</option>
                <option value="in_progress">Being Worked On</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            )}
          </div>

          {selectedRequest ? (
            <>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                <p className="font-semibold text-slate-900 dark:text-white">{selectedRequest.subject}</p>
                {selectedRequest.description && (
                  <p className="mt-1 text-slate-600 dark:text-slate-300">{selectedRequest.description}</p>
                )}
              </div>

              {isAgent && activeQueue?.canned_responses_json && activeQueue.canned_responses_json.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  <span className="text-[10px] font-semibold text-slate-400">Quick Reply:</span>
                  {activeQueue.canned_responses_json.map((cr, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCommentBody(cr.body)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      {cr.title}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddComment} className="space-y-2">
                <textarea
                  rows={3}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Write a reply..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  required
                />
                {isAgent && (
                  <label className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-300">
                    <input
                      type="checkbox"
                      checked={isInternalNote}
                      onChange={(e) => setIsInternalNote(e.target.checked)}
                    />
                    Private team note (employee will not see this)
                  </label>
                )}
                <button
                  type="submit"
                  className="w-full rounded-lg bg-indigo-600 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Send Reply
                </button>
              </form>
            </>
          ) : (
            <p className="py-6 text-center text-xs text-slate-500">
              Select a request to view updates and reply.
            </p>
          )}

          <div className="space-y-2">
            {comments.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl border p-2.5 text-xs ${
                  c.is_internal
                    ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100"
                    : "border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200"
                }`}
              >
                {isAgent && (
                  <p className="mb-1 text-[10px] font-semibold uppercase text-slate-400">
                    {c.is_internal ? "Private Team Note" : "Reply"}
                  </p>
                )}
                <p>{c.body}</p>
                <p className="mt-1 text-[10px] text-slate-400">
                  {new Date(c.created_at).toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
