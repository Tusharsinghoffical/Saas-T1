# Phase 7 Implementation Plan — Live Ephemeral Huddles & Auto-Deleting Clips

**Feature Flags:** `ephemeral_huddles`, `ephemeral_clips` (both default `false` in `domains/featureFlags/entities/FeatureFlag.ts`).

---

## 1. Existing Infrastructure & Reuse (G1)
- **Feature Flags:** `requireFeatureFlag(orgId, "ephemeral_huddles" | "ephemeral_clips")`.
- **RBAC & Security:** `requireRole`, `handleAuthError`, `checkIdempotencyHeader`, `jsonNoCache`, Upstash rate limiting, Zod `.strict()`, `activity_logs` (`recordActivityLogUseCase`).
- **Storage:** `infrastructure/storage/r2Storage.ts` (reuses SigV4 `getR2PresignedPutUrl`, `deleteR2Object`; extends with `getR2PresignedGetUrl` for 60s playback URLs).
- **Realtime Signaling:** Supabase Realtime Broadcast (`huddle:${orgId}:${huddleId}` ephemeral channels, zero Postgres changes for WebRTC SDP/ICE signaling per G6).
- **Channel Membership:** Reuse `domains/messaging/` channel membership checks so only authorized channel/org members (and invited guests ONLY for channels they belong to) can join a channel huddle or play a channel clip.

---

## 2. New Database Tables (G3)
Migration: `supabase/migrations/20261203_phase7_ephemeral_media.sql` (plus `supabase/database.sql` & `infrastructure/supabase/database.types.ts`):
1. `huddles` (`id`, `org_id NOT NULL`, `channel_id`, `started_by`, `is_locked`, `started_at`, `ended_at`) — metadata-only audit, zero recording/AI.
2. `huddle_participants` (`huddle_id`, `user_id`, `org_id NOT NULL`, `joined_at`, `left_at`) — composite PK `(huddle_id, user_id)`.
3. `ephemeral_media` (`id`, `org_id NOT NULL`, `sender_id`, `channel_id`, `dm_recipient_id`, `object_key` nullable after delete, `mime_type`, `size_bytes`, `duration_sec`, `delete_policy`, `expires_at`, `deleted_at`) — **zero** transcript/thumbnail/waveform/embedding columns.
4. `ephemeral_media_views` (`media_id`, `user_id`, `org_id NOT NULL`, `playback_token_hash`, `played_at`) — tracks per-recipient playback completion.

All 4 tables have `org_id NOT NULL`, RLS enabled with tenant isolation + guest channel-membership confinement, and indexes on `(org_id, expires_at)` for sweeper performance.

---

## 3. New Domain (`domains/media/`, G2)
- `entities/EphemeralMediaPolicy.ts`:
  - Strict MIME allowlist (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`, `video/webm`, `video/mp4`) + `verifyMediaMagicBytes(bytes: Uint8Array, claimedMime: string)` (EBML `1A 45 DF A3` for WebM, `OggS` for Ogg, `ftyp` for MP4, `ID3`/`FF FB` for MP3).
  - Hard limits: max 25 MB, audio ≤ 300s (5m), video ≤ 180s (3m), TTL ≤ 72h (default 24h).
  - Playback token hash helper (binds `mediaId`, `userId`, `issuedAt`) and minimum-elapsed playback guard so one recipient cannot prematurely delete a clip for others.
- `repository/mediaRepository.ts`: `SupabaseMediaRepository`.
- `usecases/mediaUsecases.ts`:
  - Huddle lifecycle: `startHuddleUseCase`, `joinHuddleUseCase`, `leaveHuddleUseCase`, `endHuddleUseCase` (metadata-only).
  - Clip lifecycle: `createClipUploadUseCase` (presigned PUT to `${orgId}/ephemeral/${clipId}`), `getClipPlaybackUrlUseCase` (60s signed GET + lazy TTL delete if expired), `completeClipPlaybackUseCase` (3-layer deletion: deletes R2 object & nulls `object_key` + sets `deleted_at` once all expected recipients have played), `sweepExpiredEphemeralMediaUseCase` (cron sweeper).
- `api/mediaController.ts` + `app/api/v1/media/`:
  - `huddles/route.ts` (`GET`, `POST`, `PATCH`)
  - `clips/route.ts` (`GET`, `POST`, `PATCH`, `DELETE`)
  - `app/api/v1/cron/ephemeral-sweep/route.ts` (`POST` with `CRON_SECRET` timingSafeEqual).

---

## 4. UI & Headers (G7)
- Update `next.config.mjs` `Permissions-Policy` to `camera=(self), microphone=(self), geolocation=()` so WebRTC huddles & `MediaRecorder` clips can request browser media on same-origin while keeping third-party frames blocked.
- Create dynamic `components/media/HuddlesClipsPanel.tsx` (`next/dynamic` `ssr: false`) embedded in `/[role]/media` or linked from Chat, with explicit consent banner & honest copy ("Deletion applies to TASQ-ONE servers; recipients control their own screens").

---

## 5. Risks & Mitigations
- **Orphaned R2 objects:** Mitigated by 3-layer deletion (final-playback delete + lazy expired delete + `/api/v1/cron/ephemeral-sweep` + R2 1-day lifecycle rule on `ephemeral/`).
- **MIME spoofing:** Mitigated by `verifyMediaMagicBytes` against strict audio/video signatures.
- **Premature clip deletion:** Mitigated by recipient-bound `playback_token_hash` and `ephemeral_media_views` completion count check.
