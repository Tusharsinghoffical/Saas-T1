"use client";

import React, { useCallback, useEffect, useState } from "react";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";
import { fetchWithSession } from "@/lib/http/authFetch";
import {
  Download,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  AlertCircle,
  X,
} from "lucide-react";

interface CustomRole {
  id: string;
  name: string;
  baseRole: "manager" | "employee";
  permissions: string[];
}

interface SecuritySession {
  id: string;
  user_id: string;
  ip_address: string | null;
  user_agent: string | null;
  last_seen_at: string;
}

const ALL_PERMISSIONS = [
  "tasks.create",
  "tasks.edit",
  "tasks.delete",
  "projects.manage",
  "sprints.manage",
  "docs.manage",
  "reports.export",
  "chat.moderate",
  "automation.manage",
  "security.view_audit",
];

const INPUT_CLS =
  "w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30";

export function EnterpriseSecurityWorkspace() {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flagMsg, setFlagMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Org Security Policy
  const [requireMfa, setRequireMfa] = useState(false);
  const [sessionTimeout, setSessionTimeout] = useState(480);
  const [cidrsText, setCidrsText] = useState("");
  const [retentionDays, setRetentionDays] = useState(365);
  const [guestMaxDays, setGuestMaxDays] = useState(30);
  const [googleSso, setGoogleSso] = useState(false);
  const [microsoftSso, setMicrosoftSso] = useState(false);
  const [scimEnabled, setScimEnabled] = useState(false);

  // Custom Roles
  const [roles, setRoles] = useState<CustomRole[]>([]);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleBase, setNewRoleBase] = useState<"manager" | "employee">("employee");
  const [selectedPerms, setSelectedPerms] = useState<string[]>(["tasks.create", "tasks.edit"]);

  // MFA
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [totpCode, setTotpCode] = useState("");

  // Sessions & Audit
  const [sessions, setSessions] = useState<SecuritySession[]>([]);
  const [auditRows, setAuditRows] = useState<any[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const pRes = await fetchWithSession("/api/v1/security/policies", { cache: "no-store" });
      if (pRes.status === 403) {
        const pj = await pRes.json().catch(() => ({}));
        setFlagMsg(pj?.error || "Security & Access is turned off for your company.");
        return;
      }
      setFlagMsg(null);
      if (pRes.ok) {
        const pj = await pRes.json().catch(() => ({}));
        const d = pj?.data;
        if (d) {
          setRequireMfa(Boolean(d.requireMfa));
          setSessionTimeout(d.sessionTimeoutMinutes ?? 480);
          setCidrsText((d.ipAllowlistCidrs ?? []).join(", "));
          setRetentionDays(d.dataRetentionDays ?? 365);
          setGuestMaxDays(d.guestMaxExpiryDays ?? 30);
          setGoogleSso(Boolean(d.ssoConfig?.googleEnabled));
          setMicrosoftSso(Boolean(d.ssoConfig?.microsoftEnabled));
          setScimEnabled(Boolean(d.ssoConfig?.scimEnabled));
        }
      } else {
        const pj = await pRes.json().catch(() => ({}));
        setErrorMsg(pj?.error || "Could not load organization security policy.");
      }

      const auditQuery = auditActionFilter.trim()
        ? `?action=${encodeURIComponent(auditActionFilter.trim())}&limit=50`
        : "?limit=50";

      const [rRes, mRes, sRes, aRes] = await Promise.all([
        fetchWithSession("/api/v1/security/roles", { cache: "no-store" }),
        fetchWithSession("/api/v1/security/mfa", { cache: "no-store" }),
        fetchWithSession("/api/v1/security/sessions", { cache: "no-store" }),
        fetchWithSession(`/api/v1/security/audit${auditQuery}`, { cache: "no-store" }),
      ]);

      if (rRes.ok) setRoles((await rRes.json()).data ?? []);
      if (mRes.ok) setMfaEnabled(Boolean((await mRes.json()).data?.enabled));
      if (sRes.ok) setSessions((await sRes.json()).data ?? []);
      if (aRes.ok) setAuditRows((await aRes.json()).data?.rows ?? []);
    } catch {
      setErrorMsg("Network error loading security settings.");
    } finally {
      setLoading(false);
    }
  }, [auditActionFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    const cidrs = cidrsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const res = await fetchWithSession("/api/v1/security/policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requireMfa,
          sessionTimeoutMinutes: Number(sessionTimeout),
          ipAllowlistCidrs: cidrs,
          dataRetentionDays: Number(retentionDays),
          guestMaxExpiryDays: Number(guestMaxDays),
          ssoConfig: {
            googleEnabled: googleSso,
            microsoftEnabled: microsoftSso,
            scimEnabled,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to update security policy.");
        return;
      }
      setStatusMsg("Security settings saved.");
      await loadAll();
    } catch {
      setErrorMsg("Network error saving security policy.");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) {
      setErrorMsg("Please enter a role name.");
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/security/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newRoleName.trim(),
          baseRole: newRoleBase,
          permissions: selectedPerms,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to create custom role.");
        return;
      }
      setNewRoleName("");
      setStatusMsg("Custom role created.");
      await loadAll();
    } catch {
      setErrorMsg("Network error creating role.");
    } finally {
      setSaving(false);
    }
  };

  const handleEnrollMfa = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/security/mfa", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to start 2FA setup.");
        return;
      }
      setEnrollSecret(json.data.secret);
      setRecoveryCodes(json.data.recoveryCodes ?? []);
    } catch {
      setErrorMsg("Network error starting 2FA enrollment.");
    }
  };

  const handleVerifyMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/security/mfa", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: totpCode.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || "Invalid 6-digit code.");
        return;
      }
      setMfaEnabled(true);
      setEnrollSecret(null);
      setTotpCode("");
      setStatusMsg("Two-factor authentication is now active.");
      await loadAll();
    } catch {
      setErrorMsg("Network error verifying code.");
    }
  };

  const handleExportAuditCsv = async () => {
    setErrorMsg(null);
    try {
      const q = auditActionFilter.trim()
        ? `?action=${encodeURIComponent(auditActionFilter.trim())}&limit=200`
        : "?limit=200";
      const res = await fetchWithSession(`/api/v1/security/audit${q}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.data?.csv) {
        setErrorMsg(json?.error || "Could not export audit CSV.");
        return;
      }
      const blob = new Blob([json.data.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "tasq-one-security-audit.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg("Network error exporting audit CSV.");
    }
  };

  if (flagMsg) {
    return (
      <FeatureDisabledCard
        title="Security & Access is turned off"
        flagKey="enterprise_security"
        canEnable
        onEnabled={loadAll}
        icon={<Shield className="h-6 w-6 text-amber-500" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <Shield className="h-6 w-6 text-indigo-600 dark:text-indigo-400 flex-shrink-0 mt-0.5 sm:mt-0" />
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
              Security & Access
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sign-in rules, two-factor verification (2FA), custom roles, active devices & audit CSV export
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 px-4 py-2 text-xs text-rose-700 dark:text-rose-300">
          <span className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span className="break-words">{errorMsg}</span>
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {statusMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} aria-label="Dismiss status">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Org Security Policies */}
        <form
          onSubmit={handleSavePolicy}
          className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Organization Policies & SSO
            </h2>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={requireMfa}
              onChange={(e) => setRequireMfa(e.target.checked)}
            />
            Require two-factor login (2FA) for all workspace members
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <label className="text-slate-600 dark:text-slate-400">
              Session Timeout (min)
              <input
                type="number"
                min={15}
                value={sessionTimeout}
                onChange={(e) => setSessionTimeout(Number(e.target.value))}
                className={`mt-1 ${INPUT_CLS}`}
              />
            </label>
            <label className="text-slate-600 dark:text-slate-400">
              Data Retention (days)
              <input
                type="number"
                min={30}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value))}
                className={`mt-1 ${INPUT_CLS}`}
              />
            </label>
            <label className="text-slate-600 dark:text-slate-400">
              Guest Max (days)
              <input
                type="number"
                min={1}
                value={guestMaxDays}
                onChange={(e) => setGuestMaxDays(Number(e.target.value))}
                className={`mt-1 ${INPUT_CLS}`}
              />
            </label>
          </div>

          <label className="block text-xs text-slate-600 dark:text-slate-400">
            Allowed IP Ranges (IPv4 CIDR, comma-separated, leave blank for all)
            <input
              value={cidrsText}
              onChange={(e) => setCidrsText(e.target.value)}
              placeholder="203.0.113.0/24, 198.51.100.10/32"
              className={`mt-1 ${INPUT_CLS}`}
            />
          </label>

          <div className="flex flex-wrap gap-4 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={googleSso}
                onChange={(e) => setGoogleSso(e.target.checked)}
              />
              Google OAuth
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={microsoftSso}
                onChange={(e) => setMicrosoftSso(e.target.checked)}
              />
              Microsoft OAuth
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={scimEnabled}
                onChange={(e) => setScimEnabled(e.target.checked)}
              />
              SAML / SCIM Ready
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto rounded-lg bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50"
          >
            Save Policies
          </button>
        </form>

        {/* TOTP MFA + Active Sessions */}
        <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Your Two-Factor Security (2FA)
              </h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                mfaEnabled
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              {mfaEnabled ? "Enabled" : "Not Enrolled"}
            </span>
          </div>

          {!enrollSecret && (
            <button
              type="button"
              onClick={handleEnrollMfa}
              className="w-full sm:w-auto rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white transition"
            >
              {mfaEnabled ? "Rotate 2FA Secret" : "Set Up Authenticator App"}
            </button>
          )}

          {enrollSecret && (
            <form
              onSubmit={handleVerifyMfa}
              className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs"
            >
              <p className="text-slate-700 dark:text-slate-300 break-all">
                Secret Key: <code className="font-mono text-indigo-600 dark:text-indigo-300">{enrollSecret}</code>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                Backup recovery codes (save once): {recoveryCodes.join(" • ")}
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="6-digit code"
                  maxLength={6}
                  className="w-full sm:w-36 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
                  required
                />
                <button
                  type="submit"
                  className="w-full sm:w-auto rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 font-medium text-white"
                >
                  Verify & Activate
                </button>
              </div>
            </form>
          )}

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
              Active Sessions ({sessions.length})
            </h3>
            <div className="max-h-40 space-y-1.5 overflow-auto">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="min-w-0 truncate text-slate-700 dark:text-slate-300">
                    {s.ip_address || "unknown IP"} — {new Date(s.last_seen_at).toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      setErrorMsg(null);
                      const res = await fetchWithSession(
                        `/api/v1/security/sessions?sessionId=${encodeURIComponent(s.id)}`,
                        { method: "DELETE" }
                      );
                      if (!res.ok) {
                        const j = await res.json().catch(() => ({}));
                        setErrorMsg(j?.error || "Could not sign out session.");
                        return;
                      }
                      setStatusMsg("Session signed out.");
                      await loadAll();
                    }}
                    className="text-rose-600 dark:text-rose-400 font-semibold hover:underline flex-shrink-0"
                  >
                    Revoke
                  </button>
                </div>
              ))}
              {sessions.length === 0 && (
                <p className="text-xs text-slate-400 dark:text-slate-500">No tracked sessions yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Custom Roles & Audit Export */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Custom Roles ({roles.length})
            </h2>
          </div>
          <form onSubmit={handleCreateRole} className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="Role name (e.g. Release Lead)"
                className="min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                required
              />
              <select
                value={newRoleBase}
                onChange={(e) => setNewRoleBase(e.target.value as "manager" | "employee")}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              >
                <option value="employee">Base: Employee</option>
                <option value="manager">Base: Manager</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ALL_PERMISSIONS.map((perm) => (
                <label
                  key={perm}
                  className="flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selectedPerms.includes(perm)}
                    onChange={(e) =>
                      setSelectedPerms((prev) =>
                        e.target.checked ? [...prev, perm] : prev.filter((p) => p !== perm)
                      )
                    }
                  />
                  {perm}
                </label>
              ))}
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3.5 py-1.5 text-xs font-semibold text-white transition"
            >
              Create Role
            </button>
          </form>

          <div className="space-y-1.5">
            {roles.length === 0 ? (
              <p className="text-xs text-slate-400">No custom roles created yet.</p>
            ) : (
              roles.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-slate-900 dark:text-white">{r.name}</span>{" "}
                    <span className="text-slate-500 dark:text-slate-400">({r.baseRole})</span>
                    <p className="text-[11px] text-slate-500 break-words">
                      {r.permissions.join(", ")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setErrorMsg(null);
                      const res = await fetchWithSession(
                        `/api/v1/security/roles?roleId=${encodeURIComponent(r.id)}`,
                        { method: "DELETE" }
                      );
                      if (!res.ok) {
                        const j = await res.json().catch(() => ({}));
                        setErrorMsg(j?.error || "Could not delete custom role.");
                        return;
                      }
                      setStatusMsg("Custom role deleted.");
                      await loadAll();
                    }}
                    className="text-slate-400 hover:text-rose-500 flex-shrink-0"
                    aria-label={`Delete ${r.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Security Audit Log ({auditRows.length})
            </h2>
            <button
              type="button"
              onClick={handleExportAuditCsv}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          </div>
          <input
            value={auditActionFilter}
            onChange={(e) => setAuditActionFilter(e.target.value)}
            placeholder="Filter by event (e.g. mfa.enabled, task.created)"
            className={INPUT_CLS}
          />
          <div className="max-h-60 space-y-1.5 overflow-auto text-xs">
            {auditRows.length === 0 ? (
              <p className="py-4 text-center text-slate-400">No matching audit records found.</p>
            ) : (
              auditRows.map((a) => (
                <div
                  key={a.id}
                  className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2"
                >
                  <p className="font-medium text-indigo-600 dark:text-indigo-300">{a.action}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                    {a.entity} • {new Date(a.created_at).toLocaleString()}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
