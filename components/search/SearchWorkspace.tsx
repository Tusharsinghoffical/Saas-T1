"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Search,
  Bookmark,
  Trash2,
  ShieldAlert,
  Clock,
  Radio,
  ArrowRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";
import { fetchWithSession } from "@/lib/http/authFetch";
import { subscribeRealtimeChannel } from "@/infrastructure/supabase/supabaseClient";
import type {
  FilterSubscription,
  RecentSearch,
  SavedFilter,
  SearchHit,
  SearchScope,
} from "@/domains/search/entities/SearchTypes";

interface SearchWorkspaceProps {
  role: "admin" | "manager" | "employee";
}

export function SearchWorkspace({ role }: SearchWorkspaceProps) {
  const canShare = role === "admin" || role === "manager";
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [tqlQuery, setTqlQuery] = useState("status != completed");

  const [hits, setHits] = useState<SearchHit[]>([]);
  const [recents, setRecents] = useState<RecentSearch[]>([]);
  const [filters, setFilters] = useState<SavedFilter[]>([]);
  const [subscriptions, setSubscriptions] = useState<FilterSubscription[]>([]);
  const [loading, setLoading] = useState(false);
  const [flagDisabled, setFlagDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveName, setSaveName] = useState("");

  const loadSavedAndSubs = useCallback(async () => {
    try {
      const [fRes, sRes] = await Promise.all([
        fetchWithSession("/api/v1/search/filters"),
        fetchWithSession("/api/v1/search/subscriptions"),
      ]);
      const [fJson, sJson] = await Promise.all([fRes.json(), sRes.json()]);
      if (fRes.status === 403 && String(fJson.error || "").includes("advanced_search")) {
        setFlagDisabled(true);
        return;
      }
      setFlagDisabled(false);
      if (fJson?.success) setFilters(fJson.data || []);
      if (sJson?.success) setSubscriptions(sJson.data || []);
    } catch {
      // ignore initial
    }
  }, []);

  const buildFilterExpression = useCallback(
    (textVal: string, st: string, pr: string) => {
      const clauses: string[] = [];
      if (st === "open") {
        clauses.push("status != completed");
      } else if (st !== "all") {
        clauses.push(`status = ${st}`);
      }
      if (pr !== "all") {
        clauses.push(`priority = ${pr}`);
      }
      if (textVal.trim()) {
        clauses.push(`text ~ "${textVal.trim().replace(/"/g, "")}"`);
      }
      if (clauses.length === 0) {
        return "status in (pending, in_progress, in_review, completed)";
      }
      return clauses.join(" AND ");
    },
    []
  );

  const runSimpleSearch = useCallback(
    async (
      overrideText?: string,
      overrideScope?: SearchScope,
      overrideStatus?: string,
      overridePriority?: string
    ) => {
      const textVal = (overrideText ?? query).trim();
      const activeScope = overrideScope ?? scope;
      const activeStatus = overrideStatus ?? statusFilter;
      const activePriority = overridePriority ?? priorityFilter;

      setLoading(true);
      setError(null);
      try {
        const useFtsOrBrowse =
          (activeScope !== "all" && activeScope !== "tasks") ||
          (activeStatus === "all" && activePriority === "all");

        const params = new URLSearchParams({
          scope: activeScope,
          limit: "50",
          ...(useFtsOrBrowse
            ? textVal
              ? { q: textVal }
              : {}
            : { tql: buildFilterExpression(textVal, activeStatus, activePriority) }),
        });

        const res = await fetchWithSession(`/api/v1/search?${params.toString()}`);
        const json = await res.json();
        if (res.status === 403 && String(json.error || "").includes("advanced_search")) {
          setFlagDisabled(true);
          return;
        }
        if (!res.ok || !json.success) {
          setError(json.error || "Could not search right now.");
          return;
        }
        setHits(json.data?.hits || []);
        setRecents(json.data?.recentSearches || []);
      } catch {
        setError("Network error while searching.");
      } finally {
        setLoading(false);
      }
    },
    [query, scope, statusFilter, priorityFilter, buildFilterExpression]
  );

  const runTqlDirect = async (rawTql: string) => {
    if (!rawTql.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        scope: "tasks",
        limit: "50",
        tql: rawTql.trim(),
      });
      const res = await fetchWithSession(`/api/v1/search?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Invalid filter query.");
        return;
      }
      setHits(json.data?.hits || []);
    } catch {
      setError("Network error while searching.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSavedAndSubs();
  }, [loadSavedAndSubs]);

  // Live debounced search on text/filter changes
  useEffect(() => {
    if (flagDisabled) return;
    const t = setTimeout(() => {
      runSimpleSearch();
    }, 220);
    return () => clearTimeout(t);
  }, [query, scope, statusFilter, priorityFilter, flagDisabled, runSimpleSearch]);

  // Live sync whenever tasks/docs/messages change
  useEffect(() => {
    return subscribeRealtimeChannel((supabase) =>
      supabase
        .channel("search-live-sync")
        .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, () => {
          runSimpleSearch();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "doc_pages" }, () => {
          runSimpleSearch();
        })
        .subscribe()
    );
  }, [runSimpleSearch]);

  const handleSaveSearch = async () => {
    if (!saveName.trim()) return;
    setError(null);
    try {
      const res = await fetchWithSession("/api/v1/search/filters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: saveName.trim(),
          tqlQuery: buildFilterExpression(query, statusFilter, priorityFilter),
          filterJson: { query, scope, statusFilter, priorityFilter },
          isShared: canShare,
          isQuickFilter: true,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Could not save search.");
        return;
      }
      setSaveName("");
      await loadSavedAndSubs();
    } catch {
      setError("Network error saving search.");
    }
  };

  const getHitLink = (hit: SearchHit): string => {
    if (hit.entityType === "project" && (hit.projectId || hit.id)) {
      return `/${role}/projects/${hit.projectId || hit.id}`;
    }
    if (hit.entityType === "doc") {
      const qs = new URLSearchParams();
      if (hit.spaceId) qs.set("spaceId", hit.spaceId);
      qs.set("pageId", hit.pageId || hit.id);
      return `/${role}/docs?${qs.toString()}`;
    }
    if (hit.entityType === "message") {
      const qs = new URLSearchParams();
      if (hit.channelId) qs.set("channelId", hit.channelId);
      qs.set("messageId", hit.messageId || hit.id);
      return `/${role}/chat?${qs.toString()}`;
    }
    const tid = hit.taskId || hit.id;
    return `/${role}/dashboard?taskId=${encodeURIComponent(tid)}`;
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Search className="h-6 w-6 text-indigo-600" />
            Find Anything
          </h1>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
            <Radio className="h-2.5 w-2.5 animate-pulse" />
            Live
          </span>
        </div>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {role === "admin"
            ? "Find any task, project, team note, chat message, or file across your company."
            : role === "manager"
              ? "Find tasks, projects, notes, and chat channels assigned to you and your managed team."
              : "Find only tasks assigned to you, projects you are part of, team notes, and your chat messages."}
        </p>
      </div>

      {flagDisabled && (
        <FeatureDisabledCard
          title="Find Anything is turned off"
          flagKey="advanced_search"
          canEnable={role === "admin"}
          onEnabled={loadSavedAndSubs}
          icon={<ShieldAlert className="h-6 w-6 text-amber-500" />}
        />
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {!flagDisabled && (
        <>
          {/* Simple Search Card */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-sm">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") runSimpleSearch();
                  }}
                  placeholder="Type anything to search (e.g. login, revonza, bug, SOP)..."
                  className="pl-9 text-sm"
                />
              </div>
              <Button onClick={() => runSimpleSearch()} disabled={loading}>
                {loading ? "Searching..." : "Search"}
              </Button>
            </div>

            {/* Simple Dropdown Filters + 1-Click Pills */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as SearchScope)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="all">Look in: Everything</option>
                <option value="tasks">Tasks Only</option>
                <option value="projects">Projects Only</option>
                <option value="docs">Notes &amp; Docs</option>
                <option value="messages">Team Chat</option>
                <option value="comments">Task Comments</option>
                <option value="files">Files</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="all">Status: Any</option>
                <option value="open">Open Tasks</option>
                <option value="pending">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="in_review">In Review</option>
                <option value="completed">Completed</option>
              </select>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="all">Priority: Any</option>
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setScope("all");
                  setStatusFilter("open");
                  setPriorityFilter("all");
                }}
                className="rounded-full border border-slate-200 px-3 py-1 hover:border-indigo-400 dark:border-slate-700"
              >
                Open Tasks
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setScope("all");
                  setStatusFilter("all");
                  setPriorityFilter("high");
                }}
                className="rounded-full border border-slate-200 px-3 py-1 hover:border-indigo-400 dark:border-slate-700"
              >
                High Priority
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setScope("all");
                  setStatusFilter("completed");
                  setPriorityFilter("all");
                }}
                className="rounded-full border border-slate-200 px-3 py-1 hover:border-indigo-400 dark:border-slate-700"
              >
                Completed
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setScope("all");
                  setStatusFilter("all");
                  setPriorityFilter("all");
                }}
                className="rounded-full border border-slate-200 px-3 py-1 text-slate-500 hover:border-slate-400 dark:border-slate-700"
              >
                Reset
              </button>
            </div>
          </div>

          {/* Results + Saved Searches */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase text-slate-500">
                  Results ({hits.length})
                </h2>
                {loading && <span className="text-[11px] text-indigo-500">Updating...</span>}
              </div>
              {hits.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No matching items found. Try clearing filters or typing another keyword.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {hits.map((h) => (
                    <Link
                      key={`${h.entityType}-${h.id}`}
                      href={getHitLink(h)}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50/80 dark:hover:bg-slate-800/40 px-2 rounded-xl transition"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-white truncate">
                          {h.issueKey ? `${h.issueKey} — ` : ""}
                          {h.title}
                        </div>
                        {h.subtitle && (
                          <div className="text-slate-500 text-[11px] truncate">{h.subtitle}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {h.status && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 capitalize">
                            {h.status.replace("_", " ")}
                          </span>
                        )}
                        {h.priority && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 capitalize">
                            {h.priority}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 uppercase text-[10px]">
                          {h.entityType}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-4">
              {/* Save Current Search */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-sm">
                <h3 className="text-xs font-bold uppercase text-slate-500">
                  Save This Search
                </h3>
                <div className="flex gap-1.5">
                  <Input
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    placeholder="Name (e.g. My High Priority)"
                    className="text-xs h-8"
                  />
                  <Button size="sm" variant="outline" onClick={handleSaveSearch}>
                    <Bookmark className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {filters.length > 0 && (
                  <div className="pt-2 space-y-1.5 border-t border-slate-100 dark:border-slate-800">
                    {filters.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center justify-between gap-2 text-xs py-1"
                      >
                        <button
                          onClick={() => runTqlDirect(f.tqlQuery)}
                          className="truncate text-left font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          {f.name}
                        </button>
                        <button
                          onClick={async () => {
                            await fetchWithSession(`/api/v1/search/filters?filterId=${f.id}`, {
                              method: "DELETE",
                            });
                            await loadSavedAndSubs();
                          }}
                          className="text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {recents.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2 shadow-sm">
                  <h3 className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" /> Recent Searches
                  </h3>
                  {recents.slice(0, 5).map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setQuery(r.queryText)}
                      className="block w-full text-left truncate text-xs text-slate-600 dark:text-slate-300 hover:text-indigo-600"
                    >
                      {r.queryText}
                    </button>
                  ))}
                </div>
              )}

              {/* Optional Collapsible Advanced Section */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <span>Advanced Query (Optional)</span>
                  {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {showAdvanced && (
                  <div className="mt-3 space-y-2 text-xs">
                    <Input
                      value={tqlQuery}
                      onChange={(e) => setTqlQuery(e.target.value)}
                      placeholder="status != completed AND priority = high"
                      className="font-mono text-[11px]"
                    />
                    <Button size="sm" className="w-full" onClick={() => runTqlDirect(tqlQuery)}>
                      Run Query
                    </Button>
                    {subscriptions.length > 0 && (
                      <p className="text-[11px] text-slate-400">
                        {subscriptions.length} active email alert(s)
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
