export type BaseRole = "admin" | "manager" | "employee" | "guest";

export type WorkspaceTier =
  | "admin"
  | "manager"
  | "hr"
  | "senior_employee"
  | "junior_employee"
  | "guest";

export type NavIconKey =
  | "dashboard"
  | "tasks"
  | "projects"
  | "chat"
  | "docs"
  | "calls"
  | "security"
  | "search"
  | "ai"
  | "help"
  | "reports"
  | "automation"
  | "team"
  | "activity"
  | "analytics"
  | "settings"
  | "profile";

export interface RoleNavItemConfig {
  id: string;
  name: string;
  href: string;
  icon: NavIconKey;
  badge?: string | null;
  badgeColor?: string;
  exact?: boolean;
}

export interface RoleNavGroupConfig {
  title: string;
  items: RoleNavItemConfig[];
}

export interface WorkspaceProfileConfig {
  tier: WorkspaceTier;
  label: string;
  summary: string;
  basePath: string;
}

function normalizeText(value?: string | null): string {
  return (value ?? "").trim().toLowerCase();
}

function isHrPosition(position: string): boolean {
  return (
    position === "hr" ||
    position.includes("human resource") ||
    position.includes("people") ||
    position.includes("talent") ||
    position.includes("recruit") ||
    /\bhr\b/.test(position)
  );
}

function isSeniorPosition(position: string): boolean {
  return (
    position.includes("senior") ||
    position.includes("sr.") ||
    position.includes("sr ") ||
    position.includes("lead") ||
    position.includes("principal") ||
    position.includes("staff")
  );
}

/**
 * Resolves a user's workspace tier and simple-English display metadata
 * from their RBAC base role and optional job position/title.
 */
export function resolveWorkspaceProfile(
  role?: string | null,
  position?: string | null
): WorkspaceProfileConfig {
  const normalizedRole = normalizeText(role) as BaseRole;
  const normalizedPos = normalizeText(position);

  if (normalizedRole === "admin") {
    return {
      tier: "admin",
      label: "Admin",
      summary: "Full access to people, security, reports, and company settings.",
      basePath: "/admin",
    };
  }

  if (normalizedRole === "guest") {
    return {
      tier: "guest",
      label: "Guest",
      summary: "View shared updates and your assigned items.",
      basePath: "/guest",
    };
  }

  if (normalizedRole === "manager") {
    if (isHrPosition(normalizedPos)) {
      return {
        tier: "hr",
        label: "HR Manager",
        summary: "Manage people, help requests, team docs, and reports.",
        basePath: "/manager",
      };
    }

    return {
      tier: "manager",
      label: "Manager",
      summary: "Manage your team, projects, reports, and daily work.",
      basePath: "/manager",
    };
  }

  // Default / employee role
  if (isHrPosition(normalizedPos)) {
    return {
      tier: "hr",
      label: "HR Team",
      summary: "Support people, handle help requests, and share team updates.",
      basePath: "/employee",
    };
  }

  if (isSeniorPosition(normalizedPos)) {
    return {
      tier: "senior_employee",
      label: "Senior Member",
      summary: "Work on tasks, projects, docs, AI helper, and progress reports.",
      basePath: "/employee",
    };
  }

  return {
    tier: "junior_employee",
    label: "Team Member",
    summary: "Focus on your daily tasks, team chat, notes, and help desk.",
    basePath: "/employee",
  };
}

/**
 * Returns simple, plain-English navigation groups tailored to the user's
 * role and position while keeping all route prefixes aligned with RBAC.
 */
