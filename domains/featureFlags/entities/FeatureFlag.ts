/**
 * Pure Domain Entity: Organization Feature Flags
 * ZERO framework, database, or I/O imports.
 * Every module ships default OFF (false) per Global Rule G8.
 */

export const PARITY_FEATURE_FLAGS = [
  {
    key: "work_management_v2",
    phase: 1,
    label: "Work Management v2",
    description: "Projects, issue keys, sprints, custom fields, and workflows.",
    defaultEnabled: false,
  },
  {
    key: "advanced_search",
    phase: 2,
    label: "Global Search & TQL",
    description: "Full-text search, TQL parser, saved filters, and Cmd+K palette.",
    defaultEnabled: false,
  },
  {
    key: "analytics_reports",
    phase: 3,
    label: "Reporting & Analytics",
    description: "Burndown, velocity, flow metrics, and custom report builder.",
    defaultEnabled: false,
  },
  {
    key: "automation_engine",
    phase: 4,
    label: "Automation Engine",
    description: "Trigger-condition-action workflow automation rules.",
    defaultEnabled: false,
  },
  {
    key: "public_api",
    phase: 4,
    label: "Public REST API",
    description: "Scoped API keys and OpenAPI v1 access.",
    defaultEnabled: false,
  },
  {
    key: "outgoing_webhooks",
    phase: 4,
    label: "Outgoing & Incoming Webhooks",
    description: "HMAC-signed webhook delivery with SSRF guard and replay.",
    defaultEnabled: false,
  },
  {
    key: "integrations_hub",
    phase: 4,
    label: "Integrations Hub",
    description: "Slack two-way, Google Calendar, GitHub, GitLab, and email-to-task.",
    defaultEnabled: false,
  },
  {
    key: "team_chat",
    phase: 5,
    label: "Team Chat & Channels",
    description: "Channels, DMs, threads, mentions, reactions, and Realtime Broadcast.",
    defaultEnabled: false,
  },
  {
    key: "guest_access",
    phase: 5,
    label: "Restricted Guest Access",
    description: "Time-limited, channel/project-scoped guest collaborators.",
    defaultEnabled: false,
  },
  {
    key: "docs_wiki",
    phase: 6,
    label: "Docs & Wiki",
    description: "Spaces, nested page tree, collaborative rich-text editor, and versions.",
    defaultEnabled: false,
  },
  {
    key: "whiteboard_canvas",
    phase: 6,
    label: "Whiteboard Canvas",
    description: "Optional collaborative diagramming canvas.",
    defaultEnabled: false,
  },
  {
    key: "ephemeral_huddles",
    phase: 7,
    label: "Live Ephemeral Huddles",
    description: "Peer-to-peer WebRTC audio/video/screen share with zero server storage.",
    defaultEnabled: false,
  },
  {
    key: "ephemeral_clips",
    phase: 7,
    label: "Auto-Deleting Clips & Voice Notes",
    description: "Short-lived R2 clips deleted after all recipients play or TTL expires.",
    defaultEnabled: false,
  },
  {
    key: "enterprise_security",
    phase: 8,
    label: "Enterprise Security & Governance",
    description: "MFA enforcement, custom roles, IP allow-lists, and SAML/SCIM controls.",
    defaultEnabled: false,
  },
  {
    key: "ai_parity",
    phase: 9,
    label: "AI Parity & Hybrid Search",
    description: "pgvector semantic search, catch-up summaries, NL-to-TQL, and Q&A.",
    defaultEnabled: false,
  },
  {
    key: "service_desk",
    phase: 10,
    label: "Service Desk & SLA Portal",
    description: "Request portal, queues, SLA timers, and internal/external comments.",
    defaultEnabled: false,
  },
  {
    key: "i18n_hi",
    phase: 10,
    label: "Hindi Localization",
    description: "Multi-language support starting with English and Hindi.",
    defaultEnabled: false,
  },
] as const;

export type FeatureFlagKey = (typeof PARITY_FEATURE_FLAGS)[number]["key"];

export interface OrgFeatureFlag {
  id: string;
  orgId: string;
  flagKey: FeatureFlagKey;
  enabled: boolean;
  updatedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type OrgFeatureFlagsMap = Record<FeatureFlagKey, boolean>;

const VALID_FLAG_KEYS = new Set<string>(
  PARITY_FEATURE_FLAGS.map((f) => f.key)
);

export function isValidFeatureFlagKey(key: string): key is FeatureFlagKey {
  return VALID_FLAG_KEYS.has(key);
}

/**
 * Builds the baseline feature flag map with every module defaulting to OFF (false).
 */
export function buildDefaultFeatureFlagsMap(): OrgFeatureFlagsMap {
  const map = {} as OrgFeatureFlagsMap;
  for (const def of PARITY_FEATURE_FLAGS) {
    map[def.key] = def.defaultEnabled;
  }
  return map;
}

/**
 * Merges persisted database rows over the default-off baseline.
 * Unknown flag keys in storage are ignored (fail-closed).
 */
export function mergeFeatureFlags(
  rows: Pick<OrgFeatureFlag, "flagKey" | "enabled">[]
): OrgFeatureFlagsMap {
  const merged = buildDefaultFeatureFlagsMap();
  for (const row of rows) {
    if (isValidFeatureFlagKey(row.flagKey)) {
      merged[row.flagKey] = Boolean(row.enabled);
    }
  }
  return merged;
}

/**
 * Fail-closed check: returns true only when explicitly enabled.
 */
export function isFeatureEnabled(
  flags: Partial<Record<FeatureFlagKey, boolean>> | null | undefined,
  key: FeatureFlagKey
): boolean {
  if (!flags) return false;
  return flags[key] === true;
}
