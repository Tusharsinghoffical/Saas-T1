"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bot,
  Search,
  Sparkles,
  Terminal,
  FileText,
  ListTodo,
  Copy,
  Check,
  ArrowRight,
  Plus,
} from "lucide-react";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";
import { fetchWithSession } from "@/lib/http/authFetch";

export function AiParityWorkspace({ role }: { role: "admin" | "manager" | "employee" }) {
  const [tab, setTab] = useState<"qa" | "summarize" | "tql" | "m2t">("qa");
  const [query, setQuery] = useState("");
  const [summaryType, setSummaryType] = useState<
    "task" | "doc" | "message" | "sprint" | "standup" | "catchup"
  >("standup");
  const [targetId, setTargetId] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [result, setResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [flagMsg, setFlagMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [creatingTask, setCreatingTask] = useState(false);
  const [copiedTql, setCopiedTql] = useState(false);

  const canCreateTask = role === "admin" || role === "manager";

  const runAction = async (payload: Record<string, unknown>) => {
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setFlagMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/ai/parity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 403 || String(json?.error || "").toLowerCase().includes("flag")) {
          setFlagMsg(json?.error || "AI Helper is turned off for your organization.");
        } else {
          setErrorMsg(json?.error || "Could not process your AI request.");
        }
        return;
      }
      setResult(json.data);
    } catch {
      setErrorMsg("Network error contacting AI Helper. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTql(true);
      setTimeout(() => setCopiedTql(false), 2000);
    } catch {
      // Clipboard may not be available on insecure origins
    }
  };

  const handleCreateDraftTask = async (draft: {
    title?: string;
    description?: string;
    priority?: string;
  }) => {
    if (!draft?.title) return;
    setCreatingTask(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const validPriority = ["low", "medium", "high", "urgent"].includes(
        String(draft.priority || "").toLowerCase()
      )
        ? String(draft.priority).toLowerCase()
        : "medium";
      const res = await fetchWithSession("/api/v1/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: String(draft.title).slice(0, 180),
          description: draft.description ? String(draft.description) : "",
          priority: validPriority,
          status: "pending",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Could not create task from draft.");
        return;
      }
      setStatusMsg(`Task "${draft.title}" created successfully!`);
      setMessageBody("");
    } catch {
      setErrorMsg("Network error creating task.");
    } finally {
      setCreatingTask(false);
    }
  };

  if (flagMsg) {
    return (
      <FeatureDisabledCard
        title="AI Helper is turned off"
        flagKey="ai_parity"
        canEnable={role === "admin"}
        onEnabled={() => {
          setFlagMsg(null);
        }}
        icon={<Sparkles className="h-6 w-6 text-amber-500" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <Bot className="h-6 w-6 text-indigo-600 dark:text-indigo-400 flex-shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              Workspace AI Helper
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ask questions across tasks, docs & team chat, generate summaries, build search filters, or turn messages into tasks ({role}). Quick Calls & voice clips stay private.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 w-full sm:w-auto">
          {(
            [
              ["qa", "Ask Workspace", Search],
              ["summarize", "Summaries", FileText],
              ["tql", "Filter Builder", Terminal],
              ["m2t", "Msg → Task", ListTodo],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setResult(null);
                setErrorMsg(null);
                setStatusMsg(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                tab === id
                  ? "bg-indigo-600 text-white shadow-sm"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-4 shadow-sm">
        {/* TAB 1: HYBRID Q&A */}
        {tab === "qa" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction({ action: "qa", query, topK: 5 });
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask anything about your tasks, docs, or channels..."
              className="min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              required
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {loading ? "Searching..." : "Ask AI"}
            </button>
          </form>
        )}

        {/* TAB 2: SUMMARIES */}
        {tab === "summarize" && (
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            <select
              value={summaryType}
              onChange={(e) => setSummaryType(e.target.value as any)}
              className="w-full sm:w-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
            >
              <option value="standup">Daily Standup</option>
              <option value="catchup">Catch-Up Digest</option>
              <option value="sprint">Sprint Summary</option>
              <option value="task">Recent Tasks</option>
              <option value="doc">Notes & Docs</option>
              <option value="message">Channel Messages</option>
            </select>
            <input
              value={targetId}
              onChange={(e) => setTargetId(e.target.value)}
              placeholder="Optional Doc or Channel ID (leave blank for latest)"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                runAction({
                  action: "summarize",
                  targetType: summaryType,
                  ...(targetId.trim() ? { targetId: targetId.trim() } : {}),
                })
              }
              className="w-full sm:w-auto rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              {loading ? "Summarizing..." : "Generate Summary"}
            </button>
          </div>
        )}

        {/* TAB 3: NL TO TQL */}
        {tab === "tql" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction({ action: "nl_to_tql", query });
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. high priority pending tasks assigned to me"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              required
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              <Terminal className="h-3.5 w-3.5" />
              {loading ? "Building..." : "Build Filter"}
            </button>
          </form>
        )}

        {/* TAB 4: MSG TO TASK */}
        {tab === "m2t" && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAction({ action: "message_to_task", messageBody });
            }}
            className="space-y-2.5"
          >
            <textarea
              rows={3}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder="Paste a chat message or request here to turn it into a structured task..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              required
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full sm:w-auto rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
            >
              {loading ? "Extracting..." : "Extract Task Draft"}
            </button>
          </form>
        )}

        {/* FORMATTED OUTPUTS */}
        {result && tab === "qa" && (
          <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Answer
              </span>
              <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {result.mode === "groq" ? "AI Answer" : "Workspace Match"}
              </span>
            </div>
            <div className="whitespace-pre-line rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
              {result.answer}
            </div>
            {Array.isArray(result.citations) && result.citations.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Sources ({result.citations.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {result.citations.map((c: any) => (
                    <div
                      key={`${c.sourceType}-${c.sourceId}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-2.5 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700 dark:text-indigo-300">
                          {c.sourceType}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Match {Math.round(Number(c.score || 0) * 100)}%
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 line-clamp-2 break-words">
                        {c.snippet}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {result && tab === "summarize" && (
          <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 capitalize">
                {result.targetType} Summary ({result.itemCount ?? 0} items)
              </span>
              <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[10px] text-slate-500">
                {result.mode === "groq" ? "AI Summary" : "Live Digest"}
              </span>
            </div>
            <div className="whitespace-pre-line rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
              {result.summary}
            </div>
          </div>
        )}

        {result && tab === "tql" && (
          <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Generated Filter Query
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
              <code className="text-xs font-mono text-indigo-600 dark:text-indigo-300 break-all">
                {result.tql}
              </code>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyText(result.tql || "")}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                >
                  {copiedTql ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                  {copiedTql ? "Copied" : "Copy"}
                </button>
                <Link
                  href={`/${role}/search`}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                >
                  Open Search <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>
          </div>
        )}

        {result && tab === "m2t" && result.draft && (
          <div className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Task Draft Preview
              </span>
              <span className="rounded-full bg-indigo-50 dark:bg-indigo-950/50 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-700 dark:text-indigo-300">
                Priority: {result.draft.priority || "medium"}
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 space-y-1.5 text-xs">
              <div className="font-bold text-slate-900 dark:text-white text-sm">
                {result.draft.title}
              </div>
              <p className="text-slate-600 dark:text-slate-300 whitespace-pre-line">
                {result.draft.description}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canCreateTask ? (
                <button
                  type="button"
                  disabled={creatingTask}
                  onClick={() => handleCreateDraftTask(result.draft)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {creatingTask ? "Creating..." : "Create Task Now"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    handleCopyText(
                      `${result.draft.title} (${result.draft.priority || "medium"})\n${result.draft.description || ""}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Draft
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
