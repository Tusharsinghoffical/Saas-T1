"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { FolderKanban, Plus, ArrowRight, ShieldAlert, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";
import { fetchWithSession } from "@/lib/http/authFetch";
import type { ProjectItem, UserRole } from "./types";

interface ProjectsHubProps {
  role: UserRole;
  basePath: string; // e.g. "/admin/projects"
}

export function ProjectsHub({ role, basePath }: ProjectsHubProps) {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [flagDisabled, setFlagDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const canManage = role === "admin" || role === "manager";

  const loadProjects = async () => {
    setLoading(true);
    setError(null);
    setFlagDisabled(false);
    try {
      const res = await fetchWithSession("/api/v1/projects");
      const json = await res.json();
      if (res.status === 403 && String(json.error || "").includes("work_management_v2")) {
        setFlagDisabled(true);
        return;
      }
      if (!res.ok || !json.success) {
        const msg = String(json.error || "Failed to load projects.");
        if (msg.includes("org_feature_flags") || msg.includes("schema cache")) {
          setError("Could not load projects right now. Please try again in a moment.");
        } else {
          setError(msg);
        }
        return;
      }
      setProjects(json.data || []);
    } catch {
      setError("Network error loading projects.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!key.trim() || !name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          key: key.trim().toUpperCase(),
          name: name.trim(),
          description: description.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || "Failed to create project.");
        return;
      }
      setKey("");
      setName("");
      setDescription("");
      setShowCreate(false);
      await loadProjects();
    } catch {
      setError("Network error creating project.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <FolderKanban className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            Projects &amp; Sprints
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {canManage
              ? "Group your team's tasks into projects with sprints, timelines, and status boards."
              : "Open a project to see team tasks, sprint goals, and track your work."}
          </p>
        </div>
        {canManage && !flagDisabled && (
          <Button
            onClick={() => setShowCreate((v) => !v)}
            className="bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            New Project
          </Button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {flagDisabled && (
        <FeatureDisabledCard
          title="Projects is turned off"
          flagKey="work_management_v2"
          canEnable={role === "admin"}
          onEnabled={loadProjects}
          icon={<ShieldAlert className="h-6 w-6 text-amber-500" />}
        />
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateProject}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4"
        >
          <h2 className="font-semibold text-slate-900 dark:text-white">Create Project Space</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Project Key (2-10 chars)
              </label>
              <Input
                value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase())}
                placeholder="TQ"
                maxLength={10}
                required
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Project Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Core Platform Engineering"
                maxLength={120}
                required
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Description
            </label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Goals, scope, or release cadence..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creating}>
              {creating ? "Creating..." : "Create Project"}
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 animate-pulse"
            />
          ))}
        </div>
      ) : !flagDisabled && projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
          <FolderKanban className="h-10 w-10 text-slate-400 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            No projects yet
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {canManage
              ? "Create your first project space to unlock issue keys, sprints, and custom views."
              : "Ask an Admin or Manager to create a project space."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <div
              key={p.id}
              className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm hover:border-indigo-400 dark:hover:border-indigo-500 transition-all flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800">
                    {p.key}
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">
                      {p.taskSeq || 0} issues
                    </span>
                    {role === "admin" && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Master Delete project "${p.name}"?`)) return;
                          const res = await fetchWithSession(`/api/v1/projects/${p.id}`, {
                            method: "DELETE",
                          });
                          if (res.ok) await loadProjects();
                        }}
                        title="Master Delete Project"
                        className="rounded p-1 text-slate-400 hover:text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <Link href={`${basePath}/${p.id}`} className="block">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-3 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                    {p.name}
                  </h3>
                  {p.description && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2">
                      {p.description}
                    </p>
                  )}
                </Link>
              </div>
              <Link
                href={`${basePath}/${p.id}`}
                className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-medium text-indigo-600 dark:text-indigo-400"
              >
                <span>Open Project Workspace</span>
                <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
