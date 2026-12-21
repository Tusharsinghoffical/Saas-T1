import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit, redisDel } from "@/infrastructure/redis/redisClient";
import {
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  ValidationError,
} from "@/shared/errors/domainErrors";
import { MESSAGING_LIMITS } from "../entities/Messaging";
import { messagingRepository } from "../repository/messagingRepository";
import {
  chatChannelsCacheKey,
  convertMessageToTaskUseCase,
  createChannelUseCase,
  createGuestInvitationUseCase,
  fetchLinkPreviewUseCase,
  listChannelMessagesUseCase,
  listChannelsUseCase,
  sendMessageUseCase,
} from "../usecases/messagingUsecases";

const createChannelSchema = z
  .object({
    name: z.string().min(1).max(MESSAGING_LIMITS.MAX_CHANNEL_NAME_LENGTH),
    topic: z.string().max(300).nullable().optional(),
    channelType: z
      .enum(["public", "private", "project", "team", "dm", "group_dm"])
      .default("public"),
    projectId: z.string().uuid().nullable().optional(),
    teamId: z.string().uuid().nullable().optional(),
    memberUserIds: z.array(z.string().uuid()).max(50).default([]),
  })
  .strict();

const updateChannelSchema = z
  .object({
    channelId: z.string().uuid(),
    isArchived: z.boolean().optional(),
    retentionDays: z.number().int().min(1).max(3650).nullable().optional(),
    topic: z.string().max(300).nullable().optional(),
  })
  .strict();

const sendMessageSchema = z
  .object({
    channelId: z.string().uuid(),
    parentMessageId: z.string().uuid().nullable().optional(),
    body: z.string().min(1).max(MESSAGING_LIMITS.MAX_MESSAGE_LENGTH),
    linkedTaskId: z.string().uuid().nullable().optional(),
  })
  .strict();

const messageActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), messageId: z.string().uuid(), body: z.string().min(1).max(4000) }).strict(),
  z.object({ action: z.literal("pin"), messageId: z.string().uuid(), isPinned: z.boolean() }).strict(),
  z.object({ action: z.literal("react"), messageId: z.string().uuid(), emoji: z.string().min(1).max(16) }).strict(),
  z.object({ action: z.literal("bookmark"), messageId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("convert_to_task"), messageId: z.string().uuid() }).strict(),
]);

const scheduledSchema = z
  .object({
    channelId: z.string().uuid(),
    body: z.string().min(1).max(4000),
    sendAt: z.string(),
  })
  .strict();

const moderationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("report"), messageId: z.string().uuid(), reason: z.string().min(1).max(500) }).strict(),
  z.object({ action: z.literal("resolve"), reportId: z.string().uuid(), status: z.enum(["resolved", "dismissed"]) }).strict(),
]);

const guestInviteSchema = z
  .object({
    email: z.string().email(),
    channelIds: z.array(z.string().uuid()).min(1).max(20),
    projectIds: z.array(z.string().uuid()).max(20).default([]),
    expiresInDays: z.number().int().min(1).max(90).default(14),
  })
  .strict();

const presenceSchema = z
  .object({
    dndUntil: z.string().nullable().optional(),
    statusText: z.string().max(120).nullable().optional(),
  })
  .strict();

