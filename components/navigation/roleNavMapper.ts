import type React from "react";
import {
  Activity,
  BarChart3,
  CheckSquare,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LifeBuoy,
  MessageSquare,
  Search,
  Settings,
  Shield,
  Sparkles,
  User,
  Users,
  Video,
  Zap,
} from "lucide-react";
import type { NavGroup } from "@/components/navigation/DashboardSidebar";
import {
  getRoleNavigation,
  type NavIconKey,
} from "@/shared/rbac/roleFeatureConfig";

const ICON_MAP: Record<NavIconKey, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  tasks: CheckSquare,
  projects: FolderKanban,
  chat: MessageSquare,
  docs: FileText,
  calls: Video,
  security: Shield,
  search: Search,
  ai: Sparkles,
  help: LifeBuoy,
  reports: BarChart3,
  automation: Zap,
  team: Users,
  activity: Activity,
  analytics: BarChart3,
  settings: Settings,
  profile: User,
};

/**
 * Converts pure role navigation config into Lucide-backed NavGroup items
 * for DashboardSidebar.
 */
export function buildSidebarNavGroups(
  role?: string | null,
  position?: string | null
): NavGroup[] {
  return getRoleNavigation(role, position).map((group) => ({
    title: group.title,
    items: group.items.map((item) => ({
      name: item.name,
      href: item.href,
      icon: ICON_MAP[item.icon],
      badge: item.badge ?? null,
      badgeColor: item.badgeColor,
      exact: item.exact,
    })),
  }));
}
