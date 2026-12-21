import { z } from "zod";
import { requireRole } from "@/shared/middleware/rbacGuard";
import { assertOrgFeatureEnabledUseCase } from "@/domains/featureFlags";
import { checkRateLimit } from "@/infrastructure/redis/redisClient";
import { RateLimitError, ValidationError } from "@/shared/errors/domainErrors";
import { mediaRepository } from "../repository/mediaRepository";
import {
  completeClipPlaybackUseCase,
  createClipUploadUseCase,
  deleteClipUseCase,
  getClipPlaybackUrlUseCase,
  startHuddleUseCase,
  updateHuddleParticipationUseCase,
} from "../usecases/mediaUsecases";

const StartHuddleSchema = z
  .object({
    channelId: z.string().uuid().nullable().optional(),
  })
  .strict();

const HuddleActionSchema = z
  .object({
    huddleId: z.string().uuid(),
    action: z.enum(["join", "leave", "end"]),
  })
  .strict();

const CreateClipSchema = z
  .object({
    channelId: z.string().uuid().nullable().optional(),
    dmRecipientId: z.string().uuid().nullable().optional(),
    mimeType: z.string().min(3).max(60),
    sizeBytes: z.number().int().positive(),
    durationSec: z.number().int().positive(),
    deletePolicy: z.enum(["all_played_or_ttl", "ttl_only"]).optional(),
    ttlHours: z.number().int().min(1).max(72).optional(),
  })
  .strict();

const CompletePlaybackSchema = z
  .object({
    clipId: z.string().uuid(),
    playbackToken: z.string().min(16).max(200),
  })
  .strict();

async function enforceMediaRateLimit(key: string, limit: number) {
  const rl = await checkRateLimit(key, limit, 60);
  if (!rl.success) {
    throw new RateLimitError(`Rate limit exceeded. Retry in ${rl.resetInSeconds}s.`);
  }
}

export const mediaController = {
  async listHuddles() {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "ephemeral_huddles");
    return mediaRepository.listActiveHuddles(context.orgId);
  },

  async startHuddle(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "ephemeral_huddles");
    await enforceMediaRateLimit(`media:huddles:${context.userId}`, 15);
    const parsed = StartHuddleSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid huddle input.");
    return startHuddleUseCase(context, parsed.data);
  },

  async updateHuddle(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "ephemeral_huddles");
    const parsed = HuddleActionSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid huddle action.");
    return updateHuddleParticipationUseCase(context, parsed.data);
  },

  async getClipsOrPlayback(searchParams: URLSearchParams) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "ephemeral_clips");
    const playClipId = searchParams.get("playClipId");
    if (playClipId) {
      const uuidCheck = z.string().uuid().safeParse(playClipId);
      if (!uuidCheck.success) {
        throw new ValidationError("Invalid clip ID format.");
      }
      return getClipPlaybackUrlUseCase(context, uuidCheck.data);
    }
    const channelId = searchParams.get("channelId");
    if (channelId) {
      const channelCheck = z.string().uuid().safeParse(channelId);
      if (!channelCheck.success) {
        throw new ValidationError("Invalid channel ID format.");
      }
      return mediaRepository.listActiveClips(
        context.orgId,
        channelCheck.data,
        context.userId
      );
    }
    return mediaRepository.listActiveClips(context.orgId, null, context.userId);
  },

  async createClipUpload(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "ephemeral_clips");
    await enforceMediaRateLimit(`media:clips:${context.userId}`, 15);
    const parsed = CreateClipSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid clip input.");
    return createClipUploadUseCase(context, parsed.data);
  },

  async completeClipPlayback(body: unknown) {
    const context = await requireRole(["admin", "manager", "employee", "guest"]);
    await assertOrgFeatureEnabledUseCase(context, "ephemeral_clips");
    const parsed = CompletePlaybackSchema.safeParse(body);
    if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message || "Invalid playback payload.");
    return completeClipPlaybackUseCase(context, parsed.data);
  },

  async deleteClip(clipId: string) {
    const context = await requireRole(["admin", "manager", "employee"]);
    await assertOrgFeatureEnabledUseCase(context, "ephemeral_clips");
    const uuidCheck = z.string().uuid().safeParse(clipId);
    if (!uuidCheck.success) {
      throw new ValidationError("Invalid clip ID format.");
    }
    return deleteClipUseCase(context, uuidCheck.data);
  },
};
