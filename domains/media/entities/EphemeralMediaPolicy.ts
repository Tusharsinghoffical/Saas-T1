/**
 * Pure Domain Entity: Ephemeral Huddles & Clips Policy
 * Zero framework or database imports.
 */

export const ALLOWED_EPHEMERAL_MIME_TYPES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "video/webm",
  "video/mp4",
] as const;

export type AllowedEphemeralMime = (typeof ALLOWED_EPHEMERAL_MIME_TYPES)[number];

export const EPHEMERAL_MAX_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
export const EPHEMERAL_MAX_AUDIO_SECONDS = 300; // 5 minutes
export const EPHEMERAL_MAX_VIDEO_SECONDS = 180; // 3 minutes
export const EPHEMERAL_DEFAULT_TTL_HOURS = 24;
export const EPHEMERAL_MAX_TTL_HOURS = 72;

export interface HuddleRecord {
  id: string;
  orgId: string;
  channelId: string | null;
  startedBy: string;
  isLocked: boolean;
  startedAt: string;
  endedAt: string | null;
}

export interface EphemeralMediaRecord {
  id: string;
  orgId: string;
  senderId: string;
  channelId: string | null;
  dmRecipientId: string | null;
  objectKey: string | null;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  deletePolicy: "all_played_or_ttl" | "ttl_only";
  expiresAt: string;
  createdAt: string;
  deletedAt: string | null;
}

export function isAllowedEphemeralMime(mime: string): mime is AllowedEphemeralMime {
  return (ALLOWED_EPHEMERAL_MIME_TYPES as readonly string[]).includes(mime);
}

export function validateClipConstraints(input: {
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  ttlHours?: number;
}): { ok: true; ttlHours: number } | { ok: false; reason: string } {
  if (!isAllowedEphemeralMime(input.mimeType)) {
    return { ok: false, reason: `Unsupported media MIME type: ${input.mimeType}` };
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > EPHEMERAL_MAX_SIZE_BYTES) {
    return { ok: false, reason: "Clip size must be between 1 byte and 25 MB." };
  }
  const maxDuration = input.mimeType.startsWith("video/")
    ? EPHEMERAL_MAX_VIDEO_SECONDS
    : EPHEMERAL_MAX_AUDIO_SECONDS;
  if (!Number.isFinite(input.durationSec) || input.durationSec <= 0 || input.durationSec > maxDuration) {
    return { ok: false, reason: `Duration exceeds max limit (${maxDuration}s) for ${input.mimeType}.` };
  }
  const ttlHours = input.ttlHours ?? EPHEMERAL_DEFAULT_TTL_HOURS;
  if (!Number.isFinite(ttlHours) || ttlHours < 1 || ttlHours > EPHEMERAL_MAX_TTL_HOURS) {
    return { ok: false, reason: `TTL must be between 1 and ${EPHEMERAL_MAX_TTL_HOURS} hours.` };
  }
  return { ok: true, ttlHours };
}

/**
 * Verifies magic bytes for WebM/EBML, Ogg, MP4/ISO BMFF, and MP3.
 */
export function verifyMediaMagicBytes(bytes: Uint8Array, claimedMime: string): boolean {
  if (bytes.length < 8) return false;
  if (claimedMime === "audio/webm" || claimedMime === "video/webm") {
    // EBML header: 0x1A 0x45 0xDF 0xA3
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  if (claimedMime === "audio/ogg") {
    // "OggS"
    return bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  }
  if (claimedMime === "audio/mp4" || claimedMime === "video/mp4") {
    // ISO Base Media File Format: "ftyp" at offset 4
    return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  }
  if (claimedMime === "audio/mpeg") {
    // ID3 tag or MPEG frame sync
    const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
    const isSync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
    return isId3 || isSync;
  }
  return false;
}

export function buildEphemeralObjectKey(orgId: string, clipId: string): string {
  return `${orgId}/ephemeral/${clipId}`;
}

export function isClipExpired(expiresAtIso: string, nowMs: number = Date.now()): boolean {
  const ts = Date.parse(expiresAtIso);
  return Number.isNaN(ts) || ts <= nowMs;
}
