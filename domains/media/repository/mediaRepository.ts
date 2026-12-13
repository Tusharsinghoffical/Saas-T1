import { createServerDbClient } from "@/infrastructure/supabase/supabaseServer";
import { EphemeralMediaRecord, HuddleRecord } from "../entities/EphemeralMediaPolicy";

export interface IMediaRepository {
  listActiveHuddles(orgId: string): Promise<HuddleRecord[]>;
  getHuddleById(huddleId: string, orgId: string): Promise<HuddleRecord | null>;
  createHuddle(input: {
    orgId: string;
    channelId?: string | null;
    startedBy: string;
  }): Promise<HuddleRecord>;
  joinHuddle(huddleId: string, userId: string, orgId: string): Promise<void>;
  leaveHuddle(huddleId: string, userId: string, orgId: string): Promise<void>;
  endHuddle(huddleId: string, orgId: string): Promise<void>;

  listActiveClips(
    orgId: string,
    channelId?: string | null,
    viewerUserId?: string
  ): Promise<EphemeralMediaRecord[]>;
  getClipById(clipId: string, orgId: string): Promise<EphemeralMediaRecord | null>;
  createClip(input: {
    id: string;
    orgId: string;
    senderId: string;
    channelId?: string | null;
    dmRecipientId?: string | null;
    objectKey: string;
    mimeType: string;
    sizeBytes: number;
    durationSec: number;
    deletePolicy: "all_played_or_ttl" | "ttl_only";
    expiresAt: string;
  }): Promise<EphemeralMediaRecord>;
  recordPlaybackToken(input: {
    mediaId: string;
    userId: string;
    orgId: string;
    playbackTokenHash: string;
  }): Promise<void>;
  markPlaybackCompleted(input: {
    mediaId: string;
    userId: string;
    orgId: string;
    playbackTokenHash: string;
    senderId?: string;
  }): Promise<{ verified: boolean; playedCount: number }>;
  countExpectedRecipients(clip: EphemeralMediaRecord): Promise<number>;
  markClipDeleted(clipId: string, orgId: string): Promise<void>;
  listExpiredUndeletedClips(limit?: number): Promise<EphemeralMediaRecord[]>;
  verifyChannelInOrg?(channelId: string, orgId: string, userId: string): Promise<boolean>;
  verifyUserInOrg?(targetUserId: string, orgId: string): Promise<boolean>;
}

function mapHuddle(r: any): HuddleRecord {
  return {
    id: r.id,
    orgId: r.org_id,
    channelId: r.channel_id ?? null,
    startedBy: r.started_by,
    isLocked: Boolean(r.is_locked),
    startedAt: r.started_at,
    endedAt: r.ended_at ?? null,
  };
}

function mapClip(r: any): EphemeralMediaRecord {
  return {
    id: r.id,
    orgId: r.org_id,
    senderId: r.sender_id,
    channelId: r.channel_id ?? null,
    dmRecipientId: r.dm_recipient_id ?? null,
    objectKey: r.object_key ?? null,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    durationSec: r.duration_sec,
    deletePolicy: r.delete_policy,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
    deletedAt: r.deleted_at ?? null,
  };
}

