import { createAdminClient } from "@/infrastructure/supabase/supabaseServer";
import { recordActivityLogUseCase } from "@/domains/activity";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(v?: string | null): v is string {
  return Boolean(v && UUID_RE.test(v));
}

function getSafeAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const srv = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (
    !url ||
    url.includes("your-project-ref") ||
    !srv ||
    srv.includes("your-service-role")
  ) {
    return null;
  }
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}

export function hasExplicitMention(text?: string | null): boolean {
  if (!text) return false;
  return /(?:^|\s)@[a-zA-Z0-9._-]{2,}/.test(text);
}

export function extractMentionTokens(text: string): string[] {
  const matches = new Set<string>();
  const re = /(?:^|\s)@([a-zA-Z0-9._-]{2,64})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    matches.add(m[1].toLowerCase());
  }
  return Array.from(matches);
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface NotifyWorkspaceInput {
  orgId: string;
  actorId: string;
  actorName?: string | null;
  recipientUserIds?: string[];
  excludeUserIds?: string[];
  includeAdmins?: boolean;
  includeManagers?: boolean;
  includeAllOrgMembers?: boolean;
  excludeActor?: boolean;
  mentionText?: string | null;
  channelMemberIds?: string[];
  notifyChannelMembers?: boolean;
  type: string;
  title?: string;
  message: string;
  reason?: string | null;
  priority?: string;
  linkPath?: string;
  taskId?: string | null;
  channelId?: string | null;
  messageId?: string | null;
  pageId?: string | null;
  spaceId?: string | null;
  requestId?: string | null;
  auditAction?: string;
  auditEntity?: string;
  auditEntityId?: string;
}

/**
 * Resolves org recipients (admins, managers, explicit user IDs, @mentions),
 * inserts persisted notification records, and optionally writes an audit trail.
 * Non-fatal so primary user actions never fail on notification delivery.
 */
