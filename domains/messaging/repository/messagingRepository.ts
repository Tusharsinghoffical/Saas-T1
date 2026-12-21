import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import {
  Channel,
  ChannelType,
  ChatMessage,
  GuestInvitation,
} from "../entities/Messaging";

export interface IMessagingRepository {
  listAccessibleChannels(orgId: string, userId: string, role: string): Promise<Channel[]>;
  getChannelById(channelId: string, orgId: string): Promise<Channel | null>;
  isChannelMember(channelId: string, orgId: string, userId: string): Promise<boolean>;
  createChannel(input: {
    orgId: string;
    name: string;
    topic?: string | null;
    channelType: ChannelType;
    projectId?: string | null;
    teamId?: string | null;
    memberUserIds: string[];
    createdBy: string;
  }): Promise<Channel>;
  updateChannel(
    channelId: string,
    orgId: string,
    updates: Partial<{ isArchived: boolean; retentionDays: number | null; topic: string | null }>
  ): Promise<Channel>;
  softDeleteChannel(channelId: string, orgId: string): Promise<void>;
  listMessages(
    channelId: string,
    orgId: string,
    parentMessageId?: string | null,
    limit?: number
  ): Promise<ChatMessage[]>;
  getMessageById(messageId: string, orgId: string): Promise<ChatMessage | null>;
  createMessage(input: {
    orgId: string;
    channelId: string;
    parentMessageId?: string | null;
    senderId: string;
    body: string;
    attachmentsJson?: Array<{ fileName: string; fileUrl: string }>;
    linkedTaskId?: string | null;
  }): Promise<ChatMessage>;
  updateMessage(
    messageId: string,
    orgId: string,
    updates: Partial<{ body: string; isPinned: boolean; editedAt: string; deletedAt: string }>
  ): Promise<ChatMessage>;
  toggleReaction(orgId: string, messageId: string, userId: string, emoji: string): Promise<{ added: boolean }>;
  toggleBookmark(orgId: string, messageId: string, userId: string): Promise<{ bookmarked: boolean }>;
  markChannelRead(orgId: string, channelId: string, userId: string): Promise<void>;
  listScheduledMessages(orgId: string, userId: string): Promise<any[]>;
  createScheduledMessage(input: {
    orgId: string;
    channelId: string;
    senderId: string;
    body: string;
    sendAt: string;
  }): Promise<any>;
  listDueScheduledMessages(nowIso: string): Promise<any[]>;
  markScheduledMessageSent(id: string, orgId: string): Promise<void>;
  reportMessage(orgId: string, messageId: string, reporterId: string, reason: string): Promise<any>;
  listReports(orgId: string): Promise<any[]>;
  resolveReport(reportId: string, orgId: string, resolverId: string, status: "resolved" | "dismissed"): Promise<void>;
  listGuestInvitations(orgId: string): Promise<GuestInvitation[]>;
  createGuestInvitation(input: {
    orgId: string;
    email: string;
    channelIds: string[];
    projectIds: string[];
    expiresAt: string;
    invitedBy: string;
  }): Promise<GuestInvitation>;
  revokeGuestInvitation(invitationId: string, orgId: string): Promise<void>;
  hasActiveGuestAccess(orgId: string, email: string): Promise<boolean>;
  upsertPresence(orgId: string, userId: string, dndUntil: string | null, statusText: string | null): Promise<void>;
}

function mapChannel(r: any): Channel {
  return {
    id: r.id,
    orgId: r.org_id,
    name: r.name,
    topic: r.topic ?? null,
    channelType: r.channel_type,
    projectId: r.project_id ?? null,
    teamId: r.team_id ?? null,
    isArchived: Boolean(r.is_archived),
    retentionDays: r.retention_days ?? null,
    createdBy: r.created_by ?? null,
    createdAt: r.created_at,
  };
}