export class SupabaseMediaRepository implements IMediaRepository {
  async listActiveHuddles(orgId: string): Promise<HuddleRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("huddles") as any)
      .select("*")
      .eq("org_id", orgId)
      .is("ended_at", null)
      .order("started_at", { ascending: false });
    if (error) throw new Error(`Failed to list huddles: ${error.message}`);
    return (data ?? []).map(mapHuddle);
  }

  async getHuddleById(huddleId: string, orgId: string): Promise<HuddleRecord | null> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("huddles") as any)
      .select("*")
      .eq("id", huddleId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (error || !data) return null;
    return mapHuddle(data);
  }

  async createHuddle(input: {
    orgId: string;
    channelId?: string | null;
    startedBy: string;
  }): Promise<HuddleRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("huddles") as any)
      .insert({
        org_id: input.orgId,
        channel_id: input.channelId ?? null,
        started_by: input.startedBy,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to start huddle: ${error?.message}`);

    await (admin.from("huddle_participants") as any).upsert({
      huddle_id: data.id,
      user_id: input.startedBy,
      org_id: input.orgId,
    });
    return mapHuddle(data);
  }

  async joinHuddle(huddleId: string, userId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin.from("huddle_participants") as any).upsert({
      huddle_id: huddleId,
      user_id: userId,
      org_id: orgId,
      left_at: null,
    });
    if (error) throw new Error(`Failed to join huddle: ${error.message}`);
  }

  async leaveHuddle(huddleId: string, userId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin.from("huddle_participants") as any)
      .update({ left_at: new Date().toISOString() })
      .eq("huddle_id", huddleId)
      .eq("user_id", userId)
      .eq("org_id", orgId);
  }

  async endHuddle(huddleId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    const { error } = await (admin.from("huddles") as any)
      .update({ ended_at: new Date().toISOString() })
      .eq("id", huddleId)
      .eq("org_id", orgId);
    if (error) throw new Error(`Failed to end huddle: ${error.message}`);
  }

  async listActiveClips(
    orgId: string,
    channelId?: string | null,
    viewerUserId?: string
  ): Promise<EphemeralMediaRecord[]> {
    const admin = createServerDbClient();
    let q = (admin.from("ephemeral_media") as any)
      .select("*")
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(50);
    if (channelId) {
      q = q.eq("channel_id", channelId);
    }
    const { data, error } = await q;
    if (error) throw new Error(`Failed to list ephemeral clips: ${error.message}`);
    const clips: EphemeralMediaRecord[] = (data ?? []).map(mapClip);
    if (!viewerUserId) return clips;
    return clips.filter(
      (c) =>
        !c.dmRecipientId ||
        c.dmRecipientId === viewerUserId ||
        c.senderId === viewerUserId
    );
  }

  async getClipById(clipId: string, orgId: string): Promise<EphemeralMediaRecord | null> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("ephemeral_media") as any)
      .select("*")
      .eq("id", clipId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (error || !data) return null;
    return mapClip(data);
  }

  async createClip(input: {
    id: string;
    orgId: string;
    senderId: string;
    channelId?: string | null;
    dmRecipientId?: string | null;
    objectKey: string;
    mimeType: string;
    sizeBytes: number;
    durationSec: number;
    deletePolicy: "all_played_or_ttl" | "ttl_only";
    expiresAt: string;
  }): Promise<EphemeralMediaRecord> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("ephemeral_media") as any)
      .insert({
        id: input.id,
        org_id: input.orgId,
        sender_id: input.senderId,
        channel_id: input.channelId ?? null,
        dm_recipient_id: input.dmRecipientId ?? null,
        object_key: input.objectKey,
        mime_type: input.mimeType,
        size_bytes: input.sizeBytes,
        duration_sec: input.durationSec,
        delete_policy: input.deletePolicy,
        expires_at: input.expiresAt,
      })
      .select()
      .single();
    if (error || !data) throw new Error(`Failed to create clip metadata: ${error?.message}`);
    return mapClip(data);
  }

  async recordPlaybackToken(input: {
    mediaId: string;
    userId: string;
    orgId: string;
    playbackTokenHash: string;
  }): Promise<void> {
    const admin = createServerDbClient();
    await (admin.from("ephemeral_media_views") as any).upsert({
      media_id: input.mediaId,
      user_id: input.userId,
      org_id: input.orgId,
      playback_token_hash: input.playbackTokenHash,
      issued_at: new Date().toISOString(),
    });
  }

  async markPlaybackCompleted(input: {
    mediaId: string;
    userId: string;
    orgId: string;
    playbackTokenHash: string;
    senderId?: string;
  }): Promise<{ verified: boolean; playedCount: number }> {
    const admin = createServerDbClient();
    const { data: view } = await (admin.from("ephemeral_media_views") as any)
      .select("*")
      .eq("media_id", input.mediaId)
      .eq("user_id", input.userId)
      .eq("org_id", input.orgId)
      .maybeSingle();
    if (!view || view.playback_token_hash !== input.playbackTokenHash) {
      return { verified: false, playedCount: 0 };
    }
    await (admin.from("ephemeral_media_views") as any)
      .update({ played_at: new Date().toISOString() })
      .eq("media_id", input.mediaId)
      .eq("user_id", input.userId);

    let countQuery = (admin.from("ephemeral_media_views") as any)
      .select("user_id", { count: "exact", head: true })
      .eq("media_id", input.mediaId)
      .not("played_at", "is", null);
    if (input.senderId) {
      countQuery = countQuery.neq("user_id", input.senderId);
    }
    const { count } = await countQuery;

    return { verified: true, playedCount: count ?? 0 };
  }

  async countExpectedRecipients(clip: EphemeralMediaRecord): Promise<number> {
    if (clip.dmRecipientId) return 1;
    if (!clip.channelId) return 1;
    const admin = createServerDbClient();
    const { count } = await (admin.from("channel_members") as any)
      .select("user_id", { count: "exact", head: true })
      .eq("channel_id", clip.channelId)
      .neq("user_id", clip.senderId);
    return Math.max(1, count ?? 1);
  }

  async markClipDeleted(clipId: string, orgId: string): Promise<void> {
    const admin = createServerDbClient();
    await (admin.from("ephemeral_media") as any)
      .update({
        object_key: null,
        deleted_at: new Date().toISOString(),
      })
      .eq("id", clipId)
      .eq("org_id", orgId);
  }

  async listExpiredUndeletedClips(limit: number = 100): Promise<EphemeralMediaRecord[]> {
    const admin = createServerDbClient();
    const { data, error } = await (admin.from("ephemeral_media") as any)
      .select("*")
      .is("deleted_at", null)
      .lt("expires_at", new Date().toISOString())
      .limit(limit);
    if (error) return [];
    return (data ?? []).map(mapClip);
  }

  async verifyChannelInOrg(channelId: string, orgId: string, userId: string): Promise<boolean> {
    const admin = createServerDbClient();
    const { data: channel } = await (admin.from("channels") as any)
      .select("id, org_id, channel_type")
      .eq("id", channelId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (!channel) return false;
    const isRestricted =
      channel.channel_type === "private" || channel.channel_type === "dm";
    if (!isRestricted) return true;
    const { data: member } = await (admin.from("channel_members") as any)
      .select("user_id")
      .eq("channel_id", channelId)
      .eq("user_id", userId)
      .maybeSingle();
    return Boolean(member);
  }

  async verifyUserInOrg(targetUserId: string, orgId: string): Promise<boolean> {
    const admin = createServerDbClient();
    const { data } = await (admin.from("profiles") as any)
      .select("id")
      .eq("id", targetUserId)
      .eq("org_id", orgId)
      .is("deleted_at", null)
      .maybeSingle();
    return Boolean(data);
  }
}

export const mediaRepository = new SupabaseMediaRepository();
