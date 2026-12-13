"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X, FileText, FolderKanban, MessageSquare, CheckSquare, Clock } from "lucide-react";
import type { SearchHit, SearchScope } from "@/domains/search/entities/SearchTypes";

interface CommandPaletteProps {
  onClose: () => void;
  rolePrefix: "/admin" | "/manager" | "/employee";
}

export function CommandPalette({ onClose, rolePrefix }: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [recents, setRecents] = useState<Array<{ id: string; queryText: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const q = query.trim();
      if (!q) {
        setHits([]);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const isTql = /[=<>~]|\b(AND|OR|IN)\b/i.test(q);
        const params = new URLSearchParams({
          scope,
          limit: "15",
          ...(isTql ? { tql: q } : { q }),
        });
        const res = await fetch(`/api/v1/search?${params.toString()}`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          setError(json.error || "Search unavailable.");
          return;
        }
        setHits(json.data?.hits || []);
        setRecents(json.data?.recentSearches || []);
      } catch {
        setError("Network error while searching.");
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query, scope]);

  const handleNavigate = (hit: SearchHit) => {
    onClose();
    if (hit.entityType === "project" && hit.projectId) {
      router.push(`${rolePrefix}/projects/${hit.projectId}`);
    } else if (hit.entityType === "doc") {
      router.push(`${rolePrefix}/docs?pageId=${encodeURIComponent(hit.id)}`);
    } else if (hit.entityType === "message") {
      router.push(`${rolePrefix}/chat?messageId=${encodeURIComponent(hit.id)}`);
    } else if (hit.projectId) {
      router.push(`${rolePrefix}/projects/${hit.projectId}`);
    } else if (hit.taskId) {
      router.push(`${rolePrefix}/dashboard?taskId=${encodeURIComponent(hit.taskId)}`);
    } else {
      router.push(`${rolePrefix}/search?q=${encodeURIComponent(query)}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-start justify-center pt-20 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="h-4 w-4 text-indigo-600 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks, projects, chats, notes..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
          />
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-950/40 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "tasks", "projects", "docs", "messages", "files"] as const).map((sc) => (
              <button
                key={sc}
                onClick={() => setScope(sc)}
                className={`px-2 py-0.5 rounded-md capitalize font-medium ${
                  scope === sc
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                }`}
              >
                {sc}
              </button>
            ))}
          </div>
          <button
            onClick={() => {
              onClose();
              router.push(`${rolePrefix}/search`);
            }}
            className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
          >
            Open Find Anything →
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-3 space-y-2">
          {error && (
            <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}
          {loading && <p className="text-xs text-slate-400 px-2 py-4">Searching...</p>}
          {!loading && !query.trim() && recents.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-semibold uppercase text-slate-400 px-2">
                Recent Searches
              </div>
              {recents.slice(0, 5).map((r) => (
                <button
                  key={r.id}
                  onClick={() => setQuery(r.queryText)}
                  className="w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Clock className="h-3.5 w-3.5 text-slate-400" />
                  <span>{r.queryText}</span>
                </button>
              ))}
            </div>
          )}

          {!loading && query.trim() && hits.length === 0 && !error && (
            <p className="text-xs text-slate-400 px-2 py-6 text-center">
              No matching results found.
            </p>
          )}

          {hits.map((hit) => {
            const Icon =
              hit.entityType === "project"
                ? FolderKanban
                : hit.entityType === "comment"
                  ? MessageSquare
                  : hit.entityType === "file"
                    ? FileText
                    : CheckSquare;
            return (
              <button
                key={`${hit.entityType}-${hit.id}`}
                onClick={() => handleNavigate(hit)}
                className="w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="h-4 w-4 text-indigo-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {hit.issueKey ? `${hit.issueKey} — ` : ""}
                      {hit.title}
                    </div>
                    {hit.subtitle && (
                      <div className="text-[11px] text-slate-500 truncate">
                        {hit.subtitle}
                      </div>
                    )}
                  </div>
                </div>
                <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                  {hit.entityType}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