function mapMessage(r: any): ChatMessage {
  return {
    id: r.id,
    orgId: r.org_id,
    channelId: r.channel_id,
    parentMessageId: r.parent_message_id ?? null,
    senderId: r.sender_id ?? null,
    senderName: r.profiles?.full_name ?? null,
    body: r.body,
    attachmentsJson: (r.attachments_json || []) as Array<{ fileName: string; fileUrl: string }>,
    linkedTaskId: r.linked_task_id ?? null,
    isPinned: Boolean(r.is_pinned),
    editedAt: r.edited_at ?? null,
    createdAt: r.created_at,
    reactions: (r.message_reactions || []).map((rx: any) => ({
      emoji: rx.emoji,
      userId: rx.user_id,
    })),
  };
}

export class SupabaseMessagingRepository implements IMessagingRepository {
  async listAccessibleChannels(orgId: string, userId: string, role: string): Promise<Channel[]> {
    const admin = createServerDbClient();
    const [{ data: allChannels, error: chError }, { data: memberships, error: memError }] =
      await Promise.all([
        (admin as any)
          .from("channels")
          .select("*")
          .eq("org_id", orgId)
          .is("deleted_at", null)
          .order("created_at", { ascending: true }),
        (admin as any)
          .from("channel_members")
          .select("channel_id")
          .eq("org_id", orgId)
          .eq("user_id", userId),
      ]);
    if (chError) {
      console.warn("[messagingRepository.listAccessibleChannels] channels query failed:", chError.message);
      return [];
    }
    if (memError) {
      console.warn("[messagingRepository.listAccessibleChannels] channel_members query failed:", memError.message);
    }
    const memberSet = new Set((memberships || []).map((m: any) => m.channel_id));
    return (allChannels || [])
      .filter((c: any) => {
        if (role === "guest") return memberSet.has(c.id);
        return c.channel_type === "public" || memberSet.has(c.id) || role === "admin";
      })
      .map(mapChannel);
  }

  async getChannelById(channelId: string, orgId: string): Promise<Channel | null> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("channels")
      .select("*")
      .eq("id", channelId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? mapChannel(data) : null;
  }

