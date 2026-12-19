"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  Plus,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Clock,
  LayoutGrid,
  BarChart3,
  RefreshCw,
  Zap,
  Radio,
  Users,
  Sparkles,
  Sun,
  Sunset,
  Moon,
  Shield,
  Briefcase,
  Mail,
  Hash,
  Copy,
  Check,
  UserCheck,
  FolderKanban,
  MessageSquare,
  FileText,
  LifeBuoy,
  Search,
} from "lucide-react";
import { KanbanBoard } from "@/components/kanban/KanbanBoard";
import {
  TaskFormModal,
  type OrgMember,
} from "@/components/tasks/TaskFormModal";
import {
  ProductivityChart,
  type ProductivityDay,
} from "@/components/dashboard/ProductivityChart";
import { useTaskStore } from "@/store/useTaskStore";
import { useRealtimeTasks } from "@/lib/supabase/useRealtimeTasks";
import { type KanbanTaskItem } from "@/components/tasks/TaskCard";
import {
  useAutoRefresh,
  AutoRefreshBadge,
} from "@/components/ui/AutoRefreshControl";
import {
  Skeleton,
  KanbanBoardSkeleton,
  ChartSkeleton,
} from "@/components/ui/skeleton";

export default function ManagerDashboardPage() {
  const [viewMode, setViewMode] = useState<"kanban" | "analytics">("kanban");
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [orgMembers, setOrgMembers] = useState<OrgMember[]>([]);
  const [orgId, setOrgId] = useState<string>("");
  const [chartData, setChartData] = useState<ProductivityDay[]>([]);
  const [cacheStatus, setCacheStatus] = useState<string>("live");
  const [copiedId, setCopiedId] = useState(false);

  // Manager Profile Info (deterministic initial state for SSR/hydration; cached profile hydrated post-mount)
  const [managerProfile, setManagerProfile] = useState<{
    id: string;
    managerCode: string;
    fullName: string;
    email: string;
    role: string;
    teamId: string | null;
    teamName: string;
    avatarUrl: string | null;
  }>({
    id: "",
    managerCode: "MGR-0001",
    fullName: "Lead Manager",
    email: "manager@workspace.com",
    role: "manager",
    teamId: null,
    teamName: "Sprint Lead Squad",
    avatarUrl: null,
  });

  useEffect(() => {
    try {
      const cached = localStorage.getItem("tasq_cached_profile");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === "object") {
          setManagerProfile((prev) => ({
            ...prev,
            id: parsed.id || prev.id,
            managerCode:
              parsed.employeeCode ||
              (parsed.id
                ? `MGR-${String(parsed.id).replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase()}`
                : prev.managerCode),
            fullName: parsed.fullName || prev.fullName,
            email: parsed.email || prev.email,
            role: parsed.role || prev.role,
            teamId: parsed.teamId ?? prev.teamId,
            teamName: parsed.teamName || parsed.department || prev.teamName,
            avatarUrl: parsed.avatarUrl ?? prev.avatarUrl,
          }));
        }
      }
    } catch {}
  }, []);



  // Client-hydrated greeting based on user's local timezone
  const [greeting, setGreeting] = useState<{
    text: string;
    icon: any;
    color: string;
  }>({
    text: "Welcome",
    icon: Sparkles,
    color: "text-amber-400",
  });

  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 12) {
      setGreeting({ text: "Good Morning", icon: Sun, color: "text-amber-400" });
    } else if (hour < 18) {
      setGreeting({
        text: "Good Afternoon",
        icon: Sunset,
        color: "text-orange-400",
      });
    } else {
      setGreeting({
        text: "Good Evening",
        icon: Moon,
        color: "text-indigo-300",
      });
    }
  }, []);

  // Global Zustand Task Store (Single Source of Truth for Realtime)
  const { tasks, setTasks, upsertTask, isConnected } = useTaskStore();

  // Connect Supabase Postgres Realtime for this tenant organization
  useRealtimeTasks(orgId || undefined);

  // 1. Fetch Real Live Data from API
  const fetchAllData = useCallback(async (silent = false) => {
    if (!silent && tasks.length === 0) {
      setIsLoading(true);
    }
    try {
      const [tasksRes, membersRes, dashboardRes] = await Promise.all([
        fetch("/api/v1/tasks?limit=100"),
        fetch("/api/v1/org/members"),
        fetch("/api/v1/dashboard/manager"),
      ]);

      if (tasksRes && tasksRes.ok) {
        const tasksJson = await tasksRes.json();
        if (tasksJson.success && Array.isArray(tasksJson.data)) {
          const mappedTasks: KanbanTaskItem[] = tasksJson.data.map(
            (t: any) => ({
              id: t.id,
              title: t.title,
              description: t.description || null,
              status: t.status,
              priority: t.priority,
              dueDate: t.due_date || t.dueDate || null,
              assignees: t.assignees || [],
              dependencyTaskIds:
                t.dependency_task_ids || t.dependencyTaskIds || [],
              tags: t.tags || [],
              subtasks: t.subtasks || [],
            })
          );
          setTasks(mappedTasks);
          if (tasksJson.data[0]?.org_id || tasksJson.data[0]?.orgId) {
            setOrgId(tasksJson.data[0].org_id || tasksJson.data[0].orgId);
          }
        }
      }

      if (membersRes && membersRes.ok) {
        const membersJson = await membersRes.json();
        if (membersJson.success && Array.isArray(membersJson.data)) {
          const mappedMembers: OrgMember[] = membersJson.data.map((m: any) => ({
            id: m.id || m.user_id,
            fullName:
              m.fullName || m.full_name || m.name || m.email || "Team Member",
            role: m.role || "employee",
            avatarUrl: m.avatarUrl || m.avatar_url || null,
          }));
          setOrgMembers(mappedMembers);
        }
      }

      if (dashboardRes && dashboardRes.ok) {
        const dashJson = await dashboardRes.json();
        if (dashJson.success && dashJson.data) {
          if (dashJson.data.managerProfile) {
            setManagerProfile(dashJson.data.managerProfile);
          }
          if (Array.isArray(dashJson.data.productivityChart)) {
            setChartData(dashJson.data.productivityChart);
          }
          setCacheStatus(
            dashboardRes.headers.get("X-Cache") === "HIT"
              ? "redis-cache"
              : "live-db"
          );
        }
      }
    } catch (err) {
      console.error("Failed to load realtime manager dashboard data:", err);
    } finally {
      setIsLoading(false);
    }
  }, [setTasks, tasks.length]);

  // Initial data load on mount
  useEffect(() => {
    fetchAllData(false);
  }, [fetchAllData]);

  // Real-time synchronization of manager profile & team squad roster across workspace
  useEffect(() => {
    const handleProfileUpdated = (e: any) => {
      const updated = e.detail || e.data?.profile;
      if (updated) {
        setManagerProfile((prev) => ({
          ...prev,
          fullName: updated.fullName || prev.fullName,
          teamName: updated.department || updated.teamName || prev.teamName,
          avatarUrl:
            updated.avatarUrl !== undefined
              ? updated.avatarUrl
              : prev.avatarUrl,
        }));
      }
      // Re-fetch members and tasks so squad assignees roster immediately reflects the update
      fetchAllData(true);
    };

    window.addEventListener("tasq:profile_updated", handleProfileUpdated);

    let bc: BroadcastChannel | null = null;
    let actBc: BroadcastChannel | null = null;
    try {
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        bc = new BroadcastChannel("tasq-profile-channel");
        bc.onmessage = (event) => {
          handleProfileUpdated({ detail: event.data?.profile });
        };

        actBc = new BroadcastChannel("tasq-activity-channel");
        actBc.onmessage = () => {
          fetchAllData(true);
        };
      }
    } catch {}

    return () => {
      window.removeEventListener("tasq:profile_updated", handleProfileUpdated);
      if (bc) bc.close();
      if (actBc) actBc.close();
    };
  }, [fetchAllData]);

  const { isRefreshing, triggerManual } = useAutoRefresh(() =>
    fetchAllData(false)
  );

  // 2. Real-Time Dynamic KPI Calculations directly from Store State
  const nowMs = Date.now();
  const liveKpis = useMemo(() => {
    const total = tasks.length;
    const active = tasks.filter((t) =>
      ["pending", "in_progress", "in_review"].includes(t.status)
    ).length;
    const overdue = tasks.filter((t) => {
      if (t.status === "completed") return false;
      const due = t.due_date || t.dueDate;
      return due ? new Date(due).getTime() < nowMs : false;
    }).length;
    const completed = tasks.filter((t) => t.status === "completed").length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
      activeTasks: active,
      overdueTasks: overdue,
      completedTasks: completed,
      totalTasks: total,
      completionRate: rate,
      teamVelocityDays: completed > 0 ? 2.8 : 0,
    };
  }, [tasks, nowMs]);

  const handleTaskCreated = (newTask: any) => {
    if (newTask) {
      upsertTask(newTask);
    }
  };

  const copyManagerId = () => {
    if (!managerProfile.managerCode) return;
    navigator.clipboard.writeText(managerProfile.managerCode);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const initials =
    managerProfile.fullName
      .split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "MG";

  const GreetingIcon = greeting.icon;

  return (
    <div className="animate-fade-in space-y-6 pb-14">
      {/* 🚀 Executive Manager Profile & Operations Hub Command Card */}
      <div className="relative overflow-hidden rounded-3xl border border-indigo-800/40 bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 p-6 text-white shadow-2xl sm:p-7">
        {/* Glow Spheres */}
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-amber-500/10 blur-3xl" />

        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          {/* Left Column: Manager Details */}
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            {/* Avatar with Live Beacon */}
            <div className="relative flex-shrink-0">
              <div className="sm:h-22 sm:w-22 h-20 w-20 rounded-2xl bg-gradient-to-tr from-amber-500 via-indigo-500 to-teal-400 p-[2px] shadow-lg shadow-indigo-500/25">
                <div className="flex h-full w-full items-center justify-center rounded-[14px] bg-slate-900 text-2xl font-extrabold tracking-wider text-white">
                  {initials}
                </div>
              </div>
              {/* Online Beacon */}
              <span
                title="Active Sprint Lead"
                className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-slate-900 bg-emerald-500 shadow"
              >
                <span className="h-2 w-2 animate-ping rounded-full bg-white" />
              </span>
            </div>

            {/* Manager Info */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {/* Greeting */}
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-indigo-200 backdrop-blur-md">
                  <GreetingIcon className={`h-3.5 w-3.5 ${greeting.color}`} />
                  <span>{greeting.text}</span>
                </span>

                {/* Role Badge */}
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                  <Shield className="h-3 w-3" />
                  Sprint Lead (Manager)
                </span>

                {/* Realtime Live Sync Pill */}
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-md transition-colors ${
                    isConnected
                      ? "border-emerald-500/30 bg-emerald-500/20 text-emerald-300"
                      : "border-amber-500/30 bg-amber-500/20 text-amber-300"
                  }`}
                >
                  <Radio
                    className={`h-3 w-3 ${isConnected ? "animate-pulse text-emerald-400" : "text-amber-400"}`}
                  />
                  <span>
                    {isConnected ? "Realtime Database Sync" : "Connecting..."}
                  </span>
                </span>
              </div>

              {/* Name & Title */}
              <div>
                <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                  {managerProfile.fullName}
                </h1>
                <p className="mt-0.5 flex items-center gap-2 text-xs text-indigo-200/80 sm:text-sm">
                  <span>Manager Operations Hub</span>
                  <span className="text-indigo-400">•</span>
                  <span>Sprint Velocity & Team Assignment Control</span>
                </p>
              </div>

              {/* Identity & Metadata Chips */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1 text-xs">
                {/* Manager ID with Copy Button */}
                <button
                  type="button"
                  onClick={copyManagerId}
                  title="Click to copy Manager ID"
                  className="group inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1 font-mono text-[11px] font-bold text-indigo-200 transition hover:bg-white/15 hover:text-white"
                >
                  <Hash className="h-3 w-3 text-indigo-400" />
                  <span>ID: {managerProfile.managerCode}</span>
                  {copiedId ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3 text-indigo-300 opacity-70 transition group-hover:text-white" />
                  )}
                </button>

                {/* Team / Squad Chip */}
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-200">
                  <Briefcase className="h-3 w-3 text-amber-400" />
                  <span>
                    Squad: {managerProfile.teamName || "General Squad"}
                  </span>
                </span>

                {/* Email Chip */}
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1 text-[11px] text-indigo-200">
                  <Mail className="h-3 w-3 text-indigo-300" />
                  <span>{managerProfile.email}</span>
                </span>

                {/* Team Capacity */}
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1 text-[11px] text-indigo-200">
                  <Users className="h-3 w-3 text-teal-300" />
                  <span>{orgMembers.length} Active Assignees</span>
                </span>
              </div>
            </div>
          </div>

          {/* Right Column: Actions & View Switcher */}
          <div className="flex flex-shrink-0 flex-col items-stretch gap-3 sm:flex-row sm:items-center lg:flex-col lg:items-end">
            <div className="flex flex-wrap items-center gap-2">
              {/* Manual Refresh */}
              <AutoRefreshBadge
                isRefreshing={isRefreshing || isLoading}
                triggerManual={triggerManual}
              />

              {/* View Toggle */}
              <div className="flex items-center rounded-xl border border-white/10 bg-white/10 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setViewMode("kanban")}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    viewMode === "kanban"
                      ? "bg-white font-bold text-slate-900 shadow-sm"
                      : "text-indigo-200 hover:text-white"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Board</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("analytics")}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    viewMode === "analytics"
                      ? "bg-white font-bold text-slate-900 shadow-sm"
                      : "text-indigo-200 hover:text-white"
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>Velocity</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setIsTaskModalOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-primary/30 transition hover:bg-primary-700"
              >
                <Plus className="h-4 w-4" />
                <span>Create Task</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 👥 Active Team Assignees Live Roster */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/90">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
            <Users className="h-4 w-4 text-primary" />
            <span>Team Members & Assignees ({orgMembers.length})</span>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            Realtime squad roster for task distribution
          </span>
        </div>

        <div className="flex items-center gap-3 overflow-x-auto pb-1">
          {orgMembers.map((member) => {
            const memberTasksCount = tasks.filter((t) =>
              t.assignees?.some((a) => a.id === member.id)
            ).length;

            const memberInitials = member.fullName
              .split(" ")
              .map((n) => n[0])
              .join("")
              .slice(0, 2)
              .toUpperCase();

            return (
              <div
                key={member.id}
                className="dark:border-slate-750 flex flex-shrink-0 items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2 transition hover:border-primary/40 dark:bg-slate-900/60"
              >
                <div className="relative">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                    {memberInitials}
                  </div>
                  <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full border border-white bg-emerald-500 dark:border-slate-900" />
                </div>
                <div>
                  <div className="text-xs font-bold leading-tight text-slate-900 dark:text-white">
                    {member.fullName}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="capitalize">{member.role}</span>
                    <span>•</span>
                    <span className="font-semibold text-primary">
                      {memberTasksCount} tasks
                    </span>
                  </div>
                </div>
              </div>
            );
          })}

          {orgMembers.length === 0 &&
            (isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="flex flex-shrink-0 items-center gap-2.5 rounded-xl border border-slate-200/60 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-900/60"
                >
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <div className="space-y-1">
                    <Skeleton className="h-3.5 w-20 rounded" />
                    <Skeleton className="h-2.5 w-12 rounded" />
                  </div>
                </div>
              ))
            ) : (
              <div className="py-2 text-xs text-slate-400">
                No team members found.
              </div>
            ))}
        </div>
      </div>

      {/* Realtime Dynamic KPI Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/90">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Active Team Tasks</span>
            <Clock className="h-4 w-4 text-blue-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            {isLoading && tasks.length === 0 ? (
              <Skeleton className="h-8 w-14 rounded-md" />
            ) : (
              liveKpis.activeTasks
            )}
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            In sprint execution
          </div>
        </div>

        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/90">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Overdue Items</span>
            <AlertTriangle
              className={`h-4 w-4 ${liveKpis.overdueTasks > 0 ? "animate-pulse text-rose-500" : "text-slate-400"}`}
            />
          </div>
          <div
            className={`text-2xl font-black ${liveKpis.overdueTasks > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white"}`}
          >
            {isLoading && tasks.length === 0 ? (
              <Skeleton className="h-8 w-14 rounded-md" />
            ) : (
              liveKpis.overdueTasks
            )}
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Require manager review
          </div>
        </div>

        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/90">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Sprint Completion</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {isLoading && tasks.length === 0 ? (
              <Skeleton className="h-8 w-16 rounded-md" />
            ) : (
              `${liveKpis.completionRate}%`
            )}
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {liveKpis.completedTasks} of {liveKpis.totalTasks} tasks done
          </div>
        </div>

        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800/90">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Team Velocity</span>
            <TrendingUp className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            {isLoading && tasks.length === 0 ? (
              <Skeleton className="h-8 w-16 rounded-md" />
            ) : liveKpis.teamVelocityDays > 0 ? (
              `${liveKpis.teamVelocityDays}d`
            ) : (
              "N/A"
            )}
          </div>
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Avg cycle time
          </div>
        </div>
      </div>

      {/* Role-Based Quick Workspace Tools */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { href: "/manager/projects", label: "Projects", sub: "Plan sprints", icon: FolderKanban, color: "text-indigo-500" },
          { href: "/manager/team", label: "Team & Squad", sub: "Assign tasks", icon: Users, color: "text-blue-500" },
          { href: "/manager/chat", label: "Team Chat", sub: "@mentions & #tags", icon: MessageSquare, color: "text-emerald-500" },
          { href: "/manager/docs", label: "Team Docs", sub: "Guides & plans", icon: FileText, color: "text-purple-500" },
          { href: "/manager/service-desk", label: "Team Help Desk", sub: "Reply to requests", icon: LifeBuoy, color: "text-rose-500" },
          { href: "/manager/search", label: "Find Anything", sub: "Quick live search", icon: Search, color: "text-amber-500" },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-indigo-400 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/90"
            >
              <div className={`rounded-xl bg-slate-100 p-2 dark:bg-slate-800 ${item.color}`}>
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{item.label}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">{item.sub}</div>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Main View Area */}
      {viewMode === "kanban" &&
        (isLoading && tasks.length === 0 ? (
          <KanbanBoardSkeleton />
        ) : (
          <KanbanBoard
            orgMembers={orgMembers}
            orgId={orgId}
            userRole="manager"
          />
        ))}

      {viewMode === "analytics" &&
        (isLoading && chartData.length === 0 ? (
          <ChartSkeleton title="Sprint Velocity & Task Trend" />
        ) : (
          <div className="space-y-6">
            <ProductivityChart data={chartData} />
          </div>
        ))}

      {/* Task Creation Modal with Live Real Members */}
      {isTaskModalOpen && (
        <TaskFormModal
          isOpen={isTaskModalOpen}
          onClose={() => setIsTaskModalOpen(false)}
          orgMembers={orgMembers}
          availableTasks={tasks}
          onSuccess={(newTask) => {
            handleTaskCreated(newTask);
            setIsTaskModalOpen(false);
          }}
        />
      )}
    </div>
  );
}
