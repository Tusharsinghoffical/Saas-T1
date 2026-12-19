"use client";

import React, { useState } from "react";
import { Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CustomFieldDef, ProjectDetailBundle, UserRole } from "./types";

interface ProjectSettingsPanelProps {
  projectId: string;
  detail: ProjectDetailBundle;
  role: UserRole;
  onRefresh: () => Promise<void>;
  onOpenImport: () => void;
}

export function ProjectSettingsPanel({
  projectId,
  detail,
  role,
  onRefresh,
  onOpenImport,
}: ProjectSettingsPanelProps) {
  const canManage = role === "admin" || role === "manager";
  const [cfKey, setCfKey] = useState("");
  const [cfName, setCfName] = useState("");
  const [cfType, setCfType] = useState<CustomFieldDef["fieldType"]>("text");
  const [cfFormula, setCfFormula] = useState("");
  const [cfOptions, setCfOptions] = useState("");

  const [labelName, setLabelName] = useState("");
  const [labelColor, setLabelColor] = useState("#6366f1");
  const [compName, setCompName] = useState("");
  const [releaseName, setReleaseName] = useState("");
  const [tplName, setTplName] = useState("");
  const [tplTitle, setTplTitle] = useState("");
  const [recTitle, setRecTitle] = useState("");
  const [recFreq, setRecFreq] = useState<"daily" | "weekly" | "monthly" | "cron">("weekly");
  const [wfName, setWfName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const postJson = async (url: string, body: unknown) => {
    setError(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setError(json.error || "Request failed.");
      return false;
    }
    await onRefresh();
    return true;
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {canManage && (
        <div className="flex justify-end">
          <Button variant="outline" onClick={onOpenImport}>
            <Upload className="h-4 w-4 mr-1.5" />
            Import CSV / Jira / Trello
          </Button>
        </div>
      )}

      {/* Custom Fields & Formulas */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Custom Fields & Safe Formula Engine ({detail.customFields.length})
        </h3>
        {canManage && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <Input
              placeholder="field_key (snake_case)"
              value={cfKey}
              onChange={(e) => setCfKey(e.target.value)}
            />
            <Input
              placeholder="Display Name"
              value={cfName}
              onChange={(e) => setCfName(e.target.value)}
            />
            <select
              value={cfType}
              onChange={(e) => setCfType(e.target.value as CustomFieldDef["fieldType"])}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 text-xs"
            >
              <option value="text">Text</option>
              <option value="long_text">Long Text</option>
              <option value="number">Number</option>
              <option value="currency">Currency</option>
              <option value="date">Date</option>
              <option value="dropdown">Dropdown</option>
              <option value="multi_select">Multi-select</option>
              <option value="checkbox">Checkbox</option>
              <option value="user">User</option>
              <option value="url">URL</option>
              <option value="formula">Formula (Arithmetic)</option>
            </select>
            <Button
              onClick={async () => {
                const ok = await postJson(`/api/v1/projects/${projectId}/custom-fields`, {
                  fieldKey: cfKey.trim(),
                  name: cfName.trim(),
                  fieldType: cfType,
                  options:
                    cfType === "dropdown" || cfType === "multi_select"
                      ? cfOptions
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean)
                      : [],
                  formulaExpr: cfType === "formula" ? cfFormula.trim() : null,
                });
                if (ok) {
                  setCfKey("");
                  setCfName("");
                  setCfFormula("");
                  setCfOptions("");
                }
              }}
            >
              <Plus className="h-4 w-4 mr-1" />
              Add Field
            </Button>
          </div>
        )}
        {cfType === "formula" && canManage && (
          <Input
            placeholder="Safe formula, e.g. story_points * 8 - time_spent_minutes"
            value={cfFormula}
            onChange={(e) => setCfFormula(e.target.value)}
          />
        )}
        {(cfType === "dropdown" || cfType === "multi_select") && canManage && (
          <Input
            placeholder="Comma-separated options: Small, Medium, Large"
            value={cfOptions}
            onChange={(e) => setCfOptions(e.target.value)}
          />
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {detail.customFields.map((f) => (
            <div key={f.id} className="py-2 flex items-center justify-between">
              <div>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {f.name}
                </span>{" "}
                <span className="font-mono text-slate-400">({f.fieldKey})</span> ·{" "}
                <span className="uppercase text-indigo-600">{f.fieldType}</span>
                {f.formulaExpr && (
                  <span className="ml-2 font-mono text-emerald-600">= {f.formulaExpr}</span>
                )}
              </div>
              {canManage && (
                <button
                  onClick={async () => {
                    await fetch(
                      `/api/v1/projects/${projectId}/custom-fields?fieldId=${f.id}`,
                      { method: "DELETE" }
                    );
                    await onRefresh();
                  }}
                  className="text-rose-500 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Labels, Components, Releases */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase text-slate-500">Labels</h4>
          {canManage && (
            <div className="flex gap-2">
              <Input
                placeholder="Label name"
                value={labelName}
                onChange={(e) => setLabelName(e.target.value)}
              />
              <input
                type="color"
                value={labelColor}
                onChange={(e) => setLabelColor(e.target.value)}
                className="w-10 h-9 rounded border border-slate-200"
              />
              <Button
                size="sm"
                onClick={async () => {
                  const ok = await postJson(`/api/v1/projects/${projectId}/metadata`, {
                    kind: "label",
                    name: labelName,
                    color: labelColor,
                  });
                  if (ok) setLabelName("");
                }}
              >
                Add
              </Button>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {detail.labels.map((l) => (
              <span
                key={l.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium text-white"
                style={{ backgroundColor: l.color }}
              >
                {l.name}
              </span>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase text-slate-500">Components</h4>
          {canManage && (
            <div className="flex gap-2">
              <Input
                placeholder="Component name"
                value={compName}
                onChange={(e) => setCompName(e.target.value)}
              />
              <Button
                size="sm"
                onClick={async () => {
                  const ok = await postJson(`/api/v1/projects/${projectId}/metadata`, {
                    kind: "component",
                    name: compName,
                  });
                  if (ok) setCompName("");
                }}
              >
                Add
              </Button>
            </div>
          )}
          <ul className="text-xs space-y-1">
            {detail.components.map((c) => (
              <li key={c.id} className="text-slate-700 dark:text-slate-300">
                • {c.name}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase text-slate-500">Releases / Versions</h4>
          {canManage && (
            <div className="flex gap-2">
              <Input
                placeholder="v1.4.0"
                value={releaseName}
                onChange={(e) => setReleaseName(e.target.value)}
              />
              <Button
                size="sm"
                onClick={async () => {
                  const ok = await postJson(`/api/v1/projects/${projectId}/metadata`, {
                    kind: "release",
                    name: releaseName,
                  });
                  if (ok) setReleaseName("");
                }}
              >
                Add
              </Button>
            </div>
          )}
          <ul className="text-xs space-y-1">
            {detail.releases.map((r) => (
              <li key={r.id} className="flex items-center justify-between">
                <span>{r.name}</span>
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                  {r.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Templates, Recurring Rules, Workflows */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase text-slate-500">Task Templates</h4>
          {canManage && (
            <div className="space-y-2">
              <Input
                placeholder="Template name (Bug Report)"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
              />
              <Input
                placeholder="Title prefix / template"
                value={tplTitle}
                onChange={(e) => setTplTitle(e.target.value)}
              />
              <Button
                size="sm"
                onClick={async () => {
                  const ok = await postJson(`/api/v1/projects/${projectId}/metadata`, {
                    kind: "template",
                    name: tplName,
                    issueType: "bug",
                    titleTemplate: tplTitle,
                  });
                  if (ok) {
                    setTplName("");
                    setTplTitle("");
                  }
                }}
              >
                Save Template
              </Button>
            </div>
          )}
          <ul className="text-xs space-y-1">
            {detail.templates.map((t) => (
              <li key={t.id}>
                • {t.name} ({t.issueType})
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase text-slate-500">Recurring Tasks</h4>
          {canManage && (
            <div className="space-y-2">
              <Input
                placeholder="Recurring task title"
                value={recTitle}
                onChange={(e) => setRecTitle(e.target.value)}
              />
              <select
                value={recFreq}
                onChange={(e) => setRecFreq(e.target.value as typeof recFreq)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1.5 text-xs"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
              <Button
                size="sm"
                onClick={async () => {
                  const ok = await postJson(`/api/v1/projects/${projectId}/metadata`, {
                    kind: "recurring_rule",
                    title: recTitle,
                    frequency: recFreq,
                  });
                  if (ok) setRecTitle("");
                }}
              >
                Add Schedule
              </Button>
            </div>
          )}
          <ul className="text-xs space-y-1">
            {detail.recurringRules.map((rr) => (
              <li key={rr.id}>
                • {rr.title} ({rr.frequency})
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase text-slate-500">Custom Workflows</h4>
          {canManage && (
            <div className="flex gap-2">
              <Input
                placeholder="Engineering QA Flow"
                value={wfName}
                onChange={(e) => setWfName(e.target.value)}
              />
              <Button
                size="sm"
                onClick={async () => {
                  const ok = await postJson(`/api/v1/projects/${projectId}/workflows`, {
                    name: wfName,
                    isDefault: true,
                    statuses: [
                      { slug: "pending", name: "Backlog", category: "todo", color: "#64748b", position: 0 },
                      { slug: "in_progress", name: "Building", category: "in_progress", color: "#3b82f6", position: 1 },
                      { slug: "in_review", name: "QA Review", category: "in_progress", color: "#8b5cf6", position: 2 },
                      { slug: "completed", name: "Shipped", category: "done", color: "#10b981", position: 3 },
                    ],
                    transitions: [
                      { fromSlug: "pending", toSlug: "in_progress", name: "Start Work", requiredFields: [], allowedRoles: ["admin", "manager", "employee"] },
                      { fromSlug: "in_progress", toSlug: "in_review", name: "Send to QA", requiredFields: [], allowedRoles: ["admin", "manager", "employee"] },
                      { fromSlug: "in_review", toSlug: "completed", name: "Approve Release", requiredFields: [], allowedRoles: ["admin", "manager"] },
                    ],
                  });
                  if (ok) setWfName("");
                }}
              >
                Create
              </Button>
            </div>
          )}
          <ul className="text-xs space-y-1">
            {detail.workflows.map((w) => (
              <li key={w.id}>
                • {w.name} {w.isDefault ? "(Default)" : ""}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
