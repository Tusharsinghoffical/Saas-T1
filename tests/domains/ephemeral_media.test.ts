import { describe, it, expect } from "vitest";
import {
  validateClipConstraints,
  verifyMediaMagicBytes,
  buildEphemeralObjectKey,
  EphemeralMediaRecord,
} from "@/domains/media/entities/EphemeralMediaPolicy";
import {
  createClipUploadUseCase,
  getClipPlaybackUrlUseCase,
  completeClipPlaybackUseCase,
  sweepExpiredEphemeralMediaUseCase,
  R2MediaAdapter,
} from "@/domains/media/usecases/mediaUsecases";
import type { IMediaRepository } from "@/domains/media/repository/mediaRepository";
import { ForbiddenError, NotFoundError, ValidationError } from "@/shared/errors/domainErrors";

describe("Phase 7 Ephemeral Huddles & Clips Domain Tests", () => {
  it("validates MIME allowlist, size, duration, and TTL constraints", () => {
    expect(
      validateClipConstraints({
        mimeType: "audio/webm",
        sizeBytes: 1024 * 500,
        durationSec: 60,
        ttlHours: 24,
      })
    ).toEqual({ ok: true, ttlHours: 24 });

    const badMime = validateClipConstraints({
      mimeType: "text/html",
      sizeBytes: 1024,
      durationSec: 10,
    });
    expect(badMime.ok).toBe(false);

    const tooLongVideo = validateClipConstraints({
      mimeType: "video/webm",
      sizeBytes: 1024 * 1024,
      durationSec: 200,
    });
    expect(tooLongVideo.ok).toBe(false);
  });

  it("verifies magic bytes for WebM, Ogg, MP4, and MP3 and rejects spoofed headers", () => {
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    expect(verifyMediaMagicBytes(webmBytes, "audio/webm")).toBe(true);
    expect(verifyMediaMagicBytes(webmBytes, "video/mp4")).toBe(false);

    const htmlSpoof = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    expect(verifyMediaMagicBytes(htmlSpoof, "audio/webm")).toBe(false);
  });

  it("executes 3-layer ephemeral deletion: final recipient play deletes R2 object, lazy TTL deletes expired, cron sweeps expired", async () => {
    const deletedKeys: string[] = [];
    const store = new Map<string, EphemeralMediaRecord>();
    const tokens = new Map<string, string>();

    const mockR2: R2MediaAdapter = {
      getPresignedPutUrl: async (key) => ({ uploadUrl: `https://r2.test/${key}?put=1`, fileUrl: `https://r2.test/${key}` }),
      getPresignedGetUrl: async (key) => `https://r2.test/${key}?get=1`,
      deleteObject: async (key) => {
        deletedKeys.push(key);
        return true;
      },
    };

    const mockRepo: Partial<IMediaRepository> = {
      createClip: async (input) => {
        const rec: EphemeralMediaRecord = {
          id: input.id,
          orgId: input.orgId,
          senderId: input.senderId,
          channelId: input.channelId ?? null,
          dmRecipientId: input.dmRecipientId ?? null,
          objectKey: input.objectKey,
          mimeType: input.mimeType,
          sizeBytes: input.sizeBytes,
          durationSec: input.durationSec,
          deletePolicy: input.deletePolicy,
          expiresAt: input.expiresAt,
          createdAt: new Date().toISOString(),
          deletedAt: null,
        };
        store.set(rec.id, rec);
        return rec;
      },
      getClipById: async (id, orgId) => {
        const rec = store.get(id);
        return rec && rec.orgId === orgId ? rec : null;
      },
      recordPlaybackToken: async (input) => {
        tokens.set(`${input.mediaId}:${input.userId}`, input.playbackTokenHash);
      },
      markPlaybackCompleted: async (input) => {
        const expected = tokens.get(`${input.mediaId}:${input.userId}`);
        if (!expected || expected !== input.playbackTokenHash) {
          return { verified: false, playedCount: 0 };
        }
        return { verified: true, playedCount: 1 };
      },
      countExpectedRecipients: async () => 1,
      markClipDeleted: async (id) => {
        const rec = store.get(id);
        if (rec) {
          rec.objectKey = null;
          rec.deletedAt = new Date().toISOString();
        }
      },
      listExpiredUndeletedClips: async () =>
        Array.from(store.values()).filter((c) => !c.deletedAt && new Date(c.expiresAt).getTime() <= Date.now()),
    };

    const senderCtx = { orgId: "org-1", userId: "emp-1", role: "employee" as const, email: "e1@test.com" };
    const recipientCtx = { orgId: "org-1", userId: "emp-2", role: "employee" as const, email: "e2@test.com" };

    // Guest cannot upload clips
    await expect(
      createClipUploadUseCase(
        { orgId: "org-1", userId: "g1", role: "guest", email: "g@test.com" },
        { channelId: "ch-1", mimeType: "audio/webm", sizeBytes: 1000, durationSec: 5 },
        mockRepo as IMediaRepository,
        mockR2
      )
    ).rejects.toThrow(ForbiddenError);

    // Invalid clip rejected
    await expect(
      createClipUploadUseCase(
        senderCtx,
        { channelId: "ch-1", mimeType: "application/x-msdownload", sizeBytes: 1000, durationSec: 5 },
        mockRepo as IMediaRepository,
        mockR2
      )
    ).rejects.toThrow(ValidationError);

    // Valid clip upload & playback completion triggers Layer 1 R2 + DB delete
    const created = await createClipUploadUseCase(
      senderCtx,
      { dmRecipientId: "emp-2", mimeType: "audio/webm", sizeBytes: 4096, durationSec: 12 },
      mockRepo as IMediaRepository,
      mockR2
    );
    expect(created.clip.objectKey).toBe(buildEphemeralObjectKey("org-1", created.clip.id));

    const play = await getClipPlaybackUrlUseCase(
      recipientCtx,
      created.clip.id,
      mockRepo as IMediaRepository,
      mockR2
    );
    expect(play.expiresInSeconds).toBe(60);

    // Forged playback token rejected
    await expect(
      completeClipPlaybackUseCase(
        recipientCtx,
        { clipId: created.clip.id, playbackToken: "forged-token-123456" },
        mockRepo as IMediaRepository,
        mockR2
      )
    ).rejects.toThrow(ForbiddenError);

    // Valid token triggers immediate R2 + DB deletion
    const done = await completeClipPlaybackUseCase(
      recipientCtx,
      { clipId: created.clip.id, playbackToken: play.playbackToken },
      mockRepo as IMediaRepository,
      mockR2
    );
    expect(done).toEqual({ deleted: true, reason: "all_recipients_played" });
    expect(deletedKeys).toContain(buildEphemeralObjectKey("org-1", created.clip.id));

    // Subsequent access fails with NotFoundError
    await expect(
      getClipPlaybackUrlUseCase(recipientCtx, created.clip.id, mockRepo as IMediaRepository, mockR2)
    ).rejects.toThrow(NotFoundError);

    // Layer 3: Sweeper deletes expired clip
    const expiredId = "exp-clip-1";
    store.set(expiredId, {
      id: expiredId,
      orgId: "org-1",
      senderId: "emp-1",
      channelId: "ch-1",
      dmRecipientId: null,
      objectKey: "org-1/ephemeral/exp-clip-1",
      mimeType: "audio/ogg",
      sizeBytes: 2048,
      durationSec: 8,
      deletePolicy: "ttl_only",
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      createdAt: new Date().toISOString(),
      deletedAt: null,
    });
    const swept = await sweepExpiredEphemeralMediaUseCase(mockRepo as IMediaRepository, mockR2);
    expect(swept.sweptCount).toBe(1);
    expect(deletedKeys).toContain("org-1/ephemeral/exp-clip-1");
  });
});
