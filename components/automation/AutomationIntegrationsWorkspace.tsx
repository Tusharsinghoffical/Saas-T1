"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Zap,
  Key,
  Webhook,
  Plug,
  Plus,
  Trash2,
  Sparkles,
  RefreshCw,
  Copy,
  Check,
  Pause,
  Play,
  Loader2,
  AlertCircle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetchWithSession } from "@/lib/http/authFetch";

interface AutomationIntegrationsWorkspaceProps {
  role: "admin" | "manager";
}

type TabId = "automation" | "api_keys" | "webhooks" | "integrations";

const TAB_FLAG_MAP: Record<TabId, string> = {
  automation: "automation_engine",
  api_keys: "public_api",
  webhooks: "outgoing_webhooks",
  integrations: "integrations_hub",
};

const SELECT_CLS =
  "w-full sm:w-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30";

export function AutomationIntegrationsWorkspace({
  role,
}: AutomationIntegrationsWorkspaceProps) {
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<TabId>("automation");
  const [loading, setLoading] = useState(false);

  const [rules, setRules] = useState<any[]>([]);
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [endpoints, setEndpoints] = useState<any[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [connections, setConnections] = useState<any[]>([]);

  const [disabledMessage, setDisabledMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Automation rule form
  const [ruleName, setRuleName] = useState("");
  const [triggerType, setTriggerType] = useState("task.created");
  const [actionType, setActionType] = useState("set_priority");
  const [actionValue, setActionValue] = useState("high");

  // API key form
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<string[]>(["tasks:read", "tasks:write"]);

  // Webhook form
  const [webhookMode, setWebhookMode] = useState<"outgoing" | "incoming">("outgoing");
  const [hookName, setHookName] = useState("");
  const [hookUrl, setHookUrl] = useState("");

  // Integration form
  const [provider, setProvider] = useState("github");

  const loadTab = useCallback(async () => {
    setLoading(true);
    setDisabledMessage(null);
    setActionError(null);
    try {
      if (tab === "automation") {
        const res = await fetchWithSession("/api/v1/automation/rules", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setDisabledMessage(json?.error || "Automation rules are currently turned off for this organization.");
          return;
        }
        if (!res.ok || !json?.success) {
          setActionError(json?.error || "Could not load automation rules.");
          return;
        }
        setRules(json.data || []);
      } else if (tab === "api_keys" && isAdmin) {
        const res = await fetchWithSession("/api/v1/public/keys", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setDisabledMessage(json?.error || "Public API access is currently turned off for this organization.");
          return;
        }
        if (!res.ok || !json?.success) {
          setActionError(json?.error || "Could not load API keys.");
          return;
        }
        setApiKeys(json.data || []);
      } else if (tab === "webhooks" && isAdmin) {
        const res = await fetchWithSession("/api/v1/webhooks/endpoints", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setDisabledMessage(json?.error || "Webhooks are currently turned off for this organization.");
          return;
        }
        if (!res.ok || !json?.success) {
          setActionError(json?.error || "Could not load webhooks.");
          return;
        }
        setEndpoints(json.data?.endpoints || []);
        setDeliveries(json.data?.deliveries || []);
      } else if (tab === "integrations" && isAdmin) {
        const res = await fetchWithSession("/api/v1/integrations", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (res.status === 403) {
          setDisabledMessage(json?.error || "Connected Apps are currently turned off for this organization.");
          return;
        }
        if (!res.ok || !json?.success) {
          setActionError(json?.error || "Could not load connected apps.");
          return;
        }
        setConnections(json.data || []);
      }
    } catch {
      setActionError("Network error while loading workspace settings. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [tab, isAdmin]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const enableFlag = async (flagKey: string) => {
    setActionError(null);
    setSubmitting(true);
    try {
      const res = await fetchWithSession("/api/v1/org/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ flagKey, enabled: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json?.error || "Could not turn on this feature.");
        return;
      }
      setStatusMessage("Feature enabled.");
      await loadTab();
    } catch {
      setActionError("Network error enabling feature.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopySecret = async () => {
    if (!revealedSecret) return;
    try {
      await navigator.clipboard.writeText(revealedSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      // Clipboard may fail on non-HTTPS origins; ignore safely
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim()) {
      setActionError("Please enter a rule name.");
      return;
    }
    if (!actionValue.trim()) {
      setActionError("Please enter a value for the rule action.");
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setStatusMessage(null);
    try {
      const res = await fetchWithSession("/api/v1/automation/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: ruleName.trim(),
          triggerType,
          condition: {},
          action: { type: actionType, value: actionValue.trim() },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setActionError(json?.error || "Could not create automation rule.");
        return;
      }
      setRuleName("");
      setStatusMessage("Automation rule created.");
      await loadTab();
    } catch {
      setActionError("Network error creating rule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleRule = async (ruleId: string, nextActive: boolean) => {
    setActionError(null);
    try {
      const res = await fetchWithSession("/api/v1/automation/rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ruleId, isActive: nextActive }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json?.error || "Could not update rule status.");
        return;
      }
      setStatusMessage(nextActive ? "Rule resumed." : "Rule paused.");
      await loadTab();
    } catch {
      setActionError("Network error updating rule.");
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    setActionError(null);
    try {
      const res = await fetchWithSession(`/api/v1/automation/rules?ruleId=${encodeURIComponent(ruleId)}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json?.error || "Could not delete rule.");
        return;
      }
      setStatusMessage("Rule deleted.");
      await loadTab();
    } catch {
      setActionError("Network error deleting rule.");
    }
  };

  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) {
      setActionError("Please give this API key a name.");
      return;
    }
    if (keyScopes.length === 0) {
      setActionError("Select at least one permission scope.");
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setStatusMessage(null);
    try {
      const res = await fetchWithSession("/api/v1/public/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: keyName.trim(),
          scopes: keyScopes,
          expiresInDays: 90,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setActionError(json?.error || "Could not generate API key.");
        return;
      }
      if (json.data?.rawKey) {
        setRevealedSecret(json.data.rawKey);
      }
      setKeyName("");
      setStatusMessage("API key generated. Save it now—it will not be shown again.");
      await loadTab();
    } catch {
      setActionError("Network error generating API key.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hookName.trim()) {
      setActionError("Please enter a webhook name.");
      return;
    }
    if (webhookMode === "outgoing" && !hookUrl.trim()) {
      setActionError("Please enter a valid https:// URL for the outgoing webhook.");
      return;
    }
    setSubmitting(true);
    setActionError(null);
    setStatusMessage(null);
    try {
      const payload =
        webhookMode === "incoming"
          ? { mode: "incoming", name: hookName.trim() }
          : {
              mode: "outgoing",
              name: hookName.trim(),
              url: hookUrl.trim(),
              events: ["task.created", "task.updated", "task.status_changed"],
            };

      const res = await fetchWithSession("/api/v1/webhooks/endpoints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setActionError(json?.error || "Failed to register webhook.");
        return;
      }
      const secret = json.data?.signingSecret || json.data?.rawToken || json.data?.secretToken || json.data?.token;
      if (secret) {
        setRevealedSecret(secret);
      }
      setHookName("");
      setHookUrl("");
      setStatusMessage(
        webhookMode === "incoming" ? "Incoming webhook created." : "Outgoing webhook added."
      );
      await loadTab();
    } catch {
      setActionError("Network error registering webhook.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Zap className="h-6 w-6 text-indigo-600 flex-shrink-0" />
            Rules & Connected Apps
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            Automate task actions, manage API keys, connect webhooks, and sync external tools.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={loadTab}
          disabled={loading}
          className="h-8 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { id: "automation" as TabId, label: "Automation Rules", icon: Zap, adminOnly: false },
          { id: "api_keys" as TabId, label: "API Keys", icon: Key, adminOnly: true },
          { id: "webhooks" as TabId, label: "Webhooks", icon: Webhook, adminOnly: true },
          { id: "integrations" as TabId, label: "Connected Apps", icon: Plug, adminOnly: true },
        ]
          .filter((t) => !t.adminOnly || isAdmin)
          .map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setStatusMessage(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  tab === t.id
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
      </div>

      {/* Module Disabled Card */}
      {disabledMessage && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
          <span>{disabledMessage}</span>
          {isAdmin && (
            <Button
              size="sm"
              disabled={submitting}
              onClick={() => enableFlag(TAB_FLAG_MAP[tab])}
            >
              <Sparkles className="h-3.5 w-3.5 mr-1" /> Turn On Feature
            </Button>
          )}
        </div>
      )}

      {/* Action / Validation Error Banner (keeps current tab data visible) */}
      {actionError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900/50 dark:bg-rose-950/30 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span className="break-words">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-rose-500 hover:text-rose-700 flex-shrink-0"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-300">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-emerald-600 hover:text-emerald-800 flex-shrink-0"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {revealedSecret && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 p-4 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-emerald-800 dark:text-emerald-300">
              Copy Secret Now (shown once):
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopySecret}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
              >
                {copiedSecret ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedSecret ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                onClick={() => setRevealedSecret(null)}
                className="text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Hide
              </button>
            </div>
          </div>
          <code className="block rounded-lg bg-white/80 dark:bg-slate-950 px-3 py-2 font-mono break-all text-slate-900 dark:text-white border border-emerald-200 dark:border-emerald-900">
            {revealedSecret}
          </code>
        </div>
      )}

      {/* TAB 1: AUTOMATION RULES */}
      {tab === "automation" && !disabledMessage && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddRule}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:flex-wrap gap-2.5 sm:items-center text-xs"
          >
            <Input
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule name (e.g. Mark urgent tasks high priority)"
              className="w-full sm:w-56"
            />
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value)}
              className={SELECT_CLS}
            >
              <option value="task.created">When task is created</option>
              <option value="task.updated">When task is updated</option>
              <option value="task.status_changed">When task status changes</option>
              <option value="task.comment_added">When comment is added</option>
            </select>
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className={SELECT_CLS}
            >
              <option value="set_priority">Set Priority</option>
              <option value="set_status">Set Status</option>
              <option value="add_comment">Add Comment</option>
            </select>
            <Input
              value={actionValue}
              onChange={(e) => setActionValue(e.target.value)}
              placeholder="Value (e.g. high, completed)"
              className="w-full sm:w-40"
            />
            <Button type="submit" size="sm" disabled={submitting} className="w-full sm:w-auto">
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5 mr-1" />
              )}
              Add Rule
            </Button>
          </form>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {rules.length === 0 ? (
              <p className="py-6 text-center text-slate-400">
                {loading ? "Loading rules..." : "No automation rules yet. Create one above to automate repetitive updates."}
              </p>
            ) : (
              rules.map((r) => (
                <div
                  key={r.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{r.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          r.isActive !== false
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        {r.isActive !== false ? "Active" : "Paused"}
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 break-words">
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">{r.triggerType}</span>{" "}
                      → <span>{r.action?.type} ({r.action?.value})</span> · Runs: {r.runCount ?? 0}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(r.id, r.isActive === false)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      {r.isActive === false ? (
                        <>
                          <Play className="h-3 w-3 text-emerald-500" /> Resume
                        </>
                      ) : (
                        <>
                          <Pause className="h-3 w-3 text-amber-500" /> Pause
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(r.id)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      aria-label={`Delete ${r.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PUBLIC API KEYS */}
      {tab === "api_keys" && isAdmin && !disabledMessage && (
        <div className="space-y-4">
          <form
            onSubmit={handleGenerateKey}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs"
          >
            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5 sm:items-center">
              <Input
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                placeholder="API Key label (e.g. CI Deploy Bot)"
                className="w-full sm:w-64"
              />
              <Button type="submit" size="sm" disabled={submitting} className="w-full sm:w-auto">
                Generate Key
              </Button>
              <a
                href="/api/v1/openapi.json"
                target="_blank"
                rel="noreferrer"
                className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline sm:ml-auto"
              >
                View OpenAPI Spec →
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-400">
              <span className="font-semibold">Permissions:</span>
              {["tasks:read", "tasks:write"].map((scope) => (
                <label key={scope} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keyScopes.includes(scope)}
                    onChange={(e) =>
                      setKeyScopes((prev) =>
                        e.target.checked ? [...prev, scope] : prev.filter((s) => s !== scope)
                      )
                    }
                  />
                  <span>{scope}</span>
                </label>
              ))}
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {apiKeys.length === 0 ? (
              <p className="py-6 text-center text-slate-400">
                {loading ? "Loading API keys..." : "No API keys created yet."}
              </p>
            ) : (
              apiKeys.map((k) => (
                <div key={k.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-white">{k.name}</span>{" "}
                    <span className="font-mono text-slate-400">({k.keyPrefix}...)</span> ·{" "}
                    <span className="text-slate-500 dark:text-slate-400">
                      {(k.scopes || []).join(", ")}
                    </span>
                  </div>
                  {!k.revokedAt ? (
                    <button
                      type="button"
                      onClick={async () => {
                        setActionError(null);
                        try {
                          const res = await fetchWithSession(
                            `/api/v1/public/keys?keyId=${encodeURIComponent(k.id)}`,
                            { method: "DELETE" }
                          );
                          const json = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            setActionError(json?.error || "Could not revoke key.");
                            return;
                          }
                          setStatusMessage("API key revoked.");
                          await loadTab();
                        } catch {
                          setActionError("Network error revoking API key.");
                        }
                      }}
                      className="text-rose-500 font-semibold hover:underline"
                    >
                      Revoke
                    </button>
                  ) : (
                    <span className="text-slate-400">Revoked</span>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WEBHOOKS & DLQ */}
      {tab === "webhooks" && isAdmin && !disabledMessage && (
        <div className="space-y-4">
          <form
            onSubmit={handleRegisterWebhook}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:flex-wrap gap-2.5 sm:items-center text-xs"
          >
            <select
              value={webhookMode}
              onChange={(e) => setWebhookMode(e.target.value as "outgoing" | "incoming")}
              className={SELECT_CLS}
            >
              <option value="outgoing">Outgoing Webhook</option>
              <option value="incoming">Incoming Webhook</option>
            </select>
            <Input
              value={hookName}
              onChange={(e) => setHookName(e.target.value)}
              placeholder="Webhook name"
              className="w-full sm:w-48"
            />
            {webhookMode === "outgoing" && (
              <Input
                value={hookUrl}
                onChange={(e) => setHookUrl(e.target.value)}
                placeholder="https://example.com/webhooks/tasq"
                className="w-full sm:flex-1 sm:min-w-[220px]"
              />
            )}
            <Button type="submit" size="sm" disabled={submitting} className="w-full sm:w-auto">
              {webhookMode === "incoming" ? "Create Incoming Token" : "Register Outgoing Webhook"}
            </Button>
          </form>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 text-xs">
            <div className="font-bold uppercase tracking-wider text-[11px] text-slate-400">
              Endpoints ({endpoints.length}) & Recent Deliveries ({deliveries.length})
            </div>
            {endpoints.length === 0 && deliveries.length === 0 && (
              <p className="py-4 text-center text-slate-400">
                {loading ? "Loading webhooks..." : "No webhook endpoints registered yet."}
              </p>
            )}
            {endpoints.map((ep) => (
              <div key={ep.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-t border-slate-100 dark:border-slate-800 first:border-t-0">
                <div className="min-w-0 flex-1 break-all">
                  <strong className="text-slate-900 dark:text-white">{ep.name}</strong> —{" "}
                  <span className="text-slate-500 dark:text-slate-400">{ep.url}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setActionError(null);
                    try {
                      const res = await fetchWithSession(
                        `/api/v1/webhooks/endpoints?endpointId=${encodeURIComponent(ep.id)}`,
                        { method: "DELETE" }
                      );
                      const json = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        setActionError(json?.error || "Could not delete endpoint.");
                        return;
                      }
                      setStatusMessage("Webhook endpoint deleted.");
                      await loadTab();
                    } catch {
                      setActionError("Network error deleting endpoint.");
                    }
                  }}
                  className="text-rose-500 font-semibold hover:underline flex-shrink-0"
                >
                  Delete
                </button>
              </div>
            ))}
            {deliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-t border-slate-100 dark:border-slate-800"
              >
                <span>
                  <span className="font-mono">{d.eventType}</span> · <strong>{d.status}</strong> (attempts: {d.attempts})
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    setActionError(null);
                    try {
                      const res = await fetchWithSession("/api/v1/webhooks/deliveries/replay", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ deliveryId: d.id }),
                      });
                      const json = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        setActionError(json?.error || "Could not replay delivery.");
                        return;
                      }
                      setStatusMessage("Delivery replay queued.");
                      await loadTab();
                    } catch {
                      setActionError("Network error replaying delivery.");
                    }
                  }}
                  className="text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 font-medium hover:underline"
                >
                  <RefreshCw className="h-3 w-3" /> Replay
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: CONNECTED APPS */}
      {tab === "integrations" && isAdmin && !disabledMessage && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row sm:flex-wrap gap-2.5 sm:items-center text-xs">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className={SELECT_CLS}
            >
              <option value="slack">Slack (2-Way & Slash Commands)</option>
              <option value="google_calendar">Google Calendar Sync</option>
              <option value="github">GitHub PR / Commit Link</option>
              <option value="gitlab">GitLab MR Sync</option>
              <option value="figma">Figma Unfurl</option>
              <option value="google_drive">Google Drive Unfurl</option>
              <option value="email_to_task">Email-to-Task Inbound</option>
            </select>
            <Button
              type="button"
              size="sm"
              disabled={submitting}
              className="w-full sm:w-auto"
              onClick={async () => {
                setActionError(null);
                setSubmitting(true);
                try {
                  const res = await fetchWithSession("/api/v1/integrations", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      provider,
                      configJson: { enabledAt: new Date().toISOString() },
                    }),
                  });
                  const json = await res.json().catch(() => ({}));
                  if (!res.ok || !json?.success) {
                    setActionError(json?.error || "Failed to connect app.");
                    return;
                  }
                  setStatusMessage(`Connected ${provider.replace("_", " ")}.`);
                  await loadTab();
                } catch {
                  setActionError("Network error connecting app.");
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              Connect App
            </Button>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {connections.length === 0 ? (
              <p className="py-6 text-center text-slate-400">
                {loading ? "Loading connected apps..." : "No external apps connected yet."}
              </p>
            ) : (
              connections.map((c) => (
                <div key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold uppercase text-slate-900 dark:text-white">
                      {String(c.provider).replaceAll("_", " ")}
                    </span>
                    <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Connected
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setActionError(null);
                      try {
                        const res = await fetchWithSession(
                          `/api/v1/integrations?connectionId=${encodeURIComponent(c.id)}`,
                          { method: "DELETE" }
                        );
                        const json = await res.json().catch(() => ({}));
                        if (!res.ok) {
                          setActionError(json?.error || "Failed to disconnect app.");
                          return;
                        }
                        setStatusMessage("App disconnected.");
                        await loadTab();
                      } catch {
                        setActionError("Network error disconnecting app.");
                      }
                    }}
                    className="text-rose-500 font-semibold hover:underline"
                  >
                    Disconnect
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
