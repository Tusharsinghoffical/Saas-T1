import { RequestContext } from "@/shared/types/context";
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { recordActivityLogUseCase } from "@/domains/activity";
import { notifyWorkspaceUsersUseCase } from "@/domains/notifications";
import { isOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { redisDel, redisGet, redisSet } from "@/infrastructure/redis/redisClient";
import { assertSafeOutboundWebhookUrl } from "@/domains/integrations/entities/SsrfGuard";
import { taskRepository } from "@/domains/tasks";
import {
  ChannelType,
  canRoleAccessChannel,
  extractMentionedHandles,
  sanitizeMessageBody,
} from "../entities/Messaging";
import {
  IMessagingRepository,
  messagingRepository,
} from "../repository/messagingRepository";

async function assertChannelAccess(
  context: RequestContext,
  channelId: string,
  repo: IMessagingRepository
) {
  const channel = await repo.getChannelById(channelId, context.orgId);
  if (!channel) throw new NotFoundError("Channel not found in your organization.");
  const isMember = await repo.isChannelMember(channelId, context.orgId, context.userId);
  let guestExpired = false;
  if (context.role === "guest") {
    guestExpired = !(await repo.hasActiveGuestAccess(context.orgId, context.email));
  }
  if (
    !canRoleAccessChannel({
      role: context.role,
      channelType: channel.channelType,
      isMember,
      guestExpired,
    })
  ) {
    throw new ForbiddenError("You do not have access to this channel.");
  }
  return channel;
}

export function chatChannelsCacheKey(orgId: string, userId: string): string {
  return `chat:channels:${orgId}:${userId}`;
}

export async function listChannelsUseCase(
  context: RequestContext,
  repo: IMessagingRepository = messagingRepository
) {
  if (context.role === "guest") {
    const active = await repo.hasActiveGuestAccess(context.orgId, context.email);
    if (!active) return [];
  }
  const cacheKey = chatChannelsCacheKey(context.orgId, context.userId);
  const cached = await redisGet<Awaited<ReturnType<IMessagingRepository["listAccessibleChannels"]>>>(cacheKey);
  if (cached) return cached;
  const channels = await repo.listAccessibleChannels(context.orgId, context.userId, context.role);
  await redisSet(cacheKey, channels, 15);
  return channels;
}

export async function createChannelUseCase(
  context: RequestContext,
  input: {
    name: string;
    topic?: string | null;
    channelType: ChannelType;
    projectId?: string | null;
    teamId?: string | null;
    memberUserIds?: string[];
  },
  repo: IMessagingRepository = messagingRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot create channels or DMs.");
  }
  const name = input.name.trim();
  if (!name) throw new ValidationError("Channel name is required.");

  const ch = await repo.createChannel({
    orgId: context.orgId,
    name,
    topic: input.topic ?? null,
    channelType: input.channelType,
    projectId: input.projectId ?? null,
    teamId: input.teamId ?? null,
    memberUserIds: input.memberUserIds || [],
    createdBy: context.userId,
  });

  await redisDel(chatChannelsCacheKey(context.orgId, context.userId));
  for (const memberId of input.memberUserIds || []) {
    await redisDel(chatChannelsCacheKey(context.orgId, memberId));
  }

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "channel.created",
    entity: "channels",
    entityId: ch.id,
    diff: { name: ch.name, channelType: ch.channelType },
  });
  return ch;
}

export async function listChannelMessagesUseCase(
  context: RequestContext,
  channelId: string,
  parentMessageId?: string | null,
  repo: IMessagingRepository = messagingRepository
) {
  await assertChannelAccess(context, channelId, repo);
  await repo.markChannelRead(context.orgId, channelId, context.userId);
  return await repo.listMessages(channelId, context.orgId, parentMessageId);
}

export async function sendMessageUseCase(
  context: RequestContext,
  input: {
    channelId: string;
    parentMessageId?: string | null;
    body: string;
    linkedTaskId?: string | null;
  },
  repo: IMessagingRepository = messagingRepository
) {
  const channel = await assertChannelAccess(context, input.channelId, repo);
  if (channel.isArchived) {
    throw new ForbiddenError("Cannot post in an archived channel.");
  }

  let cleanBody: string;
  try {
    cleanBody = sanitizeMessageBody(input.body);
  } catch (err: any) {
    throw new ValidationError(err?.message || "Invalid message body.");
  }

  const msg = await repo.createMessage({
    orgId: context.orgId,
    channelId: input.channelId,
    parentMessageId: input.parentMessageId ?? null,
    senderId: context.userId,
    body: cleanBody,
    linkedTaskId: input.linkedTaskId ?? null,
  });

  const mentions = extractMentionedHandles(cleanBody);
  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "message.sent",
    entity: "messages",
    entityId: msg.id,
    diff: { channelId: input.channelId, mentionsCount: mentions.length },
  }).catch(() => {});

  const deepLink = `/chat?channelId=${input.channelId}&messageId=${input.parentMessageId || msg.id}`;
  const snippet = cleanBody.slice(0, 140);

  let mentionedIds: string[] = [];
  if (mentions.length > 0) {
    const res = await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      mentionText: cleanBody,
      channelId: input.channelId,
      messageId: input.parentMessageId || msg.id,
      type: "chat.mentioned",
      title: `#${channel.name}`,
      message: `Mentioned you in #${channel.name}`,
      reason: snippet,
      linkPath: deepLink,
    });
    mentionedIds = res.notifiedUserIds;
  }

  if (input.parentMessageId) {
    const parent = await repo.getMessageById(input.parentMessageId, context.orgId).catch(() => null);
    if (parent?.senderId && !mentionedIds.includes(parent.senderId)) {
      await notifyWorkspaceUsersUseCase({
        orgId: context.orgId,
        actorId: context.userId,
        recipientUserIds: [parent.senderId],
        channelId: input.channelId,
        messageId: input.parentMessageId || msg.id,
        type: "chat.replied",
        title: `#${channel.name}`,
        message: `Replied to your message in #${channel.name}`,
        reason: snippet,
        linkPath: deepLink,
      });
    }
  } else if (channel.channelType === "dm" || channel.channelType === "group_dm") {
    await notifyWorkspaceUsersUseCase({
      orgId: context.orgId,
      actorId: context.userId,
      notifyChannelMembers: true,
      excludeUserIds: mentionedIds,
      channelId: input.channelId,
      messageId: msg.id,
      type: "chat.dm",
      title: channel.name,
      message: `Sent you a message in ${channel.name}`,
      reason: snippet,
      linkPath: deepLink,
    });
  }

  return msg;
}