  async isChannelMember(channelId: string, orgId: string, userId: string): Promise<boolean> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("channel_members")
      .select("user_id")
      .eq("channel_id", channelId)
      .eq("org_id", orgId)
      .eq("user_id", userId)
      .maybeSingle();
    return Boolean(data);
  }

  async createChannel(input: {
    orgId: string;
    name: string;
    topic?: string | null;
    channelType: ChannelType;
    projectId?: string | null;
    teamId?: string | null;
    memberUserIds: string[];
    createdBy: string;
  }): Promise<Channel> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("channels")
      .insert({
        org_id: input.orgId,
        name: input.name,
        topic: input.topic ?? null,
        channel_type: input.channelType,
        project_id: input.projectId ?? null,
        team_id: input.teamId ?? null,
        created_by: input.createdBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create channel");

    const members = Array.from(new Set([input.createdBy, ...input.memberUserIds]));
    await (admin as any).from("channel_members").upsert(
      members.map((uid) => ({
        org_id: input.orgId,
        channel_id: data.id,
        user_id: uid,
        member_role: uid === input.createdBy ? "owner" : "member",
      })),
      { onConflict: "channel_id,user_id" }
    );
    return mapChannel(data);
  }

  async updateChannel(
    channelId: string,
    orgId: string,
    updates: Partial<{ isArchived: boolean; retentionDays: number | null; topic: string | null }>
  ): Promise<Channel> {
    const admin = createServerDbClient();
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.isArchived !== undefined) payload.is_archived = updates.isArchived;
    if (updates.retentionDays !== undefined) payload.retention_days = updates.retentionDays;
    if (updates.topic !== undefined) payload.topic = updates.topic;

    const { data, error } = await (admin as any)
      .from("channels")
      .update(payload)
      .eq("id", channelId)
      .eq("org_id", orgId)
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update channel");
    return mapChannel(data);
  }

  async softDeleteChannel(channelId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin as any)
      .from("channels")
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", channelId)
      .eq("org_id", orgId);
    if (error) throw new Error(error.message);
  }

  async listMessages(
    channelId: string,
    orgId: string,
    parentMessageId?: string | null,
    limit: number = 50
  ): Promise<ChatMessage[]> {
    const admin = createServerDbClient();
    let q = (admin as any)
      .from("messages")
      .select("*, profiles:sender_id(full_name), message_reactions(emoji, user_id)")
      .eq("org_id", orgId)
      .eq("channel_id", channelId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .limit(limit);
    if (parentMessageId) {
      q = q.eq("parent_message_id", parentMessageId);
    } else {
      q = q.is("parent_message_id", null);
    }
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []).map(mapMessage);
  }

  async getMessageById(messageId: string, orgId: string): Promise<ChatMessage | null> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("messages")
      .select("*")
      .eq("id", messageId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return data ? mapMessage(data) : null;
  }

  async createMessage(input: {
    orgId: string;
    channelId: string;
    parentMessageId?: string | null;
    senderId: string;
    body: string;
    attachmentsJson?: Array<{ fileName: string; fileUrl: string }>;
    linkedTaskId?: string | null;
  }): Promise<ChatMessage> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("messages")
      .insert({
        org_id: input.orgId,
        channel_id: input.channelId,
        parent_message_id: input.parentMessageId ?? null,
        sender_id: input.senderId,
        body: input.body,
        attachments_json: input.attachmentsJson || [],
        linked_task_id: input.linkedTaskId ?? null,
      })
      .select("*, profiles:sender_id(full_name)")
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to send message");
    return mapMessage(data);
  }

  async updateMessage(
    messageId: string,
    orgId: string,
    updates: Partial<{ body: string; isPinned: boolean; editedAt: string; deletedAt: string }>
  ): Promise<ChatMessage> {
    const admin = createServerDbClient();
    const payload: Record<string, unknown> = {};
    if (updates.body !== undefined) payload.body = updates.body;
    if (updates.isPinned !== undefined) payload.is_pinned = updates.isPinned;
    if (updates.editedAt !== undefined) payload.edited_at = updates.editedAt;
    if (updates.deletedAt !== undefined) payload.deleted_at = updates.deletedAt;

    const { data, error } = await (admin as any)
      .from("messages")
      .update(payload)
      .eq("id", messageId)
      .eq("org_id", orgId)
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to update message");
    return mapMessage(data);
  }

  async toggleReaction(orgId: string, messageId: string, userId: string, emoji: string) {
    const admin = createServerDbClient();
    const { data: existing } = await (admin as any)
      .from("message_reactions")
      .select("emoji")
      .eq("org_id", orgId)
      .eq("message_id", messageId)
      .eq("user_id", userId)
      .eq("emoji", emoji)
      .maybeSingle();
    if (existing) {
      await (admin as any)
        .from("message_reactions")
        .delete()
        .eq("org_id", orgId)
        .eq("message_id", messageId)
        .eq("user_id", userId)
        .eq("emoji", emoji);
      return { added: false };
    }
    await (admin as any).from("message_reactions").insert({
      org_id: orgId,
      message_id: messageId,
      user_id: userId,
      emoji,
    });
    return { added: true };
  }

  async toggleBookmark(orgId: string, messageId: string, userId: string) {
    const admin = createServerDbClient();
    const { data: existing } = await (admin as any)
      .from("message_bookmarks")
      .select("message_id")
      .eq("org_id", orgId)
      .eq("message_id", messageId)
      .eq("user_id", userId)
      .maybeSingle();
    if (existing) {
      await (admin as any)
        .from("message_bookmarks")
        .delete()
        .eq("org_id", orgId)
        .eq("message_id", messageId)
        .eq("user_id", userId);
      return { bookmarked: false };
    }
    await (admin as any).from("message_bookmarks").insert({
      org_id: orgId,
      message_id: messageId,
      user_id: userId,
    });
    return { bookmarked: true };
  }

  async markChannelRead(orgId: string, channelId: string, userId: string) {
    const admin = createServerDbClient();
    await (admin as any)
      .from("channel_members")
      .upsert(
        {
          org_id: orgId,
          channel_id: channelId,
          user_id: userId,
          last_read_at: new Date().toISOString(),
        },
        { onConflict: "channel_id,user_id" }
      );
  }

  async listScheduledMessages(orgId: string, userId: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("scheduled_messages")
      .select("*")
      .eq("org_id", orgId)
      .eq("sender_id", userId)
      .eq("status", "pending")
      .is("deleted_at", null)
      .order("send_at", { ascending: true });
    return data || [];
  }

  async createScheduledMessage(input: {
    orgId: string;
    channelId: string;
    senderId: string;
    body: string;
    sendAt: string;
  }) {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("scheduled_messages")
      .insert({
        org_id: input.orgId,
        channel_id: input.channelId,
        sender_id: input.senderId,
        body: input.body,
        send_at: input.sendAt,
        status: "pending",
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to schedule message");
    return data;
  }

  async listDueScheduledMessages(nowIso: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("scheduled_messages")
      .select("*")
      .eq("status", "pending")
      .is("deleted_at", null)
      .lte("send_at", nowIso)
      .limit(50);
    return data || [];
  }

  async markScheduledMessageSent(id: string, orgId: string) {
    const admin = createServerDbClient();
    await (admin as any)
      .from("scheduled_messages")
      .update({ status: "sent", sent_at: new Date().toISOString() })
      .eq("id", id)
      .eq("org_id", orgId);
  }

  async reportMessage(orgId: string, messageId: string, reporterId: string, reason: string) {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("message_reports")
      .insert({ org_id: orgId, message_id: messageId, reporter_id: reporterId, reason })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to submit report");
    return data;
  }

  async listReports(orgId: string) {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("message_reports")
      .select("*, messages(body, channel_id, sender_id)")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false })
      .limit(50);
    return data || [];
  }

  async resolveReport(
    reportId: string,
    orgId: string,
    resolverId: string,
    status: "resolved" | "dismissed"
  ) {
    const admin = createServerDbClient();
    await (admin as any)
      .from("message_reports")
      .update({ status, resolved_by: resolverId })
      .eq("id", reportId)
      .eq("org_id", orgId);
  }

  async listGuestInvitations(orgId: string): Promise<GuestInvitation[]> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("guest_invitations")
      .select("*")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false });
    return (data || []).map((r: any) => ({
      id: r.id,
      orgId: r.org_id,
      email: r.email,
      channelIds: r.channel_ids || [],
      projectIds: r.project_ids || [],
      expiresAt: r.expires_at,
      revokedAt: r.revoked_at ?? null,
      createdAt: r.created_at,
    }));
  }

  async createGuestInvitation(input: {
    orgId: string;
    email: string;
    channelIds: string[];
    projectIds: string[];
    expiresAt: string;
    invitedBy: string;
  }): Promise<GuestInvitation> {
    const admin = createServerDbClient();
    const { data, error } = await (admin as any)
      .from("guest_invitations")
      .insert({
        org_id: input.orgId,
        email: input.email.toLowerCase().trim(),
        channel_ids: input.channelIds,
        project_ids: input.projectIds,
        expires_at: input.expiresAt,
        invited_by: input.invitedBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message || "Failed to create guest invitation");
    return {
      id: data.id,
      orgId: data.org_id,
      email: data.email,
      channelIds: data.channel_ids || [],
      projectIds: data.project_ids || [],
      expiresAt: data.expires_at,
      revokedAt: data.revoked_at ?? null,
      createdAt: data.created_at,
    };
  }

  async revokeGuestInvitation(invitationId: string, orgId: string) {
    const admin = createServerDbClient();
    await (admin as any)
      .from("guest_invitations")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", invitationId)
      .eq("org_id", orgId);
  }

  async hasActiveGuestAccess(orgId: string, email: string): Promise<boolean> {
    const admin = createServerDbClient();
    const { data } = await (admin as any)
      .from("guest_invitations")
      .select("id")
      .eq("org_id", orgId)
      .eq("email", email.toLowerCase())
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .limit(1);
    return (data || []).length > 0;
  }

  async upsertPresence(
    orgId: string,
    userId: string,
    dndUntil: string | null,
    statusText: string | null
  ) {
    const admin = createServerDbClient();
    await (admin as any).from("user_presence_settings").upsert(
      {
        org_id: orgId,
        user_id: userId,
        dnd_until: dndUntil,
        status_text: statusText,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "org_id,user_id" }
    );
  }
}

export const messagingRepository = new SupabaseMessagingRepository();