export const messagingController = {
  async listChannels() {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    return await listChannelsUseCase(context);
  },

  async createChannel(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const rl = await checkRateLimit(`chat:ch:${context.orgId}:${context.userId}`, 20, 60);
    if (!rl.success) throw new RateLimitError("Too many channel operations.", rl.resetInSeconds);
    const parsed = createChannelSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid channel payload.");
    return await createChannelUseCase(context, parsed.data);
  },

  async updateChannel(body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const parsed = updateChannelSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid channel update.");
    return await messagingRepository.updateChannel(parsed.data.channelId, context.orgId, {
      isArchived: parsed.data.isArchived,
      retentionDays: parsed.data.retentionDays,
      topic: parsed.data.topic,
    });
  },

  async deleteChannel(channelId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const uuidCheck = z.string().uuid().safeParse(channelId);
    if (!uuidCheck.success) throw new ValidationError("Invalid channelId format.");
    const existing = await messagingRepository.getChannelById(uuidCheck.data, context.orgId);
    if (!existing) throw new NotFoundError("Channel not found.");
    if (existing.createdBy !== context.userId && context.role !== "admin") {
      throw new ForbiddenError("You can only delete channels you created. Admins have master delete.");
    }
    await messagingRepository.softDeleteChannel(existing.id, context.orgId);
    await redisDel(chatChannelsCacheKey(context.orgId, context.userId));
    return { deleted: true };
  },

  async listMessages(searchParams: URLSearchParams) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const channelId = searchParams.get("channelId");
    if (!channelId) throw new ValidationError("Query parameter 'channelId' is required.");
    const parentMessageId = searchParams.get("parentMessageId") || null;
    return await listChannelMessagesUseCase(context, channelId, parentMessageId);
  },

  async sendMessage(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const rl = await checkRateLimit(
      `chat:msg:${context.orgId}:${context.userId}`,
      MESSAGING_LIMITS.MAX_MESSAGES_PER_MIN,
      60
    );
    if (!rl.success) throw new RateLimitError("Message rate limit exceeded.", rl.resetInSeconds);
    const parsed = sendMessageSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid message payload.");
    return await sendMessageUseCase(context, parsed.data);
  },

  async handleMessageAction(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const parsed = messageActionSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid message action.");
    const d = parsed.data;

    if (d.action === "convert_to_task") {
      return await convertMessageToTaskUseCase(context, d.messageId);
    }
    if (d.action === "react") {
      return await messagingRepository.toggleReaction(context.orgId, d.messageId, context.userId, d.emoji);
    }
    if (d.action === "bookmark") {
      return await messagingRepository.toggleBookmark(context.orgId, d.messageId, context.userId);
    }
    if (d.action === "pin") {
      if (context.role === "guest") throw new ForbiddenError("Guests cannot pin messages.");
      return await messagingRepository.updateMessage(d.messageId, context.orgId, { isPinned: d.isPinned });
    }
    const existing = await messagingRepository.getMessageById(d.messageId, context.orgId);
    if (!existing) throw new NotFoundError("Message not found.");
    if (existing.senderId !== context.userId && context.role !== "admin") {
      throw new ForbiddenError("You can only edit your own messages.");
    }
    return await messagingRepository.updateMessage(d.messageId, context.orgId, {
      body: d.body,
      editedAt: new Date().toISOString(),
    });
  },

  async deleteMessage(messageId: string) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const existing = await messagingRepository.getMessageById(messageId, context.orgId);
    if (!existing) throw new NotFoundError("Message not found.");
    if (existing.senderId !== context.userId && context.role !== "admin") {
      throw new ForbiddenError("Only the sender or an Admin can delete this message.");
    }
    await messagingRepository.updateMessage(messageId, context.orgId, {
      deletedAt: new Date().toISOString(),
    });
    return { deleted: true };
  },

  async linkPreview(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const parsed = z.object({ url: z.string().url() }).strict().safeParse(body);
    if (!parsed.success) throw new ValidationError("Valid URL is required.");
    return await fetchLinkPreviewUseCase(context, parsed.data.url);
  },

  async listScheduled() {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    return await messagingRepository.listScheduledMessages(context.orgId, context.userId);
  },

  async createScheduled(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const parsed = scheduledSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid scheduled message.");
    return await messagingRepository.createScheduledMessage({
      orgId: context.orgId,
      channelId: parsed.data.channelId,
      senderId: context.userId,
      body: parsed.data.body,
      sendAt: parsed.data.sendAt,
    });
  },

  async listReports() {
    const context = await requireRole(["admin"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    return await messagingRepository.listReports(context.orgId);
  },

  async handleModeration(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const parsed = moderationSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid moderation payload.");
    if (parsed.data.action === "report") {
      return await messagingRepository.reportMessage(
        context.orgId,
        parsed.data.messageId,
        context.userId,
        parsed.data.reason
      );
    }
    if (context.role !== "admin") {
      throw new ForbiddenError("Only Admins can resolve moderation reports.");
    }
    await messagingRepository.resolveReport(
      parsed.data.reportId,
      context.orgId,
      context.userId,
      parsed.data.status
    );
    return { updated: true };
  },

  async listGuests() {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "guest_access");
    return await messagingRepository.listGuestInvitations(context.orgId);
  },

  async inviteGuest(body: unknown) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "guest_access");
    const parsed = guestInviteSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid guest invitation.");
    return await createGuestInvitationUseCase(context, parsed.data);
  },

  async revokeGuest(invitationId: string) {
    const context = await requireRole(["admin", "manager"]);
    await assertOrgFeatureEnabledUseCase(context, "guest_access");
    await messagingRepository.revokeGuestInvitation(invitationId, context.orgId);
    return { revoked: true };
  },

  async updatePresence(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "team_chat");
    const parsed = presenceSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError("Invalid presence payload.");
    await messagingRepository.upsertPresence(
      context.orgId,
      context.userId,
      parsed.data.dndUntil ?? null,
      parsed.data.statusText ?? null
    );
    return { updated: true };
  },
};
