export type SearchScope =
  | "all"
  | "tasks"
  | "comments"
  | "files"
  | "projects"
  | "docs"
  | "messages";

export interface SearchUserScope {
  userId: string;
  role: string;
}

export interface SearchHit {
  id: string;
  entityType: "task" | "comment" | "file" | "project" | "doc" | "message";
  title: string;
  subtitle?: string | null;
  issueKey?: string | null;
  status?: string | null;
  priority?: string | null;
  projectId?: string | null;
  taskId?: string | null;
  spaceId?: string | null;
  pageId?: string | null;
  channelId?: string | null;
  messageId?: string | null;
  updatedAt?: string;
}

export interface SavedFilter {
  id: string;
  orgId: string;
  userId: string;
  name: string;
  tqlQuery: string;
  filterJson: Record<string, unknown>;
  isShared: boolean;
  isQuickFilter: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FilterSubscription {
  id: string;
  orgId: string;
  filterId: string;
  userId: string;
  frequency: "daily" | "weekly";
  isActive: boolean;
  lastSentAt?: string | null;
  nextRunAt: string;
  createdAt: string;
}

export interface RecentSearch {
  id: string;
  orgId: string;
  userId: string;
  queryText: string;
  scope: SearchScope;
  createdAt: string;
}

export const SEARCH_LIMITS = {
  MAX_RECENT_SEARCHES: 15,
  MAX_SUBSCRIPTIONS_PER_USER: 5,
  MAX_DIGEST_ITEMS: 50,
} as const;
