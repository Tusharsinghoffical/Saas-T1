"use client";

import React, { useState } from "react";
import { Upload, X, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ImportWizardModalProps {
  projectId: string;
  onClose: () => void;
  onImported: () => Promise<void>;
}

export function ImportWizardModal({
  projectId,
  onClose,
  onImported,
}: ImportWizardModalProps) {
  const [format, setFormat] = useState<"csv" | "jira_json" | "trello_json">("csv");
  const [rawText, setRawText] = useState(
    "title,description,priority,status,issueType,storyPoints\nSet up CI pipeline,Configure lint & typecheck,high,pending,task,3"
  );
  const [preview, setPreview] = useState<{
    totalRowsParsed: number;
    acceptedCount: number;
    rejectedCount: number;
    errors: string[];
    items: Array<{ title: string; priority: string; status: string; issueType: string }>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runDryRun = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload =
        format === "csv" ? rawText : JSON.parse(rawText);
      const res = await fetch(`/api/v1/projects/${projectId}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, mode: "dry_run", payload }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Import preview failed.");
        return;
      }
      setPreview(json.data);
    } catch (err: any) {
      setError(err?.message || "Invalid JSON/CSV input.");
    } finally {
      setBusy(false);
    }
  };

  const commitImport = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload =
        format === "csv" ? rawText : JSON.parse(rawText);
      const res = await fetch(`/api/v1/projects/${projectId}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, mode: "commit", payload }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Import failed.");
        return;
      }
      await onImported();
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to commit import.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Upload className="h-4 w-4 text-indigo-600" />
            Import Issues (CSV / Jira JSON / Trello JSON)
          </h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-2">
          {(["csv", "jira_json", "trello_json"] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => {
                setFormat(fmt);
                setPreview(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                format === fmt
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              }`}
            >
              {fmt.toUpperCase()}
            </button>
          ))}
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={7}
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-mono"
        />

        {error && (
          <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {preview && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-2 text-xs">
            <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4" />
              Dry-Run Preview: {preview.acceptedCount} valid issues out of {preview.totalRowsParsed} rows
            </div>
            {preview.errors.length > 0 && (
              <ul className="list-disc pl-4 text-amber-700 dark:text-amber-300">
                {preview.errors.slice(0, 5).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {preview.items.slice(0, 10).map((it, idx) => (
                <div key={idx} className="py-1 flex justify-between">
                  <span className="font-medium">{it.title}</span>
                  <span className="text-slate-500">
                    {it.issueType} · {it.priority} · {it.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="outline" onClick={runDryRun} disabled={busy}>
            Preview (Dry Run)
          </Button>
          <Button onClick={commitImport} disabled={busy || !preview || preview.acceptedCount === 0}>
            Commit Import ({preview?.acceptedCount || 0})
          </Button>
        </div>
      </div>
    </div>
  );
}