export async function notifyWorkspaceUsersUseCase(
  input: NotifyWorkspaceInput
): Promise<{ notifiedUserIds: string[] }> {
  if (!isUuid(input.orgId) || !isUuid(input.actorId)) {
    return { notifiedUserIds: [] };
  }

  const admin = getSafeAdmin();
  if (!admin) {
    return { notifiedUserIds: [] };
  }

  try {
    const { data: profiles } = await (admin.from("profiles") as any)
      .select("id, full_name, role, deleted_at")
      .eq("org_id", input.orgId);

    const activeProfiles: Array<{
      id: string;
      full_name?: string | null;
      role?: string | null;
    }> = (profiles || []).filter((p: any) => !p.deleted_at && isUuid(p.id));

    const actorProfile = activeProfiles.find((p) => p.id === input.actorId);
    const resolvedActorName =
      input.actorName?.trim() || actorProfile?.full_name || "Teammate";

    const targetIds = new Set<string>();

    for (const uid of input.recipientUserIds || []) {
      if (isUuid(uid)) targetIds.add(uid);
    }

    let resolvedChannelMembers = input.channelMemberIds || [];
    if (
      isUuid(input.channelId) &&
      resolvedChannelMembers.length === 0 &&
      (input.notifyChannelMembers ||
        (input.mentionText && /@(everyone|all|channel|team)\b/i.test(input.mentionText)))
    ) {
      try {
        const { data: cmRows } = await (admin.from("channel_members") as any)
          .select("user_id")
          .eq("channel_id", input.channelId)
          .eq("org_id", input.orgId);
        resolvedChannelMembers = (cmRows || [])
          .map((r: any) => r.user_id)
          .filter(isUuid);
      } catch {}
    }

    if (input.notifyChannelMembers) {
      for (const uid of resolvedChannelMembers) {
        if (isUuid(uid)) targetIds.add(uid);
      }
    }

    if (input.includeAllOrgMembers) {
      for (const p of activeProfiles) {
        if (p.role !== "guest") targetIds.add(p.id);
      }
    }

    if (input.includeAdmins) {
      for (const p of activeProfiles) {
        if (p.role === "admin") targetIds.add(p.id);
      }
    }

    if (input.includeManagers) {
      for (const p of activeProfiles) {
        if (p.role === "manager") targetIds.add(p.id);
      }
    }

    // Match @mentions against exact @Full Name first, then compact/dotted/first name or email prefix
    const mentionSource = input.mentionText || "";
    const tokens = mentionSource ? extractMentionTokens(mentionSource) : [];
    if (tokens.length > 0 || (mentionSource && /@[a-zA-Z0-9]/.test(mentionSource))) {
      let strippedMentionText = mentionSource;

      // 1) Exact multi-word or exact full-name phrase match (e.g. "@Tushar Singh")
      for (const p of activeProfiles) {
        const rawName = (p.full_name || "").trim();
        if (rawName.length >= 2) {
          const phraseRe = new RegExp(
            `(?:^|\\s)@${escapeRegExp(rawName)}(?=$|\\s|[.,!?;:)])`,
            "gi"
          );
          if (phraseRe.test(strippedMentionText)) {
            targetIds.add(p.id);
            strippedMentionText = strippedMentionText.replace(phraseRe, " ");
          }
        }
      }

      const remainingTokens = extractMentionTokens(strippedMentionText);

      if (
        remainingTokens.includes("everyone") ||
        remainingTokens.includes("all") ||
        remainingTokens.includes("channel") ||
        remainingTokens.includes("team")
      ) {
        const pool =
          resolvedChannelMembers.length > 0
            ? resolvedChannelMembers
            : activeProfiles.filter((p) => p.role !== "guest").map((p) => p.id);
        for (const uid of pool) {
          if (isUuid(uid)) targetIds.add(uid);
        }
      }

      if (remainingTokens.length > 0) {
        // Optional auth email lookup for @emailprefix matching
        let authEmailById: Record<string, string> = {};
        try {
          const { data: usersRes } = await admin.auth.admin.listUsers({
            perPage: 200,
          });
          for (const u of usersRes?.users || []) {
            if (u.id && u.email) authEmailById[u.id] = u.email.toLowerCase();
          }
        } catch {}

        for (const p of activeProfiles) {
          const rawName = (p.full_name || "").trim().toLowerCase();
          const compactName = rawName.replace(/\s+/g, "");
          const dottedName = rawName.replace(/\s+/g, ".");
          const firstName = rawName.split(/\s+/)[0] || "";
          const emailPrefix = (authEmailById[p.id] || "").split("@")[0] || "";

          for (const tok of remainingTokens) {
            if (
              (compactName && compactName === tok) ||
              (dottedName && dottedName === tok) ||
              (firstName && firstName.length >= 2 && firstName === tok) ||
              (emailPrefix && emailPrefix === tok) ||
              (compactName && tok.length >= 3 && compactName.startsWith(tok))
            ) {
              targetIds.add(p.id);
            }
          }
        }
      }
    }

    if (input.excludeActor !== false) {
      targetIds.delete(input.actorId);
    }
    for (const exId of input.excludeUserIds || []) {
      targetIds.delete(exId);
    }

    const recipients = Array.from(targetIds);
    if (recipients.length === 0) {
      return { notifiedUserIds: [] };
    }

    const payload: Record<string, unknown> = {
      actor_id: input.actorId,
      actor_name: resolvedActorName,
      message: input.message,
      priority: input.priority || "medium",
    };
    if (input.title) payload.task_title = input.title;
    if (input.reason) payload.reason = input.reason;
    if (input.linkPath) payload.link_path = input.linkPath;
    if (input.taskId) payload.task_id = input.taskId;
    if (input.channelId) payload.channel_id = input.channelId;
    if (input.messageId) payload.message_id = input.messageId;
    if (input.pageId) payload.page_id = input.pageId;
    if (input.spaceId) payload.space_id = input.spaceId;
    if (input.requestId) payload.request_id = input.requestId;

    // Deduplicate identical notification (same type + entity/message) within 5s
    const fiveSecAgo = new Date(Date.now() - 5000).toISOString();
    const { data: recentSame } = await (admin.from("notifications") as any)
      .select("user_id, payload")
      .in("user_id", recipients)
      .eq("type", input.type)
      .gte("created_at", fiveSecAgo);
    const alreadyNotified = new Set(
      (recentSame || [])
        .filter((r: any) => {
          const p = r?.payload || {};
          if (input.messageId && p.message_id) return p.message_id === input.messageId;
          if (input.taskId && p.task_id) return p.task_id === input.taskId && p.message === input.message;
          if (input.pageId && p.page_id) return p.page_id === input.pageId && p.message === input.message;
          if (input.requestId && p.request_id) return p.request_id === input.requestId && p.message === input.message;
          return p.message === input.message;
        })
        .map((r: any) => r.user_id)
    );
    const finalRecipients = recipients.filter((uid) => !alreadyNotified.has(uid));
    if (finalRecipients.length === 0) {
      return { notifiedUserIds: [] };
    }

    const rows = finalRecipients.map((uid) => ({
      user_id: uid,
      type: input.type,
      payload,
      is_read: false,
    }));

    await (admin.from("notifications") as any).insert(rows);

    if (input.auditAction) {
      await recordActivityLogUseCase({
        orgId: input.orgId,
        actorId: input.actorId,
        action: input.auditAction,
        entity: input.auditEntity || "notifications",
        entityId: input.auditEntityId || input.taskId || input.messageId || input.requestId || undefined,
        diff: {
          notifiedCount: recipients.length,
          type: input.type,
          summary: input.message,
        },
      }).catch(() => {});
    }

    return { notifiedUserIds: recipients };
  } catch (err) {
    console.warn("[notifyWorkspaceUsersUseCase non-fatal]:", err);
    return { notifiedUserIds: [] };
  }
}