export function getRoleNavigation(
  role?: string | null,
  position?: string | null
): RoleNavGroupConfig[] {
  const profile = resolveWorkspaceProfile(role, position);
  const base = profile.basePath;

  switch (profile.tier) {
    case "admin":
      return [
        {
          title: "Daily Work",
          items: [
            { id: "home", name: "Home", href: `${base}/dashboard`, icon: "dashboard" },
            { id: "projects", name: "Projects", href: `${base}/projects`, icon: "projects" },
            { id: "chat", name: "Team Chat", href: `${base}/chat`, icon: "chat" },
            { id: "docs", name: "Notes & Docs", href: `${base}/docs`, icon: "docs" },
            { id: "calls", name: "Quick Calls", href: `${base}/media`, icon: "calls" },
            { id: "search", name: "Find Anything", href: `${base}/search`, icon: "search" },
            { id: "ai", name: "AI Helper", href: `${base}/ai`, icon: "ai" },
            { id: "help", name: "Help Desk", href: `${base}/service-desk`, icon: "help" },
            { id: "reports", name: "Team Reports", href: `${base}/reports`, icon: "reports" },
            {
              id: "automation",
              name: "Rules & Apps",
              href: `${base}/automation`,
              icon: "automation",
              badge: "Soon",
              badgeColor: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
            },
          ],
        },
        {
          title: "People & Safety",
          items: [
            { id: "team", name: "People & Access", href: `${base}/team`, icon: "team" },
            { id: "activity", name: "Activity History", href: `${base}/activity`, icon: "activity" },
          ],
        },
        {
          title: "Company Setup",
          items: [
            {
              id: "analytics",
              name: "Usage Stats",
              href: `${base}/analytics-debug`,
              icon: "analytics",
              badge: "Beta",
              badgeColor: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300",
            },
            { id: "settings", name: "Settings", href: `${base}/settings`, icon: "settings" },
            { id: "profile", name: "My Profile", href: `${base}/profile`, icon: "profile" },
          ],
        },
      ];

    case "manager":
      return [
        {
          title: "Team Work",
          items: [
            { id: "board", name: "Team Board", href: `${base}/dashboard`, icon: "dashboard" },
            { id: "projects", name: "Projects", href: `${base}/projects`, icon: "projects" },
            { id: "chat", name: "Team Chat", href: `${base}/chat`, icon: "chat" },
            { id: "docs", name: "Notes & Docs", href: `${base}/docs`, icon: "docs" },
            { id: "calls", name: "Quick Calls", href: `${base}/media`, icon: "calls" },
            { id: "search", name: "Find Anything", href: `${base}/search`, icon: "search" },
            { id: "ai", name: "AI Helper", href: `${base}/ai`, icon: "ai" },
            { id: "help", name: "Help Desk", href: `${base}/service-desk`, icon: "help" },
            { id: "reports", name: "Team Reports", href: `${base}/reports`, icon: "reports" },
            {
              id: "automation",
              name: "Rules & Apps",
              href: `${base}/automation`,
              icon: "automation",
              badge: "Soon",
              badgeColor: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
            },
          ],
        },
        {
          title: "My Team",
          items: [{ id: "team", name: "People & Team", href: `${base}/team`, icon: "team" }],
        },
        {
          title: "Account",
          items: [{ id: "profile", name: "My Profile", href: `${base}/profile`, icon: "profile" }],
        },
      ];

    case "hr": {
      const hrItems: RoleNavItemConfig[] = [
        {
          id: "home",
          name: base === "/manager" ? "HR Home" : "My Tasks",
          href: `${base}/dashboard`,
          icon: base === "/manager" ? "dashboard" : "tasks",
          exact: base === "/employee",
        },
        ...(base === "/manager"
          ? [{ id: "team", name: "People & Team", href: `${base}/team`, icon: "team" as const }]
          : []),
        { id: "help", name: "Help Desk", href: `${base}/service-desk`, icon: "help" },
        { id: "docs", name: "Company Docs", href: `${base}/docs`, icon: "docs" },
        { id: "chat", name: "Team Chat", href: `${base}/chat`, icon: "chat" },
        { id: "calls", name: "Quick Calls", href: `${base}/media`, icon: "calls" },
        { id: "reports", name: "People Reports", href: `${base}/reports`, icon: "reports" },
        { id: "search", name: "Find Anything", href: `${base}/search`, icon: "search" },
      ];

      return [
        {
          title: "HR & People",
          items: hrItems,
        },
        {
          title: "Account",
          items: [{ id: "profile", name: "My Profile", href: `${base}/profile`, icon: "profile" }],
        },
      ];
    }

    case "senior_employee":
      return [
        {
          title: "My Work",
          items: [
            { id: "tasks", name: "My Tasks", href: `${base}/dashboard`, icon: "tasks", exact: true },
            { id: "projects", name: "Projects", href: `${base}/projects`, icon: "projects" },
            { id: "chat", name: "Team Chat", href: `${base}/chat`, icon: "chat" },
            { id: "docs", name: "Notes & Docs", href: `${base}/docs`, icon: "docs" },
            { id: "calls", name: "Quick Calls", href: `${base}/media`, icon: "calls" },
            { id: "search", name: "Find Anything", href: `${base}/search`, icon: "search" },
            { id: "ai", name: "AI Helper", href: `${base}/ai`, icon: "ai" },
            { id: "help", name: "Help Desk", href: `${base}/service-desk`, icon: "help" },
            { id: "reports", name: "Progress Reports", href: `${base}/reports`, icon: "reports" },
          ],
        },
        {
          title: "Account",
          items: [{ id: "profile", name: "My Profile", href: `${base}/profile`, icon: "profile" }],
        },
      ];

    case "junior_employee":
      return [
        {
          title: "My Work",
          items: [
            { id: "tasks", name: "My Tasks", href: `${base}/dashboard`, icon: "tasks", exact: true },
            { id: "projects", name: "Projects", href: `${base}/projects`, icon: "projects" },
            { id: "chat", name: "Team Chat", href: `${base}/chat`, icon: "chat" },
            { id: "docs", name: "Notes & Docs", href: `${base}/docs`, icon: "docs" },
            { id: "calls", name: "Quick Calls", href: `${base}/media`, icon: "calls" },
            { id: "search", name: "Find Anything", href: `${base}/search`, icon: "search" },
            { id: "help", name: "Help Desk", href: `${base}/service-desk`, icon: "help" },
          ],
        },
        {
          title: "Account",
          items: [{ id: "profile", name: "My Profile", href: `${base}/profile`, icon: "profile" }],
        },
      ];

    case "guest":
      return [
        {
          title: "Shared Space",
          items: [
            { id: "home", name: "Guest Home", href: "/guest/dashboard", icon: "dashboard", exact: true },
          ],
        },
      ];
  }
}
