# Phase 7 Report — Live Ephemeral Huddles & Auto-Deleting Clips

## 1. Summary of Implemented Capabilities

Phase 7 introduces **Live Ephemeral Huddles** (`ephemeral_huddles`) and **Auto-Deleting Voice/Video Clips** (`ephemeral_clips`), both gated behind per-organization feature flags (default OFF) with strict zero-AI/zero-recording guarantees:

- **Database & RLS (`supabase/migrations/20261203_phase7_ephemeral_media.sql`, `supabase/database.sql`, `infrastructure/supabase/database.types.ts`):**
  - Added 4 tenant-isolated tables with `org_id NOT NULL`, RLS policies, and indexes:
    - `huddles` (`channel_id`, `started_by`, `is_locked`, `started_at`, `ended_at`)
    - `huddle_participants` (`huddle_id`, `user_id`, `joined_at`, `left_at`)
    - `ephemeral_media` (`object_key`, `mime_type`, `size_bytes <= 25MB`, `duration_sec <= 300s`, `delete_policy`, `expires_at`, `deleted_at`) — zero transcript, thumbnail, waveform, or embedding columns.
    - `ephemeral_media_views` (`media_id`, `user_id`, `playback_token_hash`, `issued_at`, `played_at`)
- **R2 Storage Extension (`infrastructure/storage/r2Storage.ts`):**
  - Added `getR2PresignedGetUrl` (60s short-lived AWS SigV4 signed GET URL for ephemeral playback).
- **Domain Layer (`domains/media/`):**
  - `entities/EphemeralMediaPolicy.ts`: strict MIME allowlist, size/duration/TTL constraints, `verifyMediaMagicBytes` (EBML/WebM, OggS, ISO BMFF/MP4, ID3/MPEG), `buildEphemeralObjectKey`.
  - `repository/mediaRepository.ts`: `SupabaseMediaRepository`.
  - `usecases/mediaUsecases.ts`: huddle lifecycle (`startHuddleUseCase`, `updateHuddleParticipationUseCase`) and 3-layer ephemeral clip deletion (`createClipUploadUseCase`, `getClipPlaybackUrlUseCase`, `completeClipPlaybackUseCase`, `sweepExpiredEphemeralMediaUseCase`).
  - `api/mediaController.ts`: `assertOrgFeatureEnabledUseCase`, `requireRole`, Upstash-backed rate limiting (`enforceMediaRateLimit`), Zod `.strict()` schemas.
- **API Routes:**
  - `app/api/v1/media/huddles/route.ts` (`GET`, `POST`, `PATCH`)
  - `app/api/v1/media/clips/route.ts` (`GET`, `POST`, `PATCH`)
  - `app/api/v1/cron/ephemeral-sweep/route.ts` (`POST` protected by `CRON_SECRET` `timingSafeEqual`)
- **UI & Headers:**
  - Updated `next.config.mjs` `Permissions-Policy` to `camera=(self), microphone=(self), geolocation=()`.
  - Built dynamic `components/media/HuddlesClipsPanel.tsx` (`next/dynamic` `ssr: false` at `/admin/media`, `/manager/media`, `/employee/media`) with consent acknowledgement and honest ephemeral deletion copy.
  - Added `"Huddles & Clips"` (`Video` icon) to Admin, Manager, and Employee navigation layouts.
- **Docs & Legal Updates (G10):**
  - Updated `README.md`, `docs/01-PRD.md`, `docs/03-ARCHITECTURE.md`, `docs/16-PRIVACY-POLICY.md`, `docs/18-SECURITY-POLICY.md`, and `docs/19-TERMS-AND-CONDITIONS-AUP.md`.

---

## 2. Security Controls Summary

- **Three-Layer Ephemeral Deletion:**
  1. Immediate R2 `DELETE` + `object_key = null` + `deleted_at` once all expected recipients complete playback with a verified SHA-256 `playbackToken`.
  2. Lazy deletion if accessed after `expires_at`.
  3. Scheduled cron sweeper (`POST /api/v1/cron/ephemeral-sweep`) for unplayed expired clips.
- **MIME & Size Enforcement:** `validateClipConstraints` (≤ 25 MB, audio ≤ 5m, video ≤ 3m, TTL ≤ 72h) and `verifyMediaMagicBytes` prevent HTML/executable spoofing.
- **Guest Confinement:** Guests cannot start huddles or upload clips, and RLS confines reads to channels where they are explicit `channel_members`.

---

## 3. Verification Results (Raw Outputs)

- **TypeScript (`npx tsc --noEmit`):** Exited `0` (0 errors).
- **ESLint (`npm run lint`):** Exited `0` (0 errors, 0 warnings).
- **Vitest (`npm test`):**
  ```text
  Test Files  19 passed | 8 skipped (27)
       Tests  141 passed | 22 skipped (163)
  ```
  - `tests/domains/ephemeral_media.test.ts`: 3/3 passed (MIME/duration/size constraints, magic-byte check, 3-layer R2 + DB deletion lifecycle & forged token rejection).
  - `tests/rls/phase7_media_rls.test.ts`: 2 skipped (requires `DATABASE_URL` live Postgres).
- **Playwright (`npx playwright test`):**
  ```text
  7 skipped
  ```
  - `tests/e2e/phase7_media.spec.ts`: skipped in sandbox (requires `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`).
- **Production Build (`rm -rf .next && npm run build`):** Exited `0`.
  - `/admin/dashboard`: `10.7 kB` (`402 kB` First Load JS)
  - `/manager/dashboard`: `7.55 kB` (`399 kB` First Load JS)
  - `/employee/dashboard`: `10.2 kB` (`375 kB` First Load JS)
  - `/admin/media`, `/manager/media`, `/employee/media`: `1.46 kB` (`184 kB` First Load JS)
  - `/api/v1/media/huddles`, `/api/v1/media/clips`, `/api/v1/cron/ephemeral-sweep`: `550 B` (`183 kB` First Load JS)

---

## 4. Free-Tier Budget Estimate (G6)

- **Supabase Realtime:** Ephemeral Broadcast channels for WebRTC SDP/ICE signaling (0 Postgres row writes per signal).
- **Cloudflare R2:** Temporary objects under `${org_id}/ephemeral/` auto-deleted on playback or ≤ 24h TTL (recommended R2 bucket lifecycle rule: 1-day expiry on `ephemeral/` prefix).
- **Upstash Redis:** 15 req/min per user rate limits on huddle start and clip upload.

---

## 5. Honest List of What Is NOT Done

1. **Remote Supabase Migration Execution:** `supabase/migrations/20261203_phase7_ephemeral_media.sql` has not been applied to the remote Supabase project from this sandbox.
2. **Live Postgres RLS & Playwright E2E:** `tests/rls/phase7_media_rls.test.ts` and `tests/e2e/phase7_media.spec.ts` skipped in sandbox without `DATABASE_URL` and `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD`.
3. **STUN/TURN Metered Relay Credentials:** Browser WebRTC uses P2P ICE/STUN; symmetric-NAT enterprise networks will require an external TURN provider (e.g. Cloudflare Calls/TURN) configured via env vars if needed.
4. **R2 Bucket Prefix Lifecycle Rule:** Configure a 1-day lifecycle expiration rule on `ephemeral/` in the Cloudflare R2 dashboard as the final safety net.