export async function convertMessageToTaskUseCase(
  context: RequestContext,
  messageId: string,
  repo: IMessagingRepository = messagingRepository
) {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot create tasks from chat messages.");
  }
  const msg = await repo.getMessageById(messageId, context.orgId);
  if (!msg) throw new NotFoundError("Message not found.");
  await assertChannelAccess(context, msg.channelId, repo);

  return await taskRepository.createTask(context.orgId, context.userId, {
    title: msg.body.slice(0, 180),
    description: `Converted from chat message ${msg.id}:\n\n${msg.body}`,
    priority: "medium",
    status: "pending",
  });
}

const ALLOWED_PREVIEW_ORIGINS: Record<string, string> = {
  "github.com": "https://github.com",
  "gitlab.com": "https://gitlab.com",
  "www.youtube.com": "https://www.youtube.com",
  "youtu.be": "https://youtu.be",
  "www.figma.com": "https://www.figma.com",
  "figma.com": "https://figma.com",
  "www.notion.so": "https://www.notion.so",
  "linear.app": "https://linear.app",
  "vercel.com": "https://vercel.com",
  "codewithtushar.me": "https://codewithtushar.me",
  "www.codewithtushar.me": "https://www.codewithtushar.me",
  "saas-t1.tasqoneworkos.workers.dev": "https://saas-t1.tasqoneworkos.workers.dev",
};

export async function fetchLinkPreviewUseCase(
  context: RequestContext,
  rawUrl: string
): Promise<{ url: string; hostname: string; title: string }> {
  if (context.role === "guest") {
    throw new ForbiddenError("Guests cannot unfurl external link previews.");
  }
  const parsed = await assertSafeOutboundWebhookUrl(rawUrl);
  const safeOrigin =
    parsed.protocol === "https:"
      ? ALLOWED_PREVIEW_ORIGINS[parsed.hostname]
      : undefined;
  if (!safeOrigin) {
    return {
      url: parsed.toString(),
      hostname: parsed.hostname,
      title: parsed.hostname,
    };
  }
  const safePath = `${parsed.pathname}${parsed.search}`.replace(/[^a-zA-Z0-9\-._~:/?#[\]@!$&'()*+,;=%]/g, "");
  try {
    const res = await fetch(`${safeOrigin}${safePath}`, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    const html = (await res.text()).slice(0, 16384);
    const match = /<title[^>]*>([^<]{1,120})<\/title>/i.exec(html);
    return {
      url: `${safeOrigin}${safePath}`,
      hostname: parsed.hostname,
      title: match ? match[1].trim() : parsed.hostname,
    };
  } catch {
    return {
      url: `${safeOrigin}${safePath}`,
      hostname: parsed.hostname,
      title: parsed.hostname,
    };
  }
}

export async function createGuestInvitationUseCase(
  context: RequestContext,
  input: {
    email: string;
    channelIds: string[];
    projectIds: string[];
    expiresInDays: number;
  },
  repo: IMessagingRepository = messagingRepository
) {
  if (context.role !== "admin" && context.role !== "manager") {
    throw new ForbiddenError("Only Admins and Managers can invite guest collaborators.");
  }
  const expiresAt = new Date(
    Date.now() + Math.max(1, Math.min(90, input.expiresInDays)) * 86400000
  ).toISOString();

  const inv = await repo.createGuestInvitation({
    orgId: context.orgId,
    email: input.email,
    channelIds: input.channelIds,
    projectIds: input.projectIds,
    expiresAt,
    invitedBy: context.userId,
  });

  await recordActivityLogUseCase({
    orgId: context.orgId,
    actorId: context.userId,
    action: "guest_invitation.created",
    entity: "guest_invitations",
    entityId: inv.id,
    diff: { email: inv.email, channelIds: inv.channelIds, expiresAt },
  });
  return inv;
}

export async function runDueScheduledMessagesCronUseCase(
  now: Date = new Date(),
  repo: IMessagingRepository = messagingRepository
) {
  const due = await repo.listDueScheduledMessages(now.toISOString());
  let sent = 0;
  for (const s of due) {
    const enabled = await isOrgFeatureEnabledUseCase(s.org_id, "team_chat");
    if (!enabled) continue;
    await repo.createMessage({
      orgId: s.org_id,
      channelId: s.channel_id,
      senderId: s.sender_id,
      body: s.body,
    });
    await repo.markScheduledMessageSent(s.id, s.org_id);
    sent++;
  }
  return { processed: due.length, sent };
}
