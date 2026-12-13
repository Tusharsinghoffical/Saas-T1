"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FeatureDisabledCard } from "@/components/ui/FeatureDisabledCard";
import { fetchWithSession } from "@/lib/http/authFetch";
import { createClient } from "@/infrastructure/supabase/supabaseClient";
import {
  AtSign,
  BookOpen,
  Download,
  Eye,
  FilePlus2,
  FileText,
  Hash,
  History,
  MessageSquare,
  PenTool,
  Plus,
  Radio,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";

interface DocSpace {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  isPrivate: boolean;
}

interface DocPage {
  id: string;
  spaceId: string;
  parentPageId?: string | null;
  title: string;
  slug: string;
  contentHtml: string;
  contentMarkdown: string;
  linkedTaskIds: string[];
  createdBy?: string | null;
  updatedAt: string;
}

interface DocVersion {
  id: string;
  pageId: string;
  versionNumber: number;
  title: string;
  contentMarkdown: string;
  createdAt: string;
}

interface DocComment {
  id: string;
  page_id: string;
  user_id?: string | null;
  anchor_text?: string | null;
  body: string;
  created_at: string;
}

interface WhiteboardNode {
  id: string;
  x: number;
  y: number;
  label: string;
  color: string;
}

interface WhiteboardItem {
  id: string;
  space_id?: string | null;
  title: string;
  canvas_json?: { nodes?: WhiteboardNode[] };
  updated_at: string;
}

interface MemberOption {
  id: string;
  fullName: string;
}

const DOC_TEMPLATES: Record<string, { label: string; body: string }> = {
  blank: {
    label: "Blank Note",
    body: "# Title\n\nWrite your notes here...\n\nTags: #notes",
  },
  meeting: {
    label: "Meeting Notes",
    body: "# Meeting Notes\n\n**Date:** Today\n**Team:** @team\n\n## Key Points\n- \n\n## Action Items\n- [ ] Follow up with team\n\n#meeting #notes",
  },
  guide: {
    label: "How-To Guide / SOP",
    body: "# Step-by-Step Guide\n\n## Who is this for?\nEveryone on the team.\n\n## Steps\n1. First step\n2. Second step\n\n#guide #sop",
  },
  sprint: {
    label: "Work / Sprint Plan",
    body: "# Work Plan\n\n## Goal\nWhat we want to finish this week.\n\n## Tasks & Owners\n- Main item\n\n#sprint #plan",
  },
};

function markdownToSimpleHtml(md: string): string {
  const escaped = md
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const lines = escaped.split(/\r?\n/).map((line) => {
    if (line.startsWith("### ")) return `<h3>${line.slice(4)}</h3>`;
    if (line.startsWith("## ")) return `<h2>${line.slice(3)}</h2>`;
    if (line.startsWith("# ")) return `<h1>${line.slice(2)}</h1>`;
    if (line.startsWith("- ")) return `<li>${line.slice(2)}</li>`;
    if (!line.trim()) return "<br/>";
    return `<p>${line}</p>`;
  });
  return lines.join("");
}

function renderFormattedDocText(text: string) {
  const parts = text.split(/(@[A-Za-z0-9._-]+|#[A-Za-z0-9_-]+)/g);
  return parts.map((part, i) => {
    if (part.startsWith("@")) {
      return (
        <span
          key={i}
          className="inline-block rounded bg-indigo-500/15 px-1.5 py-0.5 font-semibold text-indigo-600 dark:text-indigo-300"
        >
          {part}
        </span>
      );
    }
    if (part.startsWith("#") && part.length > 1 && !part.startsWith("##")) {
      return (
        <span
          key={i}
          className="inline-block rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export function DocsWorkspace({ role }: { role: "admin" | "manager" | "employee" }) {
  const [spaces, setSpaces] = useState<DocSpace[]>([]);
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>("");
  const [pages, setPages] = useState<DocPage[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>("");
  const [versions, setVersions] = useState<DocVersion[]>([]);
  const [comments, setComments] = useState<DocComment[]>([]);
  const [whiteboards, setWhiteboards] = useState<WhiteboardItem[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"editor" | "versions" | "whiteboard">("editor");
  const [editorMode, setEditorMode] = useState<"write" | "preview">("write");

  const [flagDisabledMsg, setFlagDisabledMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create Space form
  const [newSpaceKey, setNewSpaceKey] = useState("");
  const [newSpaceName, setNewSpaceName] = useState("");

  // Create Page form
  const [newPageTitle, setNewPageTitle] = useState("");
  const [newPageParentId, setNewPageParentId] = useState<string>("");
  const [newPageTemplate, setNewPageTemplate] = useState<string>("blank");

  // Active Page Editor state
  const [editTitle, setEditTitle] = useState("");
  const [editMarkdown, setEditMarkdown] = useState("");
  const [editLinkedTasks, setEditLinkedTasks] = useState("");
  const [pageFilter, setPageFilter] = useState("");

  // Comment state
  const [commentAnchor, setCommentAnchor] = useState("");
  const [commentBody, setCommentBody] = useState("");

  // Whiteboard state
  const [wbTitle, setWbTitle] = useState("Team Idea Board");
  const [wbNodes, setWbNodes] = useState<WhiteboardNode[]>([
    { id: "n1", x: 80, y: 70, label: "Main Idea", color: "#3b82f6" },
    { id: "n2", x: 280, y: 150, label: "Next Step", color: "#10b981" },
  ]);
  const [selectedWbId, setSelectedWbId] = useState<string | undefined>(undefined);
  const [newNodeLabel, setNewNodeLabel] = useState("");
  const svgRef = useRef<SVGSVGElement | null>(null);

  const selectedPage = useMemo(
    () => pages.find((p) => p.id === selectedPageId) ?? null,
    [pages, selectedPageId]
  );

  const visiblePages = useMemo(() => {
    const q = pageFilter.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        (p.contentMarkdown || "").toLowerCase().includes(q)
    );
  }, [pages, pageFilter]);

  const loadSpaces = useCallback(async () => {
    setErrorMsg(null);
    try {
      const res = await fetchWithSession("/api/v1/docs/spaces", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        if (res.status === 403 || String(json?.error || "").toLowerCase().includes("flag")) {
          setFlagDisabledMsg(json?.error || "Notes & Docs is turned off for your company.");
        } else {
          setErrorMsg(json?.error || "Could not load doc spaces right now.");
        }
        return;
      }
      setFlagDisabledMsg(null);
      const list: DocSpace[] = json.data ?? [];
      setSpaces(list);
      if (list.length > 0 && !selectedSpaceId) {
        setSelectedSpaceId(list[0].id);
      }
    } catch {
      setErrorMsg("Network error loading Notes & Docs.");
    }
  }, [selectedSpaceId]);

  const loadPages = useCallback(async (spaceId: string) => {
    if (!spaceId) {
      setPages([]);
      return;
    }
    try {
      const res = await fetchWithSession(`/api/v1/docs/pages?spaceId=${encodeURIComponent(spaceId)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || "Failed to load pages.");
        return;
      }
      const list: DocPage[] = json.data ?? [];
      setPages(list);
      if (list.length > 0) {
        setSelectedPageId((prev) => (list.some((p) => p.id === prev) ? prev : list[0].id));
      } else {
        setSelectedPageId("");
      }
    } catch {
      setErrorMsg("Network error loading pages.");
    }
  }, []);

  const loadPageDetails = useCallback(async (pageId: string) => {
    if (!pageId) {
      setVersions([]);
      setComments([]);
      return;
    }
    const [verRes, comRes] = await Promise.all([
      fetchWithSession(`/api/v1/docs/pages?versionsPageId=${encodeURIComponent(pageId)}`, { cache: "no-store" }),
      fetchWithSession(`/api/v1/docs/comments?pageId=${encodeURIComponent(pageId)}`, { cache: "no-store" }),
    ]);
    if (verRes.ok) {
      const vj = await verRes.json();
      setVersions(vj.data ?? []);
    }
    if (comRes.ok) {
      const cj = await comRes.json();
      setComments(cj.data ?? []);
    }
  }, []);

  const loadWhiteboards = useCallback(async (spaceId?: string) => {
    const q = spaceId ? `?spaceId=${encodeURIComponent(spaceId)}` : "";
    const res = await fetchWithSession(`/api/v1/docs/whiteboards${q}`, { cache: "no-store" });
    if (!res.ok) return;
    const json = await res.json();
    const list: WhiteboardItem[] = json.data ?? [];
    setWhiteboards(list);
    if (list.length > 0) {
      setSelectedWbId(list[0].id);
      setWbTitle(list[0].title);
      setWbNodes(list[0].canvas_json?.nodes ?? []);
    }
  }, []);

  useEffect(() => {
    loadSpaces();
    fetchWithSession("/api/v1/user/profile", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.data?.id) setCurrentUserId(j.data.id);
      })
      .catch(() => {});
    fetchWithSession("/api/v1/org/members", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.data)) {
          setMembers(
            j.data.map((m: any) => ({
              id: m.id,
              fullName: m.fullName || m.email || "Teammate",
            }))
          );
        }
      })
      .catch(() => {});
  }, [loadSpaces]);

  useEffect(() => {
    if (selectedSpaceId) {
      loadPages(selectedSpaceId);
      loadWhiteboards(selectedSpaceId);
    }
  }, [selectedSpaceId, loadPages, loadWhiteboards]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const spId = params.get("spaceId");
    const pgId = params.get("pageId");
    if (spId) setSelectedSpaceId(spId);
    if (pgId) setSelectedPageId(pgId);

    const onDeepLink = (ev: any) => {
      if (ev?.detail?.spaceId) setSelectedSpaceId(ev.detail.spaceId);
      if (ev?.detail?.pageId) setSelectedPageId(ev.detail.pageId);
    };
    window.addEventListener("tasq:open_deeplink", onDeepLink);
    return () => window.removeEventListener("tasq:open_deeplink", onDeepLink);
  }, []);

  useEffect(() => {
    if (selectedPage) {
      setEditTitle(selectedPage.title);
      setEditMarkdown(selectedPage.contentMarkdown || "");
      setEditLinkedTasks((selectedPage.linkedTaskIds || []).join(", "));
      loadPageDetails(selectedPage.id);
    }
  }, [selectedPage, loadPageDetails]);

  // Live sync across team
  useEffect(() => {
    const supabase = createClient();
    const ch = supabase
      .channel("docs-live-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "doc_pages" }, () => {
        if (selectedSpaceId) loadPages(selectedSpaceId);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "doc_comments" }, () => {
        if (selectedPageId) loadPageDetails(selectedPageId);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [selectedSpaceId, selectedPageId, loadPages, loadPageDetails]);

  const handleCreateSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await fetchWithSession("/api/v1/docs/spaces", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        key: newSpaceKey.trim().toUpperCase(),
        name: newSpaceName.trim(),
        isPrivate: false,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to create space.");
      return;
    }
    setNewSpaceKey("");
    setNewSpaceName("");
    setStatusMsg("Folder space created.");
    await loadSpaces();
    if (json.data?.id) setSelectedSpaceId(json.data.id);
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSpaceId || !newPageTitle.trim()) return;
    setErrorMsg(null);
    const tpl = DOC_TEMPLATES[newPageTemplate] || DOC_TEMPLATES.blank;
    const md = tpl.body.replace("# Title", `# ${newPageTitle.trim()}`);
    const res = await fetchWithSession("/api/v1/docs/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spaceId: selectedSpaceId,
        parentPageId: newPageParentId || null,
        title: newPageTitle.trim(),
        contentMarkdown: md,
        contentHtml: markdownToSimpleHtml(md),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to create page.");
      return;
    }
    setNewPageTitle("");
    setNewPageParentId("");
    setEditorMode("write");
    setStatusMsg("Note created! Start typing or tag a teammate with @name.");
    await loadPages(selectedSpaceId);
    if (json.data?.id) setSelectedPageId(json.data.id);
  };

  const handleSavePage = async () => {
    if (!selectedPage) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const linkedTaskIds = editLinkedTasks
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await fetchWithSession("/api/v1/docs/pages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update",
        pageId: selectedPage.id,
        title: editTitle,
        contentMarkdown: editMarkdown,
        contentHtml: markdownToSimpleHtml(editMarkdown),
        linkedTaskIds,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to save note.");
      return;
    }
    setStatusMsg("Saved! New version added to history.");
    await loadPages(selectedSpaceId);
    await loadPageDetails(selectedPage.id);
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!selectedPage) return;
    const res = await fetchWithSession("/api/v1/docs/pages", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "restore",
        pageId: selectedPage.id,
        versionId,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to restore version.");
      return;
    }
    setStatusMsg("Older version restored.");
    setActiveTab("editor");
    await loadPages(selectedSpaceId);
    await loadPageDetails(selectedPage.id);
  };

  const handleExportMarkdown = async () => {
    if (!selectedPage) return;
    const res = await fetchWithSession(`/api/v1/docs/pages?exportPageId=${encodeURIComponent(selectedPage.id)}`, {
      cache: "no-store",
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to export note.");
      return;
    }
    const blob = new Blob([json.data.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = json.data.filename || `${selectedPage.slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeletePage = async (pageId: string) => {
    const res = await fetchWithSession(`/api/v1/docs/pages?pageId=${encodeURIComponent(pageId)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const json = await res.json();
      setErrorMsg(json?.error || "Failed to delete page.");
      return;
    }
    setStatusMsg("Page removed.");
    await loadPages(selectedSpaceId);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPage || !commentBody.trim()) return;
    const res = await fetchWithSession("/api/v1/docs/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pageId: selectedPage.id,
        anchorText: commentAnchor.trim() || null,
        body: commentBody.trim(),
      }),
    });
    if (!res.ok) {
      const json = await res.json();
      setErrorMsg(json?.error || "Failed to post comment.");
      return;
    }
    setCommentAnchor("");
    setCommentBody("");
    await loadPageDetails(selectedPage.id);
  };

  const handleSaveWhiteboard = async () => {
    const res = await fetchWithSession("/api/v1/docs/whiteboards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: selectedWbId,
        spaceId: selectedSpaceId || null,
        title: wbTitle.trim() || "Team Idea Board",
        canvasJson: { nodes: wbNodes },
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || "Failed to save board.");
      return;
    }
    setStatusMsg("Idea board saved.");
    if (json.data?.id) setSelectedWbId(json.data.id);
    await loadWhiteboards(selectedSpaceId);
  };

  const handleAddNode = () => {
    if (!newNodeLabel.trim()) return;
    setWbNodes((prev) => [
      ...prev,
      {
        id: `n-${Date.now()}`,
        x: 60 + ((prev.length * 45) % 420),
        y: 60 + ((prev.length * 35) % 220),
        label: newNodeLabel.trim(),
        color: "#6366f1",
      },
    ]);
    setNewNodeLabel("");
  };

  const appendToEditor = (snippet: string) => {
    setEditMarkdown((prev) => (prev ? `${prev}${prev.endsWith("\n") ? "" : " "}${snippet}` : snippet));
  };

  if (flagDisabledMsg) {
    return (
      <FeatureDisabledCard
        title="Notes & Docs is turned off"
        flagKey="docs_wiki"
        secondaryFlagKey="whiteboard_canvas"
        canEnable={role === "admin"}
        onEnabled={loadSpaces}
        icon={<BookOpen className="h-6 w-6 text-amber-500" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + Role Guide */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-indigo-500/10 p-2.5 text-indigo-600 dark:text-indigo-400">
            <FileText className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">Notes &amp; Docs</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                <Radio className="h-2.5 w-2.5 animate-pulse" />
                Live Sync
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {role === "admin"
                ? "Create company folders, team guides, SOPs, and track version history."
                : role === "manager"
                  ? "Write team playbooks, sprint plans, and review comments with your squad."
                  : "Read guides, write notes, tag teammates with @name or #topic, and discuss in comments."}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("editor")}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activeTab === "editor"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            Notes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("versions")}
            className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activeTab === "versions"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            History ({versions.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("whiteboard")}
            className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activeTab === "whiteboard"
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            Idea Board ({whiteboards.length})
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
        {/* Left Sidebar: Spaces & Pages */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 lg:col-span-3">
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Folder / Space
              </h2>
              {role === "admin" && selectedSpaceId && spaces.length > 1 && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm("Master Delete this folder and all its pages?")) return;
                    const res = await fetchWithSession(
                      `/api/v1/docs/spaces?spaceId=${encodeURIComponent(selectedSpaceId)}`,
                      { method: "DELETE" }
                    );
                    if (res.ok) {
                      setSelectedSpaceId("");
                      setStatusMsg("Folder deleted.");
                      await loadSpaces();
                    }
                  }}
                  title="Master Delete Space"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              )}
            </div>
            <select
              value={selectedSpaceId}
              onChange={(e) => setSelectedSpaceId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {spaces.length === 0 && <option value="">No folders yet</option>}
              {spaces.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  [{sp.key}] {sp.name}
                </option>
              ))}
            </select>

            {(role === "admin" || role === "manager") && (
              <form onSubmit={handleCreateSpace} className="mt-2 flex gap-1.5">
                <input
                  value={newSpaceKey}
                  onChange={(e) => setNewSpaceKey(e.target.value)}
                  placeholder="KEY"
                  maxLength={10}
                  className="w-16 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs uppercase text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  required
                />
                <input
                  value={newSpaceName}
                  onChange={(e) => setNewSpaceName(e.target.value)}
                  placeholder="New folder name"
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  required
                />
                <button
                  type="submit"
                  title="Create Folder"
                  className="rounded-lg bg-indigo-600 px-2 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </form>
            )}
          </div>

          <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pages ({pages.length})
            </h2>
            <form onSubmit={handleCreatePage} className="mb-3 space-y-1.5">
              <input
                value={newPageTitle}
                onChange={(e) => setNewPageTitle(e.target.value)}
                placeholder="New note title..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                required
              />
              <div className="flex gap-1.5">
                <select
                  value={newPageTemplate}
                  onChange={(e) => setNewPageTemplate(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                >
                  {Object.entries(DOC_TEMPLATES).map(([k, v]) => (
                    <option key={k} value={k}>
                      Template: {v.label}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={!selectedSpaceId}
                  className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-40"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  Create
                </button>
              </div>
              {pages.length > 0 && (
                <select
                  value={newPageParentId}
                  onChange={(e) => setNewPageParentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
                >
                  <option value="">Top-level page</option>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      Sub-page under: {p.title}
                    </option>
                  ))}
                </select>
              )}
            </form>

            {pages.length > 2 && (
              <input
                value={pageFilter}
                onChange={(e) => setPageFilter(e.target.value)}
                placeholder="Filter notes or #tag..."
                className="mb-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              />
            )}

            <div className="space-y-1 max-h-[300px] overflow-y-auto">
              {visiblePages.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs ${
                    p.id === selectedPageId
                      ? "bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-600/20 dark:text-indigo-300"
                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
                  } ${p.parentPageId ? "ml-3 border-l border-slate-300 dark:border-slate-700" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPageId(p.id)}
                    className="flex-1 truncate text-left"
                  >
                    {p.title}
                  </button>
                  {(role === "admin" || p.createdBy === currentUserId) && (
                    <button
                      type="button"
                      onClick={() => handleDeletePage(p.id)}
                      className="ml-2 text-slate-400 hover:text-rose-500"
                      title={role === "admin" ? "Master Delete Page" : "Delete My Note"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
              {visiblePages.length === 0 && (
                <p className="text-xs text-slate-500 py-2">
                  No pages yet. Type a title above and click Create to start!
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Center: Editor / History / Idea Board */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 lg:col-span-6">
          {activeTab === "editor" && (
            <>
              {selectedPage ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setEditorMode((m) => (m === "write" ? "preview" : "write"))}
                      className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {editorMode === "write" ? "Preview" : "Edit"}
                    </button>
                    <button
                      type="button"
                      onClick={handleSavePage}
                      className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      <Save className="h-3.5 w-3.5" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMarkdown}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download .md
                    </button>
                  </div>

                  {/* Quick tagging toolbar */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-400 font-medium">Quick Add:</span>
                    <button
                      type="button"
                      onClick={() => appendToEditor("\n- [ ] Action item")}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      + Checklist
                    </button>
                    <button
                      type="button"
                      onClick={() => appendToEditor("#important")}
                      className="inline-flex items-center gap-0.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <Hash className="h-3 w-3" />
                      important
                    </button>
                    <button
                      type="button"
                      onClick={() => appendToEditor("#sop")}
                      className="inline-flex items-center gap-0.5 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <Hash className="h-3 w-3" />
                      sop
                    </button>
                    {members.slice(0, 4).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => appendToEditor(`@${m.fullName.replace(/\s+/g, "")}`)}
                        className="inline-flex items-center gap-0.5 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                      >
                        <AtSign className="h-3 w-3" />
                        {m.fullName.split(" ")[0]}
                      </button>
                    ))}
                  </div>

                  {editorMode === "write" ? (
                    <textarea
                      rows={13}
                      value={editMarkdown}
                      onChange={(e) => setEditMarkdown(e.target.value)}
                      placeholder="Write your notes here. Use @name to mention a teammate and #tag to label topics..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  ) : (
                    <div className="min-h-[280px] space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 whitespace-pre-wrap">
                      {renderFormattedDocText(editMarkdown)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-14 text-center space-y-2">
                  <FileText className="h-10 w-10 text-slate-400 mx-auto" />
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Pick a page on the left or create a new note
                  </p>
                  <p className="text-xs text-slate-500">
                    Great for team guides, meeting notes, and shared checklists.
                  </p>
                </div>
              )}
            </>
          )}

          {activeTab === "versions" && (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Saved Versions</h2>
              {versions.map((v) => (
                <div
                  key={v.id}
                  className="flex items-start justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <div>
                    <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-300">
                      Version {v.versionNumber} — {v.title}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {new Date(v.createdAt).toLocaleString()}
                    </p>
                    <pre className="mt-2 max-h-24 overflow-auto text-[11px] text-slate-600 dark:text-slate-300">
                      {v.contentMarkdown}
                    </pre>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRestoreVersion(v.id)}
                    className="flex items-center gap-1 rounded-lg bg-slate-200 px-2.5 py-1 text-xs text-slate-800 hover:bg-indigo-600 hover:text-white dark:bg-slate-800 dark:text-slate-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restore
                  </button>
                </div>
              ))}
              {versions.length === 0 && (
                <p className="text-xs text-slate-500">Save a page to record its version history.</p>
              )}
            </div>
          )}

          {activeTab === "whiteboard" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={wbTitle}
                  onChange={(e) => setWbTitle(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <input
                  value={newNodeLabel}
                  onChange={(e) => setNewNodeLabel(e.target.value)}
                  placeholder="Add box label..."
                  className="w-36 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddNode}
                  className="rounded-lg bg-slate-200 px-2.5 py-1.5 text-xs text-slate-800 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-200"
                >
                  + Add Box
                </button>
                <button
                  type="button"
                  onClick={handleSaveWhiteboard}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  Save Board
                </button>
              </div>
              <svg
                ref={svgRef}
                viewBox="0 0 600 320"
                className="h-72 w-full rounded-xl border border-slate-200 bg-slate-950 dark:border-slate-700"
              >
                {wbNodes.map((node, idx) => (
                  <g key={node.id}>
                    {idx > 0 && (
                      <line
                        x1={wbNodes[idx - 1].x + 65}
                        y1={wbNodes[idx - 1].y + 20}
                        x2={node.x + 65}
                        y2={node.y + 20}
                        stroke="#475569"
                        strokeWidth={2}
                      />
                    )}
                    <rect
                      x={node.x}
                      y={node.y}
                      width={130}
                      height={40}
                      rx={8}
                      fill={node.color}
                      fillOpacity={0.25}
                      stroke={node.color}
                      strokeWidth={1.5}
                    />
                    <text
                      x={node.x + 65}
                      y={node.y + 24}
                      textAnchor="middle"
                      fill="#f8fafc"
                      fontSize={12}
                    >
                      {node.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </div>

        {/* Right Sidebar: Comments & Feedback */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60 lg:col-span-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-indigo-500" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Comments ({comments.length})
            </h2>
          </div>

          <form onSubmit={handleAddComment} className="space-y-2">
            <input
              value={commentAnchor}
              onChange={(e) => setCommentAnchor(e.target.value)}
              placeholder="Quote a line (optional)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />
            <textarea
              rows={2}
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder="Write a comment or @tag someone..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              required
            />
            <button
              type="submit"
              disabled={!selectedPage}
              className="w-full rounded-lg bg-indigo-600 py-1.5 text-xs font-medium text-white disabled:opacity-40"
            >
              Post Comment
            </button>
          </form>

          <div className="space-y-2 pt-2">
            {comments.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/70"
              >
                {c.anchor_text && (
                  <p className="mb-1 border-l-2 border-indigo-500 pl-2 italic text-indigo-600 dark:text-indigo-300">
                    “{c.anchor_text}”
                  </p>
                )}
                <p className="text-slate-800 dark:text-slate-200">
                  {renderFormattedDocText(c.body)}
                </p>
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                  <span>{new Date(c.created_at).toLocaleString()}</span>
                  {(role === "admin" || c.user_id === currentUserId) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await fetchWithSession(
                          `/api/v1/docs/comments?commentId=${encodeURIComponent(c.id)}`,
                          { method: "DELETE" }
                        );
                        if (res.ok && selectedPage) await loadPageDetails(selectedPage.id);
                      }}
                      title={role === "admin" ? "Master Delete Comment" : "Delete My Comment"}
                      className="text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {comments.length === 0 && (
              <p className="text-xs text-slate-500">No comments yet on this page.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
